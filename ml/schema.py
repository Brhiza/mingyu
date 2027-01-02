"""Schema, label definitions, and TS-aligned feature extraction for MingyuMultiTaskNet v3."""

from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
FEATURE_RULES_PATH = REPO_ROOT / "src" / "router-model" / "feature-rules.json"

METHODS: list[str] = [
    "instant",
    "random-divination",
    "calendar",
    "zhouyi",
    "number-energy",
    "character-query",
    "chinese-name",
    "chinese-naming",
    "bazi-reverse",
    "tarot",
    "lenormand",
    "xiaoliuren",
    "ssgw",
    "sanshan-shengbei",
    "zhuge",
    "runes",
    "ziwei-cards",
    "yapai",
    "horary",
    "wuyun-liuqi",
    "huangji-jingshi",
    "jinkoujue",
    "liuren",
    "meihua",
    "liuyao",
    "taiyi",
    "qimen",
    "qimen-lifetime",
    "bazi",
    "bazi-synastry",
    "bazhai",
    "xuankong",
    "residential",
    "almanac",
    "qizheng",
    "qizheng-range",
    "ziwei",
    "ziwei-synastry",
    "bazi-ziwei",
    "astrolabe",
    "astrolabe-synastry",
    "astrolabe-range",
    "vedic",
    "suyao",
    "human-design",
    "maya",
    "minglu",
    "fortune",
]

TOPICS: list[str] = [
    "general",
    "ganqing",
    "shiye",
    "caifu",
    "house",
    "guaishen",
    "academic",
    "travel",
    "lost",
    "litigation",
    "family",
    "social",
    "decision",
]

FRAMEWORKS: list[str] = [
    "decision-ab",
    "event-verdict",
    "period-roadmap",
    "natal-panorama",
    "relationship-diagnosis",
    "crisis-remedy",
    "space-layout",
    "naming-aesthetic",
]

RELATIONSHIPS: list[str] = [
    "general",
    "marriage",
    "career",
    "workplace",
    "friendship",
    "children",
    "parents",
    "siblings",
    "mentor",
    "inlaws",
]

TIME_INTENTS: list[str] = [
    "none",
    "instant_event",
    "short_term",
    "medium_term",
    "lifetime",
]

INTERACTION_MODES: list[str] = [
    "single_natal",
    "two_person",
    "single_event",
]

EMOTIONAL_TONES: list[str] = [
    "neutral",
    "anxious",
    "urgent_crisis",
    "exploratory",
]

BIRTH_TIME_STATUSES = ("exact", "range", "unknown", "not_provided")
TRADITION_PREFS = ("any", "eastern", "western_cards", "folk_signs")
DEPTH_PREFS = ("quick", "standard", "deep")

METHOD_TO_IDX = {m: i for i, m in enumerate(METHODS)}
TOPIC_TO_IDX = {t: i for i, t in enumerate(TOPICS)}
FRAMEWORK_TO_IDX = {f: i for i, f in enumerate(FRAMEWORKS)}
REL_TO_IDX = {r: i for i, r in enumerate(RELATIONSHIPS)}
TIME_TO_IDX = {t: i for i, t in enumerate(TIME_INTENTS)}
INTERACTION_TO_IDX = {m: i for i, m in enumerate(INTERACTION_MODES)}
TONE_TO_IDX = {t: i for i, t in enumerate(EMOTIONAL_TONES)}

# Load shared rules from src/router-model/feature-rules.json
with FEATURE_RULES_PATH.open("r", encoding="utf-8") as f:
    _RULES = json.load(f)

_CHAR_MAP = str.maketrans({pair[0]: pair[1] for pair in _RULES["characterPairs"]})


def _compile_js_regex(spec: list[str]) -> re.Pattern[str]:
    pattern, flags_str = spec[0], spec[1] if len(spec) > 1 else ""
    flags = re.ASCII
    if "i" in flags_str:
        flags |= re.IGNORECASE
    if "m" in flags_str:
        flags |= re.MULTILINE
    return re.compile(pattern, flags)


