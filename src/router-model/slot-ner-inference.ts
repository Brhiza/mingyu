import featureRules from './feature-rules.json';
import { type ExtractedSlotSpan, type SlotEntityType } from './runtime-hook';
import { ensureSlotRuntime } from './slot-ner-decode';
import { conv1dSame, layerNormAndGeluInPlace, matVec, runGruDirection, viterbiDecode } from './slot-ner-kernels';

const CHAR_FOLD_MAP = new Map<string, string>(
  (featureRules.characterPairs as string[])
    .filter((pair) => pair.length === 2)
    .map((pair) => [pair[0]!, pair[1]!]),
);

const HAN_DIGITS = '零〇一二两三四五六七八九十廿卅百';
const DATE_UNITS = '年月日号初廿闰腊正冬';
const TIME_UNITS = '点时分秒半刻子丑寅卯辰巳午未申酉戌亥早午晚夜凌';
const CAL_FEST_CUES = '公阳农阴旧新节诞秋夕午旦春除重腊';
const LOC_SUFFIXES = '省市区县镇乡州旗盟岛港村';
const GENDER_CUES = '男女乾坤';
const ROLE_CUES = '我你他她俩方主伴侣对象夫妻婆公爸妈父母亲哥姐弟妹闺';
const AGE_CUES = '岁大小后属生出生';
const PUNCT_CHARS = ',，、.;；:：!！?？()（）[]【】-—~～/·"\'“”‘’';
const SPACE_CHARS = ' \t\r\n';

function foldChar(rawChar: string): string {
  const nfkc = rawChar.normalize('NFKC');
  const cp = nfkc.codePointAt(0);
  const ch = (cp !== undefined ? String.fromCodePoint(cp) : rawChar).toLowerCase();
  return CHAR_FOLD_MAP.get(ch) ?? ch;
}

function fillCharFeatures(ch: string, out: Float64Array, offset: number): void {
  out[offset] = ch >= '0' && ch <= '9' ? 1 : 0;
  out[offset + 1] = HAN_DIGITS.includes(ch) ? 1 : 0;
  out[offset + 2] = DATE_UNITS.includes(ch) ? 1 : 0;
  out[offset + 3] = TIME_UNITS.includes(ch) ? 1 : 0;
  out[offset + 4] = CAL_FEST_CUES.includes(ch) ? 1 : 0;
  out[offset + 5] = LOC_SUFFIXES.includes(ch) ? 1 : 0;
  out[offset + 6] = GENDER_CUES.includes(ch) ? 1 : 0;
  out[offset + 7] = ROLE_CUES.includes(ch) ? 1 : 0;
  out[offset + 8] = AGE_CUES.includes(ch) ? 1 : 0;
  out[offset + 9] = PUNCT_CHARS.includes(ch) ? 1 : 0;
  out[offset + 10] = SPACE_CHARS.includes(ch) ? 1 : 0;
  out[offset + 11] = ch >= 'a' && ch <= 'z' ? 1 : 0;
}

const MAX_SLOT_NER_CHARS = 512;

export function predictSlotTagIds(text: string): Int32Array {
  const chars = Array.from(text).slice(0, MAX_SLOT_NER_CHARS);
  if (!chars.length) return new Int32Array(0);
  const rt = ensureSlotRuntime();
  const T = chars.length;
  const { charEmb: embDim, charFeat: featDim, conv: convDim, gruHidden: H } = rt.artifact.dims;
  const inDim = embDim + featDim;
  const x = new Float64Array(T * inDim);

  for (let t = 0; t < T; t++) {
    const ch = foldChar(chars[t]!);
    const id = rt.charMap.get(ch) ?? 1;
    const embScale = rt.charEmb.scales[id]!;
    const embOff = id * embDim;
    const dstBase = t * inDim;
    for (let d = 0; d < embDim; d++) x[dstBase + d] = rt.charEmb.w[embOff + d]! * embScale;
    fillCharFeatures(ch, x, dstBase + embDim);
  }

  const h1 = new Float64Array(T * convDim);
  conv1dSame(x, T, inDim, rt.conv1, 3, h1);
  layerNormAndGeluInPlace(h1, T, convDim, rt.ln1);

  const h2 = new Float64Array(T * convDim);
  conv1dSame(h1, T, convDim, rt.conv2, 5, h2);
  layerNormAndGeluInPlace(h2, T, convDim, rt.ln2, h1);

  const biOut = new Float64Array(T * H * 2);
  runGruDirection(h2, T, convDim, H, rt.gruFwdIh, rt.gruFwdHh, false, biOut, 0);
  runGruDirection(h2, T, convDim, H, rt.gruBwdIh, rt.gruBwdHh, true, biOut, H);

  const numTags = rt.artifact.bioTags.length;
  const emissions = new Float64Array(T * numTags);
  const stepEm = new Float64Array(numTags);
  for (let t = 0; t < T; t++) {
    matVec(rt.fcEmit, biOut, t * H * 2, stepEm);
    emissions.set(stepEm, t * numTags);
  }
  return viterbiDecode(emissions, T, numTags, rt.crfStart, rt.crfTrans, rt.crfEnd);
}

