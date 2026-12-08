"""Export Slot NER checkpoint to compact INT8 JSON and verify FP32 vs INT8 parity."""

from __future__ import annotations

import base64
import gzip
import json
from pathlib import Path
from typing import Any

import numpy as np
import torch

from build_slot_ner_dataset import BIO_TAGS, char_features, fold_char_preserve_len
from train_slot_ner import DATA_DIR, OUT_CKPT, SlotNerNet, compute_span_f1, load_rows, prepare_items

ML_DIR = Path(__file__).resolve().parent
WEIGHTS_OUT = ML_DIR.parent / "src" / "router-model" / "slot-weights.json"


def quantize_per_row_int8(tensor: torch.Tensor) -> tuple[str, list[float]]:
    arr = tensor.detach().cpu().numpy().astype(np.float64)
    if arr.ndim != 2:
        arr = arr.reshape(arr.shape[0], -1)
    max_abs = np.max(np.abs(arr), axis=1)
    scales = np.where(max_abs > 1e-8, max_abs / 127.0, 1.0)
    q = np.clip(np.round(arr / scales[:, None]), -127, 127).astype(np.int8)
    b64 = base64.b64encode(q.tobytes()).decode("ascii")
    return b64, [round(float(s), 8) for s in scales]


def pack_mat(w: torch.Tensor, b: torch.Tensor | None = None) -> dict[str, Any]:
    w_flat = w.detach().cpu()
    if w_flat.ndim == 3:
        w_flat = w_flat.reshape(w_flat.shape[0], -1)
    b64, scales = quantize_per_row_int8(w_flat)
    out: dict[str, Any] = {
        "rows": int(w_flat.shape[0]),
        "cols": int(w_flat.shape[1]),
        "wInt8": b64,
        "scales": scales,
    }
    if b is not None:
        out["bias"] = [round(float(v), 7) for v in b.detach().cpu().numpy().tolist()]
    return out


def pack_ln(ln: torch.nn.LayerNorm) -> dict[str, list[float]]:
    return {
        "weight": [round(float(v), 7) for v in ln.weight.detach().cpu().numpy().tolist()],
        "bias": [round(float(v), 7) for v in ln.bias.detach().cpu().numpy().tolist()],
    }


def decode_mat(spec: dict[str, Any]) -> tuple[np.ndarray, np.ndarray | None]:
    q = np.frombuffer(base64.b64decode(spec["wInt8"]), dtype=np.int8).reshape(spec["rows"], spec["cols"]).astype(np.float64)
    w = q * np.asarray(spec["scales"], dtype=np.float64)[:, None]
    b = np.asarray(spec["bias"], dtype=np.float64) if "bias" in spec else None
    return w, b


def _gelu_tanh(x: np.ndarray) -> np.ndarray:
    return 0.5 * x * (1.0 + np.tanh(np.sqrt(2.0 / np.pi) * (x + 0.044715 * x * x * x)))


def _layernorm(x: np.ndarray, spec: dict[str, list[float]]) -> np.ndarray:
    w = np.asarray(spec["weight"], dtype=np.float64)
    b = np.asarray(spec["bias"], dtype=np.float64)
    mean = np.mean(x, axis=-1, keepdims=True)
    var = np.mean((x - mean) ** 2, axis=-1, keepdims=True)
    return (x - mean) / np.sqrt(var + 1e-5) * w + b


def _conv1d_same(x: np.ndarray, mat: np.ndarray, bias: np.ndarray, k: int) -> np.ndarray:
    # x: [T, C_in], mat: [C_out, C_in * k]
    T, C_in = x.shape
    pad = k // 2
    padded = np.zeros((T + 2 * pad, C_in), dtype=np.float64)
    padded[pad : pad + T] = x
    out = np.zeros((T, mat.shape[0]), dtype=np.float64)
    for t in range(T):
        # PyTorch Conv1d flattens (C_in, k): for c in C_in: window[c, :]
        win = padded[t : t + k].T.reshape(-1)
        out[t] = mat @ win + bias
    return out


def _sigmoid(x: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-np.clip(x, -60.0, 60.0)))


def _run_gru_dir(
    x: np.ndarray,
    w_ih: np.ndarray,
    b_ih: np.ndarray,
    w_hh: np.ndarray,
    b_hh: np.ndarray,
    reverse: bool,
) -> np.ndarray:
    T = x.shape[0]
    H = w_ih.shape[0] // 3
    out = np.zeros((T, H), dtype=np.float64)
    h = np.zeros(H, dtype=np.float64)
    steps = range(T - 1, -1, -1) if reverse else range(T)
    for t in steps:
        gi = w_ih @ x[t] + b_ih
        gh = w_hh @ h + b_hh
        r = _sigmoid(gi[:H] + gh[:H])
        z = _sigmoid(gi[H : 2 * H] + gh[H : 2 * H])
        n = np.tanh(gi[2 * H :] + r * gh[2 * H :])
        h = (1.0 - z) * n + z * h
        out[t] = h
    return out


def viterbi_np(emissions: np.ndarray, start_t: np.ndarray, trans: np.ndarray, end_t: np.ndarray) -> list[int]:
    T, C = emissions.shape
    score = start_t + emissions[0]
    back = np.zeros((max(0, T - 1), C), dtype=np.int64)
    for t in range(1, T):
        cand = score[:, None] + trans
        best_prev = np.argmax(cand, axis=0)
        back[t - 1] = best_prev
        score = cand[best_prev, np.arange(C)] + emissions[t]
    score = score + end_t
    best_last = int(np.argmax(score))
    path = [best_last]
    for t in range(T - 2, -1, -1):
        best_last = int(back[t, best_last])
        path.append(best_last)
    path.reverse()
    return path