_NORMALIZE_REPLACEMENTS = [
    (_compile_js_regex(pat), repl) for pat, repl in _RULES["normalizeReplacements"]
]
_SHORT_WORDS = set(_RULES["shortWords"])

_LONG_TERM_RE = _compile_js_regex(_RULES["LONG_TERM_PATTERN"])
_SHORT_TERM_RE = _compile_js_regex(_RULES["SHORT_TERM_PATTERN"])
_TWO_PERSON_RE = _compile_js_regex(_RULES["TWO_PERSON_PATTERN"])

_SEMANTIC_PATTERNS = [
    (
        row[0],
        _compile_js_regex(row[1]),
        _compile_js_regex(row[2]) if len(row) > 2 and row[2] else None,
    )
    for row in _RULES["SEMANTIC_PATTERNS"]
]

_HEAVENLY_STEMS = "甲乙丙丁戊己庚辛壬癸"
_EARTHLY_BRANCHES = "子丑寅卯辰巳午未申酉戌亥"
_PILLAR_RE = re.compile(f"[{_HEAVENLY_STEMS}][{_EARTHLY_BRANCHES}]")
_PHONE_NUMBER = r"1[3-9]\d{9}"
_PLATE_SRC = r"[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][a-z][·.\s-]?[a-z0-9]{5,6}"
_PHONE_GLOBAL = re.compile(_PHONE_NUMBER)
_PLATE_GLOBAL = re.compile(_PLATE_SRC, re.IGNORECASE)
_PLATE_RE = re.compile(_PLATE_SRC, re.IGNORECASE)
_PHONE_OR_PLATE = re.compile(f"{_PHONE_NUMBER}|{_PLATE_SRC}", re.IGNORECASE)

_ISO_DATE_RE = re.compile(
    r"(?:19|20)\d{2}[-/.年]\d{1,2}[-/.月]\d{1,2}[日号]?|(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])"
)
_ISO_DATE_NON_BIRTH_RE = re.compile(r"(?:运势|复盘|日运|月运|年运|流年|黄历|择日|吉日|宜忌)")
_CONTRAST_PIVOT_SRC = r"只看|只算|只问|但看|但是|改看|改问|而是|主要看|重点看|顺便看"
_NEGATED_CLAUSE_RE = re.compile(
    rf"(?:不问|不是问|不是关于|不是给我|别提|别看|别算|别拿|别扯|别跟我(?:扯|提|谈|说)|(?<!要)不要|(?<!用)不用|不想看|不想排|并非|无关|根本不想)(?:(?!(?:{_CONTRAST_PIVOT_SRC}|[，。；！？,\n])).){{0,14}}"
)
_RELATIVE_DAY_TERM_RE = re.compile(
    r"先天?[、与和及\s]*后天|(?<!大)后天(?:的)?\s*(?:八卦|卦(?:位|数|序|宫|象)|洛书|方位|五行|数理|宫位|受困|无力|环境|努力|养成|培养|性格|因素)"
)


def _relative_day_text(text: str) -> str:
    return _RELATIVE_DAY_TERM_RE.sub(lambda m: " " * len(m.group(0)), text.replace("後天", "后天"))
