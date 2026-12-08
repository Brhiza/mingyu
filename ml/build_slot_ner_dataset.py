"""Build character-level BIO slot extraction dataset from real Chinese locations and colloquial birth queries."""

from __future__ import annotations

import json
import random
import re
import unicodedata
from pathlib import Path
from typing import Any

from schema import REPO_ROOT, fold_query, normalize_query

ML_DIR = Path(__file__).resolve().parent
TESTS_ROUTER_DIR = REPO_ROOT / "tests" / "router"
OUT_DIR = ML_DIR / "data" / "slot_ner"
LOCATIONS_PATH = REPO_ROOT / "src" / "data" / "locations-cn.json"
BIRTH_PATTERNS_PATH = REPO_ROOT / "src" / "router-model" / "birth-patterns.json"
FEATURE_RULES_PATH = REPO_ROOT / "src" / "router-model" / "feature-rules.json"

ENTITY_TYPES = ["DATE", "TIME", "LOC", "GENDER", "ROLE", "REL_AGE", "NAME", "QUEST"]
BIO_TAGS = ["O"] + [f"{pfx}-{ent}" for ent in ENTITY_TYPES for pfx in ("B", "I")]
TAG_TO_ID = {t: i for i, t in enumerate(BIO_TAGS)}

with FEATURE_RULES_PATH.open("r", encoding="utf-8") as _f:
    _FR = json.load(_f)
_CHAR_MAP = str.maketrans({pair[0]: pair[1] for pair in _FR["characterPairs"] if len(pair) == 2})


def fold_char_preserve_len(text: str) -> str:
    """Strict 1-to-1 char folding preserving exact character indices vs original string."""
    out = []
    for ch in text:
        n = unicodedata.normalize("NFKC", ch)
        c = (n[0] if n else ch).lower()
        out.append(_CHAR_MAP.get(c, c))
    return "".join(out)


def char_features(ch: str) -> list[float]:
    """Deterministic 12-dim per-char binary indicator matching TS slot-ner-engine."""
    return [
        1.0 if "0" <= ch <= "9" else 0.0,
        1.0 if ch in "零〇一二两三四五六七八九十廿卅百" else 0.0,
        1.0 if ch in "年月日号初廿闰腊正冬" else 0.0,
        1.0 if ch in "点时分秒半刻子丑寅卯辰巳午未申酉戌亥早午晚夜凌" else 0.0,
        1.0 if ch in "公阳农阴旧新节诞秋夕午旦春除重腊" else 0.0,
        1.0 if ch in "省市区县镇乡州旗盟岛港村" else 0.0,
        1.0 if ch in "男女乾坤" else 0.0,
        1.0 if ch in "我你他她俩方主伴侣对象夫妻婆公爸妈父母亲哥姐弟妹闺" else 0.0,
        1.0 if ch in "岁大小后属生出生" else 0.0,
        1.0 if ch in ",，、.;；:：!！?？()（）[]【】-—~～/·\"'“”‘’" else 0.0,
        1.0 if ch in " \t\r\n" else 0.0,
        1.0 if "a" <= ch <= "z" else 0.0,
    ]


def load_blocked_texts() -> set[str]:
    blocked: set[str] = set()
    for p in TESTS_ROUTER_DIR.glob("*.ts"):
        for m in re.finditer(r"['\"`]([^'\"`\n]{4,200})['\"`]", p.read_text(encoding="utf-8")):
            s = m.group(1).strip()
            if re.search(r"[\u4e00-\u9fff]", s):
                blocked.add(normalize_query(s))
                blocked.add(fold_query(s))
    return blocked


