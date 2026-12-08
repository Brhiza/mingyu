"""Build leak-free multi-task training & validation datasets for MingyuMultiTaskNet v3."""

from __future__ import annotations

import hashlib
import json
import random
import re
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from schema import (
    EMOTIONAL_TONES,
    FRAMEWORKS,
    INTERACTION_MODES,
    METHODS,
    RELATIONSHIPS,
    REPO_ROOT,
    TIME_INTENTS,
    TOPICS,
    fold_query,
    normalize_query,
)

ML_DIR = Path(__file__).resolve().parent
AISTUDIO_DIR = ML_DIR / "data" / "aistudio"
GENERATED_DIR = ML_DIR / "data" / "generated"
HARD_CASES_PATH = ML_DIR / "data" / "hard_cases.jsonl"
INSPIRATION_DIR = REPO_ROOT / "src" / "data" / "inspiration"
TESTS_ROUTER_DIR = REPO_ROOT / "tests" / "router"

METHOD_SET = set(METHODS)
TOPIC_SET = set(TOPICS)
FRAMEWORK_SET = set(FRAMEWORKS)
REL_SET = set(RELATIONSHIPS)
TIME_SET = set(TIME_INTENTS)
INTERACTION_SET = set(INTERACTION_MODES)
TONE_SET = set(EMOTIONAL_TONES)


def load_blocked_eval_texts() -> set[str]:
    """Collect exact texts from tests/router and wave3_adversarial_eval to prevent leakage."""
    blocked: set[str] = set()
    for path in TESTS_ROUTER_DIR.glob("*.ts"):
        content = path.read_text(encoding="utf-8")
        for m in re.finditer(r"['\"`]([^'\"`\n]{4,200})['\"`]", content):
            s = m.group(1).strip()
            if re.search(r"[\u4e00-\u9fff]", s):
                blocked.add(normalize_query(s))
                blocked.add(fold_query(s))

    for eval_name in ("wave3_adversarial_eval.jsonl", "wave9_heldout_eval.jsonl"):
        eval_path = AISTUDIO_DIR / eval_name
        if eval_path.exists():
            for line in eval_path.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if not line:
                    continue
                try:
                    row = json.loads(line)
                    t = str(row.get("text", "")).strip()
                    if t:
                        blocked.add(normalize_query(t))
                        blocked.add(fold_query(t))
                except json.JSONDecodeError:
                    pass
    return blocked


_URGENT_TONE_RE = re.compile(r"急|马上|立刻|刚丢|跑丢|被起诉|裁员通知|今晚就要|明天一早|活检|手术")
_ANXIOUS_TONE_RE = re.compile(
    r"焦虑|内耗|崩溃|扛不住|撑不住|好累|迷茫|失眠|睡不着|难受|心里很乱|心慌|玉玉|emo|催婚|犹豫|纠结|打鼓|低谷|破财|熬不住|没底|七上八下|忐忑|紧张|发怵|犯愁|压力大|煎熬|好怕|害怕|发抖|压抑|憋屈|难熬|窝火|发毛"
)
_EXPLORATORY_TONE_RE = re.compile(r"随便|好奇|玩玩|测着玩|盲盒|看看今天|日常提醒|好玩")


def _infer_emotional_tone(text: str) -> str:
    if _URGENT_TONE_RE.search(text):
        return "urgent_crisis"
    if _ANXIOUS_TONE_RE.search(text):
        return "anxious"
    if _EXPLORATORY_TONE_RE.search(text):
        return "exploratory"
    return "neutral"


def infer_defaults_for_row(row: dict[str, Any]) -> dict[str, Any] | None:
    """Validate and normalize a raw JSONL sample into strict 8-head schema."""
    text = str(row.get("text", "")).strip()
    method = str(row.get("method", "")).strip()
    topic = str(row.get("topic", "general")).strip()
    framework = str(row.get("framework", "event-verdict")).strip()
    rel = str(row.get("relationship", "general")).strip()
    time_intent = str(row.get("time_intent", "none")).strip()
    bt = str(row.get("bt", "not_provided")).strip()
    trad = str(row.get("trad", "any")).strip()
    depth = str(row.get("depth", "standard")).strip()

    if not text or method not in METHOD_SET:
        return None
    if topic not in TOPIC_SET:
        topic = "general"
    if framework not in FRAMEWORK_SET:
        framework = "event-verdict"
    if rel not in REL_SET:
        rel = "general"
    if time_intent not in TIME_SET:
        time_intent = "none"
    if bt not in ("exact", "range", "unknown", "not_provided"):
        bt = "not_provided"
    if trad not in ("any", "eastern", "western_cards", "folk_signs"):
        trad = "any"
    if depth not in ("quick", "standard", "deep"):
        depth = "standard"

    interaction_mode = str(row.get("interaction_mode", "")).strip()
    if interaction_mode not in INTERACTION_SET:
        if method.endswith("-synastry") or rel != "general" or re.search(
            r"合盘|合婚|比较盘|我们俩|两个人|双方|我和(对象|伴侣|男友|女友|老公|老婆|前任|闺蜜|婆婆|合伙)", text
        ):
            interaction_mode = "two_person"
        elif method in {
            "bazi", "ziwei", "bazi-ziwei", "astrolabe", "qizheng", "vedic", "suyao",
            "human-design", "maya", "qimen-lifetime", "minglu", "bazi-reverse",
            "astrolabe-range", "qizheng-range",
        }:
            interaction_mode = "single_natal"
        else:
            interaction_mode = "single_event"

    emotional_tone = str(row.get("emotional_tone", "")).strip()
    if emotional_tone not in TONE_SET:
        emotional_tone = _infer_emotional_tone(text)

    return {
        "text": text,
        "method": method,
        "topic": topic,
        "framework": framework,
        "relationship": rel,
        "time_intent": time_intent,
        "has_stage": bool(row.get("has_stage", False)),
        "has_time": bool(row.get("has_time", time_intent != "none")),
        "interaction_mode": interaction_mode,
        "emotional_tone": emotional_tone,
        "bt": bt,
        "trad": trad,
        "depth": depth,
        "has_manual_cast": bool(row.get("has_manual_cast", False)),
        "has_house_facing": bool(row.get("has_house_facing", False)),
        "weight": float(row.get("weight", 1.0)),
        "source": str(row.get("source", "synthetic")),
        "cluster_id": str(row.get("cluster_id") or hashlib.md5(normalize_query(text).encode()).hexdigest()[:12]),
    }


_BIRTH_YR_STRIP_RE = re.compile(
    r"(?:19\d{2}|20(?:0\d|1\d)|(?<!\d)(?:[5-9]\d|0\d|1[0-4]))年"
)
_CURRENT_AGE_STRIP_RE = re.compile(
    r"(?:今年|明年|目前|现在)?\s*(?:都|才|刚|已经|满)?\s*(?:\d{1,2}|[二三四五]十.?)\s*岁"
)
_PAST_DURATION_STRIP_RE = re.compile(
    r"(?:工作|干|处|认识|结婚|住|谈|待|学|开|做)了?\s*[一二两三四五六七八九十\d]{1,2}\s*年"
)
_STATIC_LOOKUP_METHODS = {
    "calendar", "character-query", "zhouyi", "chinese-name", "chinese-naming", "bazi-reverse", "number-energy"
}
_STATIC_LOOKUP_TEXT_RE = re.compile(
    r"交节|节气|公历几号|阳历几号|农历.{0,6}公历|原文|卦辞|爻辞|康熙|几画.{0,4}五行|起名|取名|测名字"
)
_FUTURE_FORTUNE_RE = re.compile(r"运势|流年|大运|一辈子|一生|未来.{0,3}年")
_CANON_ANNUAL_RE = re.compile(
    r"(?:今年|明年|后年|明后年|来年|流年|年运|202[6-9]年?|203\d年?|未来[几二两三四五2-5]年|两三年|三五年|一两年)"
)
_CANON_SUBANNUAL_OVERRIDE_RE = re.compile(
    r"今天|今日|今晚|明天|明日|后天|下周|这周|本周|本月|这个月|下个月|Q[1-4]|马上|刚过|年底前|今年底|上半年|下半年|春天|开春|年初"
)
_CANON_SHORT_WEEK_RE = re.compile(r"明天|明日|后天|大后天|下周|这周|本周|周末")
_CANON_NOW_OVERRIDE_RE = re.compile(
    r"此刻|此时|当下|刚才|刚刚|半小时前|十分钟前|今天|今日|今晚|刚丢|跑丢|刚被裁|突发|突然"
)


def _strip_time_distractors(text: str) -> str:
    s = _NEG_CLAUSE_STRIP_RE.sub(" ", text)
    s = _CURRENT_AGE_STRIP_RE.sub(" ", s)
    s = _PAST_DURATION_STRIP_RE.sub(" ", s)
    s = _BIRTH_YR_STRIP_RE.sub(" ", s)
    return s


def canonicalize_training_time_intent(text: str, raw_ti: str, method: str) -> str:
    """Normalize contradictory time_intent boundaries strictly on training data."""
    cleaned = _strip_time_distractors(text)
    if (
        (method in _STATIC_LOOKUP_METHODS or _STATIC_LOOKUP_TEXT_RE.search(cleaned))
        and not _FUTURE_FORTUNE_RE.search(cleaned)
        and raw_ti in ("short_term", "medium_term", "instant_event")
    ):
        return "none"
    if (
        raw_ti == "short_term"
        and _CANON_ANNUAL_RE.search(cleaned)
        and not _CANON_SUBANNUAL_OVERRIDE_RE.search(cleaned)
    ):
        return "medium_term"
    if (
        raw_ti == "instant_event"
        and _CANON_SHORT_WEEK_RE.search(cleaned)
        and not _CANON_NOW_OVERRIDE_RE.search(cleaned)
    ):
        return "short_term"
    return raw_ti


def _infer_text_time_intent(text: str, default: str = "none") -> str:
    cleaned = _strip_time_distractors(text)
    if re.search(r"大运|一辈子|这辈子|一生|终身|终生|晚年|余生|后半生", cleaned):
        return "lifetime"
    if _CANON_ANNUAL_RE.search(cleaned) or re.search(r"长期|未来", cleaned):
        return "medium_term"
    if re.search(r"此刻|此时|现在这一刻|当下|眼下|今天|今日|今晚", cleaned):
        return "instant_event"
    if re.search(r"近期|最近|接下来|目前|当前|下周|这周|下个月|这个月|几个月|半年|磨合|冷战", cleaned):
        return "short_term"
    if re.search(r"原局|命局|本命|性格|先天|底色", cleaned):
        return "none"
    return default


_QUESTION_TIME_RE = re.compile(
    r"今天|今晚|明天|后天|昨天|最近|近期|这阵子|这几天|这周|本周|下周|周末|这周末|这个月|本月|下个月|上半年|下半年|(?:这|近|未来)?半年内|这半年|今年|明年|后年|明后年|未来|几年|两年|三年|五年|十年|这辈子|一辈子|一生|终身|终生|晚年|中年|大运|流年|202[5-9]|203\d|什么时候|何时|啥时候|多久|几月|几天|几号|哪天|哪一天|年底|开春|冬至|立春|清明|秋分|夏至|节气|过年|春节|此刻|此时|当下|眼下|马上|立刻|刚才|刚刚|半小时前|十分钟前"
)
_NEG_CLAUSE_STRIP_RE = re.compile(
    r"(?:不问|不是问|不是关于|不是给我|别提|别看|别算|别聊|别拿|别跟我(?:扯|提|谈|说)|不要|不用|不想看|不想排|并非|无关|根本不想)[^，。；！？,\n]{0,14}"
)
_QUESTION_STAGE_RE = re.compile(
    r"单身(?!公寓)|母胎|恋爱|已婚|领证|离婚|分手|暧昧|在职|离职|待业|失业|被裁|裁员|优化|辞职|辞掉|跳槽|打工人|创业|学生|备考|谈婚论嫁|合伙|冷战|租房|出租屋|新租|订婚|二胎|坐月子|刚生完|考研|考公|读博|博士|硕士|面试|三面|终面|毕业|试用期|实习|读研|大三|大四|高三|空窗|开店|手里有|offer|换工作|工作.{0,3}年|处了.{0,3}年|认识.{0,3}年|住了.{0,3}年|\d{2}岁|[二三四五]十.?岁|预产期|怀孕|转行|小公司|卡里|存款|赔光|单身公寓|老破小|招录|进面|二战|三战|刚毕业|投简历|部门重组|体制内|坐班|新招.{0,4}助理|刚领红本本|背着?房贷|拖欠.{0,6}款|休学|法考|备战|老东家|返聘|招录线|擦边"
)
_EXPLICIT_DECISION_RE = re.compile(r"二选一|选哪个|选哪边|选哪家|去还是留|留还是走|还是[选去留做买投打]|值不值得还是")


def make_row(
    text: str,
    method: str,
    topic: str,
    framework: str,
    *,
    relationship: str = "general",
    time_intent: str = "none",
    has_stage: bool | None = None,
    has_time: bool | None = None,
    interaction_mode: str | None = None,
    emotional_tone: str = "",
    bt: str = "not_provided",
    trad: str = "any",
    depth: str = "standard",
    has_manual_cast: bool = False,
    has_house_facing: bool = False,
    weight: float = 1.0,
    source: str = "synthetic",
    cluster_id: str | None = None,
) -> dict[str, Any]:
    if not emotional_tone:
        emotional_tone = _infer_emotional_tone(text)
    assert method in METHOD_SET, f"Invalid method: {method}"
    assert topic in TOPIC_SET, f"Invalid topic: {topic}"
    assert framework in FRAMEWORK_SET, f"Invalid framework: {framework}"
    assert relationship in REL_SET, f"Invalid relationship: {relationship}"
    assert time_intent in TIME_SET, f"Invalid time_intent: {time_intent}"
    assert emotional_tone in TONE_SET, f"Invalid emotional_tone: {emotional_tone}"
    if has_stage is None:
        clean_for_stage = _NEG_CLAUSE_STRIP_RE.sub(" ", text)
        has_stage = bool(_QUESTION_STAGE_RE.search(clean_for_stage))
    if has_time is None:
        has_time = bool(_QUESTION_TIME_RE.search(text))
    if interaction_mode is None:
        if method.endswith("-synastry") or relationship != "general":
            interaction_mode = "two_person"
        elif method in {
            "bazi", "ziwei", "bazi-ziwei", "astrolabe", "qizheng", "vedic", "suyao",
            "human-design", "maya", "qimen-lifetime", "minglu", "bazi-reverse",
            "astrolabe-range", "qizheng-range",
        }:
            interaction_mode = "single_natal"
        else:
            interaction_mode = "single_event"
    return {
        "text": text.strip(),
        "method": method,
        "topic": topic,
        "framework": framework,
        "relationship": relationship,
        "time_intent": time_intent,
        "has_stage": has_stage,
        "has_time": has_time,
        "interaction_mode": interaction_mode,
        "emotional_tone": emotional_tone,
        "bt": bt,
        "trad": trad,
        "depth": depth,
        "has_manual_cast": has_manual_cast,
        "has_house_facing": has_house_facing,
        "weight": weight,
        "source": source,
        "cluster_id": cluster_id or hashlib.md5(text.strip().encode()).hexdigest()[:12],
    }


