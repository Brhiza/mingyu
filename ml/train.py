"""Train 8-head MingyuMultiTaskNet v5.0 on Apple M5 Pro MPS (or CPU fallback)."""

from __future__ import annotations

import json
import math
import random
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from sklearn.metrics import accuracy_score, f1_score

from schema import (
    EMOTIONAL_TONES,
    FRAMEWORKS,
    INTERACTION_MODES,
    METHODS,
    RELATIONSHIPS,
    TIME_INTENTS,
    TOPICS,
    FRAMEWORK_TO_IDX,
    INTERACTION_TO_IDX,
    METHOD_TO_IDX,
    REL_TO_IDX,
    TIME_TO_IDX,
    TONE_TO_IDX,
    TOPIC_TO_IDX,
    collect_feature_tokens,
    fnv1a_32,
)

ML_DIR = Path(__file__).resolve().parent
GENERATED_DIR = ML_DIR / "data" / "generated"
ARTIFACTS_DIR = ML_DIR / "artifacts"

VOCAB_SIZE = 8500
HASH_BUCKETS = 2048
EMBED_DIM = 128
BRANCH_DIM = 192
HIDDEN_DIM = 320
ATTN_HEADS = 2
OOV_ATTN_PENALTY = 1.5
OOV_IDF = 4.6
TEACHER_SEEDS = (42, 102, 202, 302, 402)
STUDENT_SEED = 505
DISTIL_TEMP = 2.0
DISTIL_ALPHA = 0.35
EMA_DECAY = 0.992
HEAD_NAMES = (
    "method",
    "topic",
    "framework",
    "relationship",
    "time_intent",
    "quality_flags",
    "interaction_mode",
    "emotional_tone",
)
B1_HEADS = ("topic", "framework", "relationship", "emotional_tone")
B2_HEADS = ("time_intent", "quality_flags", "interaction_mode")
HASHABLE_PREFIXES = ("1:", "2:", "3:", "4:", "NEG:1:", "NEG:2:", "NEG:3:", "NEG:4:")


def set_seed(seed: int = 42) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    rows = []
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def extract_tokens_for_row(row: dict[str, Any]) -> list[str]:
    return collect_feature_tokens(
        row["text"],
        bt=row.get("bt", "not_provided"),
        trad=row.get("trad", "any"),
        depth=row.get("depth", "standard"),
        has_manual_cast=bool(row.get("has_manual_cast", False)),
        has_house_facing=bool(row.get("has_house_facing", False)),
    )