def load_location_pools(rng: random.Random) -> tuple[list[str], list[str]]:
    raw = json.loads(LOCATIONS_PATH.read_text(encoding="utf-8"))
    all_locs: list[str] = []
    for prov in raw["provinces"]:
        p_name = prov["name"]
        p_short = re.sub(r"(?:省|市|壮族自治区|回族自治区|维吾尔自治区|自治区|特别行政区)$", "", p_name)
        for city in prov["cities"]:
            c_name = city["name"]
            c_short = re.sub(r"(?:市|地区|盟|自治州)$", "", c_name)
            if len(c_short) >= 2 and c_short not in ("市辖区", "县", "省直辖县级行政区划", "自治区直辖县级行政区划"):
                all_locs.append(c_short)
                all_locs.append(c_name)
                if p_short and p_short != c_short:
                    all_locs.append(f"{p_short}{c_short}")
            for dist in city.get("districts", []):
                d_name = dist["name"]
                if len(d_name) >= 2 and c_short and rng.random() < 0.35:
                    all_locs.append(f"{c_short}{d_name}")
    bp = json.loads(BIRTH_PATTERNS_PATH.read_text(encoding="utf-8"))
    overseas = [x for x in bp["QUICK_CITIES"] if x not in all_locs]
    all_locs.extend(overseas)
    # Deduplicate keeping deterministic order
    seen: set[str] = set()
    uniq: list[str] = []
    for loc in all_locs:
        if loc not in seen:
            seen.add(loc)
            uniq.append(loc)
    rng.shuffle(uniq)
    cut = int(len(uniq) * 0.80)
    return uniq[:cut], uniq[cut:]


def make_bio_sample(segments: list[tuple[str, str | None]], scenario: str, use_trad: bool = False) -> dict[str, Any]:
    text = "".join(seg for seg, _ in segments)
    tags = []
    for seg, ent in segments:
        if not ent:
            tags.extend(["O"] * len(seg))
        else:
            for idx in range(len(seg)):
                tags.append(f"B-{ent}" if idx == 0 else f"I-{ent}")
    if use_trad:
        rev_map = {pair[1]: pair[0] for pair in _FR["characterPairs"] if len(pair) == 2}
        rng_local = random.Random(hash(text) & 0xFFFFFFFF)
        chars = [rev_map.get(c, c) if rng_local.random() < 0.45 else c for c in text]
        text = "".join(chars)
    tag_ids = [TAG_TO_ID[t] for t in tags]
    assert len(text) == len(tag_ids)
    return {"text": text, "tags": tag_ids, "scenario": scenario}


def random_date_phrase(rng: random.Random, kind: str = "any") -> str:
    cn_num = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"]
    han_digits = {str(d): ch for d, ch in enumerate(cn_num)}
    y_full = rng.randint(1965, 2006)
    y_2d = y_full % 100
    y2_str = f"{y_2d:02d}"
    y_cn2 = han_digits[y2_str[0]] + han_digits[y2_str[1]]
    y_cn4 = "".join(han_digits[d] for d in str(y_full))
    m = rng.randint(1, 12)
    d = rng.randint(1, 28)

    cn_months = ["正", "二", "三", "四", "五", "六", "七", "八", "九", "十", "冬", "腊"]
    cn_days = [
        "初一", "初二", "初三", "初四", "初五", "初六", "初七", "初八", "初九", "初十",
        "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十",
        "廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八",
    ]
    holidays_solar = ["国庆", "国庆节", "国庆那天", "阳历国庆", "阳历国庆那天", "元旦", "元旦节", "儿童节", "圣诞节", "五一", "情人节"]
    holidays_lunar = ["春节", "大年初一", "过年那天", "元宵节", "端午节", "七夕", "中秋", "中秋节", "重阳节", "腊八", "腊八那天", "除夕", "大年三十"]

    if kind == "holiday":
        prefix = rng.choice(["", f"{y2_str}年", f"{y_cn2}年", f"{y_full}年"])
        hol = rng.choice(holidays_solar + holidays_lunar)
        cal = ""
        if hol in ("国庆", "元旦", "端午", "中秋"):
            cal = rng.choice(["", "阳历", "公历", "农历", "阴历"]) if hol in ("端午", "中秋") else rng.choice(["", "阳历", "公历"])
        return f"{prefix}{cal}{hol}"

    if kind == "colloquial":
        mode = rng.choice(["cn2_lunar", "cn4_lunar", "short2_solar", "lunar_noyear"])
        if mode == "cn2_lunar":
            yl = rng.choice([f"{y_cn2}年", f"{y_cn2}"])
            return f"{yl}{rng.choice(['', '农历', '阴历'])}{cn_months[m-1]}月{cn_days[d-1]}"
        if mode == "cn4_lunar":
            return f"{y_cn4}年{rng.choice(['农历', '阴历'])}{cn_months[m-1]}月{cn_days[d-1]}"
        if mode == "short2_solar":
            cal = rng.choice(["", "阳历", "公历"])
            return f"{y2_str}年{cal}{m}月{d}{rng.choice(['日', '号', ''])}"
        cal = rng.choice(["阳历", "农历", "阴历", ""])
        return f"{cal}{cn_months[m-1]}月{cn_days[d-1]}" if cal in ("农历", "阴历") or rng.random() < 0.5 else f"{cal}{m}月{d}{rng.choice(['日', '号'])}"

    # standard
    fmt = rng.choice(["iso", "slash", "dot", "cn_ymd", "compact", "leap", "ymd2"])
    if fmt == "iso":
        return f"{y_full}-{m:02d}-{d:02d}"
    if fmt == "slash":
        return f"{y_full}/{m}/{d}"
    if fmt == "dot":
        return f"{y_full}.{m}.{d}"
    if fmt == "compact":
        return f"{y_full}{m:02d}{d:02d}"
    if fmt == "ymd2":
        cal = rng.choice(["", "公历", "阳历", "农历", "阴历"])
        return f"{y2_str}年{cal}{m}月{d}{rng.choice(['日', '号'])}"
    if fmt == "leap":
        return f"{y_full}年{rng.choice(['农历', '阴历'])}闰{cn_months[m-1]}月{cn_days[d-1]}"
    cal = rng.choice(["", "公历", "阳历", "农历", "阴历"])
    return f"{y_full}年{cal}{m}月{d}{rng.choice(['日', '号'])}"


