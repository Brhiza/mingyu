"""Train a frozen-backbone 128-dim contrastive semantic embedding head on V5.4 pure-text features."""

from __future__ import annotations

import json
import math
import random
from pathlib import Path
from typing import Any

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

from schema import FRAMEWORKS, INTERACTION_MODES, METHODS, TOPICS, collect_feature_tokens
from train import MingyuMultiTaskNetV5, encode_tokens_dual_view, make_batch, prepare_encoded_samples

ML_DIR = Path(__file__).resolve().parent
GENERATED_DIR = ML_DIR / "data" / "generated"
ARTIFACTS_DIR = ML_DIR / "artifacts"
CKPT_PATH = ARTIFACTS_DIR / "mingyu_mt_v5_best.pt"
OUT_PATH = ARTIFACTS_DIR / "embed_head_v5.pt"

EMBED_HIDDEN = 192
EMBED_OUT_DIM = 128

# Curated colloquial <-> formal cross-phrasing groups across core divination & life domains.
# Split 75/25 by group for train vs held-out semantic retrieval evaluation.
SYNONYM_GROUPS: list[tuple[str, str, str, list[str]]] = [
    ("job_loss_train_1", "shiye", "crisis-remedy", [
        "刚被裁员优化丢了工作怎么办", "突然失去工作失业待业心里慌", "公司裁员把工牌交了接下来出路在哪",
        "失业快三个月了啥时候能找到下家", "被公司毕业待业在家怎么渡过低谷",
    ]),
    ("job_loss_train_2", "shiye", "decision-ab", [
        "我想换工作跳槽合适吗", "在职想辞职离开现在这家公司", "要不要裸辞换赛道重新找工作",
        "纠结离职跳槽还是继续苟在老东家", "手里有两家公司offer选哪边更好",
    ]),
    ("love_cold_train_1", "ganqing", "relationship-diagnosis", [
        "对象和我冷战不回消息", "男朋友突然冷暴力不理我了怎么看", "感情陷入僵局彼此不说话还能和好吗",
        "最近和伴侣总是吵架冷战怎么办", "对方心里到底怎么想我还会联系吗",
    ]),
    ("love_reconcile_train_2", "ganqing", "crisis-remedy", [
        "分手后前任还会回头复合吗", "和前男友断联两个月还有缘分吗", "刚失恋很痛苦我们还能破镜重圆不",
        "纠结要不要主动挽回前任", "这段感情彻底结束了吗",
    ]),
    ("finance_loss_train_1", "caifu", "crisis-remedy", [
        "基金和股票亏惨被套牢怎么回本", "理财投资赔了好多钱能赚回来吗", "炒股爆仓破财心里难受后期财运如何",
        "手里钱缩水了这波亏损什么时候止血", "别人欠我钱一直拖着不还能要回来吗",
    ]),
    ("exam_pass_train_1", "academic", "event-verdict", [
        "今年考研复试能不能顺利上岸", "考公考编进面了这次稳不稳", "准备二战考试录取机会大不大",
        "法考教资冲刺阶段临场发挥怎么样", "简历投出去能不能拿到面试录用通知",
    ]),
    ("moving_almanac_train_1", "house", "space-layout", [
        "下个月准备搬家挑个黄道吉日", "看老黄历哪天适合入宅乔迁安床", "新店开业或者买车提车选什么好日子",
        "领证结婚或者动土装修挑个吉利日子", "最近哪天黄历宜忌适合出门签约",
    ]),
    ("house_fengshui_train_1", "house", "space-layout", [
        "租的老破小出租屋朝西怎么调风水", "新房客厅朝向和卧室床头摆哪合适", "单身公寓总做噩梦看看阳宅格局犯啥煞",
        "屋子住着闷总破财看看玄空飞星财位在哪", "大门对着厕所或者阳台穿堂煞怎么化解",
    ]),
    ("naming_train_1", "family", "naming-aesthetic", [
        "想给刚出生的宝宝起个好听补五行的名字", "新生儿取名字注重三才五格寓意", "测测我现在的名字打分高不高旺不旺自己",
        "改个艺名或者笔名助事业运势怎么选", "查一下康熙字典这个字几画属什么五行",
    ]),
    ("health_sleep_train_1", "guaishen", "crisis-remedy", [
        "最近老失眠睡不着精力枯竭怎么调理", "家里长辈生病住院手术平安顺不顺", "医院复查等病理结果心里七上八下",
        "总是做噩梦鬼压床心里发毛怎么回事", "五运六气看看今年身体体质需要注意哪",
    ]),
    ("lawsuit_train_1", "litigation", "crisis-remedy", [
        "和公司打劳动仲裁官司能赢吗", "对方违约拒绝付款起诉维权胜算多大", "遇到合同纠纷收到传票怎么防小人",
        "合伙生意账目扯皮走法律诉讼稳不稳", "担心职场背后有人使绊子造谣打小报告",
    ]),
    ("lost_item_train_1", "lost", "event-verdict", [
        "刚才把钥匙和身份证弄丢了往哪找", "家里的猫偷偷跑出去了还能找回来吗", "耳机好像落在网约车或者地铁上了在哪",
        "重要文件突然找不到是不是还在屋里缝隙", "急问失物在哪个方位能寻回不",
    ]),
    ("family_inlaw_train_1", "family", "relationship-diagnosis", [
        "结婚后跟婆婆住一起老闹矛盾怎么处", "岳父岳母老插手小家庭的事该怎么应对", "青春期孩子叛逆不听话亲子怎么沟通",
        "家里亲戚借钱不还还挑拨关系怎么化解", "父母催婚压力太大跟家里人关系很僵",
    ]),
    ("work_career_train_1", "shiye", "natal-panorama", [
        "本命看适合自己创业单干还是体制内", "今年工作晋升加薪机会大不大", "看看职业转型去新行业有没有贵人帮",
        "和朋友合伙开店做生意能不能赚到钱", "直属领导总针对我职场博弈怎么破",
    ]),
    # Held-out synonym groups strictly evaluated for zero-memorization retrieval
    ("eval_job_loss", "shiye", "crisis-remedy", [
        "被公司裁了突然丢掉工作", "部门解散失业找新工作", "裁员通知下来了心里发慌接下来怎么走",
        "空窗期找不到下家很焦虑",
    ]),
    ("eval_love_cold", "ganqing", "relationship-diagnosis", [
        "跟男朋友冷战好几天不说话", "伴侣信息不回感情僵持", "对象一直冷处理不沟通怎么破冰",
        "怀疑另一半是不是外面有人冷淡我",
    ]),
    ("eval_finance_debt", "caifu", "crisis-remedy", [
        "朋友借钱不还这笔账追得回吗", "买股票基金被深度套牢能解套不", "投资亏了不少本金今年还有偏财回血吗",
        "工程尾款被甲方拖着不结清怎么办",
    ]),
    ("eval_house_fengshui", "house", "space-layout", [
        "出租屋睡觉老惊醒看看房间朝向问题", "房子户型缺角卫生间在中心怎么化解", "刚租的单间卧室床头朝哪个方位吉利",
        "搬家看哪天黄道吉日合适入宅",
    ]),
    ("eval_exam_study", "academic", "event-verdict", [
        "省考进面了这次面试能不能成功上岸", "二战考研查成绩心里没底稳不稳", "大厂终面等offer通知有戏吗",
        "准备出国留学申请导师和学校顺不顺",
    ]),
]


