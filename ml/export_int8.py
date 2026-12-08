"""Per-row symmetric INT8 quantization, temperature calibration & JSON export for MingyuMultiTaskNet v5.0."""

from __future__ import annotations

import base64
import gzip
import json
import math
from pathlib import Path
from typing import Any

import numpy as np
import torch

from schema import (
    EMOTIONAL_TONES,
    FRAMEWORKS,
    INTERACTION_MODES,
    METHODS,
    RELATIONSHIPS,
    REPO_ROOT,
    TIME_INTENTS,
    TOPICS,
)
from train import (
    MingyuMultiTaskNetV5,
    OOV_ATTN_PENALTY,
    evaluate_model,
    load_jsonl,
    make_batch,
    prepare_encoded_samples,
)

ML_DIR = Path(__file__).resolve().parent
ARTIFACTS_DIR = ML_DIR / "artifacts"
GENERATED_DIR = ML_DIR / "data" / "generated"
WEIGHTS_OUT = REPO_ROOT / "src" / "router-model" / "weights.json"


def quantize_per_row_int8(tensor: torch.Tensor) -> tuple[str, list[float]]:
    """Quantize a 2D [rows, cols] matrix symmetrically per row to int8."""
    arr = tensor.detach().cpu().numpy().astype(np.float32)
    max_abs = np.max(np.abs(arr), axis=1, keepdims=True)
    scales = np.where(max_abs > 1e-8, max_abs / 127.0, 1.0)
    q = np.clip(np.round(arr / scales), -127, 127).astype(np.int8)
    b64 = base64.b64encode(q.tobytes()).decode("ascii")
    return b64, [round(float(s), 6) for s in scales.squeeze(1)]


def pack_linear_layer(weight: torch.Tensor, bias: torch.Tensor) -> dict[str, Any]:
    w_b64, w_scales = quantize_per_row_int8(weight)
    return {
        "rows": int(weight.size(0)),
        "cols": int(weight.size(1)),
        "wInt8": w_b64,
        "scales": w_scales,
        "bias": [round(float(x), 5) for x in bias.detach().cpu().tolist()],
    }


def pack_layernorm(ln: torch.nn.LayerNorm) -> dict[str, list[float]]:
    return {
        "weight": [round(float(x), 5) for x in ln.weight.detach().cpu().tolist()],
        "bias": [round(float(x), 5) for x in ln.bias.detach().cpu().tolist()],
    }


def pack_attn_q(q: torch.Tensor) -> list[list[float]]:
    return [[round(float(x), 6) for x in row] for row in q.detach().cpu().tolist()]


def pack_trunk(trunk: Any) -> dict[str, Any]:
    return {
        "proj": pack_linear_layer(trunk.proj.weight, trunk.proj.bias),
        "lnIn": pack_layernorm(trunk.ln_in),
        "fc1": pack_linear_layer(trunk.fc1.weight, trunk.fc1.bias),
        "fc2": pack_linear_layer(trunk.fc2.weight, trunk.fc2.bias),
        "lnOut": pack_layernorm(trunk.ln_out),
    }


def pack_pool(pool: Any) -> dict[str, Any]:
    return {
        "attnQ": pack_attn_q(pool.attn_q),
        "lnMean": pack_layernorm(pool.ln_mean),
        "lnA0": pack_layernorm(pool.ln_a0),
        "lnA1": pack_layernorm(pool.ln_a1),
    }


def dequant_per_row_int8(w_b64: str, scales: list[float], rows: int, cols: int) -> np.ndarray:
    raw = base64.b64decode(w_b64)
    q = np.frombuffer(raw, dtype=np.int8).reshape(rows, cols).astype(np.float64)
    s = np.array(scales, dtype=np.float64)[:, None]
    return q * s


def layernorm_np(x: np.ndarray, w: np.ndarray, b: np.ndarray) -> np.ndarray:
    mean = x.mean()
    var = ((x - mean) ** 2).mean()
    return ((x - mean) / np.sqrt(var + 1e-5)) * w + b


def gelu_np(x: np.ndarray) -> np.ndarray:
    return 0.5 * x * (1.0 + np.tanh(np.sqrt(2.0 / np.pi) * (x + 0.044715 * (x ** 3))))