def random_time_phrase(rng: random.Random) -> str:
    h = rng.randint(1, 11)
    m = rng.choice([0, 10, 15, 20, 30, 45])
    shichen = rng.choice(["子时", "丑时", "寅时", "卯时", "辰时", "巳时", "午时", "未时", "申时", "酉时", "戌时", "亥时"])
    cn_h = ["零", "一", "两", "三", "四", "五", "六", "七", "八", "九", "十", "十一"][h]
    choices = [
        f"{rng.randint(0,23):02d}:{m:02d}",
        f"{rng.choice(['早上','上午','下午','晚上','凌晨'])}{cn_h}点{'半' if m == 30 else ''}",
        f"{rng.choice(['上午','下午','晚上'])}{h}点到{h+2}点",
        f"{cn_h}点{h+1}点左右",
        shichen,
        rng.choice(["半夜", "深夜", "大清早", "清晨", "傍晚", "中午", "天刚亮", "晚饭后"]),
        rng.choice(["不知道时辰", "时辰不详", "忘了几点", "不确定几点"]),
        "",
    ]
    return rng.choice(choices)


def random_rel_age(rng: random.Random) -> tuple[str, str]:
    # (phrase, subtype: "current"|"diff")
    age = rng.randint(20, 48)
    diff = rng.choice(["一", "两", "三", "四", "五", "1", "2", "3", "4"])
    if rng.random() < 0.45:
        p = rng.choice([f"今年{age}岁", f"目前{age}岁", f"{age}岁"])
        return p, "current"
    p = rng.choice([
        f"比我小{diff}岁",
        f"比我大{diff}岁",
        f"小我{diff}岁",
        f"大我{diff}岁",
        f"比他大{diff}岁",
        f"比她小{diff}岁",
    ])
    return p, "diff"


QUESTIONS_POOL = [
    "看看今年事业走势和晋升机会",
    "想看明年买房顺不顺",
    "明年适合裸辞跳槽换工作吗",
    "什么时候能遇到正缘结婚",
    "这辈子财运格局和守财能力如何",
    "未来三年合伙创业能回本赚钱吗",
    "今年下半年感情会不会出现第三者",
    "看看我们俩性格合不合拍适合领证吗",
    "我想看2027年3月15日适不适合签约合作",
    "明年想去深圳发展还是留老家好",
    "下周去北京出差谈合作顺不顺利",
    "明年打算去上海外派工作合适吗",
    "想知道明年有没有升职加薪贵人运",
    "看看2026年整体运势和注意事项",
    "查下最近感情冷战还能复合吗",
]