_JS_WS_CHARS = "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
_JS_WS_CLASS = r"[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]"
_JS_WS_RE = re.compile(rf"{_JS_WS_CLASS}+")
_STRUCTURED_PUNCT_RE = re.compile(rf"[{_JS_WS_CHARS},，、.;；:：\-/()（）【】\[\]?？!！]+")
_PILLAR_FILLER_RE = re.compile(r"(乾造|坤造|四柱|干支|八字|男|女|反推|公历|出生|日期|查一下)")
_NUMBER_FILLER_RE = re.compile(
    r"(手机号|手机|号码|尾号|车牌号|车牌|门牌号|门牌|看看|测一下|测测|好不好|怎么样|数字|能量|磁场|和|与|对比|哪个好)"
)
_DATE_FILLER_RE = re.compile(
    r"(公历|阳历|农历|阴历|早上|上午|中午|下午|晚上|凌晨|半夜|左右|男|女|生|出生|和|与|合|配|北京|上海|广州|深圳|成都|杭州|南京|武汉|西安|重庆|长沙|青岛|苏州|天津|郑州)"
)
_DATE_CLOCK_RE = re.compile(r"\d{1,2}[:点时]\d{0,2}分?半?")
_PURE_NUMBERS_RE = re.compile(rf"^\d{{1,3}}{_JS_WS_CLASS}*[,，、{_JS_WS_CHARS}/\-]+{_JS_WS_CLASS}*\d{{1,3}}(?:{_JS_WS_CLASS}*[,，、{_JS_WS_CHARS}/\-]+{_JS_WS_CLASS}*(\d{{1,3}}))?$")
_HAN_STRIP_RE = re.compile(rf"[{_JS_WS_CHARS},，、.;；:：\"'“”‘’「」『』()（）【】\[\]?？!！]+")
_PURE_HAN_RE = re.compile(r"^[\u4e00-\u9fff]{1,2}$")

_YEAR_TOKEN_RE = re.compile(r"\d{4}年")
_DIGITS_RE = re.compile(r"\d+")
_PUNCT_SPLIT_RE = re.compile(r"[，。！？、；：“”‘’（）()【】\[\]《》<>—…·.,!?;:'\"~`@#$%^&*+=/\\|-]")

_STRUCTURED_FEATURES: list[tuple[str, re.Pattern[str]]] = [
    ("phone_num", re.compile(rf"{_PHONE_NUMBER}|尾号\s*\d{{3,4}}")),
    ("car_plate", _PLATE_RE),
    ("compass_angle", re.compile(r"\d{1,3}\s*度")),
    (
        "has_year",
        re.compile(
            r"(?:19|20)\d{2}(?:年|[-/.]\d{1,2}[-/.]\d{1,2})|(?<!\d)(?:[5-9]\d|0\d|1[0-4])年(?:\s*(?:农历|阴历|公历|阳历)?\s*(?:\d{1,2}|[正冬腊一二三四五六七八九十]{1,2})月|冬天|夏天|春天|秋天|生)"
        ),
    ),
    ("has_clock_time", re.compile(r"\d{1,2}\s*[点时:]\s*\d{0,2}")),
]
_TWO_BIRTHDATES_RE = re.compile(
    r"(?:19\d{2}|20[0-2]\d|(?<!\d)(?:[5-9]\d|0\d|1\d|2[0-9]))[-/.年]\s*(?:农历|阴历|公历|阳历)?\s*(?:\d{1,2}|[正冬腊一二三四五六七八九十]{1,2})[-/.月]"
)

_RANGE_ASTRO_RE = re.compile(r"(星盘|上升|西洋|占星)")
_RANGE_QIZHENG_RE = re.compile(r"(七政|果老|宿度|命度)")
_FACING_RESIDENTIAL_RE = re.compile(r"命卦|八宅|我和|全家|老婆|老公|孩子|阳宅")


def fold_query(text: str) -> str:
    return unicodedata.normalize("NFKC", text or "").lower().translate(_CHAR_MAP)


def replace_query_aliases(text: str) -> str:
    # Align with JS String.prototype.replace(/\s+/g, ' ').trim(), which excludes U+0085 (NEL) and includes U+FEFF.
    normalized = _JS_WS_RE.sub(" ", text).strip(_JS_WS_CHARS)
    for pattern, replacement in _NORMALIZE_REPLACEMENTS:
        normalized = pattern.sub(replacement, normalized)
    return normalized


def normalize_query(raw: str) -> str:
    return replace_query_aliases(fold_query(raw))


