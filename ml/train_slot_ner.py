"""Train lightweight Char Residual-Conv + BiGRU + CRF Slot NER model."""

from __future__ import annotations

import json
import math
import random
from collections import Counter
from pathlib import Path
from typing import Any

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

from build_slot_ner_dataset import BIO_TAGS, TAG_TO_ID, char_features, fold_char_preserve_len

ML_DIR = Path(__file__).resolve().parent
DATA_DIR = ML_DIR / "data" / "slot_ner"
ARTIFACTS_DIR = ML_DIR / "artifacts"
OUT_CKPT = ARTIFACTS_DIR / "slot_ner_best.pt"

MAX_VOCAB = 2400
CHAR_EMB_DIM = 48
CHAR_FEAT_DIM = 12
IN_DIM = CHAR_EMB_DIM + CHAR_FEAT_DIM  # 60
CONV_DIM = 96
GRU_HIDDEN = 64
NUM_TAGS = len(BIO_TAGS)  # 17


def build_char_vocab(rows: list[dict[str, Any]], max_vocab: int = MAX_VOCAB) -> list[str]:
    cnt: Counter[str] = Counter()
    for r in rows:
        for ch in fold_char_preserve_len(r["text"]):
            cnt[ch] += 1
    vocab = ["<PAD>", "<UNK>"]
    for ch, _freq in cnt.most_common(max_vocab - len(vocab)):
        if ch not in vocab:
            vocab.append(ch)
    return vocab


def encode_sequence(text: str, char_map: dict[str, int]) -> tuple[list[int], list[list[float]]]:
    folded = fold_char_preserve_len(text)
    ids = [char_map.get(ch, 1) for ch in folded]
    feats = [char_features(ch) for ch in folded]
    return ids, feats


def extract_spans(tag_ids: list[int]) -> set[tuple[str, int, int]]:
    spans: set[tuple[str, int, int]] = set()
    cur_type: str | None = None
    cur_start = 0
    for idx, tid in enumerate(tag_ids):
        tag = BIO_TAGS[tid]
        if tag == "O":
            if cur_type is not None:
                spans.add((cur_type, cur_start, idx))
                cur_type = None
        elif tag.startswith("B-"):
            if cur_type is not None:
                spans.add((cur_type, cur_start, idx))
            cur_type = tag[2:]
            cur_start = idx
        elif tag.startswith("I-"):
            etype = tag[2:]
            if cur_type == etype:
                continue
            if cur_type is not None:
                spans.add((cur_type, cur_start, idx))
            cur_type = etype
            cur_start = idx
    if cur_type is not None:
        spans.add((cur_type, cur_start, len(tag_ids)))
    return spans


def compute_span_f1(preds: list[list[int]], golds: list[list[int]]) -> tuple[float, float]:
    tp = fp = fn = 0
    by_type: dict[str, list[int]] = {}
    for p, g in zip(preds, golds):
        ps = extract_spans(p)
        gs = extract_spans(g)
        tp += len(ps & gs)
        fp += len(ps - gs)
        fn += len(gs - ps)
        for et, _, _ in ps & gs:
            by_type.setdefault(et, [0, 0, 0])[0] += 1
        for et, _, _ in ps - gs:
            by_type.setdefault(et, [0, 0, 0])[1] += 1
        for et, _, _ in gs - ps:
            by_type.setdefault(et, [0, 0, 0])[2] += 1
    micro_f1 = (2 * tp) / max(1, 2 * tp + fp + fn)
    f1s = []
    for t_tp, t_fp, t_fn in by_type.values():
        f1s.append((2 * t_tp) / max(1, 2 * t_tp + t_fp + t_fn))
    macro_f1 = float(np.mean(f1s)) if f1s else 0.0
    return micro_f1, macro_f1