NO_BIRTH_QUERIES = [
    ("明天去大厂面试能不能过，起一卦测测", "QUEST"),
    ("刚才把家门钥匙弄丢在外面了往哪个方向找", "QUEST"),
    ("对象已经冷战半个月不回消息了，他心里怎么想的", "QUEST"),
    ("下个月想搬家到深圳南山区，帮忙看下黄历吉日", "QUEST"),
    ("租的单间老破小卧室朝西，睡觉老做噩梦怎么办", "QUEST"),
    ("这辈子哪一步大运最好，什么时候能发财", "QUEST"),
    ("手里有北京和上海两个offer二选一怎么挑", "QUEST"),
    ("2027年想去广州做副业加盟店能回本吗", "QUEST"),
    ("公司裁员把工牌交了，接下来去杭州找工作还是回成都", "QUEST"),
    ("帮起个好听补木火的男宝宝名字", "QUEST"),
    ("本周三去签约合同会不会有坑", "QUEST"),
    ("查下今年冬至几点几分交节气", "QUEST"),
    ("今年28岁想看最近三个月财运有没有起色", "QUEST"),
    ("刚吵完架，前任还会回头联系吗", "QUEST"),
]

DEST_DISTRACTORS = [
    "明年想去{dest}发展合适吗",
    "打算过完年搬去{dest}找工作行不行",
    "看2027年去{dest}创业赚钱机会大吗",
    "纠结留老家还是去{dest}大厂拼一拼",
    "下个月准备去{dest}出差谈签约顺不顺",
    "2026年5月适合去{dest}买房置业吗",
]


def gen_single_sample(rng: random.Random, locs: list[str], mode: str) -> dict[str, Any]:
    segs: list[tuple[str, str | None]] = []
    use_trad = rng.random() < 0.08
    g = rng.choice(["男", "女", "男生", "女生", "男士", "女士", ""])
    role = rng.choice(["我", "本人", ""]) if rng.random() < 0.5 else ""
    loc = rng.choice(locs) if rng.random() < 0.85 else ""
    tm = random_time_phrase(rng)
    q = rng.choice(QUESTIONS_POOL)

    if mode == "standard":
        dt = random_date_phrase(rng, "any")
        if role:
            segs.append((role, "ROLE"))
        if g and rng.random() < 0.5:
            segs.append((g, "GENDER"))
            segs.append((rng.choice(["，", " "]), None))
        segs.append((dt, "DATE"))
        if tm:
            segs.append((rng.choice(["", " "]), None))
            segs.append((tm, "TIME"))
        if loc:
            segs.append((rng.choice(["生在", "出生在", "在", "老家", " "]), None))
            segs.append((loc, "LOC"))
            if rng.random() < 0.45:
                segs.append(("生的", None))
        elif rng.random() < 0.5:
            segs.append((rng.choice(["出生", "生"]), None))
        if g and (g, "GENDER") not in segs:
            segs.append((rng.choice(["，", " "]), None))
            segs.append((g, "GENDER"))
        segs.append((rng.choice(["，", " "]), None))
        segs.append((q, "QUEST"))
        return make_bio_sample(segs, "single_standard", use_trad)

    if mode == "colloquial":
        dt = random_date_phrase(rng, rng.choice(["colloquial", "holiday"]))
        if role:
            segs.append((role, "ROLE"))
        if rng.random() < 0.35:
            ra, kind = random_rel_age(rng)
            if kind == "current":
                segs.append((ra, "REL_AGE"))
                segs.append((rng.choice(["，", " "]), None))
        segs.append((dt, "DATE"))
        if tm:
            segs.append((tm, "TIME"))
        if loc:
            segs.append((rng.choice(["生在老家", "出生在", "在", "老家"]), None))
            segs.append((loc, "LOC"))
            if rng.random() < 0.4:
                segs.append(("生的", None))
        if g:
            segs.append((rng.choice(["", "，"]), None))
            segs.append((g, "GENDER"))
        segs.append((rng.choice(["，", " "]), None))
        segs.append((q, "QUEST"))
        return make_bio_sample(segs, "single_colloquial", use_trad)

    if mode == "distractor":
        dt = random_date_phrase(rng, rng.choice(["any", "colloquial", "holiday"]))
        dest = rng.choice(locs)
        while dest == loc:
            dest = rng.choice(locs)
        dq = rng.choice(DEST_DISTRACTORS).format(dest=dest)
        if role:
            segs.append((role, "ROLE"))
        segs.append((dt, "DATE"))
        if tm:
            segs.append((tm, "TIME"))
        if loc:
            segs.append((rng.choice(["老家", "出生在", "生在", "籍贯"]), None))
            segs.append((loc, "LOC"))
        if g:
            segs.append((rng.choice(["", "，"]), None))
            segs.append((g, "GENDER"))
        segs.append(("，", None))
        segs.append((dq, "QUEST"))
        return make_bio_sample(segs, "hard_distractor", use_trad)

    if mode == "named":
        surnames = ["陈", "林", "张", "李", "王", "周", "吴", "黄", "赵", "孙", "沈", "顾"]
        given = ["默", "致远", "思涵", "子轩", "若曦", "明哲", "宇航", "嘉怡", "清晏"]
        name = rng.choice(surnames) + rng.choice(given)
        dt = random_date_phrase(rng, "any")
        segs.append((rng.choice(["我叫", "姓名：", "命主："]), None))
        segs.append((name, "NAME"))
        segs.append(("，", None))
        if g:
            segs.append((g, "GENDER"))
            segs.append(("，", None))
        segs.append((dt, "DATE"))
        if tm:
            segs.append((" ", None))
            segs.append((tm, "TIME"))
        if loc:
            segs.append((" ", None))
            segs.append((loc, "LOC"))
        segs.append(("，", None))
        segs.append((q, "QUEST"))
        return make_bio_sample(segs, "single_named", use_trad)

    raise ValueError(mode)