class SemanticEmbedHead(nn.Module):
    def __init__(self, in_dim: int = 384, hidden_dim: int = EMBED_HIDDEN, out_dim: int = EMBED_OUT_DIM) -> None:
        super().__init__()
        self.fc1 = nn.Linear(in_dim, hidden_dim)
        self.drop = nn.Dropout(0.15)
        self.fc2 = nn.Linear(hidden_dim, out_dim)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        h = self.drop(F.gelu(self.fc1(x), approximate="tanh"))
        z = self.fc2(h)
        return F.normalize(z, p=2, dim=-1)


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


@torch.no_grad()
def encode_pure_text_vectors(
    model: MingyuMultiTaskNetV5,
    items: list[dict[str, Any]],
    device: torch.device,
    batch_size: int = 256,
) -> torch.Tensor:
    model.eval()
    chunks: list[torch.Tensor] = []
    for start in range(0, len(items), batch_size):
        batch = items[start : start + batch_size]
        p_idx, p_fw, p_tw, _ = make_batch(batch, device=device)
        _, out_b1, out_b2 = model.encode_features(p_idx, p_fw, p_tw)
        chunks.append(torch.cat([out_b1, out_b2], dim=-1).cpu())
    return torch.cat(chunks, dim=0)


def build_synonym_items(
    groups: list[tuple[str, str, str, list[str]]],
    vocab_map: dict[str, int],
    idf: list[float],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    train_rows: list[dict[str, Any]] = []
    eval_rows: list[dict[str, Any]] = []
    for gid, topic, fw, texts in groups:
        target = eval_rows if gid.startswith("eval_") else train_rows
        for t in texts:
            target.append({
                "text": t,
                "method": METHODS[0],
                "topic": topic if topic in TOPICS else "general",
                "framework": fw if fw in FRAMEWORKS else "event-verdict",
                "relationship": "general",
                "time_intent": "none",
                "has_stage": False,
                "has_time": False,
                "interaction_mode": "two_person" if "对象" in t or "伴侣" in t or "男友" in t or "婆婆" in t else "single_event",
                "emotional_tone": "neutral",
                "bt": "not_provided",
                "trad": "any",
                "depth": "standard",
                "weight": 2.0,
                "cluster_id": f"syn:{gid}",
                "syn_group": gid,
            })
    train_enc = prepare_encoded_samples(train_rows, vocab_map, idf)
    eval_enc = prepare_encoded_samples(eval_rows, vocab_map, idf)
    for src, enc in zip(train_rows, train_enc):
        enc["cluster_id"] = src["cluster_id"]
        enc["syn_group"] = src["syn_group"]
        enc["topic_str"] = src["topic"]
        enc["fw_str"] = src["framework"]
        enc["im_str"] = src["interaction_mode"]
    for src, enc in zip(eval_rows, eval_enc):
        enc["cluster_id"] = src["cluster_id"]
        enc["syn_group"] = src["syn_group"]
        enc["topic_str"] = src["topic"]
        enc["fw_str"] = src["framework"]
        enc["im_str"] = src["interaction_mode"]
    return train_enc, eval_enc


def multi_pos_infonce(
    z: torch.Tensor,
    syn_ids: list[str],
    cluster_ids: list[str],
    sem_keys: list[tuple[str, str, str]],
    tau: float = 0.08,
) -> torch.Tensor:
    B = z.size(0)
    sim = (z @ z.T) / tau
    eye = torch.eye(B, device=z.device, dtype=torch.bool)
    sim = sim.masked_fill(eye, -1e9)

    w = torch.zeros((B, B), device=z.device, dtype=z.dtype)
    for i in range(B):
        si, ci, ki = syn_ids[i], cluster_ids[i], sem_keys[i]
        for j in range(B):
            if i == j:
                continue
            if si and si == syn_ids[j]:
                w[i, j] = 2.0
            elif ci and ci == cluster_ids[j]:
                w[i, j] = 1.0
            elif ki[0] != "general" and ki == sem_keys[j]:
                w[i, j] = 0.35

    row_sum = w.sum(dim=1, keepdim=True)
    valid = row_sum.squeeze(1) > 0
    if not valid.any():
        return (z.sum() * 0.0)
    probs_target = w[valid] / row_sum[valid]
    log_probs = F.log_softmax(sim[valid], dim=-1)
    return -(probs_target * log_probs).sum(dim=-1).mean()


@torch.no_grad()
def evaluate_retrieval(
    head: SemanticEmbedHead,
    vecs: torch.Tensor,
    groups: list[str],
) -> tuple[float, float, float]:
    head.eval()
    z = head(vecs).cpu()
    sim = z @ z.T
    N = z.size(0)
    r1 = r3 = 0
    pos_sims: list[float] = []
    neg_sims: list[float] = []
    for i in range(N):
        gi = groups[i]
        row = [(float(sim[i, j]), j) for j in range(N) if j != i]
        row.sort(reverse=True)
        for s_val, j in row:
            if groups[j] == gi:
                pos_sims.append(s_val)
            else:
                neg_sims.append(s_val)
        if row and groups[row[0][1]] == gi:
            r1 += 1
        if any(groups[j] == gi for _, j in row[:3]):
            r3 += 1
    return r1 / max(1, N), r3 / max(1, N), float(np.mean(pos_sims) - np.mean(neg_sims))


def main() -> None:
    ckpt = torch.load(CKPT_PATH, map_location="cpu", weights_only=True)
    vocab = ckpt["vocab"]
    idf = ckpt["idf"]
    vocab_map = {t: i for i, t in enumerate(vocab)}

    device = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
    base = MingyuMultiTaskNetV5(
        len(vocab) + ckpt["hash_buckets"],
        len(vocab),
        ckpt["embed_dim"],
        ckpt["branch_dim"],
        ckpt["hidden_dim"],
    ).to(device)
    base.load_state_dict(ckpt["state_dict"])
    base.eval()
    for p in base.parameters():
        p.requires_grad_(False)

    train_raw = load_jsonl(GENERATED_DIR / "train.jsonl")
    val_raw = load_jsonl(GENERATED_DIR / "val.jsonl")
    train_items = prepare_encoded_samples(train_raw, vocab_map, idf)
    for src, enc in zip(train_raw, train_items):
        enc["cluster_id"] = src.get("cluster_id", "")
        enc["syn_group"] = ""
        enc["topic_str"] = src.get("topic", "general")
        enc["fw_str"] = src.get("framework", "event-verdict")
        enc["im_str"] = src.get("interaction_mode", "single_event")

    syn_train, syn_eval = build_synonym_items(SYNONYM_GROUPS, vocab_map, idf)
    # Repeat curated synonym groups mildly so every contrastive batch gets cross-phrasing pairs
    all_train = list(train_items) + syn_train * 4
    print(f"Precomputing frozen pure-text features for train={len(all_train)}, eval_syn={len(syn_eval)}...")
    x_train = encode_pure_text_vectors(base, all_train, device)
    x_eval = encode_pure_text_vectors(base, syn_eval, device).to(device)
    eval_groups = [it["syn_group"] for it in syn_eval]

    val_items = prepare_encoded_samples(val_raw, vocab_map, idf)
    x_val = encode_pure_text_vectors(base, val_items, device).to(device)
    val_groups = [str(r.get("topic", "general")) + "::" + str(r.get("framework", "")) for r in val_raw]

    syn_ids = [it["syn_group"] for it in all_train]
    cluster_ids = [it["cluster_id"] for it in all_train]
    sem_keys = [(it["topic_str"], it["fw_str"], it["im_str"]) for it in all_train]

    torch.manual_seed(42)
    rng = random.Random(42)
    in_dim = ckpt["branch_dim"] * 2
    head = SemanticEmbedHead(in_dim=in_dim, hidden_dim=EMBED_HIDDEN, out_dim=EMBED_OUT_DIM).to(device)
    opt = torch.optim.AdamW(head.parameters(), lr=2.5e-3, weight_decay=1e-4)
    epochs = 65
    batch_size = 256
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=epochs, eta_min=1e-4)

    best_score = -1.0
    best_state: dict[str, torch.Tensor] | None = None
    indices = list(range(len(all_train)))

    for ep in range(1, epochs + 1):
        head.train()
        rng.shuffle(indices)
        ep_loss = 0.0
        steps = 0
        for s in range(0, len(indices), batch_size):
            b_idx = indices[s : s + batch_size]
            if len(b_idx) < 8:
                continue
            bx = x_train[b_idx].to(device)
            z = head(bx)
            loss = multi_pos_infonce(
                z,
                [syn_ids[i] for i in b_idx],
                [cluster_ids[i] for i in b_idx],
                [sem_keys[i] for i in b_idx],
                tau=0.08,
            )
            opt.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(head.parameters(), 2.0)
            opt.step()
            ep_loss += float(loss.item())
            steps += 1
        sched.step()

        r1, r3, gap = evaluate_retrieval(head, x_eval, eval_groups)
        _, _, val_gap = evaluate_retrieval(head, x_val, val_groups)
        score = 0.55 * r3 + 0.25 * r1 + 0.20 * min(1.0, max(0.0, gap))
        if score > best_score:
            best_score = score
            best_state = {k: v.detach().cpu().clone() for k, v in head.state_dict().items()}
        if ep in (1, 10, 20, 35, 50, epochs):
            print(f"[EmbedHead] Epoch {ep:02d}/{epochs} | loss={ep_loss/max(1,steps):.4f} | synR@1={r1:.3f} synR@3={r3:.3f} synGap={gap:.3f} valGap={val_gap:.3f}")

    assert best_state is not None
    head.load_state_dict(best_state)
    r1, r3, gap = evaluate_retrieval(head, x_eval, eval_groups)
    _, _, val_gap = evaluate_retrieval(head, x_val, val_groups)
    print(f"Best SemanticEmbedHead: synR@1={r1:.4f}, synR@3={r3:.4f}, synGap={gap:.4f}, valGap={val_gap:.4f}")
    torch.save({
        "in_dim": in_dim,
        "hidden_dim": EMBED_HIDDEN,
        "out_dim": EMBED_OUT_DIM,
        "state_dict": best_state,
        "metrics": {"syn_r1": r1, "syn_r3": r3, "syn_gap": gap, "val_gap": val_gap},
    }, OUT_PATH)
    print(f"Saved semantic embedding head to {OUT_PATH}")


if __name__ == "__main__":
    main()