def softmax_np(x: np.ndarray) -> np.ndarray:
    e = np.exp(x - np.max(x))
    return e / (e.sum() or 1.0)


def fit_temperature_mc(logits: np.ndarray, targets: np.ndarray) -> tuple[float, float, float]:
    """Grid-search T in [0.50, 2.50] minimizing multiclass NLL."""
    def nll(t: float) -> float:
        scaled = logits / t
        scaled -= scaled.max(axis=1, keepdims=True)
        log_probs = scaled - np.log(np.exp(scaled).sum(axis=1, keepdims=True))
        return float(-log_probs[np.arange(len(targets)), targets].mean())

    base_nll = nll(1.0)
    best_t, best_nll = 1.0, base_nll
    for step in range(50, 251, 2):
        t = step / 100.0
        cur = nll(t)
        if cur < best_nll:
            best_t, best_nll = t, cur
    return round(best_t, 2), base_nll, best_nll


def fit_temperature_bin(logits: np.ndarray, targets: np.ndarray) -> tuple[float, float, float]:
    """Grid-search T in [0.50, 2.50] minimizing binary NLL."""
    def nll(t: float) -> float:
        s = logits / t
        loss = np.maximum(s, 0.0) - s * targets + np.log1p(np.exp(-np.abs(s)))
        return float(loss.mean())

    base_nll = nll(1.0)
    best_t, best_nll = 1.0, base_nll
    for step in range(50, 251, 2):
        t = step / 100.0
        cur = nll(t)
        if cur < best_nll:
            best_t, best_nll = t, cur
    return round(best_t, 2), base_nll, best_nll