const SLOT_CACHE = new Map<string, ExtractedSlotSpan[]>();

function cloneSpans(spans: readonly ExtractedSlotSpan[]): ExtractedSlotSpan[] {
  return spans.map((span) => ({ ...span }));
}

/** 从原始中文文本中提取结构化槽位实体（DATE / TIME / LOC / GENDER / ROLE / REL_AGE / NAME / QUEST）。 */
export function extractSlots(text: string): ExtractedSlotSpan[] {
  if (!text) return [];
  const canCache = text.length <= MAX_SLOT_NER_CHARS;
  if (canCache) {
    const cached = SLOT_CACHE.get(text);
    if (cached) {
      SLOT_CACHE.delete(text);
      SLOT_CACHE.set(text, cached);
      return cloneSpans(cached);
    }
  }

  const rt = ensureSlotRuntime();
  const codePoints = Array.from(text);
  const usedCodePoints = codePoints.slice(0, MAX_SLOT_NER_CHARS);
  const cpToUtf16: number[] = new Array(usedCodePoints.length + 1);
  let utf16Pos = 0;
  for (let i = 0; i < usedCodePoints.length; i++) {
    cpToUtf16[i] = utf16Pos;
    utf16Pos += usedCodePoints[i]!.length;
  }
  cpToUtf16[usedCodePoints.length] = utf16Pos;
  const boundedText = usedCodePoints.length === codePoints.length ? text : text.slice(0, utf16Pos);
  const tagIds = predictSlotTagIds(boundedText);
  const tags = rt.artifact.bioTags;
  const spans: ExtractedSlotSpan[] = [];
  let curType: SlotEntityType | null = null;
  let curStart = 0;

  const flush = (endCp: number) => {
    if (!curType) return;
    const rawStart = cpToUtf16[curStart]!;
    const rawEnd = cpToUtf16[endCp]!;
    const rawSlice = boundedText.slice(rawStart, rawEnd);
    const trimmed = rawSlice.trim();
    if (trimmed.length > 0) {
      const leadSpace = rawSlice.length - rawSlice.trimStart().length;
      const start = rawStart + leadSpace;
      spans.push({ type: curType, text: trimmed, start, end: start + trimmed.length });
    }
    curType = null;
  };

  for (let i = 0; i < tagIds.length; i++) {
    const tag = tags[tagIds[i]!]!;
    if (tag === 'O') {
      flush(i);
    } else if (tag.startsWith('B-')) {
      flush(i);
      curType = tag.slice(2) as SlotEntityType;
      curStart = i;
    } else if (tag.startsWith('I-')) {
      const nextType = tag.slice(2) as SlotEntityType;
      if (curType !== nextType) {
        flush(i);
        curType = nextType;
        curStart = i;
      }
    }
  }
  flush(tagIds.length);

  if (canCache) {
    if (SLOT_CACHE.size >= 128) {
      const oldest = SLOT_CACHE.keys().next().value;
      if (oldest !== undefined) SLOT_CACHE.delete(oldest);
    }
    SLOT_CACHE.set(text, spans);
  }
  return cloneSpans(spans);
}