def build_vocab_and_idf(train_rows: list[dict[str, Any]], vocab_size: int = VOCAB_SIZE) -> tuple[list[str], list[float]]:
    """Select all structural/semantic signals + disjoint per-head quota n-grams strictly from train_rows."""
    df: Counter[str] = Counter()
    head_dfs: dict[str, dict[str, set[str]]] = {
        head: defaultdict(set)
        for head in ("method", "topic", "emotional_tone", "framework", "time_intent", "relationship")
    }
    stage_df: dict[bool, Counter[str]] = {True: Counter(), False: Counter()}
    time_df: dict[bool, Counter[str]] = {True: Counter(), False: Counter()}
    totals = {"stage_t": 0, "stage_f": 0, "time_t": 0, "time_f": 0}
    n_docs = len(train_rows)

    for row in train_rows:
        toks = set(extract_tokens_for_row(row))
        is_two_person = row.get("interaction_mode") == "two_person"
        has_stage = bool(row.get("has_stage", False))
        has_time = bool(row.get("has_time", False))
        totals["stage_t" if has_stage else "stage_f"] += 1
        totals["time_t" if has_time else "time_f"] += 1
        for t in toks:
            df[t] += 1
            head_dfs["method"][t].add(row["method"])
            if not t.startswith(("OPT:", "INT:")):
                head_dfs["topic"][t].add(row["topic"])
                head_dfs["emotional_tone"][t].add(row["emotional_tone"])
                head_dfs["framework"][t].add(row["framework"])
                head_dfs["time_intent"][t].add(row["time_intent"])
                if is_two_person:
                    head_dfs["relationship"][t].add(row["relationship"])
                stage_df[has_stage][t] += 1
                time_df[has_time][t] += 1

    special_tokens = sorted(
        [t for t in df if t.startswith(("SEM:", "OPT:", "INT:"))],
        key=lambda t: (-df[t], t),
    )
    ngram_candidates = [t for t in df if not t.startswith(("SEM:", "OPT:", "INT:")) and df[t] >= 2]
    idf_cache = {t: math.log((n_docs + 1) / (df[t] + 1)) + 1.0 for t in ngram_candidates}

    def method_ranked() -> list[str]:
        return sorted(
            ngram_candidates,
            key=lambda tok: (
                math.log1p(df[tok]) * idf_cache[tok] / (0.5 + math.log1p(len(head_dfs["method"][tok]))),
                df[tok],
                tok,
            ),
            reverse=True,
        )

    def aux_ranked(head: str, num_classes: int) -> list[str]:
        log_k = math.log(max(2, num_classes))
        scored: list[tuple[float, int, str]] = []
        for tok in ngram_candidates:
            c_count = len(head_dfs[head].get(tok, ()))
            if c_count <= 0:
                continue
            conc = max(0.0, 1.0 - math.log(c_count) / log_k)
            if conc > 0.0:
                scored.append((math.log1p(df[tok]) * idf_cache[tok] * conc, df[tok], tok))
        scored.sort(reverse=True)
        return [tok for _, _, tok in scored]

    def binary_ranked(counts_map: dict[bool, Counter[str]], n_t: int, n_f: int) -> list[str]:
        dt, df_ = max(1, n_t), max(1, n_f)
        scored: list[tuple[float, int, str]] = []
        for tok in ngram_candidates:
            pt = counts_map[True][tok] / dt
            pf = counts_map[False][tok] / df_
            conc = abs(pt - pf) / (pt + pf + 1e-9)
            if conc > 0.0:
                scored.append((math.log1p(df[tok]) * idf_cache[tok] * conc, df[tok], tok))
        scored.sort(reverse=True)
        return [tok for _, _, tok in scored]

    vocab: list[str] = list(special_tokens[:vocab_size])
    chosen: set[str] = set(vocab)

    def add_quota(ranked: list[str], quota: int) -> None:
        added = 0
        for tok in ranked:
            if len(vocab) >= vocab_size or added >= quota:
                break
            if tok not in chosen:
                chosen.add(tok)
                vocab.append(tok)
                added += 1

    m_ranked = method_ranked()
    add_quota(m_ranked, 3600)
    add_quota(aux_ranked("topic", len(TOPICS)), 1150)
    add_quota(aux_ranked("emotional_tone", len(EMOTIONAL_TONES)), 850)
    add_quota(aux_ranked("framework", len(FRAMEWORKS)), 800)
    add_quota(aux_ranked("time_intent", len(TIME_INTENTS)), 650)
    add_quota(aux_ranked("relationship", len(RELATIONSHIPS)), 450)
    add_quota(binary_ranked(stage_df, totals["stage_t"], totals["stage_f"]), 450)
    add_quota(binary_ranked(time_df, totals["time_t"], totals["time_f"]), 250)
    add_quota(m_ranked, vocab_size)

    idf = [round(math.log((n_docs + 1) / (df[t] + 1)) + 1.0, 4) for t in vocab]
    return vocab, idf


def encode_tokens_dual_view(
    tokens: list[str],
    vocab_map: dict[str, int],
    idf: list[float],
    token_dropout: float = 0.0,
    rng: random.Random | None = None,
) -> tuple[list[int], list[float], list[float]]:
    """Return shared unique token indices plus parallel L2-normalized weights for full view and pure-text view."""
    V = len(vocab_map)
    full_counts: dict[int, int] = {}
    text_counts: dict[int, int] = {}
    for tok in tokens:
        if token_dropout > 0.0 and rng is not None and not tok.startswith("OPT:") and rng.random() < token_dropout:
            continue
        is_opt = tok.startswith(("OPT:", "INT:"))
        idx = vocab_map.get(tok)
        if idx is None:
            if tok.startswith(HASHABLE_PREFIXES):
                idx = V + (fnv1a_32(tok) % HASH_BUCKETS)
            else:
                continue
        full_counts[idx] = full_counts.get(idx, 0) + 1
        if not is_opt:
            text_counts[idx] = text_counts.get(idx, 0) + 1

    if not full_counts:
        return [], [], []

    indices = list(full_counts.keys())

    def norm_weights(counts: dict[int, int]) -> list[float]:
        raw = [
            (1.0 + math.log(counts[i])) * (idf[i] if i < V else OOV_IDF) if i in counts else 0.0
            for i in indices
        ]
        norm = math.sqrt(sum(w * w for w in raw)) or 1.0
        return [w / norm for w in raw]

    return indices, norm_weights(full_counts), norm_weights(text_counts)


