import featureRules from './feature-rules.json';
import slotWeightsJson from './slot-weights.json' with { type: 'json' };
import { registerSlotExtractor, type ExtractedSlotSpan, type SlotEntityType } from './runtime-hook';

interface PackedMat {
  rows: number;
  cols: number;
  wInt8: string;
  scales: number[];
  bias?: number[];
}

interface PackedLN {
  weight: number[];
  bias: number[];
}

interface SlotNerArtifact {
  version: string;
  bioTags: string[];
  dims: { vocab: number; charEmb: number; charFeat: number; conv: number; gruHidden: number };
  vocab: string[];
  charEmb: PackedMat;
  conv1: PackedMat;
  ln1: PackedLN;
  conv2: PackedMat;
  ln2: PackedLN;
  gruFwdIh: PackedMat;
  gruFwdHh: PackedMat;
  gruBwdIh: PackedMat;
  gruBwdHh: PackedMat;
  fcEmit: PackedMat;
  crf: { start: number[]; end: number[]; trans: number[][] };
}

interface DecodedMat {
  rows: number;
  cols: number;
  w: Int8Array;
  scales: Float64Array;
  bias?: Float64Array;
}

interface DecodedLN {
  w: Float64Array;
  b: Float64Array;
}

interface DecodedSlotRuntime {
  artifact: SlotNerArtifact;
  charMap: Map<string, number>;
  charEmb: DecodedMat;
  conv1: DecodedMat;
  ln1: DecodedLN;
  conv2: DecodedMat;
  ln2: DecodedLN;
  gruFwdIh: DecodedMat;
  gruFwdHh: DecodedMat;
  gruBwdIh: DecodedMat;
  gruBwdHh: DecodedMat;
  fcEmit: DecodedMat;
  crfStart: Float64Array;
  crfEnd: Float64Array;
  crfTrans: Float64Array;
}

const SQRT_2_OVER_PI = Math.sqrt(2 / Math.PI);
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

let decodedSlot: DecodedSlotRuntime | null = null;

function decodeBase64Int8(b64: string): Int8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Int8Array(bytes.buffer);
}

function decodeMat(spec: PackedMat): DecodedMat {
  return {
    rows: spec.rows,
    cols: spec.cols,
    w: decodeBase64Int8(spec.wInt8),
    scales: Float64Array.from(spec.scales),
    ...(spec.bias && { bias: Float64Array.from(spec.bias) }),
  };
}

function decodeLN(spec: PackedLN): DecodedLN {
  return { w: Float64Array.from(spec.weight), b: Float64Array.from(spec.bias) };
}

function ensureSlotRuntime(): DecodedSlotRuntime {
  if (decodedSlot) return decodedSlot;
  const artifact = slotWeightsJson as unknown as SlotNerArtifact;
  const numTags = artifact.bioTags.length;
  const crfTrans = new Float64Array(numTags * numTags);
  for (let i = 0; i < numTags; i++) {
    const row = artifact.crf.trans[i]!;
    for (let j = 0; j < numTags; j++) crfTrans[i * numTags + j] = row[j]!;
  }
  decodedSlot = {
    artifact,
    charMap: new Map(artifact.vocab.map((ch, idx) => [ch, idx])),
    charEmb: decodeMat(artifact.charEmb),
    conv1: decodeMat(artifact.conv1),
    ln1: decodeLN(artifact.ln1),
    conv2: decodeMat(artifact.conv2),
    ln2: decodeLN(artifact.ln2),
    gruFwdIh: decodeMat(artifact.gruFwdIh),
    gruFwdHh: decodeMat(artifact.gruFwdHh),
    gruBwdIh: decodeMat(artifact.gruBwdIh),
    gruBwdHh: decodeMat(artifact.gruBwdHh),
    fcEmit: decodeMat(artifact.fcEmit),
    crfStart: Float64Array.from(artifact.crf.start),
    crfEnd: Float64Array.from(artifact.crf.end),
    crfTrans,
  };
  return decodedSlot;
}