class LinearChainCRF(nn.Module):
    def __init__(self, num_tags: int = NUM_TAGS) -> None:
        super().__init__()
        self.num_tags = num_tags
        self.start_trans = nn.Parameter(torch.empty(num_tags))
        self.end_trans = nn.Parameter(torch.empty(num_tags))
        self.transitions = nn.Parameter(torch.empty(num_tags, num_tags))
        nn.init.uniform_(self.start_trans, -0.1, 0.1)
        nn.init.uniform_(self.end_trans, -0.1, 0.1)
        nn.init.uniform_(self.transitions, -0.1, 0.1)

    def _compute_log_partition(self, emissions: torch.Tensor, mask: torch.Tensor) -> torch.Tensor:
        # emissions: [B, T, C], mask: [B, T] bool
        B, T, _ = emissions.shape
        score = self.start_trans.unsqueeze(0) + emissions[:, 0, :]  # [B, C]
        for t in range(1, T):
            emit_t = emissions[:, t, :].unsqueeze(1)  # [B, 1, C]
            trans = self.transitions.unsqueeze(0)  # [1, C_from, C_to]
            next_score = torch.logsumexp(score.unsqueeze(2) + trans + emit_t, dim=1)  # [B, C]
            m = mask[:, t].unsqueeze(1)
            score = torch.where(m, next_score, score)
        score = score + self.end_trans.unsqueeze(0)
        return torch.logsumexp(score, dim=1)  # [B]

    def _compute_gold_score(self, emissions: torch.Tensor, tags: torch.Tensor, mask: torch.Tensor) -> torch.Tensor:
        B, T, _ = emissions.shape
        score = self.start_trans[tags[:, 0]] + emissions[:, 0].gather(1, tags[:, 0:1]).squeeze(1)
        for t in range(1, T):
            m = mask[:, t].to(emissions.dtype)
            emit_t = emissions[:, t].gather(1, tags[:, t : t + 1]).squeeze(1)
            trans_t = self.transitions[tags[:, t - 1], tags[:, t]]
            score = score + (emit_t + trans_t) * m
        last_idx = mask.long().sum(dim=1) - 1
        last_tags = tags.gather(1, last_idx.unsqueeze(1)).squeeze(1)
        return score + self.end_trans[last_tags]

    def neg_log_likelihood(self, emissions: torch.Tensor, tags: torch.Tensor, mask: torch.Tensor) -> torch.Tensor:
        log_z = self._compute_log_partition(emissions, mask)
        gold = self._compute_gold_score(emissions, tags, mask)
        return (log_z - gold).mean()

    @torch.no_grad()
    def viterbi_decode(self, emissions: torch.Tensor, mask: torch.Tensor) -> list[list[int]]:
        B, T, _ = emissions.shape
        score = self.start_trans.unsqueeze(0) + emissions[:, 0, :]  # [B, C]
        history: list[torch.Tensor] = []
        for t in range(1, T):
            # score: [B, C_from, 1] + trans: [1, C_from, C_to] -> [B, C_from, C_to]
            cand = score.unsqueeze(2) + self.transitions.unsqueeze(0)
            best_prev_score, best_prev_tag = cand.max(dim=1)
            next_score = best_prev_score + emissions[:, t, :]
            m = mask[:, t].unsqueeze(1)
            score = torch.where(m, next_score, score)
            history.append(best_prev_tag)
        score = score + self.end_trans.unsqueeze(0)
        lengths = mask.long().sum(dim=1).tolist()
        best_last_scores, best_last_tags = score.max(dim=1)

        out: list[list[int]] = []
        for b in range(B):
            L = lengths[b]
            # Re-run scalar path length backtracking using exact step where mask ended:
            best_tag = int(best_last_tags[b].item())
            path = [best_tag]
            for t in range(L - 2, -1, -1):
                best_tag = int(history[t][b, best_tag].item())
                path.append(best_tag)
            path.reverse()
            out.append(path)
        return out


class SlotNerNet(nn.Module):
    def __init__(self, vocab_size: int) -> None:
        super().__init__()
        self.vocab_size = vocab_size
        self.char_emb = nn.Embedding(vocab_size, CHAR_EMB_DIM, padding_idx=0)
        nn.init.normal_(self.char_emb.weight, mean=0.0, std=0.05)
        self.char_emb.weight.data[0].zero_()

        self.conv1 = nn.Conv1d(IN_DIM, CONV_DIM, kernel_size=3, padding=1)
        self.ln1 = nn.LayerNorm(CONV_DIM)
        self.conv2 = nn.Conv1d(CONV_DIM, CONV_DIM, kernel_size=5, padding=2)
        self.ln2 = nn.LayerNorm(CONV_DIM)
        self.drop = nn.Dropout(0.15)
        self.bigru = nn.GRU(CONV_DIM, GRU_HIDDEN, num_layers=1, bidirectional=True, batch_first=True)
        self.fc_emit = nn.Linear(GRU_HIDDEN * 2, NUM_TAGS)
        self.crf = LinearChainCRF(NUM_TAGS)

    def emissions(self, char_ids: torch.Tensor, char_feats: torch.Tensor) -> torch.Tensor:
        x = torch.cat([self.char_emb(char_ids), char_feats], dim=-1)  # [B, T, 60]
        h1 = self.conv1(x.transpose(1, 2)).transpose(1, 2)
        h1 = F.gelu(self.ln1(h1), approximate="tanh")
        h2 = self.conv2(h1.transpose(1, 2)).transpose(1, 2)
        h = F.gelu(self.ln2(h1 + h2), approximate="tanh")
        gru_out, _ = self.bigru(self.drop(h))
        return self.fc_emit(self.drop(gru_out))

    def loss(self, char_ids: torch.Tensor, char_feats: torch.Tensor, tags: torch.Tensor, mask: torch.Tensor) -> torch.Tensor:
        em = self.emissions(char_ids, char_feats)
        return self.crf.neg_log_likelihood(em, tags, mask)

    @torch.no_grad()
    def decode(self, char_ids: torch.Tensor, char_feats: torch.Tensor, mask: torch.Tensor) -> list[list[int]]:
        return self.crf.viterbi_decode(self.emissions(char_ids, char_feats), mask)


