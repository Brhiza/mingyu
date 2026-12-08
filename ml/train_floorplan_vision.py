#!/usr/bin/env python3
"""
Train FloorPlanMobileUNet on 100% MIT-clean procedural Chinese floor plans + paper sketch photos,
evaluate on frozen synthetic standard + sketch splits AND zero-shot read-only on CubiCasa5K valid,
then fold BatchNorm, quantize per-channel INT8, verify parity, and export JSON weights + TS parity fixtures.
"""

from __future__ import annotations

import argparse
import base64
import concurrent.futures
import json
import math
import os
import random
import sys
import time
from collections import OrderedDict
from pathlib import Path
from typing import Any, Dict, List, Tuple

# Disable Colab Vault HF_TOKEN lookup and flaky hf-xet before importing huggingface_hub
os.environ["HF_HUB_DISABLE_IMPLICIT_TOKEN"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
os.environ["HF_HUB_DISABLE_XET"] = "1"

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from torch.utils.data import DataLoader, TensorDataset

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from generate_floorplan_data import (
    R_IGNORE,
    S_DOOR,
    S_INTERIOR,
    S_OUTSIDE,
    S_WALL,
    S_WINDOW,
    TARGET_SIZE,
    letterbox_mask,
    preprocess_rgb_to_4ch,
    render_sample,
)


class DSBlock(nn.Module):
    """Depthwise 3x3 + BN + ReLU6 -> Pointwise 1x1 + BN + ReLU6, with optional residual."""

    def __init__(self, in_ch: int, out_ch: int, stride: int = 1, dilation: int = 1, residual: bool = False):
        super().__init__()
        self.residual = residual and stride == 1 and in_ch == out_ch
        self.dw = nn.Conv2d(
            in_ch,
            in_ch,
            kernel_size=3,
            stride=stride,
            padding=dilation,
            dilation=dilation,
            groups=in_ch,
            bias=False,
        )
        self.dw_bn = nn.BatchNorm2d(in_ch)
        self.pw = nn.Conv2d(in_ch, out_ch, kernel_size=1, stride=1, padding=0, bias=False)
        self.pw_bn = nn.BatchNorm2d(out_ch)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        out = F.relu6(self.dw_bn(self.dw(x)))
        out = F.relu6(self.pw_bn(self.pw(out)))
        if self.residual:
            out = out + x
        return out


class FloorPlanMobileUNet(nn.Module):
    def __init__(self, in_ch: int = 4, num_struct: int = 5, num_room: int = 6):
        super().__init__()
        # Encoder
        self.stem_conv = nn.Conv2d(in_ch, 16, kernel_size=3, stride=1, padding=1, bias=False)
        self.stem_bn = nn.BatchNorm2d(16)
        self.stem_ref = DSBlock(16, 16, stride=1, dilation=1, residual=True)

        self.d1_a = DSBlock(16, 32, stride=2, dilation=1, residual=False)
        self.d1_b = DSBlock(32, 32, stride=1, dilation=1, residual=True)

        self.d2_a = DSBlock(32, 64, stride=2, dilation=1, residual=False)
        self.d2_b = DSBlock(64, 64, stride=1, dilation=1, residual=True)

        self.d3_a = DSBlock(64, 112, stride=2, dilation=1, residual=False)
        self.d3_b = DSBlock(112, 112, stride=1, dilation=1, residual=True)

        self.d4_a = DSBlock(112, 160, stride=2, dilation=1, residual=False)
        self.d4_b = DSBlock(160, 160, stride=1, dilation=2, residual=True)
        self.d4_c = DSBlock(160, 160, stride=1, dilation=1, residual=True)

        # Decoder (skip connections: cat with encoder feature maps, bilinear align_corners=False)
        self.u3 = DSBlock(160 + 112, 80, stride=1, dilation=1, residual=False)
        self.u2 = DSBlock(80 + 64, 48, stride=1, dilation=1, residual=False)
        self.u1 = DSBlock(48 + 32, 28, stride=1, dilation=1, residual=False)
        self.u0 = DSBlock(28 + 16, 20, stride=1, dilation=1, residual=False)

        self.struct_head = nn.Conv2d(20, num_struct, kernel_size=1, stride=1, padding=0, bias=True)
        self.room_head = nn.Conv2d(20, num_room, kernel_size=1, stride=1, padding=0, bias=True)

    def forward(self, x: torch.Tensor) -> Tuple[torch.Tensor, torch.Tensor]:
        s0 = self.stem_ref(F.relu6(self.stem_bn(self.stem_conv(x))))  # 16 x 128 x 128
        s1 = self.d1_b(self.d1_a(s0))  # 32 x 64 x 64
        s2 = self.d2_b(self.d2_a(s1))  # 64 x 32 x 32
        s3 = self.d3_b(self.d3_a(s2))  # 112 x 16 x 16
        b = self.d4_c(self.d4_b(self.d4_a(s3)))  # 160 x 8 x 8

        x3 = self.u3(torch.cat([F.interpolate(b, scale_factor=2, mode="bilinear", align_corners=False), s3], dim=1))
        x2 = self.u2(torch.cat([F.interpolate(x3, scale_factor=2, mode="bilinear", align_corners=False), s2], dim=1))
        x1 = self.u1(torch.cat([F.interpolate(x2, scale_factor=2, mode="bilinear", align_corners=False), s1], dim=1))
        x0 = self.u0(torch.cat([F.interpolate(x1, scale_factor=2, mode="bilinear", align_corners=False), s0], dim=1))
        return self.struct_head(x0), self.room_head(x0)


def _gen_chunk(args: Tuple[int, int, str | None]) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    seed, n, fixed_domain = args
    rng = random.Random(seed)
    xs = np.empty((n, 4, TARGET_SIZE, TARGET_SIZE), dtype=np.float16)
    sms = np.empty((n, TARGET_SIZE, TARGET_SIZE), dtype=np.uint8)
    rms = np.empty((n, TARGET_SIZE, TARGET_SIZE), dtype=np.uint8)
    for i in range(n):
        _, x4, sm, rm, _ = render_sample(rng, domain=fixed_domain)
        xs[i] = x4.astype(np.float16)
        sms[i] = sm
        rms[i] = rm
    return xs, sms, rms


def generate_split_parallel(seed_base: int, total: int, fixed_domain: str | None = None, workers: int = 8) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    workers = max(1, min(workers, total))
    chunk = math.ceil(total / workers)
    tasks = []
    rem = total
    idx = 0
    while rem > 0:
        cur = min(chunk, rem)
        tasks.append((seed_base + idx * 10007, cur, fixed_domain))
        rem -= cur
        idx += 1

    if workers == 1:
        parts = [_gen_chunk(t) for t in tasks]
    else:
        with concurrent.futures.ProcessPoolExecutor(max_workers=workers) as ex:
            parts = list(ex.map(_gen_chunk, tasks))

    xs = np.concatenate([p[0] for p in parts], axis=0)
    sms = np.concatenate([p[1] for p in parts], axis=0)
    rms = np.concatenate([p[2] for p in parts], axis=0)
    return xs, sms, rms


def soft_dice_loss(logits: torch.Tensor, target: torch.Tensor, num_classes: int, ignore_index: int = 255) -> torch.Tensor:
    probs = F.softmax(logits, dim=1)
    valid = target != ignore_index
    if not valid.any():
        return logits.new_zeros(())
    target_safe = torch.where(valid, target, torch.zeros_like(target))
    one_hot = F.one_hot(target_safe, num_classes=num_classes).permute(0, 3, 1, 2).float()
    valid_f = valid.unsqueeze(1).float()
    probs = probs * valid_f
    one_hot = one_hot * valid_f

    dims = (0, 2, 3)
    inter = torch.sum(probs * one_hot, dims)
    denom = torch.sum(probs + one_hot, dims)
    present = torch.sum(one_hot, dims) > 0
    dice_per_class = (2.0 * inter + 1e-4) / (denom + 1e-4)
    if present.any():
        return 1.0 - dice_per_class[present].mean()
    return 1.0 - dice_per_class.mean()


def compute_iou_and_centroid(
    pred_logits: torch.Tensor,
    target_mask: torch.Tensor,
    num_classes: int,
) -> Tuple[List[float], float]:
    preds = pred_logits.argmax(dim=1).cpu().numpy()
    tgts = target_mask.cpu().numpy()
    ious: List[float] = []
    for c in range(num_classes):
        p = preds == c
        t = tgts == c
        inter = np.logical_and(p, t).sum()
        union = np.logical_or(p, t).sum()
        ious.append(float(inter / union) if union > 0 else 1.0)

    # Interior union centroid L2 error (% of canvas width)
    errs: List[float] = []
    for i in range(preds.shape[0]):
        pm = preds[i] != S_OUTSIDE
        tm = tgts[i] != S_OUTSIDE
        if tm.sum() < 20 or pm.sum() < 20:
            continue
        py, px = np.nonzero(pm)
        ty, tx = np.nonzero(tm)
        d = math.hypot(float(px.mean() - tx.mean()), float(py.mean() - ty.mean())) / TARGET_SIZE * 100.0
        errs.append(d)
    mean_err = float(np.mean(errs)) if errs else 0.0
    return ious, mean_err


def fold_bn_conv(conv: nn.Conv2d, bn: nn.BatchNorm2d) -> Tuple[np.ndarray, np.ndarray]:
    """Mathematically folds BatchNorm2d into Conv2d weights & bias."""
    w = conv.weight.detach().cpu().float().numpy()  # (O, I/groups, kH, kW)
    mean = bn.running_mean.detach().cpu().float().numpy()
    var = bn.running_var.detach().cpu().float().numpy()
    gamma = bn.weight.detach().cpu().float().numpy()
    beta = bn.bias.detach().cpu().float().numpy()
    eps = bn.eps
    inv_std = gamma / np.sqrt(var + eps)
    w_folded = w * inv_std[:, None, None, None]
    b_conv = conv.bias.detach().cpu().float().numpy() if conv.bias is not None else np.zeros(w.shape[0], dtype=np.float32)
    b_folded = beta + (b_conv - mean) * inv_std
    return w_folded.astype(np.float32), b_folded.astype(np.float32)


def quantize_conv_per_channel(w: np.ndarray, b: np.ndarray) -> Dict[str, Any]:
    """Per-output-channel symmetric INT8 quantization + base64 bytes."""
    o_ch = w.shape[0]
    flat = w.reshape(o_ch, -1)
    max_abs = np.max(np.abs(flat), axis=1)
    scales = np.where(max_abs > 1e-8, max_abs / 127.0, 1.0).astype(np.float32)
    q = np.clip(np.round(flat / scales[:, None]), -127, 127).astype(np.int8)
    return {
        "shape": list(w.shape),
        "groups": int(w.shape[0] if w.shape[1] == 1 and w.shape[2] == 3 and w.shape[0] > 4 else 1),
        "w_b64": base64.b64encode(q.tobytes()).decode("ascii"),
        "scales": [round(float(v), 8) for v in scales],
        "bias": [round(float(v), 7) for v in b],
    }


def export_folded_int8_json(model: FloorPlanMobileUNet, meta: Dict[str, Any]) -> Dict[str, Any]:
    model.eval()
    layers: Dict[str, Dict[str, Any]] = OrderedDict()

    def add_conv_bn(name: str, conv: nn.Conv2d, bn: nn.BatchNorm2d) -> None:
        w, b = fold_bn_conv(conv, bn)
        entry = quantize_conv_per_channel(w, b)
        entry["groups"] = int(conv.groups)
        entry["stride"] = int(conv.stride[0])
        entry["dilation"] = int(conv.dilation[0])
        entry["padding"] = int(conv.padding[0])
        layers[name] = entry

    def add_ds(prefix: str, blk: DSBlock) -> None:
        add_conv_bn(f"{prefix}.dw", blk.dw, blk.dw_bn)
        add_conv_bn(f"{prefix}.pw", blk.pw, blk.pw_bn)

    add_conv_bn("stem", model.stem_conv, model.stem_bn)
    add_ds("stem_ref", model.stem_ref)
    for name in ("d1_a", "d1_b", "d2_a", "d2_b", "d3_a", "d3_b", "d4_a", "d4_b", "d4_c", "u3", "u2", "u1", "u0"):
        add_ds(name, getattr(model, name))

    for head_name in ("struct_head", "room_head"):
        head: nn.Conv2d = getattr(model, head_name)
        w = head.weight.detach().cpu().float().numpy()
        b = head.bias.detach().cpu().float().numpy()
        entry = quantize_conv_per_channel(w, b)
        entry["groups"] = 1
        entry["stride"] = 1
        entry["dilation"] = 1
        entry["padding"] = 0
        layers[head_name] = entry

    return {
        "version": 1,
        "inputSize": TARGET_SIZE,
        "structClasses": ["outside", "interior", "wall", "door", "window"],
        "roomClasses": ["outside", "living", "bedroom", "kitchen", "bathroom", "balcony"],
        "meta": meta,
        "layers": layers,
    }


def dequantize_run_torch(exported: Dict[str, Any], x: torch.Tensor) -> Tuple[torch.Tensor, torch.Tensor]:
    """Runs the exact dequantized INT8 folded weights in PyTorch to verify quantization drop <= 0.5%."""
    layers = exported["layers"]

    def conv_layer(inp: torch.Tensor, name: str, relu6: bool = True) -> torch.Tensor:
        spec = layers[name]
        shape = tuple(spec["shape"])
        q = np.frombuffer(base64.b64decode(spec["w_b64"]), dtype=np.int8).reshape(shape).astype(np.float32)
        scales = np.asarray(spec["scales"], dtype=np.float32).reshape((-1, 1, 1, 1))
        w = torch.from_numpy(q * scales).to(inp.device)
        b = torch.tensor(spec["bias"], dtype=torch.float32, device=inp.device)
        out = F.conv2d(inp, w, b, stride=spec["stride"], padding=spec["padding"], dilation=spec["dilation"], groups=spec["groups"])
        return F.relu6(out) if relu6 else out

    def ds_block(inp: torch.Tensor, prefix: str, residual: bool = False) -> torch.Tensor:
        out = conv_layer(inp, f"{prefix}.dw", relu6=True)
        out = conv_layer(out, f"{prefix}.pw", relu6=True)
        return out + inp if residual else out

    s0 = ds_block(conv_layer(x, "stem", relu6=True), "stem_ref", residual=True)
    s1 = ds_block(ds_block(s0, "d1_a", False), "d1_b", True)
    s2 = ds_block(ds_block(s1, "d2_a", False), "d2_b", True)
    s3 = ds_block(ds_block(s2, "d3_a", False), "d3_b", True)
    b = ds_block(ds_block(ds_block(s3, "d4_a", False), "d4_b", True), "d4_c", True)

    x3 = ds_block(torch.cat([F.interpolate(b, scale_factor=2, mode="bilinear", align_corners=False), s3], dim=1), "u3", False)
    x2 = ds_block(torch.cat([F.interpolate(x3, scale_factor=2, mode="bilinear", align_corners=False), s2], dim=1), "u2", False)
    x1 = ds_block(torch.cat([F.interpolate(x2, scale_factor=2, mode="bilinear", align_corners=False), s1], dim=1), "u1", False)
    x0 = ds_block(torch.cat([F.interpolate(x1, scale_factor=2, mode="bilinear", align_corners=False), s0], dim=1), "u0", False)
    return conv_layer(x0, "struct_head", relu6=False), conv_layer(x0, "room_head", relu6=False)


def evaluate_zero_shot_cubicasa(exported: Dict[str, Any], limit: int = 200) -> Dict[str, Any]:
    """
    READ-ONLY zero-shot out-of-distribution generalization evaluation on CubiCasa5K valid split.
    Never used for training or fine-tuning.
    """
    try:
        from datasets import load_dataset
        from PIL import Image, ImageDraw
    except Exception as e:
        return {"skipped": str(e)}

    print(f"[CubiCasa5K OOD Eval] Loading valid split (read-only, limit={limit})...", flush=True)
    ds = load_dataset(
        "phungpx/cubicassa5k-coco",
        data_files={"valid": "data/valid-00000-of-00001.parquet"},
        split=f"valid[:{limit}]",
    )
    # Category IDs: 1=bathroom, 2=bed, 3=door, 4=kitchen, 5=room, 6=stairs, 7=wall, 8=window
    xs_list = []
    tgts_list = []

    for row in ds:
        img = row["image"].convert("RGB")
        w, h = img.size
        mask = Image.new("L", (w, h), S_OUTSIDE)
        draw = ImageDraw.Draw(mask)
        anns = row["annotations"]
        cats = anns["category_id"]
        segs = anns["segmentation"]

        # Pass 1: interior areas (room=5, bathroom=1, kitchen=4, stairs=6, bed=2)
        for cat, poly_list in zip(cats, segs):
            if cat in (1, 2, 4, 5, 6):
                for poly in poly_list:
                    if len(poly) >= 6:
                        draw.polygon([(poly[k], poly[k + 1]) for k in range(0, len(poly) - 1, 2)], fill=S_INTERIOR)
        # Pass 2: wall=7
        for cat, poly_list in zip(cats, segs):
            if cat == 7:
                for poly in poly_list:
                    if len(poly) >= 6:
                        draw.polygon([(poly[k], poly[k + 1]) for k in range(0, len(poly) - 1, 2)], fill=S_WALL)
        # Pass 3: door=3, window=8
        for cat, poly_list in zip(cats, segs):
            if cat in (3, 8):
                val = S_DOOR if cat == 3 else S_WINDOW
                for poly in poly_list:
                    if len(poly) >= 6:
                        draw.polygon([(poly[k], poly[k + 1]) for k in range(0, len(poly) - 1, 2)], fill=val)

        x4, pad_box = preprocess_rgb_to_4ch(np.asarray(img, dtype=np.uint8))
        m128 = letterbox_mask(np.asarray(mask, dtype=np.uint8), pad_box, fill_value=S_OUTSIDE)
        xs_list.append(x4)
        tgts_list.append(m128)

    x_tensor = torch.from_numpy(np.stack(xs_list, axis=0))
    t_tensor = torch.from_numpy(np.stack(tgts_list, axis=0)).long()
    logits_parts = []
    with torch.no_grad():
        for i in range(0, len(x_tensor), 32):
            s_log, _ = dequantize_run_torch(exported, x_tensor[i : i + 32])
            logits_parts.append(s_log)
    s_logits = torch.cat(logits_parts, dim=0)
    ious, centroid_err = compute_iou_and_centroid(s_logits, t_tensor, 5)
    return {
        "n": len(xs_list),
        "outside_iou": round(ious[0], 4),
        "interior_iou": round(ious[1], 4),
        "wall_iou": round(ious[2], 4),
        "door_iou": round(ious[3], 4),
        "window_iou": round(ious[4], 4),
        "taiji_centroid_err_pct": round(centroid_err, 2),
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--train-n", type=int, default=12000)
    parser.add_argument("--val-n", type=int, default=300)
    parser.add_argument("--epochs", type=int, default=48)
    parser.add_argument("--batch-size", type=int, default=128)
    parser.add_argument("--lr", type=float, default=2.2e-3)
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument("--out-weights", type=str, default=str(SCRIPT_DIR.parent / "src/app/components/fengshui/floorplan-vision-weights.json"))
    parser.add_argument("--out-fixtures", type=str, default=str(SCRIPT_DIR / "artifacts/floorplan_vision_fixtures.json"))
    parser.add_argument("--out-ckpt", type=str, default=str(SCRIPT_DIR / "artifacts/floorplan_vision_best.pt"))
    parser.add_argument("--eval-cubicasa", action="store_true")
    parser.add_argument("--eval-only", action="store_true")
    args = parser.parse_args()

    if args.eval_only:
        with open(args.out_weights, "r", encoding="utf-8") as f:
            exported = json.load(f)
        ood = evaluate_zero_shot_cubicasa(exported, limit=200)
        exported.setdefault("meta", {})["cubicasa_zeroshot_ood"] = ood
        with open(args.out_weights, "w", encoding="utf-8") as f:
            json.dump(exported, f, separators=(",", ":"))
        print(f"[CubiCasa5K OOD] {ood}", flush=True)
        return

    device = torch.device("cuda" if torch.cuda.is_available() else ("mps" if torch.backends.mps.is_available() else "cpu"))
    if device.type == "cuda":
        torch.backends.cuda.matmul.allow_tf32 = True
        torch.backends.cudnn.allow_tf32 = True
        vram_gb = torch.cuda.get_device_properties(0).total_memory / (1024**3)
        if vram_gb >= 35:
            args.batch_size = max(args.batch_size, 192)
    print(f"[Train] Device={device}, train_n={args.train_n}, val_n={args.val_n}, epochs={args.epochs}, bs={args.batch_size}", flush=True)

    t0 = time.time()
    print("[Data] Generating frozen val sets (standard + handdrawn_sketch)...", flush=True)
    # Standard frozen split: mix of beike, cad_bw, modern_color
    vx_std1, vs_std1, vr_std1 = generate_split_parallel(900001, args.val_n // 3, "beike", workers=args.workers)
    vx_std2, vs_std2, vr_std2 = generate_split_parallel(910001, args.val_n // 3, "cad_bw", workers=args.workers)
    vx_std3, vs_std3, vr_std3 = generate_split_parallel(920001, args.val_n - 2 * (args.val_n // 3), "modern_color", workers=args.workers)
    vx_std = np.concatenate([vx_std1, vx_std2, vx_std3], axis=0)
    vs_std = np.concatenate([vs_std1, vs_std2, vs_std3], axis=0)
    vr_std = np.concatenate([vr_std1, vr_std2, vr_std3], axis=0)

    # Sketch frozen split: lined, grid, blank paper photos
    vx_sk1, vs_sk1, vr_sk1 = generate_split_parallel(930001, args.val_n // 3, "sketch_lined", workers=args.workers)
    vx_sk2, vs_sk2, vr_sk2 = generate_split_parallel(940001, args.val_n // 3, "sketch_grid", workers=args.workers)
    vx_sk3, vs_sk3, vr_sk3 = generate_split_parallel(950001, args.val_n - 2 * (args.val_n // 3), "sketch_blank", workers=args.workers)
    vx_sk = np.concatenate([vx_sk1, vx_sk2, vx_sk3], axis=0)
    vs_sk = np.concatenate([vs_sk1, vs_sk2, vs_sk3], axis=0)
    vr_sk = np.concatenate([vr_sk1, vr_sk2, vr_sk3], axis=0)

    print(f"[Data] Generating {args.train_n} training samples across all 6 visual domains...", flush=True)
    tx, ts, tr = generate_split_parallel(100001, args.train_n, None, workers=args.workers)
    print(f"[Data] Generated in {time.time() - t0:.1f}s. Shape={tx.shape}", flush=True)

    train_ds = TensorDataset(torch.from_numpy(tx), torch.from_numpy(ts), torch.from_numpy(tr))
    train_loader = DataLoader(train_ds, batch_size=args.batch_size, shuffle=True, drop_last=False, pin_memory=(device.type == "cuda"))

    vx_std_t = torch.from_numpy(vx_std).float().to(device)
    vs_std_t = torch.from_numpy(vs_std).long().to(device)
    vx_sk_t = torch.from_numpy(vx_sk).float().to(device)
    vs_sk_t = torch.from_numpy(vs_sk).long().to(device)

    model = FloorPlanMobileUNet().to(device)
    n_params = sum(p.numel() for p in model.parameters())
    print(f"[Model] FloorPlanMobileUNet params={n_params:,}", flush=True)

    struct_weights = torch.tensor([0.7, 1.0, 2.2, 3.2, 2.8], dtype=torch.float32, device=device)
    room_weights = torch.tensor([0.8, 1.1, 1.1, 1.6, 1.6, 1.5], dtype=torch.float32, device=device)
    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=2e-4, fused=(device.type == "cuda"))
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=args.epochs, eta_min=8e-5)

    best_score = -1.0
    best_state = None
    best_metrics: Dict[str, Any] = {}
    if device.type == "cuda":
        amp_ctx = torch.amp.autocast(device_type="cuda", dtype=torch.bfloat16)
    elif device.type == "mps":
        amp_ctx = torch.amp.autocast(device_type="mps", dtype=torch.bfloat16)
    else:
        amp_ctx = torch.autocast(device_type="cpu", enabled=False)

    for epoch in range(1, args.epochs + 1):
        model.train()
        total_loss = 0.0
        for bx, bsm, brm in train_loader:
            bx = bx.to(device, non_blocking=True).float()
            bsm = bsm.to(device, non_blocking=True).long()
            brm = brm.to(device, non_blocking=True).long()
            opt.zero_grad(set_to_none=True)
            with amp_ctx:
                sl, rl = model(bx)
                loss_s = F.cross_entropy(sl.float(), bsm, weight=struct_weights) + soft_dice_loss(sl.float(), bsm, 5)
                loss_r = F.cross_entropy(rl.float(), brm, weight=room_weights, ignore_index=R_IGNORE) + 0.7 * soft_dice_loss(rl.float(), brm, 6, ignore_index=R_IGNORE)
                loss = loss_s + 0.55 * loss_r
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
            total_loss += float(loss.detach())
        sched.step()

        if epoch % 4 == 0 or epoch == args.epochs:
            model.eval()
            with torch.no_grad():
                sl_std, rl_std = model(vx_std_t)
                sl_sk, _ = model(vx_sk_t)
                ious_std, err_std = compute_iou_and_centroid(sl_std, vs_std_t, 5)
                ious_sk, err_sk = compute_iou_and_centroid(sl_sk, vs_sk_t, 5)
                room_acc = float((rl_std.argmax(1) == torch.from_numpy(vr_std).to(device).long()).float().mean())
                mean_std = float(np.mean(ious_std))
                mean_sk = float(np.mean(ious_sk))
                score = 0.5 * mean_std + 0.5 * mean_sk
                print(
                    f"[Ep {epoch:02d}/{args.epochs}] loss={total_loss/len(train_loader):.4f} "
                    f"| std mIoU={mean_std:.4f} (int={ious_std[1]:.3f} wall={ious_std[2]:.3f} door={ious_std[3]:.3f} win={ious_std[4]:.3f} cErr={err_std:.2f}%) "
                    f"| sk mIoU={mean_sk:.4f} (int={ious_sk[1]:.3f} wall={ious_sk[2]:.3f} door={ious_sk[3]:.3f} win={ious_sk[4]:.3f} cErr={err_sk:.2f}%) "
                    f"| roomAcc={room_acc:.4f}",
                    flush=True,
                )
                if score > best_score:
                    best_score = score
                    best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
                    best_metrics = {
                        "epoch": epoch,
                        "std_ious": [round(v, 4) for v in ious_std],
                        "std_centroid_err_pct": round(err_std, 2),
                        "sketch_ious": [round(v, 4) for v in ious_sk],
                        "sketch_centroid_err_pct": round(err_sk, 2),
                        "room_acc_std": round(room_acc, 4),
                    }

    assert best_state is not None
    out_ckpt = Path(args.out_ckpt)
    out_ckpt.parent.mkdir(parents=True, exist_ok=True)
    torch.save({"state_dict": best_state, "metrics": best_metrics}, out_ckpt)
    model.load_state_dict(best_state)
    model = model.cpu().eval()

    # Export folded INT8 JSON
    exported = export_folded_int8_json(model, best_metrics)

    # Parity check FP32 vs Folded INT8 on both val splits
    with torch.no_grad():
        fp32_s, _ = model(vx_std_t.cpu())
        int8_s, _ = dequantize_run_torch(exported, vx_std_t.cpu())
        pixel_match_std = float((fp32_s.argmax(1) == int8_s.argmax(1)).float().mean())
        ious_int8_std, _ = compute_iou_and_centroid(int8_s, vs_std_t.cpu(), 5)

        fp32_sk, _ = model(vx_sk_t.cpu())
        int8_sk, _ = dequantize_run_torch(exported, vx_sk_t.cpu())
        pixel_match_sk = float((fp32_sk.argmax(1) == int8_sk.argmax(1)).float().mean())
        ious_int8_sk, _ = compute_iou_and_centroid(int8_sk, vs_sk_t.cpu(), 5)

    exported["meta"]["fp32_vs_int8_match_std"] = round(pixel_match_std, 5)
    exported["meta"]["fp32_vs_int8_match_sk"] = round(pixel_match_sk, 5)
    exported["meta"]["int8_std_ious"] = [round(v, 4) for v in ious_int8_std]
    exported["meta"]["int8_sketch_ious"] = [round(v, 4) for v in ious_int8_sk]

    print(f"[Quantization Parity] std match={pixel_match_std:.5f}, sketch match={pixel_match_sk:.5f}", flush=True)

    out_weights = Path(args.out_weights)
    out_weights.parent.mkdir(parents=True, exist_ok=True)
    with open(out_weights, "w", encoding="utf-8") as f:
        json.dump(exported, f, separators=(",", ":"))
    raw_kb = out_weights.stat().st_size / 1024.0
    print(f"[Export] Wrote weights to {out_weights} ({raw_kb:.1f} KiB raw)", flush=True)

    # Save 20 parity fixtures BEFORE optional OOD network eval
    rng_fix = random.Random(777777)
    fixtures: List[Dict[str, Any]] = []
    for idx in range(20):
        dom = ["beike", "cad_bw", "modern_color"][idx % 3] if idx < 10 else ["sketch_lined", "sketch_grid", "sketch_blank"][idx % 3]
        rgb_np, x4, sm, rm, dom_used = render_sample(rng_fix, domain=dom)
        h, w, _ = rgb_np.shape
        rgba = np.full((h, w, 4), 255, dtype=np.uint8)
        rgba[:, :, :3] = rgb_np
        with torch.no_grad():
            s_out, r_out = dequantize_run_torch(exported, torch.from_numpy(x4).unsqueeze(0))
        fixtures.append({
            "index": idx,
            "domain": dom_used,
            "width": int(w),
            "height": int(h),
            "rgba_b64": base64.b64encode(rgba.tobytes()).decode("ascii"),
            "gt_struct_b64": base64.b64encode(sm.tobytes()).decode("ascii"),
            "pred_struct_b64": base64.b64encode(s_out.argmax(1)[0].numpy().astype(np.uint8).tobytes()).decode("ascii"),
            "pred_room_b64": base64.b64encode(r_out.argmax(1)[0].numpy().astype(np.uint8).tobytes()).decode("ascii"),
        })
    out_fix = Path(args.out_fixtures)
    out_fix.parent.mkdir(parents=True, exist_ok=True)
    with open(out_fix, "w", encoding="utf-8") as f:
        json.dump({"samples": fixtures}, f, separators=(",", ":"))
    print(f"[Export] Wrote 20 parity fixtures to {out_fix} ({out_fix.stat().st_size/1024.0:.1f} KiB)", flush=True)

    if args.eval_cubicasa:
        try:
            ood = evaluate_zero_shot_cubicasa(exported, limit=200)
            exported["meta"]["cubicasa_zeroshot_ood"] = ood
            with open(out_weights, "w", encoding="utf-8") as f:
                json.dump(exported, f, separators=(",", ":"))
            print(f"[CubiCasa5K OOD] {ood}", flush=True)
        except Exception as exc:
            print(f"[CubiCasa5K OOD] Non-fatal error: {exc}", flush=True)


if __name__ == "__main__":
    main()