function foldChar(rawChar: string): string {
  const nfkc = rawChar.normalize('NFKC');
  const ch = (nfkc[0] ?? rawChar).toLowerCase();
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

function conv1dSame(
  input: Float64Array,
  T: number,
  CIn: number,
  mat: DecodedMat,
  k: number,
  out: Float64Array,
): void {
  const COut = mat.rows;
  const pad = Math.floor(k / 2);
  const { w, scales, bias } = mat;
  for (let t = 0; t < T; t++) {
    const outBase = t * COut;
    for (let r = 0; r < COut; r++) {
      let acc = 0;
      const wRow = r * CIn * k;
      for (let c = 0; c < CIn; c++) {
        const wcBase = wRow + c * k;
        for (let j = 0; j < k; j++) {
          const tj = t + j - pad;
          if (tj >= 0 && tj < T) acc += w[wcBase + j]! * input[tj * CIn + c]!;
        }
      }
      out[outBase + r] = acc * scales[r]! + (bias ? bias[r]! : 0);
    }
  }
}

function layerNormAndGeluInPlace(
  data: Float64Array,
  T: number,
  D: number,
  ln: DecodedLN,
  residual?: Float64Array,
): void {
  for (let t = 0; t < T; t++) {
    const base = t * D;
    let sum = 0;
    for (let i = 0; i < D; i++) {
      const val = residual ? data[base + i]! + residual[base + i]! : data[base + i]!;
      data[base + i] = val;
      sum += val;
    }
    const mean = sum / D;
    let sq = 0;
    for (let i = 0; i < D; i++) {
      const d = data[base + i]! - mean;
      sq += d * d;
    }
    const invStd = 1 / Math.sqrt(sq / D + 1e-5);
    for (let i = 0; i < D; i++) {
      const x = ((data[base + i]! - mean) * invStd) * ln.w[i]! + ln.b[i]!;
      data[base + i] = 0.5 * x * (1 + Math.tanh(SQRT_2_OVER_PI * (x + 0.044715 * x * x * x)));
    }
  }
}

function sigmoid(x: number): number {
  const clamped = x > 60 ? 60 : x < -60 ? -60 : x;
  return 1 / (1 + Math.exp(-clamped));
}

function matVec(mat: DecodedMat, x: Float64Array, xOffset: number, out: Float64Array): void {
  const { rows, cols, w, scales, bias } = mat;
  for (let r = 0; r < rows; r++) {
    let acc = 0;
    const base = r * cols;
    for (let c = 0; c < cols; c++) acc += w[base + c]! * x[xOffset + c]!;
    out[r] = acc * scales[r]! + (bias ? bias[r]! : 0);
  }
}

function runGruDirection(
  input: Float64Array,
  T: number,
  inDim: number,
  H: number,
  wIh: DecodedMat,
  wHh: DecodedMat,
  reverse: boolean,
  outBi: Float64Array,
  outOffset: number,
): void {
  const h = new Float64Array(H);
  const gi = new Float64Array(3 * H);
  const gh = new Float64Array(3 * H);
  const outStride = 2 * H;
  for (let step = 0; step < T; step++) {
    const t = reverse ? T - 1 - step : step;
    matVec(wIh, input, t * inDim, gi);
    matVec(wHh, h, 0, gh);
    const tOut = t * outStride + outOffset;
    for (let i = 0; i < H; i++) {
      const r = sigmoid(gi[i]! + gh[i]!);
      const z = sigmoid(gi[H + i]! + gh[H + i]!);
      const n = Math.tanh(gi[2 * H + i]! + r * gh[2 * H + i]!);
      const nextH = (1 - z) * n + z * h[i]!;
      h[i] = nextH;
      outBi[tOut + i] = nextH;
    }
  }
}

function viterbiDecode(
  emissions: Float64Array,
  T: number,
  C: number,
  startT: Float64Array,
  trans: Float64Array,
  endT: Float64Array,
): Int32Array {
  let score = new Float64Array(C);
  let nextScore = new Float64Array(C);
  for (let c = 0; c < C; c++) score[c] = startT[c]! + emissions[c]!;

  const back = T > 1 ? new Int32Array((T - 1) * C) : new Int32Array(0);
  for (let t = 1; t < T; t++) {
    const emBase = t * C;
    const backBase = (t - 1) * C;
    for (let to = 0; to < C; to++) {
      let bestVal = -Infinity;
      let bestPrev = 0;
      for (let from = 0; from < C; from++) {
        const cand = score[from]! + trans[from * C + to]!;
        if (cand > bestVal) {
          bestVal = cand;
          bestPrev = from;
        }
      }
      back[backBase + to] = bestPrev;
      nextScore[to] = bestVal + emissions[emBase + to]!;
    }
    const tmp = score;
    score = nextScore;
    nextScore = tmp;
  }

  let bestLast = 0;
  let bestFinal = -Infinity;
  for (let c = 0; c < C; c++) {
    const s = score[c]! + endT[c]!;
    if (s > bestFinal) {
      bestFinal = s;
      bestLast = c;
    }
  }

  const path = new Int32Array(T);
  path[T - 1] = bestLast;
  for (let t = T - 2; t >= 0; t--) {
    bestLast = back[t * C + bestLast]!;
    path[t] = bestLast;
  }
  return path;
}

/** 运行端侧字符级 BiGRU+CRF 模型，输出每个位置与标签对齐的实体标签序列 ID。 */
export function predictSlotTagIds(text: string): Int32Array {
  if (!text.length) return new Int32Array(0);
  const rt = ensureSlotRuntime();
  const T = text.length;
  const { charEmb: embDim, charFeat: featDim, conv: convDim, gruHidden: H } = rt.artifact.dims;
  const inDim = embDim + featDim;
  const x = new Float64Array(T * inDim);

  for (let t = 0; t < T; t++) {
    const ch = foldChar(text[t]!);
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

/** 从原始中文文本中提取结构化槽位实体（DATE / TIME / LOC / GENDER / ROLE / REL_AGE / NAME / QUEST）。 */
export function extractSlots(text: string): ExtractedSlotSpan[] {
  if (!text) return [];
  const cached = SLOT_CACHE.get(text);
  if (cached) return cached;

  const rt = ensureSlotRuntime();
  const tagIds = predictSlotTagIds(text);
  const tags = rt.artifact.bioTags;
  const spans: ExtractedSlotSpan[] = [];
  let curType: SlotEntityType | null = null;
  let curStart = 0;

  const flush = (end: number) => {
    if (!curType) return;
    const rawSlice = text.slice(curStart, end);
    const trimmed = rawSlice.trim();
    if (trimmed.length > 0) {
      const leadSpace = rawSlice.length - rawSlice.trimStart().length;
      const start = curStart + leadSpace;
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

  if (SLOT_CACHE.size >= 128) {
    const oldest = SLOT_CACHE.keys().next().value;
    if (oldest !== undefined) SLOT_CACHE.delete(oldest);
  }
  SLOT_CACHE.set(text, spans);
  return spans;
}

registerSlotExtractor((text) => extractSlots(text));