def prepare_encoded_samples(
    rows: list[dict[str, Any]],
    vocab_map: dict[str, int],
    idf: list[float],
) -> list[dict[str, Any]]:
    encoded = []
    for r in rows:
        toks = extract_tokens_for_row(r)
        indices, full_w, text_w = encode_tokens_dual_view(toks, vocab_map, idf, token_dropout=0.0)
        encoded.append({
            "tokens": toks,
            "indices": indices,
            "full_w": full_w,
            "text_w": text_w,
            "method": METHOD_TO_IDX[r["method"]],
            "topic": TOPIC_TO_IDX[r["topic"]],
            "framework": FRAMEWORK_TO_IDX[r["framework"]],
            "relationship": REL_TO_IDX[r["relationship"]],
            "rel_mask": 1.0 if r["interaction_mode"] == "two_person" else 0.0,
            "time_intent": TIME_TO_IDX[r["time_intent"]],
            "quality_flags": [1.0 if r["has_stage"] else 0.0, 1.0 if r["has_time"] else 0.0],
            "interaction_mode": INTERACTION_TO_IDX[r["interaction_mode"]],
            "emotional_tone": TONE_TO_IDX[r["emotional_tone"]],
            "sample_weight": float(r.get("weight", 1.0)),
        })
    return encoded


class AttentionPoolBranch(nn.Module):
    def __init__(self, embed_dim: int = EMBED_DIM, num_heads: int = ATTN_HEADS) -> None:
        super().__init__()
        self.attn_q = nn.Parameter(torch.randn(num_heads, embed_dim) * 0.05)
        self.ln_mean = nn.LayerNorm(embed_dim)
        self.ln_a0 = nn.LayerNorm(embed_dim)
        self.ln_a1 = nn.LayerNorm(embed_dim)
        self.inv_sqrt_d = 1.0 / math.sqrt(float(embed_dim))

    def forward(
        self,
        emb_vecs: torch.Tensor,
        weights: torch.Tensor,
        is_oov: torch.Tensor,
    ) -> torch.Tensor:
        # emb_vecs: [B, L, D], weights: [B, L] (>0 iff member of view), is_oov: [B, L] bool
        view_mask = weights > 0.0
        has_tok = view_mask.any(dim=1, keepdim=True)
        mean_vec = (emb_vecs * weights.unsqueeze(-1)).sum(dim=1)

        prior = torch.log(weights.clamp(min=1e-6)) - OOV_ATTN_PENALTY * is_oov.to(emb_vecs.dtype)
        # scores: [B, 2, L]
        scores = torch.einsum("kd,bld->bkl", self.attn_q, emb_vecs) * self.inv_sqrt_d + prior.unsqueeze(1)
        scores = scores.masked_fill(~view_mask.unsqueeze(1), -1e9)
        attn = torch.softmax(scores, dim=-1)
        attn = torch.where(has_tok.unsqueeze(1), attn, torch.zeros_like(attn))
        attn_vecs = torch.einsum("bkl,bld->bkd", attn, emb_vecs)

        return torch.cat(
            [
                self.ln_mean(mean_vec),
                self.ln_a0(attn_vecs[:, 0, :]),
                self.ln_a1(attn_vecs[:, 1, :]),
            ],
            dim=-1,
        )


class ResidualTrunk(nn.Module):
    def __init__(self, in_dim: int, branch_dim: int, hidden_dim: int, drop_p: float = 0.25) -> None:
        super().__init__()
        self.proj = nn.Linear(in_dim, branch_dim)
        self.ln_in = nn.LayerNorm(branch_dim)
        self.fc1 = nn.Linear(branch_dim, hidden_dim)
        self.fc2 = nn.Linear(hidden_dim, branch_dim)
        self.ln_out = nn.LayerNorm(branch_dim)
        self.dropout = nn.Dropout(drop_p)

    def forward(self, h0: torch.Tensor) -> torch.Tensor:
        h_in = self.ln_in(self.proj(h0))
        h = self.fc2(self.dropout(F.gelu(self.fc1(h_in), approximate="tanh")))
        return self.ln_out(h_in + h)