def load_rows(path: Path) -> list[dict[str, Any]]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def prepare_items(rows: list[dict[str, Any]], char_map: dict[str, int]) -> list[dict[str, Any]]:
    out = []
    for r in rows:
        c_ids, c_feats = encode_sequence(r["text"], char_map)
        out.append({"ids": c_ids, "feats": c_feats, "tags": r["tags"], "text": r["text"]})
    return out


def make_ner_batch(
    batch: list[dict[str, Any]],
    device: torch.device,
) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
    max_t = max(len(x["ids"]) for x in batch)
    B = len(batch)
    c_ids = np.zeros((B, max_t), dtype=np.int64)
    c_feats = np.zeros((B, max_t, CHAR_FEAT_DIM), dtype=np.float32)
    tags = np.zeros((B, max_t), dtype=np.int64)
    mask = np.zeros((B, max_t), dtype=bool)
    for b, item in enumerate(batch):
        L = len(item["ids"])
        c_ids[b, :L] = item["ids"]
        c_feats[b, :L] = item["feats"]
        tags[b, :L] = item["tags"]
        mask[b, :L] = True
    return (
        torch.tensor(c_ids, dtype=torch.long, device=device),
        torch.tensor(c_feats, dtype=torch.float32, device=device),
        torch.tensor(tags, dtype=torch.long, device=device),
        torch.tensor(mask, dtype=torch.bool, device=device),
    )


@torch.no_grad()
def eval_split(model: SlotNerNet, items: list[dict[str, Any]], device: torch.device, batch_size: int = 128) -> tuple[float, float]:
    model.eval()
    preds: list[list[int]] = []
    golds: list[list[int]] = []
    for s in range(0, len(items), batch_size):
        chunk = items[s : s + batch_size]
        ci, cf, _, mask = make_ner_batch(chunk, device)
        preds.extend(model.decode(ci, cf, mask))
        golds.extend([x["tags"] for x in chunk])
    return compute_span_f1(preds, golds)


def main() -> None:
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    train_rows = load_rows(DATA_DIR / "train.jsonl")
    val_rows = load_rows(DATA_DIR / "val.jsonl")
    vocab = build_char_vocab(train_rows, MAX_VOCAB)
    char_map = {ch: i for i, ch in enumerate(vocab)}

    train_items = prepare_items(train_rows, char_map)
    val_items = prepare_items(val_rows, char_map)
    print(f"Slot NER train={len(train_items)}, val={len(val_items)}, char_vocab={len(vocab)}")

    # CPU is fast & zero-MPS-loop-overhead for compact seq_len<=100 BiGRU+CRF
    device = torch.device("cpu")
    torch.manual_seed(42)
    rng = random.Random(42)
    model = SlotNerNet(len(vocab)).to(device)
    epochs = 22
    batch_size = 128
    opt = torch.optim.AdamW(model.parameters(), lr=3.5e-3, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=epochs, eta_min=1e-4)

    best_macro = -1.0
    best_state: dict[str, torch.Tensor] | None = None
    best_metrics = (0.0, 0.0)
    idx_list = list(range(len(train_items)))

    for ep in range(1, epochs + 1):
        model.train()
        rng.shuffle(idx_list)
        total_loss = 0.0
        steps = 0
        for s in range(0, len(idx_list), batch_size):
            batch = [train_items[i] for i in idx_list[s : s + batch_size]]
            ci, cf, tg, mask = make_ner_batch(batch, device)
            loss = model.loss(ci, cf, tg, mask)
            opt.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 2.0)
            opt.step()
            total_loss += float(loss.item())
            steps += 1
        sched.step()

        micro_f1, macro_f1 = eval_split(model, val_items, device)
        if macro_f1 > best_macro:
            best_macro = macro_f1
            best_metrics = (micro_f1, macro_f1)
            best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
        print(f"[SlotNER] Epoch {ep:02d}/{epochs} | loss={total_loss/max(1,steps):.4f} | val_microF1={micro_f1:.4f} val_macroF1={macro_f1:.4f}")

    assert best_state is not None
    torch.save({
        "vocab": vocab,
        "bio_tags": BIO_TAGS,
        "char_emb_dim": CHAR_EMB_DIM,
        "char_feat_dim": CHAR_FEAT_DIM,
        "conv_dim": CONV_DIM,
        "gru_hidden": GRU_HIDDEN,
        "state_dict": best_state,
        "val_micro_f1": best_metrics[0],
        "val_macro_f1": best_metrics[1],
    }, OUT_CKPT)
    print(f"Saved best Slot NER checkpoint (val_macroF1={best_metrics[1]:.4f}) to {OUT_CKPT}")


if __name__ == "__main__":
    main()