def eval_and_calibrate_numpy_quantized(
    artifact: dict[str, Any], val_items: list[dict[str, Any]], fit_calibration: bool = False
) -> dict[str, float]:
    """Run exact V5.0 quantized inference in NumPy, optionally fitting headTemps on val_items."""
    emb = dequant_per_row_int8(
        artifact["emb"]["wInt8"], artifact["emb"]["scales"], artifact["emb"]["rows"], artifact["emb"]["cols"]
    )
    vocab_size = int(artifact["dims"]["vocab"])
    embed_dim = int(artifact["dims"]["embed"])
    inv_sqrt_d = 1.0 / math.sqrt(float(embed_dim))
    oov_penalty = float(artifact.get("oovAttnPenalty", OOV_ATTN_PENALTY))

    def unpack_ln(spec: dict[str, Any]) -> tuple[np.ndarray, np.ndarray]:
        return np.array(spec["weight"], dtype=np.float64), np.array(spec["bias"], dtype=np.float64)

    def unpack_lin(spec: dict[str, Any]) -> tuple[np.ndarray, np.ndarray]:
        return (
            dequant_per_row_int8(spec["wInt8"], spec["scales"], spec["rows"], spec["cols"]),
            np.array(spec["bias"], dtype=np.float64),
        )

    def unpack_pool(spec: dict[str, Any]) -> dict[str, Any]:
        return {
            "q": np.array(spec["attnQ"], dtype=np.float64),
            "ln_m": unpack_ln(spec["lnMean"]),
            "ln_0": unpack_ln(spec["lnA0"]),
            "ln_1": unpack_ln(spec["lnA1"]),
        }

    def unpack_trunk(spec: dict[str, Any]) -> dict[str, Any]:
        return {
            "proj": unpack_lin(spec["proj"]),
            "ln_in": unpack_ln(spec["lnIn"]),
            "fc1": unpack_lin(spec["fc1"]),
            "fc2": unpack_lin(spec["fc2"]),
            "ln_out": unpack_ln(spec["lnOut"]),
        }

    pools = {name: unpack_pool(artifact[f"pool{name}"]) for name in ("A", "B1", "B2")}
    trunks = {name: unpack_trunk(artifact[f"trunk{name}"]) for name in ("A", "B1", "B2")}
    fc_b2_b1 = unpack_lin(artifact["fcB2ToB1"])
    ln_fuse_b1 = unpack_ln(artifact["lnFuseB1"])
    fc_b1_b2 = unpack_lin(artifact["fcB1ToB2"])
    ln_fuse_b2 = unpack_ln(artifact["lnFuseB2"])
    fc_b1_a = unpack_lin(artifact["fcB1ToA"])
    fc_b2_a = unpack_lin(artifact["fcB2ToA"])
    ln_fuse_a = unpack_ln(artifact["lnFuseA"])
    heads = {name: unpack_lin(spec) for name, spec in artifact["heads"].items()}

    def run_pool(sel: np.ndarray, ws: np.ndarray, is_oov: np.ndarray, p: dict[str, Any]) -> np.ndarray:
        if len(ws) == 0:
            z = np.zeros(embed_dim, dtype=np.float64)
            return np.concatenate([layernorm_np(z, *p["ln_m"]), layernorm_np(z, *p["ln_0"]), layernorm_np(z, *p["ln_1"])])
        mean_v = (sel * ws[:, None]).sum(axis=0)
        prior = np.log(np.maximum(ws, 1e-6)) - oov_penalty * is_oov
        logits_k = (p["q"] @ sel.T) * inv_sqrt_d + prior[None, :]
        a0 = softmax_np(logits_k[0]) @ sel
        a1 = softmax_np(logits_k[1]) @ sel
        return np.concatenate([layernorm_np(mean_v, *p["ln_m"]), layernorm_np(a0, *p["ln_0"]), layernorm_np(a1, *p["ln_1"])])

    def run_trunk(h0: np.ndarray, t: dict[str, Any]) -> np.ndarray:
        pw, pb = t["proj"]
        h_in = layernorm_np(pw @ h0 + pb, *t["ln_in"])
        w1, b1 = t["fc1"]
        w2, b2 = t["fc2"]
        h = w2 @ gelu_np(w1 @ h_in + b1) + b2
        return layernorm_np(h_in + h, *t["ln_out"])

    raw_logits: dict[str, list[np.ndarray]] = {h: [] for h in heads}
    trues: dict[str, list[Any]] = {h: [] for h in heads}
    rel_mask_idx: list[int] = []

    for i, item in enumerate(val_items):
        idxs = item["indices"]
        fw = item["full_w"]
        tw = item["text_w"]

        # Full view
        if idxs:
            idx_arr = np.array(idxs, dtype=np.int64)
            sel_f = emb[idx_arr]
            fw_arr = np.array(fw, dtype=np.float64)
            oov_f = (idx_arr >= vocab_size).astype(np.float64)

            text_positions = [pos for pos, w in enumerate(tw) if w > 0.0]
            if text_positions:
                pos_arr = np.array(text_positions, dtype=np.int64)
                idx_t = idx_arr[pos_arr]
                sel_t = emb[idx_t]
                tw_arr = np.array([tw[pos] for pos in text_positions], dtype=np.float64)
                oov_t = (idx_t >= vocab_size).astype(np.float64)
            else:
                sel_t = np.zeros((0, embed_dim), dtype=np.float64)
                tw_arr = np.zeros(0, dtype=np.float64)
                oov_t = np.zeros(0, dtype=np.float64)
        else:
            sel_f = sel_t = np.zeros((0, embed_dim), dtype=np.float64)
            fw_arr = tw_arr = np.zeros(0, dtype=np.float64)
            oov_f = oov_t = np.zeros(0, dtype=np.float64)

        feat_b1 = run_trunk(run_pool(sel_t, tw_arr, oov_t, pools["B1"]), trunks["B1"])
        feat_b2 = run_trunk(run_pool(sel_t, tw_arr, oov_t, pools["B2"]), trunks["B2"])
        out_b1 = layernorm_np(feat_b1 + (fc_b2_b1[0] @ gelu_np(feat_b2) + fc_b2_b1[1]), *ln_fuse_b1)
        out_b2 = layernorm_np(feat_b2 + (fc_b1_b2[0] @ gelu_np(feat_b1) + fc_b1_b2[1]), *ln_fuse_b2)

        feat_a = run_trunk(run_pool(sel_f, fw_arr, oov_f, pools["A"]), trunks["A"])
        out_a = layernorm_np(
            feat_a + (fc_b1_a[0] @ gelu_np(out_b1) + fc_b1_a[1]) + (fc_b2_a[0] @ gelu_np(out_b2) + fc_b2_a[1]),
            *ln_fuse_a,
        )

        feat_map = {
            "method": out_a,
            "topic": out_b1,
            "framework": out_b1,
            "relationship": out_b1,
            "emotional_tone": out_b1,
            "time_intent": out_b2,
            "quality_flags": out_b2,
            "interaction_mode": out_b2,
        }
        for head_name, (hw, hb_vec) in heads.items():
            raw_logits[head_name].append(hw @ feat_map[head_name] + hb_vec)
            trues[head_name].append(item[head_name])
        if item["rel_mask"] > 0.5:
            rel_mask_idx.append(i)

    logits_arr = {h: np.stack(v, axis=0) for h, v in raw_logits.items()}

    if fit_calibration:
        temps: dict[str, Any] = {}
        print("Calibration (val NLL before -> after):")
        for h in ("method", "topic", "framework", "relationship", "time_intent", "interaction_mode", "emotional_tone"):
            l_sub = logits_arr[h][rel_mask_idx] if h == "relationship" and rel_mask_idx else logits_arr[h]
            t_sub = np.array([trues[h][idx] for idx in rel_mask_idx] if h == "relationship" and rel_mask_idx else trues[h])
            best_t, nll0, nll1 = fit_temperature_mc(l_sub, t_sub)
            temps[h] = best_t
            print(f"  {h:18s}: T={best_t:.2f} | NLL {nll0:.4f} -> {nll1:.4f}")
        qf_arr = logits_arr["quality_flags"]
        qf_t = np.array(trues["quality_flags"], dtype=np.float64)
        t_st, s0, s1 = fit_temperature_bin(qf_arr[:, 0], qf_t[:, 0])
        t_tm, tm0, tm1 = fit_temperature_bin(qf_arr[:, 1], qf_t[:, 1])
        temps["quality_flags"] = [t_st, t_tm]
        print(f"  {'has_stage':18s}: T={t_st:.2f} | NLL {s0:.4f} -> {s1:.4f}")
        print(f"  {'has_time':18s}: T={t_tm:.2f} | NLL {tm0:.4f} -> {tm1:.4f}")
        artifact["headTemps"] = temps

    from sklearn.metrics import accuracy_score, f1_score

    out: dict[str, float] = {}
    temps_cfg = artifact["headTemps"]
    for head in ("method", "topic", "framework", "time_intent", "interaction_mode", "emotional_tone"):
        pred_cls = np.argmax(logits_arr[head] / float(temps_cfg[head]), axis=1).tolist()
        out[f"{head}_acc"] = float(accuracy_score(trues[head], pred_cls))
        out[f"{head}_f1"] = float(f1_score(trues[head], pred_cls, average="macro", zero_division=0))

    r_logits = logits_arr["relationship"][rel_mask_idx] if rel_mask_idx else logits_arr["relationship"]
    r_true = [trues["relationship"][i] for i in rel_mask_idx] if rel_mask_idx else trues["relationship"]
    r_pred = np.argmax(r_logits / float(temps_cfg["relationship"]), axis=1).tolist()
    out["relationship_acc"] = float(accuracy_score(r_true, r_pred))
    out["relationship_f1"] = float(f1_score(r_true, r_pred, average="macro", zero_division=0))

    qf_t_arr = np.array(trues["quality_flags"])
    qf_temps = temps_cfg["quality_flags"]
    p_st = (1.0 / (1.0 + np.exp(-logits_arr["quality_flags"][:, 0] / float(qf_temps[0]))) >= 0.5).astype(int)
    p_tm = (1.0 / (1.0 + np.exp(-logits_arr["quality_flags"][:, 1] / float(qf_temps[1]))) >= 0.5).astype(int)
    out["has_stage_acc"] = float(accuracy_score(qf_t_arr[:, 0], p_st))
    out["has_time_acc"] = float(accuracy_score(qf_t_arr[:, 1], p_tm))
    out["quality_acc"] = float((out["has_stage_acc"] + out["has_time_acc"]) / 2.0)
    return out