def extract_inspiration_samples(rng: random.Random) -> list[dict[str, Any]]:
    """Convert inspiration library JSONs into multi-task training items."""
    data = {
        key: json.loads((INSPIRATION_DIR / f"{key}.json").read_text(encoding="utf-8"))
        for key in ("matter", "natal", "compatibility", "methods")
    }
    samples: list[dict[str, Any]] = []

    sec_topic_fw: dict[str, tuple[str, str, str]] = {
        "matter-life": ("decision", "decision-ab", "medium_term"),
        "matter-cycles": ("general", "period-roadmap", "short_term"),
        "matter-daily": ("general", "event-verdict", "instant_event"),
        "matter-competition": ("shiye", "event-verdict", "short_term"),
        "matter-timing": ("general", "period-roadmap", "short_term"),
        "matter-single": ("ganqing", "event-verdict", "short_term"),
        "matter-crush": ("ganqing", "relationship-diagnosis", "short_term"),
        "matter-relationship": ("ganqing", "relationship-diagnosis", "short_term"),
        "matter-marriage-crisis": ("ganqing", "crisis-remedy", "short_term"),
        "matter-breakup": ("ganqing", "crisis-remedy", "short_term"),
        "matter-career": ("shiye", "event-verdict", "short_term"),
        "matter-workplace": ("shiye", "crisis-remedy", "short_term"),
        "matter-business": ("caifu", "decision-ab", "medium_term"),
        "matter-creative": ("shiye", "period-roadmap", "short_term"),
        "matter-retirement": ("shiye", "period-roadmap", "lifetime"),
        "matter-money": ("caifu", "event-verdict", "short_term"),
        "matter-debt": ("caifu", "crisis-remedy", "short_term"),
        "matter-protection": ("caifu", "crisis-remedy", "medium_term"),
        "matter-contract": ("litigation", "crisis-remedy", "short_term"),
        "matter-study": ("academic", "event-verdict", "short_term"),
        "matter-admin": ("shiye", "event-verdict", "short_term"),
        "matter-digital": ("general", "event-verdict", "instant_event"),
        "matter-family": ("family", "relationship-diagnosis", "short_term"),
        "matter-elder": ("family", "crisis-remedy", "medium_term"),
        "matter-children": ("family", "natal-panorama", "medium_term"),
        "matter-home": ("house", "space-layout", "short_term"),
        "matter-wellbeing": ("guaishen", "crisis-remedy", "short_term"),
        "matter-mind": ("guaishen", "crisis-remedy", "short_term"),
        "matter-safety": ("guaishen", "crisis-remedy", "short_term"),
        "matter-reputation": ("social", "crisis-remedy", "short_term"),
        "matter-image": ("social", "period-roadmap", "short_term"),
        "matter-travel": ("travel", "event-verdict", "short_term"),
        "matter-vehicle": ("travel", "event-verdict", "short_term"),
        "matter-social": ("social", "relationship-diagnosis", "short_term"),
        "matter-lost": ("lost", "event-verdict", "instant_event"),
        "matter-tradition": ("general", "event-verdict", "instant_event"),
        "matter-luck-misc": ("general", "event-verdict", "instant_event"),
    }

    div_pool = [
        ("liuyao", "eastern", "standard"),
        ("meihua", "eastern", "quick"),
        ("qimen", "eastern", "deep"),
        ("liuren", "eastern", "deep"),
        ("xiaoliuren", "eastern", "quick"),
        ("jinkoujue", "eastern", "quick"),
        ("tarot", "western_cards", "standard"),
        ("lenormand", "western_cards", "quick"),
        ("ssgw", "folk_signs", "quick"),
        ("sanshan-shengbei", "folk_signs", "quick"),
        ("runes", "western_cards", "quick"),
        ("ziwei-cards", "eastern", "quick"),
        ("yapai", "eastern", "quick"),
        ("horary", "western_cards", "standard"),
    ]

    for cat in data["matter"]:
        for sec in cat["sections"]:
            sec_id = sec["id"]
            topic, fw, t_intent = sec_topic_fw.get(sec_id, ("general", "event-verdict", "short_term"))
            for item in sec["items"]:
                title, q = item[0], item[1]
                if "失物" in sec_id or "找" in title:
                    m, trad, depth = rng.choice([("xiaoliuren", "eastern", "quick"), ("liuyao", "eastern", "standard"), ("horary", "western_cards", "standard"), ("meihua", "eastern", "quick")])
                elif "心理" in q or "情绪" in q or "态度" in q or "冷战" in sec_id:
                    m, trad, depth = rng.choice([("tarot", "western_cards", "standard"), ("liuyao", "eastern", "standard"), ("runes", "western_cards", "quick")])
                elif "竞标" in q or "博弈" in q or "二选一" in title:
                    m, trad, depth = rng.choice([("qimen", "eastern", "deep"), ("liuyao", "eastern", "standard")])
                elif "居" in sec_id or "房" in title:
                    m, trad, depth = rng.choice([("residential", "eastern", "deep"), ("bazhai", "eastern", "standard"), ("liuyao", "eastern", "standard")])
                else:
                    m, trad, depth = rng.choice(div_pool)

                has_time = bool(_QUESTION_TIME_RE.search(q))
                has_stage = bool(_QUESTION_STAGE_RE.search(_NEG_CLAUSE_STRIP_RE.sub(" ", q)))
                fw_use = "decision-ab" if _EXPLICIT_DECISION_RE.search(q) else fw
                samples.append(make_row(
                    q, m, topic, fw_use,
                    time_intent="instant_event" if "今天" in q or "今晚" in q else ("none" if not has_time else t_intent),
                    has_stage=has_stage, has_time=has_time,
                    interaction_mode="two_person" if re.search(r"对方|我们|伴侣|冷战|复合", q) else "single_event",
                    bt="not_provided", trad=trad, depth=depth,
                    weight=1.5, source="inspiration_matter", cluster_id=f"insp:{sec_id}:{title}",
                ))

    natal_sec_map = {
        "natal-overview-sec": ("general", "natal-panorama", "lifetime"),
        "natal-personality-sec": ("general", "natal-panorama", "lifetime"),
        "natal-career-sec": ("shiye", "natal-panorama", "lifetime"),
        "natal-wealth-sec": ("caifu", "natal-panorama", "lifetime"),
        "natal-love-sec": ("ganqing", "natal-panorama", "lifetime"),
        "natal-origin-sec": ("family", "natal-panorama", "lifetime"),
        "natal-study-sec": ("academic", "natal-panorama", "lifetime"),
        "natal-growth-sec": ("general", "natal-panorama", "lifetime"),
        "natal-cycles-sec": ("general", "period-roadmap", "medium_term"),
        "natal-later-sec": ("general", "period-roadmap", "lifetime"),
        "natal-body-sec": ("guaishen", "crisis-remedy", "lifetime"),
        "natal-risk-sec": ("litigation", "crisis-remedy", "lifetime"),
        "natal-network-sec": ("social", "natal-panorama", "lifetime"),
        "natal-env-sec": ("travel", "natal-panorama", "lifetime"),
    }
    natal_pool = [
        ("bazi", "exact", "eastern", "standard"),
        ("ziwei", "exact", "eastern", "standard"),
        ("bazi-ziwei", "exact", "eastern", "deep"),
        ("astrolabe", "exact", "western_cards", "deep"),
        ("qizheng", "exact", "eastern", "deep"),
        ("vedic", "exact", "western_cards", "deep"),
        ("human-design", "exact", "western_cards", "standard"),
        ("maya", "not_provided", "western_cards", "standard"),
        ("qimen-lifetime", "exact", "eastern", "deep"),
    ]
    for cat in data["natal"]:
        for sec in cat["sections"]:
            topic, fw, t_intent = natal_sec_map.get(sec["id"], ("general", "natal-panorama", "lifetime"))
            for item in sec["items"]:
                title, q = item[0], item[1]
                m, bt, trad, depth = rng.choice(natal_pool)
                prefix = rng.choice(["1994年6月12日上午10点，", "1996-03-18 14:20 上海，", "女 1998年8月8日 成都，", ""])
                samples.append(make_row(
                    f"{prefix}{q}", m, topic, fw,
                    time_intent=t_intent, has_stage=None, has_time=bool(_QUESTION_TIME_RE.search(q)),
                    interaction_mode="single_natal",
                    bt=bt if prefix else "not_provided", trad=trad, depth=depth,
                    weight=1.5, source="inspiration_natal", cluster_id=f"insp:{sec['id']}:{title}",
                ))

    for cat in data["compatibility"]:
        rel = cat["id"]
        topic = "ganqing" if rel == "marriage" else ("career" if rel in ("career", "workplace") else "family")
        if topic == "career":
            topic = "shiye"
        for sec in cat["sections"]:
            for item in sec["items"]:
                title, q = item[0], item[1]
                m, trad = rng.choice([
                    ("bazi-synastry", "eastern"),
                    ("ziwei-synastry", "eastern"),
                    ("astrolabe-synastry", "western_cards"),
                    ("suyao", "eastern"),
                ])
                samples.append(make_row(
                    q, m, topic, "relationship-diagnosis",
                    relationship=rel, time_intent=_infer_text_time_intent(q, "none"),
                    has_stage=None, has_time=bool(_QUESTION_TIME_RE.search(q)),
                    interaction_mode="two_person",
                    bt="exact", trad=trad, depth="standard",
                    weight=1.8, source="inspiration_compat", cluster_id=f"insp:compat:{rel}:{title}",
                ))

    method_meta_map = {
        "vedic": ("general", "natal-panorama", "lifetime", "exact", "western_cards", "deep"),
        "suyao": ("ganqing", "relationship-diagnosis", "none", "exact", "eastern", "standard"),
        "human-design": ("shiye", "natal-panorama", "lifetime", "exact", "western_cards", "standard"),
        "maya": ("general", "natal-panorama", "none", "not_provided", "western_cards", "standard"),
        "horary": ("general", "event-verdict", "short_term", "not_provided", "western_cards", "standard"),
        "runes": ("general", "event-verdict", "short_term", "not_provided", "western_cards", "quick"),
        "ziwei-cards": ("general", "event-verdict", "short_term", "not_provided", "eastern", "quick"),
        "yapai": ("general", "event-verdict", "short_term", "not_provided", "eastern", "quick"),
        "sanshan-shengbei": ("general", "event-verdict", "short_term", "not_provided", "folk_signs", "quick"),
        "bazi": ("general", "natal-panorama", "lifetime", "exact", "eastern", "standard"),
        "ziwei": ("general", "natal-panorama", "lifetime", "exact", "eastern", "standard"),
        "bazi-ziwei": ("general", "natal-panorama", "lifetime", "exact", "eastern", "deep"),
        "astrolabe": ("general", "natal-panorama", "lifetime", "exact", "western_cards", "deep"),
        "qizheng": ("general", "natal-panorama", "lifetime", "exact", "eastern", "deep"),
        "qimen-lifetime": ("shiye", "natal-panorama", "lifetime", "exact", "eastern", "deep"),
        "qimen": ("decision", "decision-ab", "short_term", "not_provided", "eastern", "deep"),
        "liuren": ("social", "crisis-remedy", "short_term", "not_provided", "eastern", "deep"),
        "jinkoujue": ("general", "event-verdict", "instant_event", "not_provided", "eastern", "quick"),
        "xiaoliuren": ("general", "event-verdict", "instant_event", "not_provided", "eastern", "quick"),
        "meihua": ("general", "event-verdict", "short_term", "not_provided", "eastern", "quick"),
        "liuyao": ("general", "event-verdict", "short_term", "not_provided", "eastern", "standard"),
        "tarot": ("ganqing", "relationship-diagnosis", "short_term", "not_provided", "western_cards", "standard"),
        "lenormand": ("shiye", "event-verdict", "short_term", "not_provided", "western_cards", "quick"),
        "ssgw": ("general", "event-verdict", "short_term", "not_provided", "folk_signs", "quick"),
        "zhuge": ("general", "event-verdict", "short_term", "not_provided", "folk_signs", "quick"),
        "almanac": ("house", "space-layout", "short_term", "not_provided", "eastern", "quick"),
        "bazhai": ("house", "space-layout", "none", "exact", "eastern", "standard"),
        "xuankong": ("house", "space-layout", "short_term", "not_provided", "eastern", "deep"),
        "residential": ("house", "space-layout", "none", "exact", "eastern", "deep"),
        "chinese-name": ("general", "naming-aesthetic", "none", "not_provided", "eastern", "standard"),
        "chinese-naming": ("family", "naming-aesthetic", "none", "not_provided", "eastern", "standard"),
        "number-energy": ("caifu", "event-verdict", "none", "not_provided", "eastern", "quick"),
        "taiyi": ("general", "period-roadmap", "medium_term", "not_provided", "eastern", "deep"),
        "huangji-jingshi": ("general", "period-roadmap", "medium_term", "not_provided", "eastern", "deep"),
        "wuyun-liuqi": ("guaishen", "period-roadmap", "medium_term", "not_provided", "eastern", "deep"),
        "minglu": ("general", "natal-panorama", "lifetime", "exact", "eastern", "deep"),
        "fortune": ("general", "period-roadmap", "short_term", "exact", "eastern", "standard"),
        "instant": ("general", "event-verdict", "instant_event", "not_provided", "eastern", "quick"),
        "random-divination": ("general", "event-verdict", "instant_event", "not_provided", "eastern", "quick"),
        "zhouyi": ("general", "event-verdict", "none", "not_provided", "eastern", "standard"),
        "calendar": ("general", "period-roadmap", "none", "not_provided", "eastern", "quick"),
        "character-query": ("general", "naming-aesthetic", "none", "not_provided", "eastern", "quick"),
        "bazi-reverse": ("general", "natal-panorama", "none", "not_provided", "eastern", "standard"),
        "astrolabe-range": ("general", "natal-panorama", "lifetime", "not_provided", "western_cards", "standard"),
        "qizheng-range": ("general", "natal-panorama", "lifetime", "not_provided", "eastern", "standard"),
    }
    for m, block in data["methods"].items():
        if m not in METHOD_SET or m not in method_meta_map:
            continue
        topic, fw, _t_intent, bt, trad, depth = method_meta_map[m]
        for sec in block.get("sections", []):
            for item in sec.get("items", []):
                title, q = item[0], item[1]
                inferred_ti = _infer_text_time_intent(q, "none")
                if inferred_ti == "none" and m in {"taiyi", "huangji-jingshi", "wuyun-liuqi"}:
                    inferred_ti = "medium_term"
                samples.append(make_row(
                    q, m, topic, fw,
                    time_intent=inferred_ti, has_stage=None, has_time=bool(_QUESTION_TIME_RE.search(q)),
                    bt=bt, trad=trad, depth=depth,
                    weight=1.8, source="inspiration_method", cluster_id=f"insp:method:{m}:{title}",
                ))
    return samples