class MingyuMultiTaskNetV5(nn.Module):
    def __init__(
        self,
        total_rows: int,
        vocab_size: int = VOCAB_SIZE,
        embed_dim: int = EMBED_DIM,
        branch_dim: int = BRANCH_DIM,
        hidden_dim: int = HIDDEN_DIM,
    ) -> None:
        super().__init__()
        self.vocab_size = vocab_size
        self.emb = nn.Embedding(total_rows, embed_dim)
        nn.init.normal_(self.emb.weight, mean=0.0, std=0.05)

        pool_dim = embed_dim * (1 + ATTN_HEADS)  # 384
        self.pool_a = AttentionPoolBranch(embed_dim, ATTN_HEADS)
        self.pool_b1 = AttentionPoolBranch(embed_dim, ATTN_HEADS)
        self.pool_b2 = AttentionPoolBranch(embed_dim, ATTN_HEADS)

        self.trunk_a = ResidualTrunk(pool_dim, branch_dim, hidden_dim, drop_p=0.25)
        self.trunk_b1 = ResidualTrunk(pool_dim, branch_dim, hidden_dim, drop_p=0.25)
        self.trunk_b2 = ResidualTrunk(pool_dim, branch_dim, hidden_dim, drop_p=0.25)

        # Pure-text bidirectional fusion between B1 and B2
        self.fc_b2_to_b1 = nn.Linear(branch_dim, branch_dim)
        self.ln_fuse_b1 = nn.LayerNorm(branch_dim)
        self.fc_b1_to_b2 = nn.Linear(branch_dim, branch_dim)
        self.ln_fuse_b2 = nn.LayerNorm(branch_dim)

        # One-way causal fusion: pure-text B1/B2 -> option-conditioned A
        self.fc_b1_to_a = nn.Linear(branch_dim, branch_dim)
        self.fc_b2_to_a = nn.Linear(branch_dim, branch_dim)
        self.ln_fuse_a = nn.LayerNorm(branch_dim)

        self.cross_dropout = nn.Dropout(0.20)
        self.head_dropouts = nn.ModuleList([nn.Dropout(p) for p in (0.1, 0.15, 0.2, 0.25, 0.3)])

        self.head_method = nn.Linear(branch_dim, len(METHODS))
        self.head_topic = nn.Linear(branch_dim, len(TOPICS))
        self.head_framework = nn.Linear(branch_dim, len(FRAMEWORKS))
        self.head_relationship = nn.Linear(branch_dim, len(RELATIONSHIPS))
        self.head_tone = nn.Linear(branch_dim, len(EMOTIONAL_TONES))
        self.head_time_intent = nn.Linear(branch_dim, len(TIME_INTENTS))
        self.head_quality = nn.Linear(branch_dim, 2)
        self.head_interaction = nn.Linear(branch_dim, len(INTERACTION_MODES))

    def encode_features(
        self, padded_idx: torch.Tensor, full_w: torch.Tensor, text_w: torch.Tensor
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        emb_vecs = self.emb(padded_idx)
        is_oov = padded_idx >= self.vocab_size

        feat_b1 = self.trunk_b1(self.pool_b1(emb_vecs, text_w, is_oov))
        feat_b2 = self.trunk_b2(self.pool_b2(emb_vecs, text_w, is_oov))
        out_b1 = self.ln_fuse_b1(feat_b1 + self.fc_b2_to_b1(self.cross_dropout(F.gelu(feat_b2, approximate="tanh"))))
        out_b2 = self.ln_fuse_b2(feat_b2 + self.fc_b1_to_b2(self.cross_dropout(F.gelu(feat_b1, approximate="tanh"))))

        feat_a = self.trunk_a(self.pool_a(emb_vecs, full_w, is_oov))
        out_a = self.ln_fuse_a(
            feat_a
            + self.fc_b1_to_a(self.cross_dropout(F.gelu(out_b1, approximate="tanh")))
            + self.fc_b2_to_a(self.cross_dropout(F.gelu(out_b2, approximate="tanh")))
        )
        return out_a, out_b1, out_b2

    def _msd_head(self, head: nn.Linear, feat: torch.Tensor) -> torch.Tensor:
        if not self.training:
            return head(feat)
        return sum(head(drop(feat)) for drop in self.head_dropouts) / len(self.head_dropouts)

    def forward(
        self, padded_idx: torch.Tensor, full_w: torch.Tensor, text_w: torch.Tensor
    ) -> dict[str, torch.Tensor]:
        out_a, out_b1, out_b2 = self.encode_features(padded_idx, full_w, text_w)
        return {
            "method": self._msd_head(self.head_method, out_a),
            "topic": self._msd_head(self.head_topic, out_b1),
            "framework": self._msd_head(self.head_framework, out_b1),
            "relationship": self._msd_head(self.head_relationship, out_b1),
            "emotional_tone": self._msd_head(self.head_tone, out_b1),
            "time_intent": self._msd_head(self.head_time_intent, out_b2),
            "quality_flags": self._msd_head(self.head_quality, out_b2),
            "interaction_mode": self._msd_head(self.head_interaction, out_b2),
        }


def make_batch(
    batch_items: list[dict[str, Any]],
    vocab_map: dict[str, int] | None = None,
    idf: list[float] | None = None,
    token_dropout: float = 0.0,
    rng: random.Random | None = None,
    device: torch.device = torch.device("cpu"),
) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, dict[str, torch.Tensor]]:
    bag_idx: list[list[int]] = []
    bag_fw: list[list[float]] = []
    bag_tw: list[list[float]] = []
    max_len = 1
    for item in batch_items:
        if token_dropout > 0.0 and vocab_map is not None and idf is not None:
            idxs, fw, tw = encode_tokens_dual_view(item["tokens"], vocab_map, idf, token_dropout=token_dropout, rng=rng)
        else:
            idxs, fw, tw = item["indices"], item["full_w"], item["text_w"]
        bag_idx.append(idxs)
        bag_fw.append(fw)
        bag_tw.append(tw)
        if len(idxs) > max_len:
            max_len = len(idxs)

    batch_size = len(batch_items)
    padded_idx = np.zeros((batch_size, max_len), dtype=np.int64)
    padded_fw = np.zeros((batch_size, max_len), dtype=np.float32)
    padded_tw = np.zeros((batch_size, max_len), dtype=np.float32)
    for b, (idxs, fw, tw) in enumerate(zip(bag_idx, bag_fw, bag_tw)):
        if idxs:
            n = len(idxs)
            padded_idx[b, :n] = idxs
            padded_fw[b, :n] = fw
            padded_tw[b, :n] = tw

    targets = {
        "method": torch.tensor([x["method"] for x in batch_items], dtype=torch.long, device=device),
        "topic": torch.tensor([x["topic"] for x in batch_items], dtype=torch.long, device=device),
        "framework": torch.tensor([x["framework"] for x in batch_items], dtype=torch.long, device=device),
        "relationship": torch.tensor([x["relationship"] for x in batch_items], dtype=torch.long, device=device),
        "rel_mask": torch.tensor([x["rel_mask"] for x in batch_items], dtype=torch.float32, device=device),
        "time_intent": torch.tensor([x["time_intent"] for x in batch_items], dtype=torch.long, device=device),
        "quality_flags": torch.tensor([x["quality_flags"] for x in batch_items], dtype=torch.float32, device=device),
        "interaction_mode": torch.tensor([x["interaction_mode"] for x in batch_items], dtype=torch.long, device=device),
        "emotional_tone": torch.tensor([x["emotional_tone"] for x in batch_items], dtype=torch.long, device=device),
        "sample_weight": torch.tensor([x["sample_weight"] for x in batch_items], dtype=torch.float32, device=device),
    }
    return (
        torch.from_numpy(padded_idx).to(device),
        torch.from_numpy(padded_fw).to(device),
        torch.from_numpy(padded_tw).to(device),
        targets,
    )