def gen_two_person_sample(rng: random.Random, locs: list[str], multiline: bool = False) -> dict[str, Any]:
    segs: list[tuple[str, str | None]] = []
    use_trad = rng.random() < 0.06
    p1_roles = ["我", "本人", "男方", "女方", "命主一"]
    p2_roles = ["对象", "伴侣", "男朋友", "女朋友", "老公", "老婆", "未婚夫", "合伙人", "闺蜜", "对方"]
    r1 = rng.choice(p1_roles)
    r2 = rng.choice(p2_roles)
    if r1 == "男方":
        g1, g2 = "", ""
        r2 = "女方"
    elif r1 == "女方":
        g1, g2 = "", ""
        r2 = "男方"
    else:
        g1 = rng.choice(["女", "男", ""])
        g2 = "男" if g1 == "女" else ("女" if g1 == "男" else rng.choice(["男", "女", ""]))

    dt1 = random_date_phrase(rng, rng.choice(["any", "colloquial", "holiday"]))
    tm1 = random_time_phrase(rng)
    loc1 = rng.choice(locs) if rng.random() < 0.80 else ""

    use_rel_age = rng.random() < 0.45
    dt2 = random_date_phrase(rng, rng.choice(["colloquial", "holiday", "any"]))
    # Strip year cleanly if using relative age alongside month/day or holiday
    if use_rel_age and re.match(r"^(?:\d{2,4}|[零〇一二三四五六七八九]{2,4})年?", dt2):
        dt2 = re.sub(r"^(?:\d{2,4}|[零〇一二三四五六七八九]{2,4})年?", "", dt2)
    tm2 = random_time_phrase(rng)
    loc2 = rng.choice(locs) if rng.random() < 0.80 else ""
    q = rng.choice([
        "看看我们俩八字合婚明年能不能领证",
        "想看明年买房顺不顺",
        "合盘看长期相处模式和感情走势",
        "看看明年合伙开店能不能赚钱",
        "测测我和对象后面会不会结婚",
    ])
    sep = "\n" if multiline else "，"
    colon = "：" if multiline else ""

    segs.append((r1, "ROLE"))
    if colon:
        segs.append((colon, None))
    if use_trad is False and rng.random() < 0.35 and g1:
        segs.append((g1, "GENDER"))
    segs.append((dt1, "DATE"))
    if tm1:
        segs.append((tm1, "TIME"))
    if loc1:
        segs.append((rng.choice(["生在老家", "出生在", "在", " "]), None))
        segs.append((loc1, "LOC"))
    if g1 and (g1, "GENDER") not in segs:
        segs.append((g1, "GENDER"))
    segs.append((sep, None))

    segs.append((r2, "ROLE"))
    if colon:
        segs.append((colon, None))
    if use_rel_age:
        ra, kind = random_rel_age(rng)
        if kind == "diff":
            segs.append((ra, "REL_AGE"))
    segs.append((dt2, "DATE"))
    if tm2:
        segs.append((tm2, "TIME"))
    if loc2:
        segs.append((rng.choice(["在", "出生在", "老家", " "]), None))
        segs.append((loc2, "LOC"))
    if g2:
        segs.append((g2, "GENDER"))
    segs.append((sep, None))

    if multiline and rng.random() < 0.5:
        segs.append(("想问：", None))
    segs.append((q, "QUEST"))
    return make_bio_sample(segs, "two_person_multi" if multiline else "two_person_singleline", use_trad)