def match_structured_input(text: str) -> str | None:
    if not text:
        return None
    if (
        len(_PILLAR_RE.findall(text)) == 4
        and not re.search(r"(?:19|20)\d{2}", text)
        and len(
            re.sub(
                r"[\s,，、.;；:：\-/()（）【】\[\]]+",
                "",
                _PILLAR_FILLER_RE.sub("", _PILLAR_RE.sub("", text)),
            )
        )
        <= 6
    ):
        return "pure_four_pillars"
    if (
        _PHONE_OR_PLATE.search(text)
        and len(
            _STRUCTURED_PUNCT_RE.sub(
                "",
                _NUMBER_FILLER_RE.sub("", _PLATE_GLOBAL.sub("", _PHONE_GLOBAL.sub("", text))),
            )
        )
        <= 6
    ):
        return "pure_phone_or_plate"

    dates = len(_ISO_DATE_RE.findall(text))
    if dates:
        rest = _STRUCTURED_PUNCT_RE.sub(
            "",
            _DATE_FILLER_RE.sub("", _DATE_CLOCK_RE.sub("", _ISO_DATE_RE.sub("", text))),
        )
        if len(rest) <= (8 if dates > 1 else 6) and not _ISO_DATE_NON_BIRTH_RE.search(rest):
            return "pure_two_birthdates" if dates > 1 else "pure_birthdate"

    m = _PURE_NUMBERS_RE.match(text)
    if m:
        return "pure_numbers_3" if m.group(1) else "pure_numbers_2"

    han = _HAN_STRIP_RE.sub("", text)
    if _PURE_HAN_RE.match(han) and han not in _SHORT_WORDS:
        return "pure_single_chars"
    return None


def prepare_query(original: str) -> dict[str, Any]:
    simplified = fold_query(original).strip(_JS_WS_CHARS)
    text = replace_query_aliases(simplified)
    positive_text = _NEGATED_CLAUSE_RE.sub(" ", text)
    return {
        "text": text,
        "positive_text": positive_text,
        "wide_length": len(_JS_WS_RE.sub("", original or "")),
        "wild": match_structured_input(simplified),
        "long_term": bool(_LONG_TERM_RE.search(positive_text)),
        "short_term": bool(_SHORT_TERM_RE.search(positive_text)),
        "two_person": bool(_TWO_PERSON_RE.search(positive_text)),
    }


def _emit_ngrams(tokens: list[str], text: str, prefix: str = "") -> None:
    cleaned = _PUNCT_SPLIT_RE.sub(
        " ",
        _DIGITS_RE.sub("N", _YEAR_TOKEN_RE.sub("Y年", _PHONE_GLOBAL.sub("P", text))),
    )
    for seg in _JS_WS_RE.split(cleaned):
        if not seg:
            continue
        chars = list(seg)
        n = len(chars)
        for i in range(n):
            tokens.append(f"{prefix}1:{chars[i]}")
            if i + 1 < n:
                tokens.append(f"{prefix}2:{chars[i]}{chars[i + 1]}")
            if i + 2 < n:
                tokens.append(f"{prefix}3:{chars[i]}{chars[i + 1]}{chars[i + 2]}")
            if i + 3 < n:
                tokens.append(f"{prefix}4:{chars[i]}{chars[i + 1]}{chars[i + 2]}{chars[i + 3]}")


def _push_ngrams(tokens: list[str], text: str) -> None:
    cursor = 0
    for m in _NEGATED_CLAUSE_RE.finditer(text):
        start = m.start()
        if start > cursor:
            _emit_ngrams(tokens, text[cursor:start], "")
        _emit_ngrams(tokens, m.group(0), "NEG:")
        cursor = m.end()
    if cursor < len(text):
        _emit_ngrams(tokens, text[cursor:], "")