def decode_quantized_seq(artifact: dict[str, Any], text: str) -> list[int]:
    vocab_map = {ch: i for i, ch in enumerate(artifact["vocab"])}
    folded = fold_char_preserve_len(text)
    ids = [vocab_map.get(ch, 1) for ch in folded]
    feats = np.asarray([char_features(ch) for ch in folded], dtype=np.float64)
    emb_w, _ = decode_mat(artifact["charEmb"])
    x = np.concatenate([emb_w[ids], feats], axis=1)

    c1_w, c1_b = decode_mat(artifact["conv1"])
    h1 = _gelu_tanh(_layernorm(_conv1d_same(x, c1_w, c1_b, 3), artifact["ln1"]))
    c2_w, c2_b = decode_mat(artifact["conv2"])
    h = _gelu_tanh(_layernorm(h1 + _conv1d_same(h1, c2_w, c2_b, 5), artifact["ln2"]))

    fw_ih, b_fw_ih = decode_mat(artifact["gruFwdIh"])
    fw_hh, b_fw_hh = decode_mat(artifact["gruFwdHh"])
    bw_ih, b_bw_ih = decode_mat(artifact["gruBwdIh"])
    bw_hh, b_bw_hh = decode_mat(artifact["gruBwdHh"])
    h_fwd = _run_gru_dir(h, fw_ih, b_fw_ih, fw_hh, b_fw_hh, False)
    h_bwd = _run_gru_dir(h, bw_ih, b_bw_ih, bw_hh, b_bw_hh, True)
    gru_out = np.concatenate([h_fwd, h_bwd], axis=-1)

    em_w, em_b = decode_mat(artifact["fcEmit"])
    emissions = gru_out @ em_w.T + em_b
    crf = artifact["crf"]
    return viterbi_np(
        emissions,
        np.asarray(crf["start"], dtype=np.float64),
        np.asarray(crf["trans"], dtype=np.float64),
        np.asarray(crf["end"], dtype=np.float64),
    )


def main() -> None:
    ckpt = torch.load(OUT_CKPT, map_location="cpu", weights_only=True)
    vocab = ckpt["vocab"]
    model = SlotNerNet(len(vocab))
    model.load_state_dict(ckpt["state_dict"])
    model.eval()

    artifact: dict[str, Any] = {
        "version": "1.0.0-slot-ner-int8",
        "bioTags": BIO_TAGS,
        "dims": {
            "vocab": len(vocab),
            "charEmb": ckpt["char_emb_dim"],
            "charFeat": ckpt["char_feat_dim"],
            "conv": ckpt["conv_dim"],
            "gruHidden": ckpt["gru_hidden"],
        },
        "vocab": vocab,
        "charEmb": pack_mat(model.char_emb.weight),
        "conv1": pack_mat(model.conv1.weight, model.conv1.bias),
        "ln1": pack_ln(model.ln1),
        "conv2": pack_mat(model.conv2.weight, model.conv2.bias),
        "ln2": pack_ln(model.ln2),
        "gruFwdIh": pack_mat(model.bigru.weight_ih_l0, model.bigru.bias_ih_l0),
        "gruFwdHh": pack_mat(model.bigru.weight_hh_l0, model.bigru.bias_hh_l0),
        "gruBwdIh": pack_mat(model.bigru.weight_ih_l0_reverse, model.bigru.bias_ih_l0_reverse),
        "gruBwdHh": pack_mat(model.bigru.weight_hh_l0_reverse, model.bigru.bias_hh_l0_reverse),
        "fcEmit": pack_mat(model.fc_emit.weight, model.fc_emit.bias),
        "crf": {
            "start": [round(float(v), 6) for v in model.crf.start_trans.detach().numpy().tolist()],
            "end": [round(float(v), 6) for v in model.crf.end_trans.detach().numpy().tolist()],
            "trans": [[round(float(v), 6) for v in row] for row in model.crf.transitions.detach().numpy().tolist()],
        },
    }

    char_map = {ch: i for i, ch in enumerate(vocab)}
    for split_name in ("val.jsonl", "eval_adversarial.jsonl"):
        rows = load_rows(DATA_DIR / split_name)
        items = prepare_items(rows, char_map)
        golds = [r["tags"] for r in rows]
        fp32_preds = []
        with torch.no_grad():
            for it in items:
                ci = torch.tensor([it["ids"]], dtype=torch.long)
                cf = torch.tensor([it["feats"]], dtype=torch.float32)
                mk = torch.ones_like(ci, dtype=torch.bool)
                fp32_preds.append(model.decode(ci, cf, mk)[0])
        int8_preds = [decode_quantized_seq(artifact, r["text"]) for r in rows]
        fp_micro, fp_macro = compute_span_f1(fp32_preds, golds)
        q_micro, q_macro = compute_span_f1(int8_preds, golds)
        exact_tags = sum(sum(a == b for a, b in zip(p1, p2)) for p1, p2 in zip(fp32_preds, int8_preds))
        tot_tags = sum(len(p1) for p1 in fp32_preds)
        print(
            f"{split_name:24s} | FP32 macroF1={fp_macro:.4f} | INT8 macroF1={q_macro:.4f} (micro={q_micro:.4f}) "
            f"| tag_match={exact_tags}/{tot_tags} ({exact_tags/max(1,tot_tags):.4f})"
        )

    raw_bytes = json.dumps(artifact, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    gz_bytes = gzip.compress(raw_bytes, compresslevel=9)
    print(f"Exported slot-weights.json: {len(raw_bytes)/1024:.1f} KiB raw | {len(gz_bytes)/1024:.1f} KiB gzip")
    WEIGHTS_OUT.write_bytes(raw_bytes)


if __name__ == "__main__":
    main()