def generate_combinatorial_samples(rng: random.Random) -> list[dict[str, Any]]:
    """Rich multi-task combinatorial generator covering all 48 methods and all 8 heads."""
    out: list[dict[str, Any]] = []

    def emit(
        templates: list[str],
        method: str,
        topic: str,
        framework: str,
        *,
        rel: str = "general",
        time_intent: str = "none",
        has_stage: bool | None = None,
        has_time: bool | None = None,
        interaction_mode: str | None = None,
        emotional_tone: str = "",
        bt: str = "not_provided",
        trad: str = "any",
        depth: str = "standard",
        has_manual_cast: bool = False,
        has_house_facing: bool = False,
        weight: float = 1.0,
        cluster_prefix: str = "comb",
    ) -> None:
        for idx, text in enumerate(templates):
            out.append(make_row(
                text, method, topic, framework,
                relationship=rel, time_intent=time_intent,
                has_stage=has_stage, has_time=has_time,
                interaction_mode=interaction_mode, emotional_tone=emotional_tone,
                bt=bt, trad=trad, depth=depth,
                has_manual_cast=has_manual_cast, has_house_facing=has_house_facing,
                weight=weight, source="combinatorial",
                cluster_id=f"{cluster_prefix}:{method}:{idx // 2}",
            ))

    # --- 1. The 9 methods that previously had NO weights ---
    emit([
        "用印度占星帮我排一下D1和D9九分盘，看下现在的Vimshottari达莎大运走势",
        "想用恒星黄道整宫制看我月亮星座和二十七月宿，顺便查当前大运主星",
        "1993年7月19日凌晨3点半杭州出生，帮我算印占里的Yogakaraka和婚姻D9盘",
        "不看西洋回归黄道，我想用吠陀占星查这几年土星大运对事业的影响",
        "印占里说我有煞格，帮我排一下恒星黄道的本命和当前中运",
        "用Jyotish排盘看下我这辈子财运格局和木星Dasha什么时候开启",
        "想用印度占星看下2027年转运窗口，出生1995年10月3日早上8点南京",
        "听说吠陀占星看分盘很准，帮我算D10事业盘和未来三年运势",
    ], "vedic", "shiye", "natal-panorama", time_intent="lifetime", bt="exact", trad="western_cards", depth="deep", weight=1.6)
    out[-6]["topic"] = "ganqing"
    out[-5]["time_intent"] = "medium_term"
    out[-3]["topic"] = "caifu"
    out[-2]["topic"] = "general"
    out[-2]["time_intent"] = "medium_term"
    out[-1]["time_intent"] = "medium_term"

    emit([
        "用宿曜占星查一下我是二十七宿里的哪一宿，今天值日星曜顺不顺",
        "1994年5月2日和1995年11月8日，用三九秘法看我们是安坏关系还是荣亲关系？",
        "查一下我和男朋友在《宿曜经》里是什么星宿配对，算近距离还是远距离危成？",
        "想知道我本命二十七月宿的秉性天赋，以及和闺蜜是不是友衰关系",
        "不排八字，就想用唐代密教星宿法查两个人的宿曜主客互动",
        "我是1997年9月14日生，帮我排宿曜盘看看平时适合跟哪类星宿合作",
        "查下我和合伙人的二十七宿关系，是荣亲还是业胎？",
        "用宿曜看下最近感情关系里为什么总觉得被对方拿捏，是不是安坏宿缘",
    ], "suyao", "ganqing", "relationship-diagnosis", rel="marriage", time_intent="none", interaction_mode="two_person", bt="exact", trad="eastern", depth="standard", weight=1.6)
    out[-8] = make_row("用宿曜占星查一下我是二十七宿里的哪一宿，今天值日星曜顺不顺", "suyao", "general", "event-verdict", relationship="general", time_intent="instant_event", interaction_mode="single_event", bt="not_provided", trad="eastern", depth="quick", weight=1.6, cluster_id="comb:suyao:0")
    out[-5]["topic"] = "social"
    out[-5]["relationship"] = "friendship"
    out[-4]["topic"] = "general"
    out[-4]["relationship"] = "general"
    out[-3] = make_row("我是1997年9月14日生，帮我排宿曜盘看看平时适合跟哪类星宿合作", "suyao", "shiye", "natal-panorama", relationship="general", time_intent="lifetime", interaction_mode="single_natal", bt="exact", trad="eastern", depth="standard", weight=1.6, cluster_id="comb:suyao:2")
    out[-2]["topic"] = "shiye"
    out[-2]["relationship"] = "career"

    emit([
        "帮我算一下人类图，我想知道我是生产者、投射者还是显示者？内在权威是什么？",
        "1992年4月21日16:10武汉生，排个Human Design看看九大中心哪些有定义、有哪些通道",
        "刚接触人类图，想看我设计日期回溯88度后的类型策略和人生角色（比如4/6或1/3）",
        "为什么我工作总是很消耗？想用人类图看我是不是投射者、等待邀请才对",
        "不用八字紫微，我想看自己九大能量中心有没有空白情绪中心、是不是荐骨权威",
        "帮我看下人类图里的36条通道，我适合自由职业还是在大团队里协作",
        "我和伴侣都是1995年生，想看两个人的人类图合图是不是形成9-0互补",
        "查一下我的基因天命/人类图轮廓，我平时做决定总是犹豫该靠直觉还是等情绪清明",
    ], "human-design", "shiye", "natal-panorama", time_intent="lifetime", bt="exact", trad="western_cards", depth="standard", weight=1.6)
    out[-2] = make_row("我和伴侣都是1995年生，想看两个人的人类图合图是不是形成9-0互补", "human-design", "ganqing", "relationship-diagnosis", relationship="marriage", time_intent="none", interaction_mode="two_person", bt="exact", trad="western_cards", depth="standard", weight=1.6, cluster_id="comb:human-design:3")
    out[-1]["topic"] = "decision"
    out[-1]["emotional_tone"] = "anxious"

    emit([
        "帮我查下我的玛雅历星系印记Kin是多少？是什么太阳图腾和银河音调？",
        "1996年12月3日出生，算一下卓尔金历里的波符主线和五方神谕",
        "想用玛雅Dreamspell看看今天宇宙能量流日适合做什么、我是黄太阳还是蓝猴",
        "查下我和对象在玛雅历里的合盘Kin，看看是不是彼此的支持/挑战神谕",
        "我最近总觉得不在自己节奏上，想看玛雅印记的天赋图腾和引导力量提醒",
        "不用时辰，只凭1999年2月14日公历生日算玛雅13月亮历星系印记",
        "好奇测测我的玛雅Kin图腾，看看我是哪一条波符、性格主旋律是什么",
        "帮我算一下我和合伙人的玛雅合盘能量共振",
    ], "maya", "general", "natal-panorama", time_intent="none", emotional_tone="exploratory", bt="not_provided", trad="western_cards", depth="standard", weight=1.6)
    out[-6]["framework"] = "period-roadmap"
    out[-6]["time_intent"] = "instant_event"
    out[-6]["interaction_mode"] = "single_event"
    out[-5] = make_row("查下我和对象在玛雅历里的合盘Kin，看看是不是彼此的支持/挑战神谕", "maya", "ganqing", "relationship-diagnosis", relationship="marriage", time_intent="none", interaction_mode="two_person", emotional_tone="exploratory", bt="not_provided", trad="western_cards", depth="standard", weight=1.6, cluster_id="comb:maya:1")
    out[-1] = make_row("帮我算一下我和合伙人的玛雅合盘能量共振", "maya", "shiye", "relationship-diagnosis", relationship="career", time_intent="none", interaction_mode="two_person", emotional_tone="neutral", bt="not_provided", trad="western_cards", depth="standard", weight=1.6, cluster_id="comb:maya:3")

    emit([
        "去三山国王庙里掷筶，帮我在手机上做一次三山圣筶看看神明给不给圣杯",
        "想用传统潮汕三山四筶问下今年家里老人手术平不平安，现在掷杯起巡境局",
        "心里好慌，想掷筊问一下妈祖/三山国王这件事能不能推进，看看是不是圣筊",
        "不想抽签诗也不想看复杂盘，就想在线掷筶三次看阴杯笑杯还是圣杯",
        "帮我掷三山圣筶，问下下周去谈这笔生意顺不顺利",
        "诚心掷筊起一局81巡境，问感情现在还有没有转机",
    ], "sanshan-shengbei", "general", "event-verdict", time_intent="short_term", bt="not_provided", trad="folk_signs", depth="quick", weight=1.6)
    out[-5]["topic"] = "family"
    out[-5]["emotional_tone"] = "anxious"
    out[-4]["emotional_tone"] = "anxious"
    out[-4]["time_intent"] = "instant_event"
    out[-2]["topic"] = "shiye"
    out[-1]["topic"] = "ganqing"
    out[-1]["time_intent"] = "instant_event"

    emit([
        "想抽一组北欧卢恩符文，看看正逆位给我当前卡住的项目什么行动启示",
        "帮我抽卢恩石头符文（Elder Futhark），最近很迷茫想看内在心理指引",
        "不抽塔罗了，用北欧古符文三枚阵测一下下个月跳槽的阻力与建议",
        "刚在心里默念了一个问题，随机抽取Runes看看是不是不可逆符文、要注意什么",
        "最近感情冷战很内耗，抽一枚卢恩符文给点直白的破局提醒",
        "好奇体验下北欧卢恩符文占卜，看看我今天工作沟通要注意什么",
    ], "runes", "shiye", "event-verdict", time_intent="short_term", bt="not_provided", trad="western_cards", depth="quick", weight=1.6)
    out[-5]["topic"] = "general"
    out[-5]["framework"] = "crisis-remedy"
    out[-5]["emotional_tone"] = "anxious"
    out[-2] = make_row("最近感情冷战很内耗，抽一枚卢恩符文给点直白的破局提醒", "runes", "ganqing", "crisis-remedy", relationship="marriage", time_intent="short_term", interaction_mode="two_person", emotional_tone="anxious", bt="not_provided", trad="western_cards", depth="quick", weight=1.6, cluster_id="comb:runes:2")
    out[-1]["emotional_tone"] = "exploratory"
    out[-1]["time_intent"] = "instant_event"

    emit([
        "不想排复杂出生盘，用紫微牌28星曜抽三张看看这次面试结果怎么样",
        "帮我抽取紫微星卡牌阵，结合占时四化看他最近对我态度为什么变冷淡了",
        "想用紫微十四主星卡牌占卜，测测下个月有没有偏财运和贵人助力",
        "刚刚随机抽了紫微牌，看看化忌和杀破狼组合在我当前工作困境里怎么解",
        "没生辰但喜欢紫微星曜体系，抽几张紫微占卜牌看看这件事成不成",
        "用紫微牌阵看看我和合伙人接下来三个月的磨合走向",
    ], "ziwei-cards", "shiye", "event-verdict", time_intent="short_term", bt="not_provided", trad="eastern", depth="quick", weight=1.6)
    out[-5] = make_row("帮我抽取紫微星卡牌阵，结合占时四化看他最近对我态度为什么变冷淡了", "ziwei-cards", "ganqing", "relationship-diagnosis", relationship="marriage", time_intent="short_term", interaction_mode="two_person", bt="not_provided", trad="eastern", depth="quick", weight=1.6, cluster_id="comb:ziwei-cards:0")
    out[-4]["topic"] = "caifu"
    out[-3]["framework"] = "crisis-remedy"
    out[-2]["topic"] = "general"
    out[-1] = make_row("用紫微牌阵看看我和合伙人接下来三个月的磨合走向", "ziwei-cards", "shiye", "relationship-diagnosis", relationship="career", time_intent="short_term", interaction_mode="two_person", bt="not_provided", trad="eastern", depth="quick", weight=1.6, cluster_id="comb:ziwei-cards:2")

    emit([
        "用传统清代32张牙牌神数占一局，看看眼前这件烦心事的助力与阻碍",
        "想用牙牌/天九骨牌古法三轮计开测下这笔投资能不能回本",
        "听说参禅图谱牙牌很灵，免生辰帮我抽一副牙牌看看近期财运和贵人",
        "不用时辰，用传统骨牌占卜测下明天去谈合作顺不顺",
        "抽牙牌看看我目前卡在瓶颈期的事业有没有破局转机",
        "用牙牌神数看看丢的文件今天还能不能找回来",
    ], "yapai", "caifu", "event-verdict", time_intent="short_term", bt="not_provided", trad="eastern", depth="quick", weight=1.6)
    out[-6]["topic"] = "general"
    out[-3]["topic"] = "shiye"
    out[-3]["time_intent"] = "instant_event"
    out[-2]["topic"] = "shiye"
    out[-2]["framework"] = "crisis-remedy"
    out[-1]["topic"] = "lost"
    out[-1]["time_intent"] = "instant_event"
    out[-1]["emotional_tone"] = "urgent_crisis"

    horary_rows = [
        ("猫刚才偷跑出去了急死我了！按现在时刻排一个古典卜卦占星（Horary）看往哪边找", "lost", "event-verdict", "general", "instant_event", "single_event", "urgent_crisis"),
        ("不想用六爻，用William Lilly古典卜卦星盘看下1宫主和7宫主入相，他会不会主动联系我", "ganqing", "relationship-diagnosis", "marriage", "instant_event", "two_person", "neutral"),
        ("帮我起一个西方卜卦占星盘，问下周终面的offer拿不拿得到，顺便看审盘警示", "shiye", "event-verdict", "general", "short_term", "single_event", "neutral"),
        ("按当下时间排卜卦星盘，看看2宫主和8宫主互容接纳情况，这笔货款能要回来吗", "caifu", "event-verdict", "general", "short_term", "single_event", "neutral"),
        ("用传统Horary Astrology看朋友借钱什么时候还，是不是有月亮空亡", "caifu", "event-verdict", "general", "short_term", "single_event", "neutral"),
        ("帮我起个古典卜卦盘看今天赶飞机会不会误机", "travel", "event-verdict", "general", "instant_event", "single_event", "anxious"),
    ]
    for h_idx, (h_txt, h_top, h_fw, h_rel, h_ti, h_im, h_tone) in enumerate(horary_rows):
        out.append(make_row(
            h_txt, "horary", h_top, h_fw,
            relationship=h_rel, time_intent=h_ti, interaction_mode=h_im,
            emotional_tone=h_tone, bt="not_provided", trad="western_cards",
            depth="standard", weight=1.6, cluster_id=f"comb:horary:{h_idx // 2}",
        ))

    # --- 2. Remaining methods & confused boundaries ---
    emit([
        "按现在这一刻的真实天象起一个即时盘，记录当下大事起心动的气象",
        "帮我按此刻北京上海时间起个即时星盘/即时八字看看当下气场节点",
        "用即时起盘功能把刚才突然签约那一刻的时盘存下来做观察",
        "按2026年5月20日上午10点18分这个瞬间起个即时盘",
    ], "instant", "general", "event-verdict", time_intent="instant_event", bt="not_provided", trad="any", depth="quick", weight=1.4)

    emit([
        "这么多占卜方法我不知道选哪个，你帮我随机抽一个顺手的直接起一卦吧",
        "选择困难症犯了，来个占卜盲盒，交给缘分随便挑一门给我算一下近期运势",
        "随便随机起一卦，问下今天去见那个难缠客户顺不顺利",
        "不想挑术数了，系统随机选一种免生辰占卜帮我测测这周心态",
    ], "random-divination", "general", "event-verdict", time_intent="instant_event", emotional_tone="exploratory", bt="not_provided", trad="any", depth="quick", weight=1.4)

    emit([
        "查一下2026年冬至和2027年立春精确到秒的交节时间",
        "乌鲁木齐当地时间下午两点半换算成真太阳时是几点几分？",
        "帮我查下2026年8月北京每天的日出日落时间、晨昏蒙影和满月新月时刻",
        "想查一下1998年闰五月十五对应公历是几号，以及当天的儒略日和力学时",
        "查下明年清明节气精确交接时刻和农历对照表",
        "做天文历法换算：成都东经104度现在的真太阳时偏差是多少分钟",
    ], "calendar", "general", "period-roadmap", time_intent="short_term", bt="not_provided", trad="eastern", depth="quick", weight=1.5)

    emit([
        "不要起卦占卜，我只想查阅《周易》第11卦地天泰的卦辞、大象传和六条爻辞原文",
        "帮我搜一下易经里“潜龙勿用”和“飞龙在天”出自哪一卦哪一爻的原文与彖传",
        "查一下《周易》水雷屯卦的初九爻和上六爻原版经文怎么写的",
        "就当词典查《周易》第64卦未济卦的完整卦辞爻辞原文，不需要占卜解卦",
    ], "zhouyi", "general", "natal-panorama", time_intent="none", bt="not_provided", trad="eastern", depth="quick", weight=1.5)

    emit([
        "帮我测下手机尾号8813和6942哪个数字能量磁场更旺正财、没有五鬼绝命",
        "刚提了新车，车牌号 苏E·88M13 和 苏E·19K48 帮我对比一下数字磁场吉凶",
        "看下我现在的门牌号 1409 和办公室座机号是不是容易招小人破财",
        "13812345678 这个手机号的数字能量八星排布怎么样，适合做销售吗",
        "想换个更聚财守财的手机号，看看 13913198672 这组数字好不好",
    ], "number-energy", "caifu", "event-verdict", time_intent="none", bt="not_provided", trad="eastern", depth="quick", weight=1.5)

    emit([
        "不用起整套名字，帮我单查“瑾”字在康熙字典里是几画、五行属什么、本义是什么",
        "想找一批五行属水、康熙笔画在10到14画之间的常用女孩起名汉字",
        "查一下“昱”“昭”“昕”这三个字在字典里的部首、繁体笔画和五行归属",
        "单查一个“蘅”字的读音、字形结构和康熙原义",
    ], "character-query", "general", "naming-aesthetic", time_intent="none", bt="not_provided", trad="eastern", depth="quick", weight=1.5)

    emit([
        "家人给宝宝备选了“沈知微”和“沈书昀”两个名字，帮我评测哪个音形义和五行更好",
        "测测我现在用的名字“张浩然”会不会有谐音问题或烂大街、和生辰合不合",
        "朋友刚改了个艺名叫“林栖”，想分析下这个名字在三才五格和意象上怎么样",
        "已经想好名字叫“陈致远”，不要重新起名，只做姓名打分评测",
    ], "chinese-name", "general", "naming-aesthetic", time_intent="none", bt="not_provided", trad="eastern", depth="standard", weight=1.5)

    emit([
        "下个月男宝宝出生，爸爸姓林，想要稳重大气又不太烂大街的二字新名字",
        "2026年5月出生的女宝姓周，想结合生辰五行从零起几个有《诗经》《楚辞》感觉的名字",
        "成年人想改个响亮好听的笔名或艺名，姓顾，不要太网红风，帮我生成几组方案",
        "家里按辈分中间必须带“承”字，姓宋，男孩起名给几个好听方案",
    ], "chinese-naming", "family", "naming-aesthetic", time_intent="none", bt="not_provided", trad="eastern", depth="standard", weight=1.5)
    out[-2]["topic"] = "general"
    out[-2]["has_time"] = False

    emit([
        "只知道老家族谱红纸上写着四柱干支 甲戌 丙寅 辛卯 戊子，想反推出对应的公历出生年月日",
        "朋友发了一组八字干支 壬寅 癸卯 丙午 庚寅，帮我倒推这大概是哪一年哪一天出生的",
        "不知道公历生日，手里只有四柱 丁卯 壬寅 戊辰 辛酉，能先反推还原出生日期吗",
        "干支反查出生日期：庚子 己卯 乙未 丁亥 大概在1960到2020年之间哪天",
    ], "bazi-reverse", "general", "natal-panorama", time_intent="none", bt="unknown", trad="eastern", depth="standard", weight=1.5)

    emit([
        "1994年6月12日只记得是上午9点到11点之间在广州生的，想排七政四余怕命宫宿度飘了",
        "不记得具体几分，只知道1990年8月18日晚上7点到9点在西安出生，想用果老星宗范围排查下",
        "七政四余出生范围排查：下午3点到5点之间重庆出生，看哪个时段命度最好",
    ], "qizheng-range", "general", "natal-panorama", time_intent="lifetime", bt="range", trad="eastern", depth="deep", weight=1.6)

    emit([
        "我只记得是1995年3月9日凌晨2点到4点在成都出生，怕上升星座卡在边界，帮我做西洋星盘区间对比",
        "出生时间大概在晚上8点半到10点之间，想用西洋星盘范围扫描看宫主星怎么变",
        "不确定几分生的，在1998年11月2日早上7:00-9:00范围排查下西洋本命上升点",
    ], "astrolabe-range", "general", "natal-panorama", time_intent="lifetime", bt="range", trad="western_cards", depth="deep", weight=1.6)

    emit([
        "1992年5月18日14:25上海生，帮我排一下中国古法真天文星盘七政四余看二十八宿度和洞微行限",
        "想用果老星宗看看命盘里的恩难仇用和十干化曜，对今年事业升迁有帮助吗",
        "排出我的七政四余命盘，看罗睺计都月孛落宫和今年流曜引动",
    ], "qizheng", "shiye", "natal-panorama", time_intent="medium_term", bt="exact", trad="eastern", depth="deep", weight=1.4)

    emit([
        "1991年9月3日早上8点15北京男，想同时排出八字和紫微斗数双盘交叉印证看一生格局",
        "别只看单盘了，用八字紫微合参对照一下我天生适合体制内还是出来单干",
        "帮我用传统双体系合参看下未来五年事业财运和婚姻正缘窗口",
    ], "bazi-ziwei", "shiye", "natal-panorama", time_intent="medium_term", bt="exact", trad="eastern", depth="deep", weight=1.4)

    emit([
        "我想一次性把八字、紫微、西洋星盘和八宅命卦全生成一份最全的个人命理总档案留着慢慢看",
        "帮我做一份综合个人命录总报告，包含性格、事业、感情和居住吉利方位",
        "1995年7月7日11:20男杭州，生成一站式个人命理全书总览",
    ], "minglu", "general", "natal-panorama", time_intent="lifetime", bt="exact", trad="eastern", depth="deep", weight=1.4)

    emit([
        "不想填生辰，就想随便看看2026年大众通用的流年运势和今天整体运势提醒",
        "查一下今天我的今日运势和本月运势总览，顺便看看今天开运色",
        "看看这周运势节奏和下个月整体运势提示，不想搞太复杂的起卦",
    ], "fortune", "general", "period-roadmap", time_intent="short_term", emotional_tone="exploratory", bt="not_provided", trad="eastern", depth="quick", weight=1.4)

    emit([
        "基于《黄帝内经》五运六气看2026年大环境气候是偏热还是偏湿，普通人脾胃和呼吸系统要注意什么",
        "今年司天在泉和三之气四之气加临怎么样？从五运六气角度给点顺时养生提醒",
        "想看今年岁运是太过还是不及，平时容易上火失眠怎么顺时调养",
    ], "wuyun-liuqi", "guaishen", "period-roadmap", time_intent="medium_term", bt="not_provided", trad="eastern", depth="deep", weight=1.5)

    emit([
        "用邵雍《皇极经世》元会运世查一下2026年值年卦是什么，2024到2033这十年值运卦怎么走",
        "想用皇极经世看下当前时代大势和宏观周期演变，今年走的是不是泽火革",
        "查一下皇极经世六日逐爻和未来几年宏观大势走向",
    ], "huangji-jingshi", "general", "period-roadmap", time_intent="medium_term", bt="not_provided", trad="eastern", depth="deep", weight=1.5)

    emit([
        "用古代三式之首太乙神数排个年计盘，看看今年整体大环境气运和主客算",
        "排一个太乙时计盘，看文昌始击和太乙落宫对我们这次大项目宏观势头利不利",
        "想用太乙神数看下未来一年整体大势是宜进攻还是宜保守",
    ], "taiyi", "shiye", "period-roadmap", time_intent="medium_term", bt="not_provided", trad="eastern", depth="deep", weight=1.5)

    emit([
        "下个月准备搬家入宅，帮我翻老黄历挑两个不冲全家人生肖、没有三娘煞和杨公忌的好日子",
        "新店准备下月中旬开业，用黄历择日选个宜开业求财的黄道吉日",
        "下周装修敲墙动土，查一下这半个月里哪天黄历最吉利、适合几点动工",
        "帮我选个领证结婚的好日子，要避开父母生肖冲克",
    ], "almanac", "house", "space-layout", time_intent="short_term", bt="not_provided", trad="eastern", depth="quick", weight=1.5)
    out[-3]["topic"] = "shiye"
    out[-1]["topic"] = "ganqing"

    emit([
        "1993年女刚租了个朝西的单间，不懂复杂飞星，只用八宅命卦看看自己是东四命还是西四命、床头和书桌朝哪好",
        "我是1989年男，准备买一套坐北朝南的坎宅，用八宅看看财位和伏位在哪个房间",
        "想查下我和主卧门向是不是犯了绝命或五鬼方位，该朝哪个方向睡最稳",
    ], "bazhai", "house", "space-layout", time_intent="none", has_house_facing=True, bt="exact", trad="eastern", depth="standard", weight=1.5)

    emit([
        "家里2018年建的房子罗盘测出来是坐子向午，现在进入九运了想排玄空飞星盘看财位和流年五黄二黑病符",
        "刚买的新房准备装修，知道建房年份和罗盘度数215度有兼向，排玄空飞星看要不要用替卦或城门诀",
        "不看个人命卦，只想用玄空飞星看看2026年流年二黑五黄落在我家哪个方位怎么化解",
    ], "xuankong", "house", "space-layout", time_intent="medium_term", has_house_facing=True, bt="not_provided", trad="eastern", depth="deep", weight=1.5)

    emit([
        "刚买了套2020年建成的新房准备全屋装修，想把一家三口的八宅命卦和房子的玄空飞星合在一起做全面阳宅风水评估",
        "1988年男和1990年女，新房坐北朝南朝东南微兼，想综合看八宅和飞星，主卧书房厨房怎么布局最旺家宅",
        "全屋住宅风水综合诊断：同时参考居住者命卦和房屋建造元运流年飞星",
    ], "residential", "house", "space-layout", time_intent="none", has_house_facing=True, bt="exact", trad="eastern", depth="deep", weight=1.5)

    # --- 3. Multi-head subtle scenarios (negations, implicit relationships, crisis, stages, time_intent) ---
    # 3a. Negation distractors
    emit([
        "不问感情别提桃花！只看我今年下半年换工作跳槽能不能涨薪成功",
        "不是要问工作，别跟我讲事业了，我就想问我和男朋友冷战一周了会不会分手",
        "不用看财运，只想知道家里老人下周这个手术顺不顺利",
        "不是合盘也不是看结婚，我和朋友只是纯合伙开个咖啡店，能一起发财吗",
    ], "liuyao", "shiye", "event-verdict", time_intent="short_term", has_stage=True, bt="not_provided", trad="eastern", depth="standard", weight=2.0, cluster_prefix="neg")
    out[-3] = make_row("不是要问工作，别跟我讲事业了，我就想问我和男朋友冷战一周了会不会分手", "tarot", "ganqing", "crisis-remedy", relationship="marriage", time_intent="short_term", has_stage=True, interaction_mode="two_person", emotional_tone="anxious", trad="western_cards", weight=2.0, cluster_id="neg:2")
    out[-2] = make_row("不用看财运，只想知道家里老人下周这个手术顺不顺利", "liuyao", "family", "event-verdict", time_intent="short_term", has_stage=False, interaction_mode="single_event", emotional_tone="anxious", trad="eastern", weight=2.0, cluster_id="neg:3")
    out[-1] = make_row("不是看谈恋爱！我和大学同学纯合伙开一家设计工作室，八字合不合财？", "bazi-synastry", "caifu", "relationship-diagnosis", relationship="career", time_intent="medium_term", has_stage=True, interaction_mode="two_person", bt="exact", trad="eastern", weight=2.0, cluster_id="neg:4")

    # 3b. Subtle relationship distinctions (10 classes)
    rel_cases = [
        ("和前同事准备一起出来合伙做跨境电商，看我们俩八字搭档顺不顺、容不容易为钱闹掰", "bazi-synastry", "shiye", "career", "medium_term"),
        ("新换的直属女领导天天给我穿小鞋，用紫微合盘看跟这个上司怎么相处才不踩雷", "ziwei-synastry", "shiye", "workplace", "short_term"),
        ("跟老公妈妈同住半年矛盾不断，看我和婆婆的合盘到底卡在哪、怎么维持边界", "bazi-synastry", "family", "inlaws", "short_term"),
        ("大宝明年要小升初了，总觉得沟通不来，想排亲子合盘看怎么引导他学习才有效", "bazi-synastry", "family", "children", "medium_term"),
        ("爸爸最近身体和脾气都变差，想合盘看看怎么照顾年迈父母、缓和代沟", "bazi-synastry", "family", "parents", "short_term"),
        ("亲妹妹借钱一直拖着不还，看看我们亲姐妹的星盘互动是不是我天生总得让着她", "astrolabe-synastry", "family", "siblings", "short_term"),
        ("这个硕士导师带了三个学生，我想看和老师合盘里学术沟通顺不顺、能不能顺利毕业", "astrolabe-synastry", "academic", "mentor", "medium_term"),
        ("认识十年的闺蜜最近突然疏远我了，排个比较盘看我们友情长远走不走得下去", "astrolabe-synastry", "social", "friendship", "medium_term"),
        ("跟那个狮子座男生暧昧快三个月了还没确定关系，合一下盘看他是不是认真想谈恋爱", "astrolabe-synastry", "ganqing", "marriage", "short_term"),
        ("不知道对方和自己具体是什么关系定位，先做个通用双人合盘看看彼此气质互不互补", "bazi-synastry", "general", "general", "none"),
    ]
    for idx, (txt, m, top, r, ti) in enumerate(rel_cases):
        out.append(make_row(
            txt, m, top, "relationship-diagnosis",
            relationship=r, time_intent=ti, has_stage=True,
            interaction_mode="two_person", bt="exact",
            trad="western_cards" if m == "astrolabe-synastry" else "eastern",
            weight=2.0, cluster_id=f"rel_subtle:{idx}",
        ))

    # 3c. Single person mentioning someone else -> MUST NOT be two_person!
    emit([
        "朋友内推我去一家外企，下周二终面能不能顺利拿offer？",
        "同事离职了把烂摊子全甩给我，我这周该直接找老板谈还是先忍着？",
        "闺蜜一直劝我别裸辞，可我现在干得好痛苦，到底该走还是该留？",
        "亲戚介绍了一份国企合同工，但工资低一半，我手里还有个私企offer怎么选？",
        "前任上周突然点赞我朋友圈，我只是想占一卦看看他是不是想回头，没有他生日",
    ], "liuyao", "shiye", "decision-ab", time_intent="short_term", has_stage=True, interaction_mode="single_event", bt="not_provided", trad="eastern", weight=2.0, cluster_prefix="single_mentions_other")
    out[-1] = make_row(
        "前任上周突然点赞我朋友圈，我只是想抽张塔罗看看他现在心里怎么想的，没有他生日",
        "tarot", "ganqing", "event-verdict", time_intent="short_term", has_stage=True,
        interaction_mode="single_event", bt="not_provided", trad="western_cards", weight=2.0, cluster_id="single_mentions_other:last",
    )

    # 3d. High anxiety / urgent crisis / exploratory tones
    emit([
        "最近诸事不顺喝凉水都塞牙，连续失眠半个月快撑不住了，帮我看看什么时候能走出低谷",
        "刚被公司通知优化裁员，房贷下个月还要还，整个人好焦虑好迷茫怎么办",
        "天天精神内耗严重，怀疑自己是不是选错了行，这几年怎么干啥都卡壳",
        "情绪差到极点，和家里人也吵架，感觉快崩溃了求指点怎么破局止损",
    ], "tarot", "shiye", "crisis-remedy", time_intent="short_term", has_stage=True, interaction_mode="single_event", emotional_tone="anxious", bt="not_provided", trad="western_cards", weight=1.8, cluster_prefix="tone_anxious")

    emit([
        "急！半小时前在地铁上把装合同的公文包弄丢了，小六壬快测一下还能不能找回！",
        "明天一早就要开庭打劳资仲裁官司了，心慌得很，占一卦看胜算大不大！",
        "刚才突然收到前合伙人的律师函起诉，用大六壬快看背后是谁在作梗、怎么应对！",
        "今晚航班天气预警可能会取消，现在马上出发去机场赶不赶得上？",
    ], "xiaoliuren", "lost", "crisis-remedy", time_intent="instant_event", has_stage=True, interaction_mode="single_event", emotional_tone="urgent_crisis", bt="not_provided", trad="eastern", depth="quick", weight=1.8, cluster_prefix="tone_urgent")
    out[-3] = make_row("明天一早就要开庭打劳资仲裁官司了，心慌得很，六爻占一卦看胜算大不大！", "liuyao", "litigation", "event-verdict", time_intent="instant_event", has_stage=True, interaction_mode="single_event", emotional_tone="urgent_crisis", trad="eastern", weight=1.8, cluster_id="tone_urgent:2")
    out[-2] = make_row("刚才突然收到前合伙人的律师函起诉，用大六壬快看背后是谁在作梗、怎么应对！", "liuren", "litigation", "crisis-remedy", time_intent="instant_event", has_stage=True, interaction_mode="single_event", emotional_tone="urgent_crisis", trad="eastern", depth="deep", weight=1.8, cluster_id="tone_urgent:3")
    out[-1] = make_row("今晚航班天气预警可能会取消，现在马上出发去机场赶不赶得上？", "xiaoliuren", "travel", "event-verdict", time_intent="instant_event", has_stage=True, interaction_mode="single_event", emotional_tone="urgent_crisis", trad="eastern", depth="quick", weight=1.8, cluster_id="tone_urgent:4")

    # 3e. Pure structured & unknown birth-time dual-track samples
    wild_samples = [
        ("1995-08-12 14:30", "bazi", "general", "natal-panorama", "lifetime", "single_natal", "exact", "any"),
        ("1993年4月5日", "bazi", "general", "natal-panorama", "lifetime", "single_natal", "unknown", "any"),
        ("1993年4月5日 1995年10月1日", "bazi-synastry", "general", "relationship-diagnosis", "none", "two_person", "unknown", "any"),
        ("1994.02.18 09:20 上海", "astrolabe", "general", "natal-panorama", "lifetime", "single_natal", "exact", "western_cards"),
        ("甲戌 丙寅 辛卯 戊子", "bazi-reverse", "general", "natal-panorama", "none", "single_natal", "unknown", "eastern"),
        ("13913198672", "number-energy", "caifu", "event-verdict", "none", "single_event", "not_provided", "eastern"),
        ("浙A·D68139", "number-energy", "caifu", "event-verdict", "none", "single_event", "not_provided", "eastern"),
        ("珩", "character-query", "general", "naming-aesthetic", "none", "single_event", "not_provided", "eastern"),
        ("3, 8, 5", "xiaoliuren", "general", "event-verdict", "instant_event", "single_event", "not_provided", "eastern"),
        ("17, 42", "meihua", "general", "event-verdict", "short_term", "single_event", "not_provided", "eastern"),
    ]
    for idx, (txt, m, top, fw, ti, im, bt, trad) in enumerate(wild_samples):
        out.append(make_row(
            txt, m, top, fw, time_intent=ti, has_stage=False, has_time=False,
            interaction_mode=im, bt=bt, trad=trad, weight=2.0, cluster_id=f"wild:{idx}",
        ))

    # Unknown birth-time dual track (long vs short)
    emit([
        "不知道几点出生的，只知道1992年6月10日公历生日，很想看我一辈子适合做什么行当、大运格局怎么样",
        "家人记不清出生时辰了，只有1995年农历八月十五，想看未来十年大运走势和考时定盘",
        "不知出生时辰，但想用紫微或八字看下我天生财运格局和什么时候遇到正缘",
    ], "bazi-ziwei", "shiye", "natal-panorama", time_intent="lifetime", has_time=True, interaction_mode="single_natal", bt="unknown", trad="eastern", depth="deep", weight=1.8, cluster_prefix="unk_long")

    emit([
        "不知道自己几点生的，就想算下下周三那场重要的投标能不能中",
        "我记不清出生时辰了，但现在急着想知道这笔外债下个月能不能要回来",
        "没有具体出生时间，帮我测测今天下午去相亲对方会不会看上我",
    ], "liuyao", "shiye", "event-verdict", time_intent="short_term", has_stage=True, interaction_mode="single_event", bt="unknown", trad="eastern", depth="standard", weight=1.8, cluster_prefix="unk_short")

    # 3f. Decision A/B & Crisis & Quality Flags (has_stage=False vs True, has_time=False vs True)
    emit([
        "手里有两个去处，是留在老家考编安稳度日，还是去深圳拼一把进大厂？",
        "看中了两套二手房，A采光好但贵三十万，B离地铁近但房龄老，到底买哪套好",
        "男生追我半年了，选暖男B还是继续等初恋A回头，纠结死了",
        "老板给我画饼留任，另一家创业公司给高薪但有风险，该不该跳？",
    ], "qimen", "decision", "decision-ab", time_intent="short_term", has_stage=True, has_time=False, interaction_mode="single_event", bt="not_provided", trad="eastern", depth="deep", weight=1.8, cluster_prefix="dec_ab")

    # Generate broad paraphrased templates across core topics x methods x options (~22,000 samples)
    stage_phrases = [
        ("", False),
        ("目前单身，", True),
        ("现在已婚有娃，", True),
        ("目前在职想跳槽，", True),
        ("刚被公司优化待业中，", True),
        ("大四正在备考，", True),
        ("正在和对象冷战，", True),
        ("刚和合伙人起矛盾，", True),
    ]
    time_phrases = [
        ("", "none", False),
        ("今天", "instant_event", True),
        ("明天", "short_term", True),
        ("下周", "short_term", True),
        ("下个月", "short_term", True),
        ("今年", "medium_term", True),
        ("明年", "medium_term", True),
        ("未来三年", "medium_term", True),
        ("这辈子", "lifetime", True),
        ("一生", "lifetime", True),
    ]
    prefixes = ["", "麻烦看看：", "想问下，", "大师帮我看下，", "心里很纠结，", "心里没底，", "在线等，"]
    suffixes = ["", "？", "怎么样？", "顺不顺？", "有什么要注意的？", "给点实际建议吧。"]

    core_scenarios = [
        # (topic, question_stem, allowed_methods_by_time, default_fw, tone)
        ("shiye", "工作晋升机会大不大、能不能遇到贵人", {"instant_event": ["xiaoliuren", "jinkoujue", "meihua"], "short_term": ["liuyao", "qimen", "lenormand", "ziwei-cards"], "medium_term": ["bazi", "ziwei", "bazi-ziwei", "qizheng"], "lifetime": ["bazi", "ziwei", "qimen-lifetime", "human-design"]}, "event-verdict", "neutral"),
        ("shiye", "投出去的简历能不能收到面试邀约、面试稳不稳", {"instant_event": ["xiaoliuren", "meihua", "jinkoujue"], "short_term": ["liuyao", "lenormand", "horary", "yapai"], "medium_term": ["bazi", "ziwei"], "lifetime": ["bazi", "ziwei"]}, "event-verdict", "neutral"),
        ("caifu", "买的基金和股票能不能回本、有没有偏财运", {"instant_event": ["xiaoliuren", "meihua"], "short_term": ["liuyao", "qimen", "yapai", "ziwei-cards"], "medium_term": ["bazi", "ziwei", "vedic"], "lifetime": ["bazi", "ziwei", "qizheng"]}, "event-verdict", "neutral"),
        ("caifu", "这个副业赚钱项目值不值得投入资金去做", {"instant_event": ["meihua", "jinkoujue"], "short_term": ["qimen", "liuyao", "runes"], "medium_term": ["bazi", "ziwei", "bazi-ziwei"], "lifetime": ["bazi", "qimen-lifetime"]}, "decision-ab", "neutral"),
        ("ganqing", "这段感情能不能长久走下去、对方心里怎么想", {"instant_event": ["tarot", "xiaoliuren"], "short_term": ["tarot", "liuyao", "lenormand", "horary"], "medium_term": ["bazi", "ziwei", "astrolabe"], "lifetime": ["bazi", "ziwei", "astrolabe", "vedic"]}, "relationship-diagnosis", "neutral"),
        ("ganqing", "正缘桃花什么时候出现、会不会脱单", {"instant_event": ["ssgw", "tarot"], "short_term": ["tarot", "liuyao", "ziwei-cards"], "medium_term": ["bazi", "ziwei", "astrolabe"], "lifetime": ["bazi", "ziwei", "bazi-ziwei"]}, "period-roadmap", "exploratory"),
        ("academic", "考研考公能不能顺利上岸、临场发挥稳不稳", {"instant_event": ["meihua", "zhuge"], "short_term": ["liuyao", "qimen", "ssgw"], "medium_term": ["bazi", "ziwei"], "lifetime": ["bazi", "ziwei"]}, "event-verdict", "neutral"),
        ("guaishen", "睡眠不好体虚怎么顺时调理、健康运势注意啥", {"instant_event": ["ssgw", "meihua"], "short_term": ["wuyun-liuqi", "liuyao", "tarot"], "medium_term": ["wuyun-liuqi", "bazi", "ziwei"], "lifetime": ["bazi", "ziwei", "human-design"]}, "crisis-remedy", "anxious"),
        ("travel", "自驾出远门或者出差外派平不平安、顺不顺利", {"instant_event": ["xiaoliuren", "jinkoujue", "meihua"], "short_term": ["liuyao", "liuren", "qimen", "horary"], "medium_term": ["bazi", "ziwei", "astrolabe"], "lifetime": ["bazi", "astrolabe"]}, "event-verdict", "neutral"),
        ("lost", "东西落外面找不到了大概在哪个方位、还能找回吗", {"instant_event": ["xiaoliuren", "meihua", "horary"], "short_term": ["liuyao", "liuren", "lenormand", "horary"], "medium_term": ["liuyao", "liuren"], "lifetime": ["liuyao"]}, "event-verdict", "urgent_crisis"),
        ("litigation", "合同纠纷和劳资维权官司胜算多大、防不防小人", {"instant_event": ["jinkoujue", "xiaoliuren"], "short_term": ["liuyao", "liuren", "qimen"], "medium_term": ["bazi", "qimen"], "lifetime": ["bazi"]}, "crisis-remedy", "urgent_crisis"),
        ("social", "职场和朋友圈是不是有人在背后使绊子说坏话", {"instant_event": ["jinkoujue", "tarot"], "short_term": ["liuren", "tarot", "runes", "yapai"], "medium_term": ["ziwei", "astrolabe"], "lifetime": ["bazi", "ziwei"]}, "crisis-remedy", "anxious"),
        ("family", "家里父母和孩子最近沟通摩擦多怎么改善相处", {"instant_event": ["ssgw", "tarot"], "short_term": ["liuyao", "tarot", "ssgw"], "medium_term": ["bazi", "ziwei"], "lifetime": ["bazi", "ziwei"]}, "relationship-diagnosis", "neutral"),
        ("house", "新房装修看房间朝向布局和客厅卧室位置合不合适", {"instant_event": ["residential"], "short_term": ["residential", "xuankong", "bazhai"], "medium_term": ["xuankong", "residential"], "lifetime": ["bazhai", "residential"]}, "space-layout", "neutral"),
        ("house", "房子住着总觉得压抑失眠破财，看门向和飞星怎么调整化解", {"instant_event": ["residential", "bazhai"], "short_term": ["xuankong", "residential"], "medium_term": ["residential", "bazhai"], "lifetime": ["residential"]}, "crisis-remedy", "anxious"),
    ]

    birth_snips_exact = [
        "1994年5月12日14:20 北京 ",
        "1996年11月3日早上8点半 成都 ",
        "女 1998年3月21日 10:15 上海 ",
        "男 1991-07-08 21:00 杭州 ",
    ]

    for c_idx, (topic, stem, m_map, default_fw, base_tone) in enumerate(core_scenarios):
        for t_idx, (t_word, t_intent, has_t) in enumerate(time_phrases):
            if topic == "lost" and t_intent in ("medium_term", "lifetime"):
                continue
            bucket = t_intent if t_intent != "none" else "short_term"
            candidates = m_map.get(bucket, m_map["short_term"])
            for s_idx, (s_word, has_s) in enumerate(stage_phrases):
                if (c_idx + t_idx + s_idx) % 2 != 0:
                    continue
                if "正缘桃花" in stem and ("已婚" in s_word or "冷战" in s_word):
                    continue
                if "备考" in s_word and topic in ("house", "caifu") or ("备考" in s_word and "晋升" in stem):
                    continue
                if "待业" in s_word and "晋升" in stem:
                    continue
                for m_idx, method in enumerate(candidates):
                    is_natal = method in {"bazi", "ziwei", "bazi-ziwei", "astrolabe", "qizheng", "vedic", "human-design", "qimen-lifetime"}
                    bt = "exact" if is_natal else rng.choice(["not_provided", "not_provided", "unknown"])
                    birth_prefix = rng.choice(birth_snips_exact) if is_natal else ""
                    trad = (
                        "western_cards"
                        if method in {"tarot", "lenormand", "runes", "horary", "astrolabe", "vedic", "human-design", "maya"}
                        else "folk_signs"
                        if method in {"ssgw", "zhuge", "sanshan-shengbei"}
                        else "eastern"
                    )
                    depth = "quick" if method in {"xiaoliuren", "meihua", "jinkoujue", "lenormand", "ssgw", "runes", "ziwei-cards", "yapai"} else ("deep" if method in {"qimen", "liuren", "bazi-ziwei", "qizheng", "vedic", "wuyun-liuqi"} else "standard")
                    fw = "natal-panorama" if (is_natal and t_intent == "lifetime") else ("period-roadmap" if (is_natal and t_intent in ("short_term", "medium_term")) else default_fw)
                    pref = prefixes[(c_idx + t_idx + m_idx) % len(prefixes)]
                    suff = suffixes[(s_idx + m_idx) % len(suffixes)]

                    if base_tone == "urgent_crisis":
                        tone = "urgent_crisis"
                    elif "最近很纠结" in pref or "心里没底" in pref or (has_s and ("优化" in s_word or "冷战" in s_word or "矛盾" in s_word)):
                        tone = "anxious"
                    elif "在线等" in pref and base_tone == "neutral":
                        tone = "anxious"
                    else:
                        tone = base_tone
                    if has_s and ("优化" in s_word or "冷战" in s_word or "矛盾" in s_word) and fw == "event-verdict":
                        fw = "crisis-remedy"

                    text = f"{birth_prefix}{pref}{s_word}{t_word}{stem}{suff}".strip()
                    out.append(make_row(
                        text, method, topic, fw,
                        time_intent=t_intent, has_stage=has_s, has_time=has_t,
                        interaction_mode="single_natal" if is_natal else "single_event",
                        emotional_tone=tone, bt=bt, trad=trad, depth=depth,
                        has_house_facing=method in {"bazhai", "xuankong", "residential"},
                        weight=0.6, cluster_id=f"grid:{c_idx}:{t_idx}:{s_idx}:{m_idx}",
                    ))

    # Add explicit option-conditioned samples for all 48 methods so every method has rich coverage under varying bt/trad/depth
    method_variants: dict[str, list[tuple[str, str, str, str]]] = {
        "instant": [
            ("按此刻时间起个即时盘看看现状", "general", "event-verdict", "instant_event"),
            ("按现在这一刻的真实天象起盘看走势", "shiye", "event-verdict", "instant_event"),
            ("不用管生辰，就按现在发问时刻即时起一盘", "caifu", "event-verdict", "instant_event"),
            ("立即按当下时刻起个即时八字或即时星盘记录此刻气场", "general", "event-verdict", "instant_event"),
        ],
        "random-divination": [
            ("随便随机给我选个占卜测一下", "general", "event-verdict", "instant_event"),
            ("来个占卜盲盒，交给缘分挑一门免生辰占卜", "general", "event-verdict", "instant_event"),
            ("选择困难症犯了，随机帮我起一卦看看今天顺不顺", "general", "event-verdict", "instant_event"),
            ("随便挑个占卜法测测这周心态和提醒", "general", "period-roadmap", "short_term"),
        ],
        "calendar": [
            ("查下今年节气交节和当地真太阳时", "general", "period-roadmap", "medium_term"),
            ("帮换算一下农历某天对应的公历和儒略日", "general", "period-roadmap", "none"),
            ("查一下明年立春冬至精确到分钟的交节时间与月相", "general", "period-roadmap", "medium_term"),
            ("查当天日出日落时间、晨昏蒙影与时区真太阳时差", "general", "period-roadmap", "none"),
        ],
        "zhouyi": [
            ("查周易某卦的卦辞爻辞原文", "general", "natal-panorama", "none"),
            ("不要起卦，只想看易经第15卦谦卦的彖传与大象传原文", "general", "natal-panorama", "none"),
            ("帮查《周易》屯卦和既济卦的六条爻辞白话解释", "general", "natal-panorama", "none"),
            ("搜一下易经原文里潜龙勿用出自哪一卦哪一爻", "general", "natal-panorama", "none"),
        ],
        "number-energy": [
            ("测下手机号和车牌数字磁场吉凶", "caifu", "event-verdict", "none"),
            ("对比两个手机尾号哪个更旺正财、没有五鬼绝命", "decision", "decision-ab", "none"),
            ("帮测车牌号数字能量八星排布是否容易破财", "caifu", "crisis-remedy", "none"),
            ("看看新选的门牌号和座机号码数字组合吉利吗", "house", "event-verdict", "none"),
        ],
        "character-query": [
            ("单查这个汉字康熙几画五行属什么", "general", "naming-aesthetic", "none"),
            ("不用起名，帮查某个单字的康熙部首繁体笔画与本义", "general", "naming-aesthetic", "none"),
            ("筛一批五行属木、康熙笔画12画左右的常用起名汉字", "general", "naming-aesthetic", "none"),
            ("查查这两个汉字在康熙字典里的吉凶本义和偏旁差异", "general", "naming-aesthetic", "none"),
        ],
        "chinese-name": [
            ("评测备选名字好不好听和五行", "general", "naming-aesthetic", "none"),
            ("测测我现在用的本名三才五格、谐音和生辰搭不搭", "general", "naming-aesthetic", "none"),
            ("两个备选名字二选一，帮对比音形义和五行打分", "decision", "naming-aesthetic", "none"),
            ("分析下新改的艺名笔名会不会有方言歧义或重名硬伤", "shiye", "naming-aesthetic", "none"),
        ],
        "chinese-naming": [
            ("给宝宝或自己从零起个好听的新名字", "family", "naming-aesthetic", "none"),
            ("男宝宝要出生了，按姓氏和生辰从零生成诗经风格好名字", "family", "naming-aesthetic", "lifetime"),
            ("想改个稳重大气不烂大街的新名字，求起几组备选方案", "general", "naming-aesthetic", "lifetime"),
            ("新公司和工作室从零取名，结合喜用神起几个有格调的牌子", "shiye", "naming-aesthetic", "none"),
        ],
        "bazi-reverse": [
            ("根据四柱干支反推出生公历日期", "general", "natal-panorama", "none"),
            ("族谱红纸上只有四柱八个干支字，帮倒推对应的阳历生日", "general", "natal-panorama", "none"),
            ("身份证生日登记错了，按手头四柱干支反查真实出生年月日", "general", "natal-panorama", "none"),
            ("已知乾造四柱干支组合，还原可能的公历出生年份与日期", "general", "natal-panorama", "none"),
        ],
        "tarot": [
            ("抽塔罗牌看看对方心理和感情走势", "ganqing", "relationship-diagnosis", "short_term"),
            ("现在心里特别乱，抽三张塔罗牌看看他到底怎么想的", "ganqing", "relationship-diagnosis", "short_term"),
            ("在职内耗好严重，拉个塔罗牌阵看看下个月离职合不合适", "shiye", "decision-ab", "short_term"),
            ("不看生辰，抽塔罗正逆位给点当下疗愈和破局建议", "general", "crisis-remedy", "short_term"),
        ],
        "lenormand": [
            ("抽雷诺曼牌看这件现实事情的直白结果", "shiye", "event-verdict", "short_term"),
            ("用雷诺曼邻牌组合看看投出去的简历这周有没有反馈", "shiye", "event-verdict", "short_term"),
            ("抽雷诺曼看看那笔欠款和合同尾款近期能顺利收到不", "caifu", "event-verdict", "short_term"),
            ("不讲玄虚心理，用直白的雷诺曼牌阵看两人真实关系走向", "social", "relationship-diagnosis", "short_term"),
        ],
        "xiaoliuren": [
            ("小六壬掐指一算出门办事顺不顺", "travel", "event-verdict", "instant_event"),
            ("急事！刚丢了耳机钥匙，小六壬速断大概在哪还能找到不", "lost", "event-verdict", "instant_event"),
            ("报三个数掐指一算今天去谈判签单或面试能不能过", "shiye", "event-verdict", "instant_event"),
            ("赶飞机怕堵车误机，快速起个小六壬看看一路平顺吗", "travel", "event-verdict", "instant_event"),
        ],
        "ssgw": [
            ("诚心抽一支三山国王灵签求平安指引", "general", "event-verdict", "short_term"),
            ("最近家里烦心事多，想求一支传统神明灵签看签诗求心安", "family", "crisis-remedy", "short_term"),
            ("明年考公备考心里没底，求支灵签看看神明给什么叮嘱", "academic", "event-verdict", "medium_term"),
            ("不懂复杂命理，抽个三山灵签问下近期家人健康和出行平安", "guaishen", "event-verdict", "short_term"),
        ],
        "sanshan-shengbei": [
            ("掷三山圣筶看看神明是否应允圣杯", "general", "event-verdict", "short_term"),
            ("想在线掷木杯博圣筊问问老爷这件事到底能不能推进", "decision", "decision-ab", "instant_event"),
            ("半夜心里毛毛的，掷三山圣筶求问是不是有什么禁忌要避开", "guaishen", "crisis-remedy", "instant_event"),
            ("去庙里问事掷筊杯看阴杯笑杯还是圣杯，判断大方向可行性", "general", "event-verdict", "short_term"),
        ],
        "zhuge": [
            ("报三个汉字用诸葛神数测一下吉凶", "general", "event-verdict", "short_term"),
            ("心里默念三个字用诸葛神算384签看看考试或升迁签文启示", "academic", "event-verdict", "short_term"),
            ("用五枚铜钱三十二课排一签诸葛神数看这笔买卖合不合做", "caifu", "decision-ab", "short_term"),
            ("无聊测字随便报了三个汉字，看看古风签诗暗示最近运气如何", "general", "period-roadmap", "short_term"),
        ],
        "runes": [
            ("抽卢恩符文看看眼下行动方向", "shiye", "event-verdict", "short_term"),
            ("从24个北欧古老石头符号里抽三枚，看工作卡点怎么打破", "shiye", "crisis-remedy", "short_term"),
            ("不抽塔罗了，盲抽一枚古弗萨克卢恩符文看正逆位提醒", "general", "event-verdict", "instant_event"),
            ("用北欧刻字符文石占卜他和我的冷战下一步该怎么办", "ganqing", "decision-ab", "short_term"),
        ],
        "ziwei-cards": [
            ("用紫微牌抽几张看近期事业财运", "caifu", "event-verdict", "short_term"),
            ("没出生时辰也想用紫微十四主星卡牌抽牌断一下面试结果", "shiye", "event-verdict", "short_term"),
            ("抽三张紫微主星占卜卡结合占时四化看对方对我是真是假", "ganqing", "relationship-diagnosis", "short_term"),
            ("从28张紫微星牌里摸一张看今天跟领导沟通要避什么坑", "shiye", "crisis-remedy", "instant_event"),
        ],
        "yapai": [
            ("用牙牌神数排三轮看看助力与阻碍", "caifu", "event-verdict", "short_term"),
            ("拿清代32张天九骨牌古法翻三副测测这次合作投钱亏不亏", "caifu", "decision-ab", "short_term"),
            ("用传统黑白点子骨牌占卜测下明天去医院拿体检报告顺不顺", "guaishen", "event-verdict", "short_term"),
            ("家养宠物跑丢了，用老祖宗传的牙牌三轮计开看还能找回不", "lost", "event-verdict", "instant_event"),
        ],
        "horary": [
            ("用古典卜卦占星按当下天象看成不成", "general", "event-verdict", "instant_event"),
            ("按此刻问话时间起一个西方Horary天宫图找刚才丢的戒指钥匙", "lost", "event-verdict", "instant_event"),
            ("不管生辰，按现在起卜卦星盘看1宫主和7宫主入相会不会复合", "ganqing", "event-verdict", "instant_event"),
            ("用William Lilly古典占星卜卦看2宫8宫互容，尾款能要回吗", "caifu", "event-verdict", "short_term"),
        ],
        "wuyun-liuqi": [
            ("看五运六气今年气候节律和养生要点", "guaishen", "period-roadmap", "medium_term"),
            ("查今年丙午年司天在泉与三之气四之气加临，脾胃上火怎么调养", "guaishen", "period-roadmap", "medium_term"),
            ("不看个人生辰，按黄帝内经五运六气看今年大环境湿热和呼吸系统注意啥", "guaishen", "crisis-remedy", "medium_term"),
            ("看岁运太过还是不及，了解全年顺时养生与体质防护提醒", "guaishen", "period-roadmap", "medium_term"),
        ],
        "huangji-jingshi": [
            ("用皇极经世查今年值年卦和时代大势", "general", "period-roadmap", "medium_term"),
            ("看邵雍元会运世体系下这十年值运卦走势，行业大周期怎么走", "shiye", "period-roadmap", "medium_term"),
            ("查皇极经世六日逐爻与值年泽火革对未来两三年宏观环境的影响", "caifu", "period-roadmap", "medium_term"),
            ("想从传统长周期角度看2026到2030年大势是宜扩张还是宜收缩", "decision", "decision-ab", "medium_term"),
        ],
        "jinkoujue": [
            ("用金口诀快准狠直断这事成不成", "shiye", "event-verdict", "instant_event"),
            ("面向方位报地分起金口诀四位生克，半小时后开标能中标不", "shiye", "event-verdict", "instant_event"),
            ("不想听太绕的解释，金口诀一针见血直断这笔借款要得回来吗", "caifu", "event-verdict", "short_term"),
            ("马上进会议室谈判，用金口诀入式看主客生克谁占主动权", "shiye", "decision-ab", "instant_event"),
        ],
        "liuren": [
            ("排大六壬四课三传查背后隐情和人物关系", "social", "crisis-remedy", "short_term"),
            ("感觉合作方或同事背地里使绊子瞒着我，用大六壬抽丝剥茧看真相", "litigation", "crisis-remedy", "short_term"),
            ("公司突然查账审计或大裁员，起大六壬看三传演变我能不能平安脱身", "shiye", "crisis-remedy", "short_term"),
            ("人失联或被骗转走大额资金，排大六壬四课三传看后续演变和追回希望", "lost", "event-verdict", "short_term"),
        ],
        "meihua": [
            ("用梅花易数按数字或时间快速起一卦", "general", "event-verdict", "short_term"),
            ("刚才杯子突然摔碎或者看到喜鹊外应，用梅花易数看体用生克预兆", "general", "event-verdict", "instant_event"),
            ("报两个数字看下明天谈业务砍价或者面试成不成", "shiye", "event-verdict", "short_term"),
            ("两个Offer选哪个更旺发展，按当前时间起一卦梅花对比体用", "decision", "decision-ab", "medium_term"),
        ],
        "liuyao": [
            ("用六爻摇卦看看具体事情的成败和应期", "shiye", "event-verdict", "short_term"),
            ("自己用铜钱摇好了六个爻，帮看世应、用神旺衰和动变应期", "general", "event-verdict", "short_term"),
            ("官司仲裁明天开庭或外债迟迟不还，用六爻看官鬼父母妻财爻胜算", "litigation", "event-verdict", "short_term"),
            ("考公考研二战或者跳槽换城市纠结，起六爻判断成败与时间节点", "academic", "decision-ab", "medium_term"),
        ],
        "taiyi": [
            ("用太乙神数看年度宏观大局和主客算", "general", "period-roadmap", "medium_term"),
            ("古代三式之首太乙神数排年计/时计盘，看大项目或出海建厂大势利弊", "shiye", "event-verdict", "medium_term"),
            ("查今年太乙落宫与文昌始击迫击之象，判断宏观气运宜守还是宜攻", "general", "period-roadmap", "medium_term"),
            ("看未来一年商业环境和大势气运变化，帮定年度战略基调", "caifu", "period-roadmap", "medium_term"),
        ],
        "qimen": [
            ("排奇门遁甲对比两个选择和谈判方位策略", "decision", "decision-ab", "short_term"),
            ("明天去竞标签约或重要商业谈判，起奇门时盘看有利方位与主客攻守", "shiye", "event-verdict", "short_term"),
            ("职场遭遇小人甩锅或卡在晋升瓶颈，用奇门遁甲看如何破局反制", "shiye", "crisis-remedy", "short_term"),
            ("手里两个城市工作或两套房子选项纠结，排奇门盘权衡利弊选边", "decision", "decision-ab", "medium_term"),
        ],
        "qimen-lifetime": [
            ("排奇门终身局看一生事业方位和发展阶段", "shiye", "natal-panorama", "lifetime"),
            ("用出生时刻排奇门终身盘，看我这辈子适合往哪个方位发展、适合创业还是打工", "shiye", "natal-panorama", "lifetime"),
            ("看奇门终身局的九宫分运模型，这辈子哪个阶段事业财运爆发力最强", "caifu", "natal-panorama", "lifetime"),
            ("不看单次小事，用生辰排奇门终身盘梳理一生格局起伏", "general", "natal-panorama", "lifetime"),
        ],
        "bazi": [
            ("排八字命盘看喜用神和大运流年", "shiye", "natal-panorama", "lifetime"),
            ("帮我看四柱八字原局格局强弱、适合什么行业以及未来几年财运", "caifu", "natal-panorama", "lifetime"),
            ("生辰八字看婚恋正缘什么时候到、命中夫妻宫有没有冲克", "ganqing", "period-roadmap", "lifetime"),
            ("算一下八字流年大运走势，今年到明年适不适合辞职单干", "shiye", "decision-ab", "medium_term"),
        ],
        "bazi-synastry": [
            ("合一下双方八字看夫妻宫和流年同步", "ganqing", "relationship-diagnosis", "medium_term"),
            ("我和女朋友或未婚夫八字合婚，看五行互补和婚后磨合稳不稳", "ganqing", "relationship-diagnosis", "lifetime"),
            ("和合伙人准备一起开公司做生意，对比双方八字合不合财、会不会闹掰", "caifu", "relationship-diagnosis", "medium_term"),
            ("看我和婆婆或孩子或父母的八字互动，怎么化解家庭代沟摩擦", "family", "relationship-diagnosis", "none"),
        ],
        "bazhai": [
            ("用八宅命卦看东四命西四命和卧室床位", "house", "space-layout", "none"),
            ("刚租了个朝西的单间，按出生年份算命卦看看床头书桌朝哪个方向吉利", "house", "space-layout", "none"),
            ("看这套房子八宅宅卦的生气延年和绝命五鬼位，怎么避开睡不好", "house", "crisis-remedy", "none"),
            ("不排复杂飞星，只用八宅法判断大门和主卧坐向合不合命主", "house", "space-layout", "none"),
        ],
        "xuankong": [
            ("按建房年份和罗盘度数排玄空飞星财位", "house", "space-layout", "short_term"),
            ("九运房子坐子向午有兼向，排玄空飞星盘看要不要用替卦或城门诀", "house", "space-layout", "medium_term"),
            ("不看个人命卦，只查今年流年五黄煞和二黑病符飞到家里哪个宫位怎么化解", "house", "crisis-remedy", "medium_term"),
            ("想在客厅催财和孩子书房催文昌，排玄空九宫飞星找今年财位文昌位", "house", "space-layout", "medium_term"),
        ],
        "residential": [
            ("结合八宅和玄空飞星做全屋阳宅风水评估", "house", "space-layout", "none"),
            ("新买三居室毛坯准备全屋装修，把全家命卦和房屋飞星合在一起规划布局", "house", "space-layout", "medium_term"),
            ("住了几年的老房子家人轮流生病破财，做一次八宅加飞星全屋综合风水诊断", "house", "crisis-remedy", "medium_term"),
            ("商铺和住宅全屋风水评估，兼顾居住者东四西四命与房屋建造元运飞星", "house", "space-layout", "none"),
        ],
        "almanac": [
            ("翻老黄历选个不冲生肖的搬家开业吉日", "house", "space-layout", "short_term"),
            ("下个月准备领证结婚或乔迁入宅，挑两个避开三娘煞杨公忌的黄道吉日", "ganqing", "space-layout", "short_term"),
            ("新店准备下月中旬开业或动土装修，查黄历这半个月哪天最吉利", "shiye", "space-layout", "short_term"),
            ("不问房屋坐向布局，只查下周哪天黄历宜签约提车入宅、不冲父母生肖", "house", "space-layout", "short_term"),
        ],
        "qizheng": [
            ("排七政四余果老星宗看二十八宿命度", "shiye", "natal-panorama", "lifetime"),
            ("用中国传统真天文星盘看命宫宿度、恩难仇用和洞微行限流曜", "general", "natal-panorama", "lifetime"),
            ("看七政四余十干化曜与罗睺计都月孛落宫对未来几年事业财帛的影响", "caifu", "period-roadmap", "medium_term"),
            ("古法星宗排盘看命度主庙旺失陷，评估天生事业高度与姻缘节奏", "ganqing", "natal-panorama", "lifetime"),
        ],
        "qizheng-range": [
            ("在出生时间范围内排查七政四余命宫变化", "general", "natal-panorama", "lifetime"),
            ("只记得大概两点到四点之间出生，用七政四余范围扫描宿度和命主星切换", "shiye", "natal-panorama", "lifetime"),
            ("出生分钟不确定，按两小时区间对照果老星宗二十八宿命宫变化定盘", "general", "natal-panorama", "lifetime"),
            ("七政四余出生时间范围比对，看哪个时段最符合过往经历", "general", "natal-panorama", "lifetime"),
        ],
        "ziwei": [
            ("排紫微斗数十二宫看命宫夫妻宫四化", "ganqing", "natal-panorama", "lifetime"),
            ("看紫微命盘杀破狼还是机月同梁格局、十年大限和流年四化飞星", "shiye", "natal-panorama", "lifetime"),
            ("最近失眠焦虑，排紫微斗数看看疾厄宫福德宫和流年化忌煞星", "guaishen", "crisis-remedy", "short_term"),
            ("帮看紫微财帛宫田宅宫和夫妻宫，不知道时辰先做候选盘考时定盘", "caifu", "natal-panorama", "lifetime"),
        ],
        "ziwei-synastry": [
            ("用紫微合盘看双盘叠宫和跨盘四化飞星", "ganqing", "relationship-diagnosis", "medium_term"),
            ("看我和对象紫微夫妻宫跨盘化禄化忌，感情里谁付出更多、容易在哪里摩擦", "ganqing", "relationship-diagnosis", "medium_term"),
            ("和婆婆或上下级或合伙人排紫微双盘对照，看六亲宫位和多年流年同步", "family", "relationship-diagnosis", "none"),
            ("紫微双人合盘对比大限流年同支共振，判断明年适不适合领证结婚", "ganqing", "relationship-diagnosis", "medium_term"),
        ],
        "bazi-ziwei": [
            ("用八字紫微双盘合参互证一生格局", "general", "natal-panorama", "lifetime"),
            ("八字和紫微说法不一样，同时排双盘交叉印证事业财运与婚姻正缘", "shiye", "natal-panorama", "lifetime"),
            ("不知道出生时辰，想用八字紫微交集考时先定出最可能的时辰再看十年大运", "general", "natal-panorama", "lifetime"),
            ("用传统双体系合参看这辈子适不适合辞职单干以及未来五年财运起伏", "caifu", "period-roadmap", "medium_term"),
        ],
        "astrolabe": [
            ("排西洋本命星盘看上升太阳月亮和行星相位", "general", "natal-panorama", "lifetime"),
            ("出生精确到分钟，排西方占星本命盘看十宫天顶和土星回归行运", "shiye", "natal-panorama", "lifetime"),
            ("帮看今年的太阳返照盘和外行星过境相位，近期感情事业有什么大变动", "ganqing", "period-roadmap", "medium_term"),
            ("看看我星盘里金星火星落宫和海王星冥王星刑冲带来的情感模式", "ganqing", "natal-panorama", "lifetime"),
        ],
        "astrolabe-synastry": [
            ("做西洋比较盘看双方金星火星跨盘相位", "ganqing", "relationship-diagnosis", "medium_term"),
            ("我和新认识的女生排西洋星盘合盘和中点组合盘，看吸引力与沟通默契", "ganqing", "relationship-diagnosis", "medium_term"),
            ("和老板同事或闺蜜看占星比较盘里的行星接纳互溶与水星沟通相位", "social", "relationship-diagnosis", "none"),
            ("帮做西方双人合盘和同步行运推运，看明年有没有可能走进婚姻", "ganqing", "relationship-diagnosis", "medium_term"),
        ],
        "astrolabe-range": [
            ("在出生时间段范围扫描西洋星盘上升星座", "general", "natal-panorama", "lifetime"),
            ("只知道下午两点到四点出生，怕上升星座和宫主星跑偏，按时间段对照排查", "general", "natal-panorama", "lifetime"),
            ("不确定出生分钟，做西洋星盘出生范围对比辅助生时校正", "shiye", "natal-panorama", "lifetime"),
            ("大概凌晨五点到七点出生，排星盘区间看哪个上升落宫更贴合经历", "general", "natal-panorama", "lifetime"),
        ],
        "vedic": [
            ("排印度占星恒星黄道D1和D9看达莎大运", "shiye", "natal-panorama", "lifetime"),
            ("想用吠陀占星Jyotish看月亮二十七宿Nakshatra和Vimshottari大运中运", "general", "period-roadmap", "medium_term"),
            ("看印度占星九分盘D9婚姻格局、D10事业盘以及罗睺计都业力位置", "ganqing", "natal-panorama", "lifetime"),
            ("不看回归黄道，排恒星黄道整宫制看今年土星木星Dasha转运节点", "caifu", "period-roadmap", "medium_term"),
        ],
        "suyao": [
            ("查宿曜二十七宿本命星宿和双人三九秘法", "ganqing", "relationship-diagnosis", "none"),
            ("不用排八字，用宿曜经看我和对象是安坏、荣亲、危成还是友衰关系", "ganqing", "relationship-diagnosis", "none"),
            ("查本命二十七月宿秉性以及今天甘露日金刚日值日适不适合签合同", "decision", "event-verdict", "short_term"),
            ("看我和合伙人或直属上司的近中远距离星宿关系谁克谁", "shiye", "relationship-diagnosis", "none"),
        ],
        "human-design": [
            ("排人类图看能量类型内在权威和九大中心通道", "shiye", "natal-panorama", "lifetime"),
            ("想知道自己是生产者、投射者还是显示者，人生角色几杠几、内在权威听情绪还是荐骨", "decision", "natal-panorama", "lifetime"),
            ("看我的Human Design九大能量中心空白是不是容易受他人焦虑制约", "general", "crisis-remedy", "none"),
            ("排我和伴侣的人类图合图通道互补情况，平时沟通总卡在哪里", "ganqing", "relationship-diagnosis", "none"),
        ],
        "maya": [
            ("查玛雅历卓尔金Kin图腾波符和银河音调", "general", "natal-panorama", "none"),
            ("按公历生日算玛雅Dreamspell星系印记和五方神谕支持引导力量", "general", "natal-panorama", "lifetime"),
            ("查今天玛雅流日图腾和十三天波符能量，给我点日常调频灵感", "general", "period-roadmap", "instant_event"),
            ("看我和合伙人或伴侣的玛雅合盘Kin能量共振与今年行星流年印记", "ganqing", "relationship-diagnosis", "medium_term"),
        ],
        "minglu": [
            ("生成包含八字紫微星盘八宅的个人命录总报告", "general", "natal-panorama", "lifetime"),
            ("一次性把东方八字紫微和西方星盘八宅全合在一起做份个人命理总档案", "general", "natal-panorama", "lifetime"),
            ("不想一个个单独排，帮生成最全面的个人命录总览慢慢研究", "shiye", "natal-panorama", "lifetime"),
            ("查看包含性格天赋、事业财官、婚恋和居住吉利方位的综合命录全书", "general", "natal-panorama", "lifetime"),
        ],
        "fortune": [
            ("看今天和本月的通用流运运势总览", "general", "period-roadmap", "short_term"),
            ("不想排复杂命盘也不填具体生辰，随便看看2026年大众流年整体走势", "general", "period-roadmap", "medium_term"),
            ("不想排复杂命盘也不填具体生辰，随便看看今日大众运势和今日开运色", "general", "period-roadmap", "instant_event"),
            ("帮看这周运势节奏和本月哪些天要注意情绪波动与破财", "general", "period-roadmap", "short_term"),
            ("输入出生年份属相随便看看明年整体运势顺不顺", "general", "period-roadmap", "medium_term"),
        ],
    }

    bt_list = ("exact", "range", "unknown", "not_provided")
    trad_list = ("any", "eastern", "western_cards", "folk_signs")
    depth_list = ("quick", "standard", "deep")

    for m, variants in method_variants.items():
        for v_idx, (phrase, top, fw, ti) in enumerate(variants):
            rel = "marriage" if m.endswith("-synastry") else "general"
            im = "two_person" if m.endswith("-synastry") else (
                "single_natal"
                if m in {
                    "bazi", "ziwei", "bazi-ziwei", "astrolabe", "qizheng", "vedic", "suyao",
                    "human-design", "maya", "qimen-lifetime", "minglu", "bazi-reverse",
                    "astrolabe-range", "qizheng-range",
                }
                else "single_event"
            )
            for bt in bt_list:
                if m.endswith("-range") and bt != "range":
                    continue
                for trad in trad_list:
                    for depth in depth_list:
                        if ((hash(f"{m}:{v_idx}:{bt}:{trad}:{depth}") % 3) != 0) and not m.endswith("-range"):
                            continue
                        p_text = f"{rng.choice(prefixes)}{phrase}{rng.choice(suffixes)}".strip()
                        out.append(make_row(
                            p_text, m, top, fw,
                            relationship=rel, time_intent=ti,
                            has_stage=None, has_time=bool(_QUESTION_TIME_RE.search(p_text)),
                            interaction_mode=im,
                            has_house_facing=m in {"bazhai", "xuankong", "residential"},
                            bt=bt, trad=trad, depth=depth,
                            weight=0.75, cluster_id=f"core_opt:{m}:{v_idx}",
                        ))

    # Extra rich multi-head samples for rare classes (relationships, emotional_tone, quality_flags, time_intent)
    extra_rels = [
        ("inlaws", "family", ["跟婆婆同住天天为带娃拌嘴怎么办", "岳母老插手我们小家庭的事合看怎么相处", "大姑姐总挑拨我和老公关系合盘看怎么应对", "婆媳观念不合矛盾大八字合看能缓解吗", "跟公婆住一起压抑到失眠怎么划清边界", "老丈人总看我不顺眼翁婿合盘看怎么磨合"]),
        ("mentor", "academic", ["和研究生导师沟通卡壳论文不给过怎么破局", "博导天天让干杂活不放毕业我和导师关系怎么看", "拜了个行业师父想看师徒缘分深不深", "导师偏心师兄不给资源我该换导师还是忍", "考博联系的导师跟自己性格合不合拍", "带教老师总否定我工作成果怎么建立信任"]),
        ("siblings", "family", ["亲哥哥拉我担保贷款怎么看兄妹互相旺还是坑", "亲妹妹从小跟我攀比争宠合盘看姐妹关系", "父母偏心弟弟拆迁款全给他姐弟债怎么解", "双胞胎妹妹和我性格截然相反怎么相处", "亲姐姐借钱不还老跟我吵架看手足缘分", "大哥想把老厂甩给我接手兄弟合作能成吗"]),
        ("parents", "family", ["我妈控制欲太强什么都要管母女冲突怎么解", "我爸非逼我回老家考编父子吵翻天怎么看", "父母年纪大了脾气固执合盘看怎么照顾沟通", "原生家庭重男轻女跟爸妈关系很僵怎么调节", "父亲总是打压式教育让我很自卑合盘看看", "妈妈身体不好又总和我拌嘴怎么安抚她"]),
        ("children", "family", ["高一儿子叛逆天天打游戏不说话亲子关系怎么看", "女儿非要跨专业考研我该拦着还是支持", "大宝和二宝天天打架父母怎么因材施教", "儿子毕业在家躺平不找工作亲子盘看卡点", "小学娃学习坐不住合盘看孩子天赋适合啥方向", "青春期女儿早恋又不肯沟通怎么温柔引导"]),
        ("friendship", "social", ["认识十年的闺蜜突然冷淡疏远我友情还救得了吗", "和大学室友合租因为生活习惯闹僵怎么看", "好哥们借钱拖半年不还这段朋友缘分到头了吗", "一起旅游回来闺蜜阴阳怪气她心里对我有啥怨气", "发小突然拉黑我是不是中间有什么误会", "十几年死党还能一直做一辈子朋友吗"]),
        ("workplace", "shiye", ["直属女领导天天给我穿小鞋怎么应付才不被排挤", "新来的部门总监老在会上甩锅给我看上下级合盘", "带了两年的徒弟偷偷联系竞品我和他会反目吗", "同事抢我项目功劳怎么看我和他在职场的博弈", "和甲方对接人需求改来改去合不来怎么搞定他", "刚换了新上司沟通完全不在一个频道怎么破"]),
        ("career", "shiye", ["和前同事合伙开工作室股权和分红会不会扯皮", "拉朋友各出二十万合开餐饮店能一起发财吗", "和大舅哥合伙做跨境电商选品老吵架会散伙吗", "资方投资人控制欲太强合作后期谁占主动权", "跟大学同学纯商业合伙创业八字合不合财", "三个股东合伙开设计公司明年能回本赚钱吗"]),
    ]
    for r_id, top_id, qs in extra_rels:
        for idx, q in enumerate(qs):
            for m, trad in (("bazi-synastry", "eastern"), ("ziwei-synastry", "eastern"), ("astrolabe-synastry", "western_cards"), ("suyao", "eastern"), ("tarot", "western_cards")):
                out.append(make_row(
                    q, m, top_id, "relationship-diagnosis",
                    relationship=r_id, time_intent=_infer_text_time_intent(q, "none"),
                    has_stage=True, has_time=False,
                    interaction_mode="two_person",
                    emotional_tone="anxious" if re.search(r"失眠|压抑|吵|冷战|打压|僵|崩", q) else "neutral",
                    bt="exact" if m.endswith("-synastry") else "not_provided",
                    trad=trad, depth="standard",
                    weight=1.3, cluster_id=f"extra_rel:{r_id}:{idx}",
                ))

    interpersonal_divinations = [
        ("结婚五年最近老公总挑我毛病冷战，起一卦看看他是不是外面有人了", "liuyao", "ganqing", "marriage", "eastern", "anxious"),
        ("跟未婚夫筹备婚礼总是为预算吵得不可开交，抽张紫微牌卡看他真心", "ziwei-cards", "ganqing", "marriage", "eastern", "anxious"),
        ("和前任分手半年还是忘不掉，用雷诺曼看看对方近期有没有复合念头", "lenormand", "ganqing", "marriage", "western_cards", "anxious"),
        ("老公最近老背着我接陌生电话，起个大六壬查查这事背后有什么隐情", "liuren", "ganqing", "marriage", "eastern", "anxious"),
        ("跟老同事合资开了一家网店，奇门看看我们俩后期分账会不会翻脸", "qimen", "shiye", "career", "eastern", "neutral"),
        ("发小拉我合伙加盟连锁餐饮，起一卦看我俩商业搭档顺不顺能不能赚钱", "liuyao", "caifu", "career", "eastern", "neutral"),
        ("大舅哥管采购我管销售一起做买卖，大六壬看看我们俩合不合财", "liuren", "caifu", "inlaws", "eastern", "neutral"),
        ("跟同组老员工合作一个项目他老抢功推责，雷诺曼看看下周怎么反制", "lenormand", "shiye", "workplace", "western_cards", "anxious"),
        ("女上司总在大会上故意针对挑我的刺，起个奇门看她在忌惮我什么", "qimen", "shiye", "workplace", "eastern", "anxious"),
        ("老板娘平时对我客客气气其实背地压奖金，紫微牌卡看清她的真实态度", "ziwei-cards", "shiye", "workplace", "eastern", "neutral"),
        ("闺蜜背着我在其他同学群里说我坏话，抽塔罗看看她为啥突然敌视我", "tarot", "social", "friendship", "western_cards", "anxious"),
        ("铁哥们借钱买车逾期大半年还不还，起一卦看这段交情会不会彻底闹掰", "liuyao", "caifu", "friendship", "eastern", "anxious"),
        ("小儿子初二叛逆天天逃课去网吧，起个奇门看看父母怎么跟他沟通才管用", "qimen", "family", "children", "eastern", "anxious"),
        ("女儿大学毕业执意要嫁外地男，摇六爻看作为家长该强行拆散还是顺其自然", "liuyao", "family", "children", "eastern", "anxious"),
        ("老父亲固执己见非要买保健品谁劝都不听，大六壬看怎么哄老人听话", "liuren", "family", "parents", "eastern", "anxious"),
        ("我妈老嫌我工资低天天拿亲戚跟我比较，抽组雷诺曼看怎么缓和母女僵局", "lenormand", "family", "parents", "western_cards", "anxious"),
        ("亲姐总想着霸占爸妈留下的老房拆迁款，起奇门看兄弟姐妹这官司咋应付", "qimen", "family", "siblings", "eastern", "anxious"),
        ("亲弟弟创业赔光了来找我签连带担保，摇六爻看帮他还了会不会反被坑", "liuyao", "caifu", "siblings", "eastern", "anxious"),
        ("硕士导师抢我一作署名权还威胁延毕，大六壬看我在导师面前咋周旋破局", "liuren", "academic", "mentor", "eastern", "urgent_crisis"),
        ("博导手里有两个保研留校指标，抽紫微牌卡看导师心中是否愿意提拔我", "ziwei-cards", "academic", "mentor", "eastern", "neutral"),
        ("公婆老背着我给娃乱喂零食还挑拨小夫妻，起奇门看婆媳矛盾怎么化解", "qimen", "family", "inlaws", "eastern", "anxious"),
        ("小姑子总在婆婆跟前嚼舌根说我懒，摇六爻看这段姻亲关系后面会好转不", "liuyao", "family", "inlaws", "eastern", "anxious"),
    ]
    for idx, (q, m, top_id, rel_id, trad, tone) in enumerate(interpersonal_divinations):
        out.append(make_row(
            q, m, top_id, "relationship-diagnosis",
            relationship=rel_id, time_intent="short_term",
            has_stage=True, has_time=False,
            interaction_mode="two_person", emotional_tone=tone,
            bt="not_provided", trad=trad, depth="standard",
            weight=1.5, cluster_id=f"interp_div:{rel_id}:{idx}",
        ))

    # Contrastive time_intent boundary disambiguation samples
    ti_contrast_cases = [
        # Age / past duration / static lookup / timeless natal -> none
        ("今年28岁，1998年10月生，想看下我的本命盘性格特点和天赋所在", "bazi", "general", "natal-panorama", "none", "exact", "eastern", "standard"),
        ("我今年32岁，已经工作五年了，想客观了解命局适合往什么职业方向深耕", "ziwei", "shiye", "natal-panorama", "none", "exact", "eastern", "standard"),
        ("在这套房子里住了三年总觉得闷，看下阳宅朝向和屋宅格局问题在哪", "residential", "house", "space-layout", "none", "exact", "eastern", "deep"),
        ("1995年7月女和1994年3月男处了四年了，用合盘看两人性格底色合不合拍", "astrolabe-synastry", "ganqing", "relationship-diagnosis", "none", "exact", "western_cards", "standard"),
        ("纯属核实下日历上今年冬至具体几号几点交节气，方便家里按点祭祖", "calendar", "general", "event-verdict", "none", "not_provided", "eastern", "quick"),
        ("查一下今年清明节气几点几分交节，农历和公历怎么换算对应", "calendar", "general", "event-verdict", "none", "not_provided", "eastern", "quick"),
        ("2026年给新生儿男宝起名字，帮忙挑两个五行补水木的好名字", "chinese-naming", "family", "naming-aesthetic", "none", "not_provided", "eastern", "standard"),
        ("测一下我现在的名字配不配得上今年27岁的本命五行", "chinese-name", "general", "naming-aesthetic", "none", "not_provided", "eastern", "standard"),
        ("帮看下周易坤卦的卦辞和爻辞原文到底是怎么解释的", "zhouyi", "general", "event-verdict", "none", "not_provided", "eastern", "quick"),
        ("看下本命西洋星盘十宫落星和工作宫缘分特质", "astrolabe", "shiye", "natal-panorama", "none", "exact", "western_cards", "deep"),
        ("纠结要不要跟合伙人散伙，单纯看看我俩的性格搭档模式合不合", "bazi-synastry", "shiye", "relationship-diagnosis", "none", "exact", "eastern", "standard"),
        ("只看我八字原局里的喜用神和五行缺啥，不看流年大运", "bazi", "general", "natal-panorama", "none", "exact", "eastern", "standard"),
        # Immediate / right-now / today -> instant_event
        ("刚才在地铁口把门禁卡和钥匙弄丢了，急问往哪个方向能找回来", "xiaoliuren", "lost", "event-verdict", "instant_event", "not_provided", "eastern", "quick"),
        ("此刻心里七上八下的，马上要上台做年终述职汇报了，起一卦稳不稳", "meihua", "shiye", "event-verdict", "instant_event", "not_provided", "eastern", "quick"),
        ("今晚约了相亲对象第一次吃饭，抽张塔罗看今天这场见面气场顺不顺", "tarot", "ganqing", "event-verdict", "instant_event", "not_provided", "western_cards", "standard"),
        ("刚刚收到法院传票通知，急问今天这事怎么第一时间止损应对", "jinkoujue", "litigation", "crisis-remedy", "instant_event", "not_provided", "eastern", "quick"),
        ("按此时此刻起个即时盘，看看眼下这笔突发谈判能不能当场敲定", "instant", "decision", "event-verdict", "instant_event", "not_provided", "eastern", "quick"),
        ("今天下午三点就出体检病理活检结果了，手发抖摇一卦求个稳", "liuyao", "guaishen", "crisis-remedy", "instant_event", "not_provided", "eastern", "standard"),
        # Scheduled 1-7 days / next week / next month -> short_term
        ("明天上午要去客户公司谈报价和签约条件，摇六爻看明天能谈成吗", "liuyao", "shiye", "event-verdict", "short_term", "not_provided", "eastern", "standard"),
        ("后天就要终面大厂核心岗了，帮起个奇门看看后天面试表现和录用几率", "qimen", "shiye", "event-verdict", "short_term", "not_provided", "eastern", "deep"),
        ("下周二要去签租房合同和交押金，雷诺曼看看下周签约有没有坑", "lenormand", "house", "event-verdict", "short_term", "not_provided", "western_cards", "quick"),
        ("本周末准备带男朋友回家见父母，抽牌看这周末长辈对他的印象如何", "tarot", "family", "relationship-diagnosis", "short_term", "not_provided", "western_cards", "standard"),
        ("下个月打算辞职休息一两个月再投简历，最近这阵子适合动吗", "liuyao", "shiye", "decision-ab", "short_term", "not_provided", "eastern", "standard"),
        ("未来两三个月手里这几个回款项目能不能如期收回来", "qimen", "caifu", "event-verdict", "short_term", "not_provided", "eastern", "deep"),
        ("近期连续失眠好几周了，看看这半个月怎么调理稳住状态", "ssgw", "guaishen", "crisis-remedy", "short_term", "not_provided", "folk_signs", "quick"),
        ("明天和后天哪个日子更适合动土安床搬家", "almanac", "house", "space-layout", "short_term", "not_provided", "eastern", "quick"),
        # This year / next year / multi-year -> medium_term
        ("1994年5月出生，帮看今年整体事业财运和年底前有没有升职机会", "bazi", "shiye", "period-roadmap", "medium_term", "exact", "eastern", "standard"),
        ("明年适合裸辞换城市发展吗，看看明年流年驿马星动不动", "ziwei", "shiye", "decision-ab", "medium_term", "exact", "eastern", "standard"),
        ("想知道2027年和2028年这两年正缘桃花会不会动、能不能领证", "bazi-ziwei", "ganqing", "period-roadmap", "medium_term", "exact", "eastern", "deep"),
        ("用八字看未来三年的创业窗口和现金流起伏节奏", "bazi", "caifu", "period-roadmap", "medium_term", "exact", "eastern", "standard"),
        ("1991年女想看看明年跳槽去外企研发岗顺不顺利、财运有没有起色", "ziwei", "shiye", "period-roadmap", "medium_term", "exact", "eastern", "standard"),
        ("用印度占星看明年土星过境对事业和收入的实际影响", "vedic", "shiye", "period-roadmap", "medium_term", "exact", "western_cards", "deep"),
        # Lifetime -> lifetime
        ("这辈子哪一步大运财运最旺，能靠自己攒下多少家底", "bazi", "caifu", "natal-panorama", "lifetime", "exact", "eastern", "standard"),
        ("我想看一生的大运走势，什么时候能彻底翻身转运、晚年运如何", "bazi-ziwei", "general", "period-roadmap", "lifetime", "exact", "eastern", "deep"),
        ("算算我这一辈子婚姻顺不顺、大概会在人生什么阶段遇到正缘", "ziwei", "ganqing", "natal-panorama", "lifetime", "exact", "eastern", "standard"),
        ("用奇门终身局看我下半辈子更适合守成还是跨界创业", "qimen-lifetime", "shiye", "natal-panorama", "lifetime", "exact", "eastern", "deep"),
    ]
    for idx, (q, m, top_id, fw_id, ti_id, bt_v, trad_v, depth_v) in enumerate(ti_contrast_cases):
        out.append(make_row(
            q, m, top_id, fw_id,
            time_intent=ti_id, bt=bt_v, trad=trad_v, depth=depth_v,
            weight=1.5, cluster_id=f"ti_contrast:{ti_id}:{idx}",
        ))

    return out