def _push_pattern_tokens(
    tokens: list[str],
    text: str,
    patterns: list[tuple[str, re.Pattern[str], re.Pattern[str] | None]],
    positive_text: str | None = None,
) -> None:
    pos = text if positive_text is None else positive_text
    for signal, pattern, required in patterns:
        src = text if signal == "negation_cue" else (_relative_day_text(pos) if signal == "time_short_horizon" else pos)
        if pattern.search(src) and (required is None or required.search(src)):
            tokens.append(f"SEM:{signal}")


def collect_feature_tokens(
    query: str,
    bt: str = "not_provided",
    trad: str = "any",
    depth: str = "standard",
    has_manual_cast: bool = False,
    has_house_facing: bool = False,
) -> list[str]:
    prepared = prepare_query(query)
    raw = prepared["text"]
    positive_text = prepared["positive_text"]
    wild = prepared["wild"]
    wide_length = prepared["wide_length"]
    long_term = prepared["long_term"]
    short_term = prepared["short_term"]
    two_person = prepared["two_person"]

    tokens: list[str] = []
    if wild:
        tokens.append(f"SEM:wild_{wild}")
        tokens.append(f"SEM:wild_{wild}")
    if wide_length <= 6:
        tokens.append("SEM:short_fragment")
    elif wide_length >= 75:
        tokens.append("SEM:long_story")

    for signal, pat in _STRUCTURED_FEATURES:
        if pat.search(raw):
            tokens.append(f"SEM:{signal}")

    _push_ngrams(tokens, raw)

    if wide_length >= 75:
        tail = raw[-45:]
        tail_positive = _NEGATED_CLAUSE_RE.sub(" ", tail)
        _push_ngrams(tokens, tail)
        _push_pattern_tokens(tokens, tail, _SEMANTIC_PATTERNS, tail_positive)

    tokens.extend([f"OPT:bt={bt}", f"OPT:trad={trad}", f"OPT:depth={depth}"])
    if has_manual_cast:
        tokens.append("OPT:manual=1")
    if has_house_facing:
        tokens.append("OPT:facing=1")
    if long_term:
        tokens.append("SEM:long_term")
    if short_term:
        tokens.append("SEM:short_term")
    if two_person:
        tokens.append("SEM:two_person")
    if len(_TWO_BIRTHDATES_RE.findall(positive_text)) >= 2:
        tokens.append("SEM:two_birthdates")

    _push_pattern_tokens(tokens, raw, _SEMANTIC_PATTERNS, positive_text)

    if bt == "unknown" and short_term and not long_term:
        tokens.append("INT:unknown_short")
    if bt == "unknown" and long_term:
        tokens.append("INT:unknown_long")
    if bt == "range" and _RANGE_ASTRO_RE.search(raw):
        tokens.append("INT:range_astrolabe")
    if bt == "range" and _RANGE_QIZHENG_RE.search(raw):
        tokens.append("INT:range_qizheng")
    if trad == "western_cards" and two_person:
        tokens.append("INT:western_synastry")
    if trad == "western_cards" and short_term:
        tokens.append("INT:western_short")
    if trad == "folk_signs" and short_term:
        tokens.append("INT:folk_short")
    if depth == "quick" and short_term:
        tokens.append("INT:quick_short")
    if depth == "deep" and long_term:
        tokens.append("INT:deep_long")
    if has_house_facing:
        residential = bool(_FACING_RESIDENTIAL_RE.search(raw))
        if residential or "全屋" in raw:
            tokens.append("INT:facing_residential")
        if not residential:
            tokens.append("INT:facing_xuankong")

    return tokens


def fnv1a_32(text: str) -> int:
    """UTF-16 code-unit FNV-1a 32-bit hash matching JS charCodeAt."""
    h = 0x811C9DC5
    encoded = text.encode("utf-16-le")
    for i in range(0, len(encoded), 2):
        code_unit = encoded[i] | (encoded[i + 1] << 8)
        h ^= code_unit
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h