def main() -> None:
    ckpt_path = ARTIFACTS_DIR / "mingyu_mt_v5_best.pt"
    ckpt = torch.load(ckpt_path, map_location="cpu", weights_only=True)
    vocab = ckpt["vocab"]
    idf = ckpt["idf"]
    vocab_map = {t: i for i, t in enumerate(vocab)}

    model = MingyuMultiTaskNetV5(
        len(vocab) + ckpt["hash_buckets"],
        len(vocab),
        ckpt["embed_dim"],
        ckpt["branch_dim"],
        ckpt["hidden_dim"],
    )
    model.load_state_dict(ckpt["state_dict"])
    model.eval()

    emb_b64, emb_scales = quantize_per_row_int8(model.emb.weight)

    artifact: dict[str, Any] = {
        "version": "5.0.0-mt-3branch-attn-cal-int8",
        "trainSamples": ckpt["train_samples"],
        "valSamples": ckpt["val_samples"],
        "methods": METHODS,
        "topics": TOPICS,
        "frameworks": FRAMEWORKS,
        "relationships": RELATIONSHIPS,
        "timeIntents": TIME_INTENTS,
        "interactionModes": INTERACTION_MODES,
        "emotionalTones": EMOTIONAL_TONES,
        "dims": {
            "vocab": len(vocab),
            "hashBuckets": ckpt["hash_buckets"],
            "embed": ckpt["embed_dim"],
            "branch": ckpt["branch_dim"],
            "hidden": ckpt["hidden_dim"],
        },
        "oovIdf": ckpt["oov_idf"],
        "oovAttnPenalty": ckpt.get("oov_attn_penalty", OOV_ATTN_PENALTY),
        "vocab": vocab,
        "idf": idf,
        "emb": {
            "rows": len(vocab) + ckpt["hash_buckets"],
            "cols": ckpt["embed_dim"],
            "wInt8": emb_b64,
            "scales": emb_scales,
        },
        "poolA": pack_pool(model.pool_a),
        "poolB1": pack_pool(model.pool_b1),
        "poolB2": pack_pool(model.pool_b2),
        "trunkA": pack_trunk(model.trunk_a),
        "trunkB1": pack_trunk(model.trunk_b1),
        "trunkB2": pack_trunk(model.trunk_b2),
        "fcB2ToB1": pack_linear_layer(model.fc_b2_to_b1.weight, model.fc_b2_to_b1.bias),
        "lnFuseB1": pack_layernorm(model.ln_fuse_b1),
        "fcB1ToB2": pack_linear_layer(model.fc_b1_to_b2.weight, model.fc_b1_to_b2.bias),
        "lnFuseB2": pack_layernorm(model.ln_fuse_b2),
        "fcB1ToA": pack_linear_layer(model.fc_b1_to_a.weight, model.fc_b1_to_a.bias),
        "fcB2ToA": pack_linear_layer(model.fc_b2_to_a.weight, model.fc_b2_to_a.bias),
        "lnFuseA": pack_layernorm(model.ln_fuse_a),
        "heads": {
            "method": pack_linear_layer(model.head_method.weight, model.head_method.bias),
            "topic": pack_linear_layer(model.head_topic.weight, model.head_topic.bias),
            "framework": pack_linear_layer(model.head_framework.weight, model.head_framework.bias),
            "relationship": pack_linear_layer(model.head_relationship.weight, model.head_relationship.bias),
            "time_intent": pack_linear_layer(model.head_time_intent.weight, model.head_time_intent.bias),
            "quality_flags": pack_linear_layer(model.head_quality.weight, model.head_quality.bias),
            "interaction_mode": pack_linear_layer(model.head_interaction.weight, model.head_interaction.bias),
            "emotional_tone": pack_linear_layer(model.head_tone.weight, model.head_tone.bias),
        },
        "fp32Metrics": {k: round(v, 4) for k, v in ckpt["metrics"].items()},
    }

    val_rows = load_jsonl(GENERATED_DIR / "val.jsonl")
    val_items = prepare_encoded_samples(val_rows, vocab_map, idf)
    fp32_metrics = evaluate_model(model, val_items, torch.device("cpu"))
    int8_metrics = eval_and_calibrate_numpy_quantized(artifact, val_items, fit_calibration=True)
    artifact["int8Metrics"] = {k: round(v, 4) for k, v in int8_metrics.items()}

    raw_json_embed = ARTIFACTS_DIR / "embed_head_v5.pt"
    if raw_json_embed.exists():
        emb_ckpt = torch.load(raw_json_embed, map_location="cpu", weights_only=True)
        esd = emb_ckpt["state_dict"]
        artifact["embedHead"] = {
            "fc1": pack_linear_layer(esd["fc1.weight"], esd["fc1.bias"]),
            "fc2": pack_linear_layer(esd["fc2.weight"], esd["fc2.bias"]),
        }
        # Verify FP32 vs INT8 embedding cosine parity on validation pure-text features
        pure_vecs = []
        with torch.no_grad():
            for start in range(0, len(val_items), 256):
                p_idx, p_fw, p_tw, _ = make_batch(val_items[start : start + 256], device=torch.device("cpu"))
                _, ob1, ob2 = model.encode_features(p_idx, p_fw, p_tw)
                pure_vecs.append(np.concatenate([ob1.numpy(), ob2.numpy()], axis=-1))
        x_pure = np.concatenate(pure_vecs, axis=0)
        w1 = esd["fc1.weight"].numpy()
        b1 = esd["fc1.bias"].numpy()
        w2 = esd["fc2.weight"].numpy()
        b2 = esd["fc2.bias"].numpy()
        z_fp = gelu_np(x_pure @ w1.T + b1) @ w2.T + b2
        z_fp /= np.maximum(np.linalg.norm(z_fp, axis=1, keepdims=True), 1e-12)
        q1_spec, q2_spec = artifact["embedHead"]["fc1"], artifact["embedHead"]["fc2"]
        qw1 = dequant_per_row_int8(q1_spec["wInt8"], q1_spec["scales"], q1_spec["rows"], q1_spec["cols"])
        qw2 = dequant_per_row_int8(q2_spec["wInt8"], q2_spec["scales"], q2_spec["rows"], q2_spec["cols"])
        h_q = gelu_np(x_pure @ qw1.T + np.asarray(q1_spec["bias"], dtype=np.float64))
        z_q = h_q @ qw2.T + np.asarray(q2_spec["bias"], dtype=np.float64)
        z_q /= np.maximum(np.linalg.norm(z_q, axis=1, keepdims=True), 1e-12)
        mean_emb_cos = float(np.mean(np.sum(z_fp * z_q, axis=1)))
        print(f"EmbedHead FP32 vs INT8 mean cosine similarity: {mean_emb_cos:.6f}")

    raw_json = json.dumps(artifact, ensure_ascii=False, separators=(",", ":"))
    raw_bytes = raw_json.encode("utf-8")
    gz_bytes = gzip.compress(raw_bytes, compresslevel=9)

    print(f"Exported weights.json size: {len(raw_bytes) / 1024:.1f} KiB raw | {len(gz_bytes) / 1024:.1f} KiB gzip")
    print("FP32 vs INT8 validation parity:")
    for k in (
        "method_acc",
        "topic_f1",
        "framework_f1",
        "relationship_f1",
        "time_intent_f1",
        "quality_acc",
        "interaction_mode_f1",
        "emotional_tone_f1",
    ):
        diff = int8_metrics[k] - fp32_metrics[k]
        print(f"  {k:22s}: FP32={fp32_metrics[k]:.4f} | INT8={int8_metrics[k]:.4f} | delta={diff:+.4f}")

    assert len(raw_bytes) <= 4096 * 1024, f"Raw size {len(raw_bytes)} exceeds 4 MiB!"
    assert len(gz_bytes) <= 2560 * 1024, f"Gzip size {len(gz_bytes)} exceeds 2.5 MiB!"
    WEIGHTS_OUT.write_bytes(raw_bytes)
    print(f"Saved quantized calibrated weights to {WEIGHTS_OUT}")


if __name__ == "__main__":
    main()