@torch.no_grad()
def evaluate_model(
    model: MingyuMultiTaskNetV5, val_items: list[dict[str, Any]], device: torch.device, batch_size: int = 256
) -> dict[str, float]:
    model.eval()
    preds: dict[str, list[int]] = defaultdict(list)
    trues: dict[str, list[int]] = defaultdict(list)
    qf_preds: list[list[float]] = []
    qf_trues: list[list[float]] = []
    rel_mask_idx: list[int] = []

    for start in range(0, len(val_items), batch_size):
        chunk = val_items[start : start + batch_size]
        p_idx, p_fw, p_tw, tg = make_batch(chunk, device=device)
        out = model(p_idx, p_fw, p_tw)
        for head in ("method", "topic", "framework", "relationship", "time_intent", "interaction_mode", "emotional_tone"):
            preds[head].extend(out[head].argmax(dim=-1).cpu().tolist())
            trues[head].extend(tg[head].cpu().tolist())
        for i, item in enumerate(chunk):
            if item["rel_mask"] > 0.5:
                rel_mask_idx.append(start + i)
        qf_p = (torch.sigmoid(out["quality_flags"]) >= 0.5).float().cpu().tolist()
        qf_preds.extend(qf_p)
        qf_trues.extend(tg["quality_flags"].cpu().tolist())

    metrics: dict[str, float] = {}
    for head in ("method", "topic", "framework", "time_intent", "interaction_mode", "emotional_tone"):
        acc = accuracy_score(trues[head], preds[head])
        f1 = f1_score(trues[head], preds[head], average="macro", zero_division=0)
        metrics[f"{head}_acc"] = float(acc)
        metrics[f"{head}_f1"] = float(f1)

    if rel_mask_idx:
        r_true = [trues["relationship"][i] for i in rel_mask_idx]
        r_pred = [preds["relationship"][i] for i in rel_mask_idx]
    else:
        r_true, r_pred = trues["relationship"], preds["relationship"]
    metrics["relationship_acc"] = float(accuracy_score(r_true, r_pred))
    metrics["relationship_f1"] = float(f1_score(r_true, r_pred, average="macro", zero_division=0))

    qf_p_arr = np.array(qf_preds)
    qf_t_arr = np.array(qf_trues)
    metrics["has_stage_acc"] = float(accuracy_score(qf_t_arr[:, 0], qf_p_arr[:, 0]))
    metrics["has_time_acc"] = float(accuracy_score(qf_t_arr[:, 1], qf_p_arr[:, 1]))
    metrics["quality_acc"] = float((metrics["has_stage_acc"] + metrics["has_time_acc"]) / 2.0)

    metrics["composite"] = float(
        0.28 * metrics["method_acc"]
        + 0.15 * metrics["topic_f1"]
        + 0.13 * metrics["framework_f1"]
        + 0.09 * metrics["relationship_f1"]
        + 0.11 * metrics["time_intent_f1"]
        + 0.09 * metrics["quality_acc"]
        + 0.07 * metrics["interaction_mode_f1"]
        + 0.08 * metrics["emotional_tone_f1"]
    )
    return metrics