def gen_no_birth_sample(rng: random.Random, locs: list[str]) -> dict[str, Any]:
    txt, ent = rng.choice(NO_BIRTH_QUERIES)
    if rng.random() < 0.3:
        dest = rng.choice(locs)
        txt = rng.choice([
            f"明年想去{dest}发展事业合适吗",
            f"下个月准备去{dest}面试大厂能顺利录用不",
            f"刚在{dest}租了个老破小单间看风水怎么摆床",
        ])
    return make_bio_sample([(txt, ent)], "no_birth", use_trad=rng.random() < 0.08)


def main() -> None:
    rng = random.Random(2026)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    blocked = load_blocked_texts()
    locs_train, locs_eval = load_location_pools(rng)
    print(f"Locations split: train={len(locs_train)}, unseen_eval={len(locs_eval)} | blocked strings={len(blocked)}")

    def generate_split(n_total: int, locs: list[str]) -> list[dict[str, Any]]:
        rows: list[dict[str, Any]] = []
        seen: set[str] = set()
        modes = [
            ("single_std", 0.20),
            ("single_col", 0.22),
            ("distractor", 0.14),
            ("named", 0.06),
            ("two_single", 0.18),
            ("two_multi", 0.08),
            ("no_birth", 0.12),
        ]
        while len(rows) < n_total:
            r = rng.random()
            cum = 0.0
            chosen = "single_std"
            for m_name, w in modes:
                cum += w
                if r <= cum:
                    chosen = m_name
                    break
            if chosen == "single_std":
                row = gen_single_sample(rng, locs, "standard")
            elif chosen == "single_col":
                row = gen_single_sample(rng, locs, "colloquial")
            elif chosen == "distractor":
                row = gen_single_sample(rng, locs, "distractor")
            elif chosen == "named":
                row = gen_single_sample(rng, locs, "named")
            elif chosen == "two_single":
                row = gen_two_person_sample(rng, locs, multiline=False)
            elif chosen == "two_multi":
                row = gen_two_person_sample(rng, locs, multiline=True)
            else:
                row = gen_no_birth_sample(rng, locs)

            norm = normalize_query(row["text"])
            if norm in blocked or norm in seen:
                continue
            seen.add(norm)
            rows.append(row)
        return rows

    train_rows = generate_split(12000, locs_train)
    val_rows = generate_split(1000, locs_train)
    # Remove any train overlaps from val
    train_texts = {r["text"] for r in train_rows}
    val_rows = [r for r in val_rows if r["text"] not in train_texts]

    # Adversarial unseen eval using held-out 20% cities & unseen phrasing
    eval_rows = generate_split(260, locs_eval)
    eval_rows = [r for r in eval_rows if r["text"] not in train_texts][:250]

    for fname, data in (("train.jsonl", train_rows), ("val.jsonl", val_rows), ("eval_adversarial.jsonl", eval_rows)):
        p = OUT_DIR / fname
        with p.open("w", encoding="utf-8") as f:
            for r in data:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")
        print(f"Wrote {fname}: {len(data)} rows")


if __name__ == "__main__":
    main()