def apply_train_noise(row: dict[str, Any], rng: random.Random) -> dict[str, Any]:
    """Apply realistic colloquial/typo/traditional-char perturbations on train set only."""
    text = row["text"]
    r = rng.random()
    if r < 0.15:
        # Traditional char swap on common chars
        swaps = {"测": "測", "盘": "盤", "运": "運", "势": "勢", "签": "簽", "数": "數", "风": "風", "财": "財", "爱": "愛", "问": "問"}
        text = "".join(swaps.get(ch, ch) if rng.random() < 0.35 else ch for ch in text)
    elif r < 0.30:
        # Common homophone typos that feature-rules normalizes or tests robustness
        typos = [("紫微", "紫薇"), ("奇门遁甲", "奇门盾甲"), ("塔罗", "他罗"), ("风水", "风睡"), ("六爻", "六摇")]
        for a, b in typos:
            if a in text and rng.random() < 0.5:
                text = text.replace(a, b, 1)
    elif r < 0.45:
        text = text.rstrip("？?。！!")
    cloned = dict(row)
    cloned["text"] = text
    return cloned


def main() -> None:
    rng = random.Random(42)
    GENERATED_DIR.mkdir(parents=True, exist_ok=True)
    blocked = load_blocked_eval_texts()
    print(f"Loaded {len(blocked)} blocked test/eval strings to prevent leakage.")

    raw_rows: list[dict[str, Any]] = []

    # 1. Load AI Studio training waves (wave3 & wave9 stay strictly isolated for eval)
    for fname in (
        "wave1_methods.jsonl",
        "wave2_scenarios.jsonl",
        "wave4_precision.jsonl",
        "wave5_weakspots.jsonl",
        "wave6_depth.jsonl",
        "wave7_nuance.jsonl",
        "wave8_coverage.jsonl",
        "wave10_generalization.jsonl",
    ):
        p = AISTUDIO_DIR / fname
        if p.exists():
            count = 0
            for line in p.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if not line:
                    continue
                try:
                    parsed = infer_defaults_for_row(json.loads(line))
                    if parsed:
                        parsed["weight"] = 3.0
                        parsed["source"] = f"aistudio:{fname}"
                        raw_rows.append(parsed)
                        count += 1
                except json.JSONDecodeError:
                    pass
            print(f"Loaded {count} valid rows from {fname}")

    # 2. Load optional hard_cases.jsonl (highest weight for targeted error fixes)
    if HARD_CASES_PATH.exists():
        count = 0
        for line in HARD_CASES_PATH.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                parsed = infer_defaults_for_row(json.loads(line))
                if parsed:
                    parsed["weight"] = 4.0
                    parsed["source"] = "hard_cases"
                    parsed["cluster_id"] = f"hard:{hashlib.md5(parsed['text'].encode()).hexdigest()[:10]}"
                    raw_rows.append(parsed)
                    count += 1
            except json.JSONDecodeError:
                pass
        print(f"Loaded {count} valid rows from hard_cases.jsonl")

    # 3. Inspiration library
    insp = extract_inspiration_samples(rng)
    raw_rows.extend(insp)
    print(f"Extracted {len(insp)} rows from src/data/inspiration/")

    # 4. Combinatorial samples
    comb = generate_combinatorial_samples(rng)
    raw_rows.extend(comb)
    print(f"Generated {len(comb)} combinatorial rows")

    # Canonicalize training time_intent labels so conflicting boundaries don't confuse the model
    canon_changes: Counter[str] = Counter()
    for r in raw_rows:
        if r["source"].startswith("aistudio:") or r["source"] in ("hard_cases", "inspiration_matter", "inspiration_natal", "inspiration_compat", "inspiration_method"):
            new_ti = canonicalize_training_time_intent(r["text"], r["time_intent"], r["method"])
            if new_ti != r["time_intent"]:
                canon_changes[f"{r['source']}:{r['time_intent']}->{new_ti}"] += 1
                r["time_intent"] = new_ti
    if canon_changes:
        print(f"Canonicalized {sum(canon_changes.values())} conflicting time_intent labels: {dict(canon_changes.most_common(12))}")

    # Deduplicate by (normalized_text, bt, trad, depth) and filter out blocked eval/test texts
    seen_keys: set[tuple[str, str, str, str]] = set()
    clean_rows: list[dict[str, Any]] = []
    skipped_leak = 0
    for r in raw_rows:
        norm = normalize_query(r["text"])
        folded = fold_query(r["text"])
        if norm in blocked or folded in blocked:
            skipped_leak += 1
            continue
        key = (norm, r["bt"], r["trad"], r["depth"])
        if key in seen_keys:
            continue
        seen_keys.add(key)
        clean_rows.append(r)

    print(f"Deduplicated total: {len(clean_rows)} rows (filtered {skipped_leak} eval/test overlaps)")

    # Stratified group split by cluster_id ensuring every method appears in BOTH train and val
    by_cluster: dict[str, list[dict[str, Any]]] = defaultdict(list)
    cluster_primary_method: dict[str, str] = {}
    for r in clean_rows:
        by_cluster[r["cluster_id"]].append(r)
        cluster_primary_method.setdefault(r["cluster_id"], r["method"])

    method_clusters: dict[str, list[str]] = defaultdict(list)
    for cid, pm in cluster_primary_method.items():
        method_clusters[pm].append(cid)

    val_clusters: set[str] = set()
    for pm, cids in method_clusters.items():
        rng.shuffle(cids)
        if len(cids) >= 4:
            n_val = max(1, int(round(len(cids) * 0.15)))
            val_clusters.update(cids[:n_val])

    train_rows: list[dict[str, Any]] = []
    val_rows: list[dict[str, Any]] = []
    for cid, rows in by_cluster.items():
        if cid in val_clusters:
            val_rows.extend(rows)
        else:
            train_rows.extend(rows)

    # Apply class-balancing upsampling + noise ONLY to train_rows
    target_min_per_method = 160
    augmented_train = list(train_rows)
    by_method_train: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in train_rows:
        by_method_train[r["method"]].append(r)

    for m in METHODS:
        pool = by_method_train[m]
        if not pool:
            continue
        needed = max(0, target_min_per_method - len(pool))
        for _ in range(needed):
            augmented_train.append(apply_train_noise(rng.choice(pool), rng))

    # Balance two_person relationships in train
    two_p_by_rel: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in train_rows:
        if r["interaction_mode"] == "two_person":
            two_p_by_rel[r["relationship"]].append(r)
    for rel_id, pool in two_p_by_rel.items():
        if not pool:
            continue
        needed_rel = max(0, 120 - len(pool))
        for _ in range(needed_rel):
            augmented_train.append(apply_train_noise(rng.choice(pool), rng))

    # Balance rare topic & emotional_tone classes strictly inside train
    by_topic_train: dict[str, list[dict[str, Any]]] = defaultdict(list)
    by_tone_train: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in train_rows:
        by_topic_train[r["topic"]].append(r)
        by_tone_train[r["emotional_tone"]].append(r)
    for pool in by_topic_train.values():
        if pool and len(pool) < 180:
            for _ in range(180 - len(pool)):
                augmented_train.append(apply_train_noise(rng.choice(pool), rng))
    for tone_id in ("urgent_crisis", "exploratory"):
        pool = by_tone_train.get(tone_id, [])
        if pool and len(pool) < 650:
            for _ in range(650 - len(pool)):
                augmented_train.append(apply_train_noise(rng.choice(pool), rng))

    # Balance has_stage=True strictly inside train
    stage_true_pool = [r for r in train_rows if r["has_stage"]]
    stage_false_pool = [r for r in train_rows if not r["has_stage"]]
    if stage_true_pool and len(stage_true_pool) < len(stage_false_pool):
        for _ in range(min(1800, len(stage_false_pool) - len(stage_true_pool))):
            augmented_train.append(apply_train_noise(rng.choice(stage_true_pool), rng))

    # Moderate repetition for real AI Studio, hard_cases, & inspiration samples without extreme memorization
    for r in train_rows:
        if r["source"].startswith("aistudio:"):
            r["weight"] = 3.0
            for _ in range(2):
                augmented_train.append(apply_train_noise(r, rng))
        elif r["source"] == "hard_cases":
            r["weight"] = 2.5
            for _ in range(2):
                augmented_train.append(apply_train_noise(r, rng))
        elif r["source"].startswith("inspiration_"):
            r["weight"] = 1.5
            augmented_train.append(apply_train_noise(r, rng))

    # Deterministic 2-digit birth year & common typo generalization copies in train only (full non-synthetic, <=10% synthetic)
    birth_year_4_re = re.compile(r"(?:19([5-9]\d)|20(0\d|1[0-4]))年")
    typo_pairs = [
        ("紫微", "紫薇"), ("八字", "巴字"), ("塔罗", "他罗"), ("六爻", "六摇"),
        ("风水", "风睡"), ("星盘", "占星磐"), ("奇门遁甲", "奇门盾甲"),
        ("大六壬", "大六人"), ("雷诺曼", "雷诺漫"), ("太乙", "太一"),
    ]
    for r in train_rows:
        is_synth = r["source"] in ("synthetic", "combinatorial")
        t = r["text"]
        if birth_year_4_re.search(t) and (not is_synth or rng.random() < 0.10):
            short_t = birth_year_4_re.sub(lambda m: f"{m.group(1) or m.group(2)}年", t)
            if short_t != t:
                cloned = dict(r)
                cloned["text"] = short_t
                cloned["weight"] = 2.0 if not is_synth else 1.0
                augmented_train.append(cloned)
        if not is_synth or rng.random() < 0.10:
            typo_t = t
            for src_w, dst_w in typo_pairs:
                if src_w in typo_t and rng.random() < 0.5:
                    typo_t = typo_t.replace(src_w, dst_w, 1)
            if typo_t != t:
                cloned = dict(r)
                cloned["text"] = typo_t
                cloned["weight"] = 2.0 if not is_synth else 1.0
                augmented_train.append(cloned)

    rng.shuffle(augmented_train)
    rng.shuffle(val_rows)

    train_out = GENERATED_DIR / "train.jsonl"
    val_out = GENERATED_DIR / "val.jsonl"
    with train_out.open("w", encoding="utf-8") as f:
        for r in augmented_train:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    with val_out.open("w", encoding="utf-8") as f:
        for r in val_rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")

    print(f"Wrote train.jsonl: {len(augmented_train)} rows | val.jsonl: {len(val_rows)} rows")
    print(f"Train method coverage: {len({r['method'] for r in augmented_train})}/{len(METHODS)}")
    print(f"Val method coverage: {len({r['method'] for r in val_rows})}/{len(METHODS)}")


if __name__ == "__main__":
    main()