def compute_multitask_loss(
    out: dict[str, torch.Tensor],
    tg: dict[str, torch.Tensor],
    class_weights: dict[str, torch.Tensor],
    teacher_batch: dict[str, torch.Tensor] | None = None,
    distil_temp: float = DISTIL_TEMP,
    distil_alpha: float = DISTIL_ALPHA,
) -> torch.Tensor:
    sw = tg["sample_weight"]
    sw_norm = sw / sw.mean().clamp(min=1e-6)

    loss_method = (F.cross_entropy(out["method"], tg["method"], label_smoothing=0.04, reduction="none") * sw_norm).mean()
    loss_topic = (
        F.cross_entropy(out["topic"], tg["topic"], weight=class_weights["topic"], label_smoothing=0.03, reduction="none")
        * sw_norm
    ).mean()
    loss_fw = (
        F.cross_entropy(
            out["framework"], tg["framework"], weight=class_weights["framework"], label_smoothing=0.03, reduction="none"
        )
        * sw_norm
    ).mean()
    loss_rel = (
        F.cross_entropy(out["relationship"], tg["relationship"], label_smoothing=0.03, reduction="none")
        * tg["rel_mask"]
        * sw_norm
    ).mean()
    loss_ti = (
        F.cross_entropy(
            out["time_intent"], tg["time_intent"], weight=class_weights["time_intent"], label_smoothing=0.03, reduction="none"
        )
        * sw_norm
    ).mean()
    loss_qf = (
        F.binary_cross_entropy_with_logits(out["quality_flags"], tg["quality_flags"], reduction="none").mean(dim=-1)
        * sw_norm
    ).mean()
    loss_im = (
        F.cross_entropy(out["interaction_mode"], tg["interaction_mode"], label_smoothing=0.02, reduction="none") * sw_norm
    ).mean()
    loss_tone = (
        F.cross_entropy(
            out["emotional_tone"], tg["emotional_tone"], weight=class_weights["emotional_tone"], label_smoothing=0.03, reduction="none"
        )
        * sw_norm
    ).mean()

    hard_losses = {
        "method": loss_method,
        "topic": loss_topic,
        "framework": loss_fw,
        "relationship": loss_rel,
        "time_intent": loss_ti,
        "quality_flags": loss_qf,
        "interaction_mode": loss_im,
        "emotional_tone": loss_tone,
    }

    if teacher_batch is not None:
        t2 = distil_temp * distil_temp
        for head in ("method", "topic", "framework", "relationship", "time_intent", "interaction_mode", "emotional_tone"):
            log_p_s = F.log_softmax(out[head] / distil_temp, dim=-1)
            p_t = F.softmax(teacher_batch[head] / distil_temp, dim=-1)
            kl = F.kl_div(log_p_s, p_t, reduction="none").sum(dim=-1) * t2
            if head == "relationship":
                kl = kl * tg["rel_mask"]
            loss_kl = (kl * sw_norm).mean()
            hard_losses[head] = (1.0 - distil_alpha) * hard_losses[head] + distil_alpha * loss_kl

        p_t_qf = torch.sigmoid(teacher_batch["quality_flags"] / distil_temp)
        bce_soft = (
            F.binary_cross_entropy_with_logits(out["quality_flags"] / distil_temp, p_t_qf, reduction="none").mean(dim=-1)
            * t2
        )
        loss_kl_qf = (bce_soft * sw_norm).mean()
        hard_losses["quality_flags"] = (1.0 - distil_alpha) * hard_losses["quality_flags"] + distil_alpha * loss_kl_qf

    return (
        1.75 * hard_losses["method"]
        + 1.35 * hard_losses["topic"]
        + 1.20 * hard_losses["framework"]
        + 0.90 * hard_losses["relationship"]
        + 1.15 * hard_losses["time_intent"]
        + 1.15 * hard_losses["quality_flags"]
        + 1.00 * hard_losses["interaction_mode"]
        + 1.15 * hard_losses["emotional_tone"]
    )


@torch.no_grad()
def collect_logits(
    model: MingyuMultiTaskNetV5,
    items: list[dict[str, Any]],
    device: torch.device,
    batch_size: int = 256,
) -> dict[str, torch.Tensor]:
    model.eval()
    bufs: dict[str, list[torch.Tensor]] = {h: [] for h in HEAD_NAMES}
    for start in range(0, len(items), batch_size):
        chunk = items[start : start + batch_size]
        p_idx, p_fw, p_tw, _ = make_batch(chunk, device=device)
        out = model(p_idx, p_fw, p_tw)
        for h in HEAD_NAMES:
            bufs[h].append(out[h].detach().cpu())
    return {h: torch.cat(bufs[h], dim=0) for h in HEAD_NAMES}


def train_single_model(
    seed: int,
    label: str,
    total_rows: int,
    vocab_size: int,
    train_items: list[dict[str, Any]],
    val_items: list[dict[str, Any]],
    vocab_map: dict[str, int],
    idf: list[float],
    class_weights: dict[str, torch.Tensor],
    device: torch.device,
    epochs: int,
    batch_size: int = 224,
    teacher_logits: dict[str, torch.Tensor] | None = None,
) -> tuple[dict[str, torch.Tensor], dict[str, float]]:
    set_seed(seed)
    model = MingyuMultiTaskNetV5(total_rows, vocab_size, EMBED_DIM, BRANCH_DIM, HIDDEN_DIM).to(device)
    ema_model = MingyuMultiTaskNetV5(total_rows, vocab_size, EMBED_DIM, BRANCH_DIM, HIDDEN_DIM).to(device)
    ema_shadow = {k: v.detach().clone() for k, v in model.state_dict().items()}

    optimizer = torch.optim.AdamW(model.parameters(), lr=2.0e-3, weight_decay=2.2e-2)
    steps_per_epoch = max(1, math.ceil(len(train_items) / batch_size))
    scheduler = torch.optim.lr_scheduler.OneCycleLR(
        optimizer, max_lr=2.5e-3, epochs=epochs, steps_per_epoch=steps_per_epoch, pct_start=0.15
    )

    rng = random.Random(seed)
    order = list(range(len(train_items)))
    best_score = -1.0
    best_metrics: dict[str, float] = {}
    best_state: dict[str, torch.Tensor] = {}

    for epoch in range(1, epochs + 1):
        model.train()
        rng.shuffle(order)
        total_loss = 0.0
        for start in range(0, len(order), batch_size):
            batch_idx = order[start : start + batch_size]
            chunk = [train_items[i] for i in batch_idx]
            p_idx, p_fw, p_tw, tg = make_batch(chunk, vocab_map, idf, token_dropout=0.12, rng=rng, device=device)
            out = model(p_idx, p_fw, p_tw)

            teacher_batch: dict[str, torch.Tensor] | None = None
            if teacher_logits is not None:
                idx_tensor = torch.tensor(batch_idx, dtype=torch.long)
                teacher_batch = {h: teacher_logits[h][idx_tensor].to(device) for h in HEAD_NAMES}

            loss = compute_multitask_loss(out, tg, class_weights, teacher_batch=teacher_batch)
            optimizer.zero_grad()
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 2.0)
            optimizer.step()
            scheduler.step()
            with torch.no_grad():
                for k, v in model.state_dict().items():
                    if v.is_floating_point():
                        ema_shadow[k].mul_(EMA_DECAY).add_(v.detach(), alpha=1.0 - EMA_DECAY)
            total_loss += float(loss.item())

        ema_model.load_state_dict(ema_shadow)
        raw_metrics = evaluate_model(model, val_items, device)
        ema_metrics = evaluate_model(ema_model, val_items, device)
        use_ema = ema_metrics["composite"] >= raw_metrics["composite"]
        metrics = ema_metrics if use_ema else raw_metrics
        winner_state = ema_shadow if use_ema else model.state_dict()
        avg_loss = total_loss / steps_per_epoch

        if (epoch >= (12 if teacher_logits is not None else 8) and metrics["composite"] > best_score) or not best_state:
            best_score = metrics["composite"]
            best_metrics = metrics
            best_state = {k: v.detach().cpu().clone() for k, v in winner_state.items()}

        if epoch in (1, 10, 20, epochs) or metrics["composite"] == best_score:
            print(
                f"[{label}] Epoch {epoch:02d}/{epochs} | loss={avg_loss:.4f} | comp={metrics['composite']:.4f} | "
                f"method={metrics['method_acc']:.4f} topicF1={metrics['topic_f1']:.4f} fwF1={metrics['framework_f1']:.4f} "
                f"relF1={metrics['relationship_f1']:.4f} tiF1={metrics['time_intent_f1']:.4f} "
                f"qf={metrics['quality_acc']:.4f} imF1={metrics['interaction_mode_f1']:.4f} toneF1={metrics['emotional_tone_f1']:.4f}",
                flush=True,
            )

    return best_state, best_metrics


def main() -> None:
    set_seed(42)
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    device = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
    print(f"Training device: {device}")

    train_rows = load_jsonl(GENERATED_DIR / "train.jsonl")
    val_rows = load_jsonl(GENERATED_DIR / "val.jsonl")
    print(f"Loaded train={len(train_rows)}, val={len(val_rows)}")

    vocab, idf = build_vocab_and_idf(train_rows, VOCAB_SIZE)
    vocab_map = {tok: i for i, tok in enumerate(vocab)}
    vocab_size = len(vocab)
    print(f"Built vocabulary: {vocab_size} tokens + {HASH_BUCKETS} hash buckets")

    train_items = prepare_encoded_samples(train_rows, vocab_map, idf)
    val_items = prepare_encoded_samples(val_rows, vocab_map, idf)
    total_rows = vocab_size + HASH_BUCKETS

    def compute_class_weights(
        items: list[dict[str, Any]], key: str, num_classes: int, lo: float, hi: float, power: float = 0.25
    ) -> torch.Tensor:
        counts = Counter(item[key] for item in items)
        total = len(items)
        raw = [min(hi, max(lo, (total / (num_classes * max(1, counts.get(c, 1)))) ** power)) for c in range(num_classes)]
        mean_w = sum(raw) / len(raw)
        return torch.tensor([x / mean_w for x in raw], dtype=torch.float32, device=device)

    class_weights = {
        "topic": compute_class_weights(train_items, "topic", len(TOPICS), 0.75, 1.80),
        "framework": compute_class_weights(train_items, "framework", len(FRAMEWORKS), 0.85, 1.35),
        "time_intent": compute_class_weights(train_items, "time_intent", len(TIME_INTENTS), 0.85, 1.35),
        "emotional_tone": compute_class_weights(train_items, "emotional_tone", len(EMOTIONAL_TONES), 0.85, 1.25, power=0.25),
    }

    teacher_sum: dict[str, torch.Tensor] | None = None
    for seed in TEACHER_SEEDS:
        t_state, t_metrics = train_single_model(
            seed=seed,
            label=f"Teacher-{seed}",
            total_rows=total_rows,
            vocab_size=vocab_size,
            train_items=train_items,
            val_items=val_items,
            vocab_map=vocab_map,
            idf=idf,
            class_weights=class_weights,
            device=device,
            epochs=28,
        )
        print(f"[Teacher-{seed}] Best val composite={t_metrics['composite']:.4f}", flush=True)
        teacher_model = MingyuMultiTaskNetV5(total_rows, vocab_size, EMBED_DIM, BRANCH_DIM, HIDDEN_DIM).to(device)
        teacher_model.load_state_dict({k: v.to(device) for k, v in t_state.items()})
        t_logits = collect_logits(teacher_model, train_items, device)
        if teacher_sum is None:
            teacher_sum = t_logits
        else:
            for h in HEAD_NAMES:
                teacher_sum[h].add_(t_logits[h])

    assert teacher_sum is not None
    avg_teacher_logits = {h: teacher_sum[h] / float(len(TEACHER_SEEDS)) for h in HEAD_NAMES}
    print(
        f"Stage 2: Training distilled Student (seed={STUDENT_SEED}, T={DISTIL_TEMP}, alpha={DISTIL_ALPHA}, EMA={EMA_DECAY})",
        flush=True,
    )

    best_state, best_metrics = train_single_model(
        seed=STUDENT_SEED,
        label="Student",
        total_rows=total_rows,
        vocab_size=vocab_size,
        train_items=train_items,
        val_items=val_items,
        vocab_map=vocab_map,
        idf=idf,
        class_weights=class_weights,
        device=device,
        epochs=36,
        teacher_logits=avg_teacher_logits,
    )

    ckpt_path = ARTIFACTS_DIR / "mingyu_mt_v5_best.pt"
    torch.save(
        {
            "state_dict": best_state,
            "vocab": vocab,
            "idf": idf,
            "hash_buckets": HASH_BUCKETS,
            "oov_idf": OOV_IDF,
            "oov_attn_penalty": OOV_ATTN_PENALTY,
            "embed_dim": EMBED_DIM,
            "branch_dim": BRANCH_DIM,
            "hidden_dim": HIDDEN_DIM,
            "metrics": best_metrics,
            "train_samples": len(train_items),
            "val_samples": len(val_items),
        },
        ckpt_path,
    )
    print("Best validation metrics:", json.dumps(best_metrics, ensure_ascii=False, indent=2))
    print(f"Saved best checkpoint to {ckpt_path}")


if __name__ == "__main__":
    main()
