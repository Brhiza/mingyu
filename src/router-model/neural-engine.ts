import weightsJson from './weights.json' with { type: 'json' };
import { collectFeatureTokens, prepareQuery, type MethodId, type RouterInput } from './features';
import {
  registerMultiTaskPredictor,
  registerSemanticEmbedder,
  type EmotionalToneId,
  type HeadPrediction,
  type InteractionModeId,
  type MultiTaskPredictOptions,
  type MultiTaskPrediction,
  type TimeIntentId,
} from './runtime-hook';
import type { TopicId } from './topic-domain-map';

interface PackedLinear {
  rows: number;
  cols: number;
  wInt8: string;
  scales: number[];
  bias: number[];
}

interface PackedEmb {
  rows: number;
  cols: number;
  wInt8: string;
  scales: number[];
}

interface PackedLayerNorm {
  weight: number[];
  bias: number[];
}

interface PackedPool {
  attnQ: number[][];
  lnMean: PackedLayerNorm;
  lnA0: PackedLayerNorm;
  lnA1: PackedLayerNorm;
}

interface PackedTrunk {
  proj: PackedLinear;
  lnIn: PackedLayerNorm;
  fc1: PackedLinear;
  fc2: PackedLinear;
  lnOut: PackedLayerNorm;
}

interface HeadTemps {
  method: number;
  topic: number;
  framework: number;
  relationship: number;
  time_intent: number;
  quality_flags: [number, number];
  interaction_mode: number;
  emotional_tone: number;
}

interface MultiTaskArtifact {
  version: string;
  methods: MethodId[];
  topics: TopicId[];
  frameworks: string[];
  relationships: string[];
  timeIntents: TimeIntentId[];
  interactionModes: InteractionModeId[];
  emotionalTones: EmotionalToneId[];
  dims: { vocab: number; hashBuckets: number; embed: number; branch: number; hidden: number };
  oovIdf: number;
  oovAttnPenalty: number;
  vocab: string[];
  idf: number[];
  emb: PackedEmb;
  poolA: PackedPool;
  poolB1: PackedPool;
  poolB2: PackedPool;
  trunkA: PackedTrunk;
  trunkB1: PackedTrunk;
  trunkB2: PackedTrunk;
  fcB2ToB1: PackedLinear;
  lnFuseB1: PackedLayerNorm;
  fcB1ToB2: PackedLinear;
  lnFuseB2: PackedLayerNorm;
  fcB1ToA: PackedLinear;
  fcB2ToA: PackedLinear;
  lnFuseA: PackedLayerNorm;
  heads: {
    method: PackedLinear;
    topic: PackedLinear;
    framework: PackedLinear;
    relationship: PackedLinear;
    time_intent: PackedLinear;
    quality_flags: PackedLinear;
    interaction_mode: PackedLinear;
    emotional_tone: PackedLinear;
  };
  embedHead?: { fc1: PackedLinear; fc2: PackedLinear };
  headTemps?: HeadTemps;
}

interface DecodedMatrix {
  rows: number;
  cols: number;
  w: Int8Array;
  scales: Float64Array;
  bias: Float64Array;
}

interface DecodedLayerNorm {
  w: Float64Array;
  b: Float64Array;
}

interface DecodedPool {
  q0: Float64Array;
  q1: Float64Array;
  lnMean: DecodedLayerNorm;
  lnA0: DecodedLayerNorm;
  lnA1: DecodedLayerNorm;
}

interface DecodedTrunk {
  proj: DecodedMatrix;
  lnIn: DecodedLayerNorm;
  fc1: DecodedMatrix;
  fc2: DecodedMatrix;
  lnOut: DecodedLayerNorm;
}

interface DecodedRuntime {
  artifact: MultiTaskArtifact;
  vocabulary: Map<string, number>;
  idf: Float64Array;
  embW: Int8Array;
  embScales: Float64Array;
  poolA: DecodedPool;
  poolB1: DecodedPool;
  poolB2: DecodedPool;
  trunkA: DecodedTrunk;
  trunkB1: DecodedTrunk;
  trunkB2: DecodedTrunk;
  fcB2ToB1: DecodedMatrix;
  lnFuseB1: DecodedLayerNorm;
  fcB1ToB2: DecodedMatrix;
  lnFuseB2: DecodedLayerNorm;
  fcB1ToA: DecodedMatrix;
  fcB2ToA: DecodedMatrix;
  lnFuseA: DecodedLayerNorm;
  heads: {
    method: DecodedMatrix;
    topic: DecodedMatrix;
    framework: DecodedMatrix;
    relationship: DecodedMatrix;
    timeIntent: DecodedMatrix;
    qualityFlags: DecodedMatrix;
    interactionMode: DecodedMatrix;
    emotionalTone: DecodedMatrix;
  };
  embedHead?: { fc1: DecodedMatrix; fc2: DecodedMatrix };
  temps: HeadTemps;
  scratch: {
    meanVec: Float64Array;
    a0Vec: Float64Array;
    a1Vec: Float64Array;
    h0: Float64Array;
    projBuf: Float64Array;
    hIn: Float64Array;
    hidden: Float64Array;
    h2: Float64Array;
    featA: Float64Array;
    featB1: Float64Array;
    featB2: Float64Array;
    geluB1: Float64Array;
    geluB2: Float64Array;
    cross1: Float64Array;
    cross2: Float64Array;
    outA: Float64Array;
    outB1: Float64Array;
    outB2: Float64Array;
    topicLogits: Float64Array;
    fwLogits: Float64Array;
    relLogits: Float64Array;
    tiLogits: Float64Array;
    qfLogits: Float64Array;
    imLogits: Float64Array;
    toneLogits: Float64Array;
    embedIn: Float64Array;
    embedHid: Float64Array;
    embedGelu: Float64Array;
    embedOut: Float64Array;
    s0: Float64Array;
    s1: Float64Array;
  };
}

const SQRT_2_OVER_PI = Math.sqrt(2 / Math.PI);
let decoded: DecodedRuntime | null = null;

function decodeBase64Int8(base64: string): Int8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int8Array(bytes.buffer);
}

function decodeLinear(spec: PackedLinear): DecodedMatrix {
  return {
    rows: spec.rows,
    cols: spec.cols,
    w: decodeBase64Int8(spec.wInt8),
    scales: Float64Array.from(spec.scales),
    bias: Float64Array.from(spec.bias),
  };
}

function decodeLayerNorm(spec: PackedLayerNorm): DecodedLayerNorm {
  return {
    w: Float64Array.from(spec.weight),
    b: Float64Array.from(spec.bias),
  };
}

function decodePool(spec: PackedPool): DecodedPool {
  return {
    q0: Float64Array.from(spec.attnQ[0]),
    q1: Float64Array.from(spec.attnQ[1]),
    lnMean: decodeLayerNorm(spec.lnMean),
    lnA0: decodeLayerNorm(spec.lnA0),
    lnA1: decodeLayerNorm(spec.lnA1),
  };
}

function decodeTrunk(spec: PackedTrunk): DecodedTrunk {
  return {
    proj: decodeLinear(spec.proj),
    lnIn: decodeLayerNorm(spec.lnIn),
    fc1: decodeLinear(spec.fc1),
    fc2: decodeLinear(spec.fc2),
    lnOut: decodeLayerNorm(spec.lnOut),
  };
}

function ensureDecoded(): DecodedRuntime {
  if (decoded) return decoded;
  const artifact = weightsJson as unknown as MultiTaskArtifact;
  const { embed, branch, hidden } = artifact.dims;
  const heads = {
    method: decodeLinear(artifact.heads.method),
    topic: decodeLinear(artifact.heads.topic),
    framework: decodeLinear(artifact.heads.framework),
    relationship: decodeLinear(artifact.heads.relationship),
    timeIntent: decodeLinear(artifact.heads.time_intent),
    qualityFlags: decodeLinear(artifact.heads.quality_flags),
    interactionMode: decodeLinear(artifact.heads.interaction_mode),
    emotionalTone: decodeLinear(artifact.heads.emotional_tone),
  };
  const temps: HeadTemps = artifact.headTemps ?? {
    method: 1,
    topic: 1,
    framework: 1,
    relationship: 1,
    time_intent: 1,
    quality_flags: [1, 1],
    interaction_mode: 1,
    emotional_tone: 1,
  };
  const embedHead = artifact.embedHead
    ? { fc1: decodeLinear(artifact.embedHead.fc1), fc2: decodeLinear(artifact.embedHead.fc2) }
    : undefined;
  decoded = {
    artifact,
    vocabulary: new Map(artifact.vocab.map((word, index) => [word, index])),
    idf: Float64Array.from(artifact.idf),
    embW: decodeBase64Int8(artifact.emb.wInt8),
    embScales: Float64Array.from(artifact.emb.scales),
    poolA: decodePool(artifact.poolA),
    poolB1: decodePool(artifact.poolB1),
    poolB2: decodePool(artifact.poolB2),
    trunkA: decodeTrunk(artifact.trunkA),
    trunkB1: decodeTrunk(artifact.trunkB1),
    trunkB2: decodeTrunk(artifact.trunkB2),
    fcB2ToB1: decodeLinear(artifact.fcB2ToB1),
    lnFuseB1: decodeLayerNorm(artifact.lnFuseB1),
    fcB1ToB2: decodeLinear(artifact.fcB1ToB2),
    lnFuseB2: decodeLayerNorm(artifact.lnFuseB2),
    fcB1ToA: decodeLinear(artifact.fcB1ToA),
    fcB2ToA: decodeLinear(artifact.fcB2ToA),
    lnFuseA: decodeLayerNorm(artifact.lnFuseA),
    heads,
    ...(embedHead && { embedHead }),
    temps,
    scratch: {
      meanVec: new Float64Array(embed),
      a0Vec: new Float64Array(embed),
      a1Vec: new Float64Array(embed),
      h0: new Float64Array(embed * 3),
      projBuf: new Float64Array(branch),
      hIn: new Float64Array(branch),
      hidden: new Float64Array(hidden),
      h2: new Float64Array(branch),
      featA: new Float64Array(branch),
      featB1: new Float64Array(branch),
      featB2: new Float64Array(branch),
      geluB1: new Float64Array(branch),
      geluB2: new Float64Array(branch),
      cross1: new Float64Array(branch),
      cross2: new Float64Array(branch),
      outA: new Float64Array(branch),
      outB1: new Float64Array(branch),
      outB2: new Float64Array(branch),
      topicLogits: new Float64Array(heads.topic.rows),
      fwLogits: new Float64Array(heads.framework.rows),
      relLogits: new Float64Array(heads.relationship.rows),
      tiLogits: new Float64Array(heads.timeIntent.rows),
      qfLogits: new Float64Array(heads.qualityFlags.rows),
      imLogits: new Float64Array(heads.interactionMode.rows),
      toneLogits: new Float64Array(heads.emotionalTone.rows),
      embedIn: new Float64Array(branch * 2),
      embedHid: new Float64Array(embedHead?.fc1.rows ?? 192),
      embedGelu: new Float64Array(embedHead?.fc1.rows ?? 192),
      embedOut: new Float64Array(embedHead?.fc2.rows ?? 128),
      s0: new Float64Array(256),
      s1: new Float64Array(256),
    },
  };
  return decoded;
}

export function fnv1a32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

function applyLayerNorm(x: Float64Array, ln: DecodedLayerNorm, out: Float64Array, outOffset = 0): void {
  const n = x.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += x[i];
  const mean = sum / n;
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const d = x[i] - mean;
    sq += d * d;
  }
  const invStd = 1 / Math.sqrt(sq / n + 1e-5);
  for (let i = 0; i < n; i++) {
    out[outOffset + i] = ((x[i] - mean) * invStd) * ln.w[i] + ln.b[i];
  }
}

function applyGeluTanh(src: Float64Array, dst: Float64Array): void {
  for (let i = 0; i < src.length; i++) {
    const x = src[i];
    dst[i] = 0.5 * x * (1 + Math.tanh(SQRT_2_OVER_PI * (x + 0.044715 * x * x * x)));
  }
}

function matVecScaled(mat: DecodedMatrix, x: Float64Array, out: Float64Array, temp = 1): void {
  const { rows, cols, w, scales, bias } = mat;
  const invT = temp === 1 ? 1 : 1 / temp;
  for (let r = 0; r < rows; r++) {
    let acc = 0;
    const offset = r * cols;
    for (let c = 0; c < cols; c++) {
      acc += w[offset + c] * x[c];
    }
    out[r] = (acc * scales[r] + bias[r]) * invT;
  }
}

export function softmax(logits: Float64Array): Float64Array {
  let max = -Infinity;
  for (let i = 0; i < logits.length; i++) {
    if (logits[i] > max) max = logits[i];
  }
  const probs = new Float64Array(logits.length);
  let total = 0;
  for (let i = 0; i < logits.length; i++) {
    const v = Math.exp(logits[i] - max);
    probs[i] = v;
    total += v;
  }
  const inv = 1 / (total || 1);
  for (let i = 0; i < probs.length; i++) probs[i] *= inv;
  return probs;
}

function buildHeadPrediction<T extends string>(labels: readonly T[], logits: Float64Array): HeadPrediction<T> {
  const probsArr = softmax(logits);
  const probs = {} as Record<T, number>;
  let topIdx = 0;
  let secondIdx = -1;
  for (let i = 0; i < labels.length; i++) {
    probs[labels[i]] = probsArr[i];
    if (probsArr[i] > probsArr[topIdx]) {
      secondIdx = topIdx;
      topIdx = i;
    } else if (i !== topIdx && (secondIdx === -1 || probsArr[i] > probsArr[secondIdx])) {
      secondIdx = i;
    }
  }
  return {
    top: labels[topIdx],
    confidence: probsArr[topIdx],
    ...(secondIdx >= 0 && { second: labels[secondIdx], secondConfidence: probsArr[secondIdx] }),
    probs,
  };
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

export function getModelMethods(): readonly MethodId[] {
  return ensureDecoded().artifact.methods;
}

function runAttentionPool(
  rt: DecodedRuntime,
  indices: number[],
  weights: number[],
  pool: DecodedPool,
): void {
  const { embed: D, vocab: V } = rt.artifact.dims;
  const invSqrtD = 1 / Math.sqrt(D);
  const oovPenalty = rt.artifact.oovAttnPenalty;
  const s = rt.scratch;
  s.meanVec.fill(0);
  s.a0Vec.fill(0);
  s.a1Vec.fill(0);

  const L = indices.length;
  if (L > 0) {
    if (L > s.s0.length) {
      s.s0 = new Float64Array(L);
      s.s1 = new Float64Array(L);
    }
    const { s0, s1 } = s;
    let max0 = -Infinity;
    let max1 = -Infinity;

    for (let i = 0; i < L; i++) {
      const idx = indices[i];
      const w = weights[i];
      const scale = rt.embScales[idx];
      const wScale = w * scale;
      const offset = idx * D;
      let dot0 = 0;
      let dot1 = 0;
      for (let d = 0; d < D; d++) {
        const q = rt.embW[offset + d];
        s.meanVec[d] += q * wScale;
        const embVal = q * scale;
        dot0 += pool.q0[d] * embVal;
        dot1 += pool.q1[d] * embVal;
      }
      const prior = Math.log(Math.max(w, 1e-6)) - (idx >= V ? oovPenalty : 0);
      const sc0 = dot0 * invSqrtD + prior;
      const sc1 = dot1 * invSqrtD + prior;
      s0[i] = sc0;
      s1[i] = sc1;
      if (sc0 > max0) max0 = sc0;
      if (sc1 > max1) max1 = sc1;
    }

    let z0 = 0;
    let z1 = 0;
    for (let i = 0; i < L; i++) {
      s0[i] = Math.exp(s0[i] - max0);
      s1[i] = Math.exp(s1[i] - max1);
      z0 += s0[i];
      z1 += s1[i];
    }
    const invZ0 = 1 / (z0 || 1);
    const invZ1 = 1 / (z1 || 1);
    for (let i = 0; i < L; i++) {
      const idx = indices[i];
      const scale = rt.embScales[idx];
      const a0 = s0[i] * invZ0 * scale;
      const a1 = s1[i] * invZ1 * scale;
      const offset = idx * D;
      for (let d = 0; d < D; d++) {
        const q = rt.embW[offset + d];
        s.a0Vec[d] += q * a0;
        s.a1Vec[d] += q * a1;
      }
    }
  }

  applyLayerNorm(s.meanVec, pool.lnMean, s.h0, 0);
  applyLayerNorm(s.a0Vec, pool.lnA0, s.h0, D);
  applyLayerNorm(s.a1Vec, pool.lnA1, s.h0, D * 2);
}

function runTrunk(
  h0: Float64Array,
  trunk: DecodedTrunk,
  projBuf: Float64Array,
  hIn: Float64Array,
  hidden: Float64Array,
  h2: Float64Array,
  outFeat: Float64Array,
): void {
  matVecScaled(trunk.proj, h0, projBuf);
  applyLayerNorm(projBuf, trunk.lnIn, hIn);
  matVecScaled(trunk.fc1, hIn, hidden);
  applyGeluTanh(hidden, hidden);
  matVecScaled(trunk.fc2, hidden, h2);
  for (let i = 0; i < h2.length; i++) h2[i] += hIn[i];
  applyLayerNorm(h2, trunk.lnOut, outFeat);
}

function isHashableNgram(tok: string): boolean {
  return (
    tok.startsWith('1:') ||
    tok.startsWith('2:') ||
    tok.startsWith('3:') ||
    tok.startsWith('4:') ||
    tok.startsWith('NEG:1:') ||
    tok.startsWith('NEG:2:') ||
    tok.startsWith('NEG:3:') ||
    tok.startsWith('NEG:4:')
  );
}

function encodeViewWeights(
  tokens: readonly string[],
  rt: DecodedRuntime,
  includeOptions: boolean,
): { indices: number[]; weights: number[] } {
  const { dims, oovIdf } = rt.artifact;
  const V = dims.vocab;
  const H = dims.hashBuckets;
  const counts = new Map<number, number>();
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!includeOptions && (tok.startsWith('OPT:') || tok.startsWith('INT:'))) continue;
    let idx = rt.vocabulary.get(tok);
    if (idx === undefined) {
      if (isHashableNgram(tok)) {
        idx = V + (fnv1a32(tok) % H);
      } else {
        continue;
      }
    }
    counts.set(idx, (counts.get(idx) ?? 0) + 1);
  }
  if (counts.size === 0) return { indices: [], weights: [] };

  const indices: number[] = [];
  const weights: number[] = [];
  let normSq = 0;
  for (const [idx, count] of counts) {
    const w = (1 + Math.log(count)) * (idx < V ? rt.idf[idx] : oovIdf);
    indices.push(idx);
    weights.push(w);
    normSq += w * w;
  }
  const invNorm = 1 / (Math.sqrt(normSq) || 1);
  for (let i = 0; i < weights.length; i++) weights[i] *= invNorm;
  return { indices, weights };
}

function runPureTextBranches(rt: DecodedRuntime, tokens: readonly string[]): void {
  const s = rt.scratch;
  const textView = encodeViewWeights(tokens, rt, false);
  runAttentionPool(rt, textView.indices, textView.weights, rt.poolB1);
  runTrunk(s.h0, rt.trunkB1, s.projBuf, s.hIn, s.hidden, s.h2, s.featB1);

  runAttentionPool(rt, textView.indices, textView.weights, rt.poolB2);
  runTrunk(s.h0, rt.trunkB2, s.projBuf, s.hIn, s.hidden, s.h2, s.featB2);

  applyGeluTanh(s.featB1, s.geluB1);
  applyGeluTanh(s.featB2, s.geluB2);
  matVecScaled(rt.fcB2ToB1, s.geluB2, s.cross1);
  for (let i = 0; i < s.cross1.length; i++) s.cross1[i] += s.featB1[i];
  applyLayerNorm(s.cross1, rt.lnFuseB1, s.outB1);

  matVecScaled(rt.fcB1ToB2, s.geluB1, s.cross2);
  for (let i = 0; i < s.cross2.length; i++) s.cross2[i] += s.featB2[i];
  applyLayerNorm(s.cross2, rt.lnFuseB2, s.outB2);
}

export function predictMultiTaskFromTokens(tokens: readonly string[]): MultiTaskPrediction {
  const rt = ensureDecoded();
  const s = rt.scratch;
  const fullView = encodeViewWeights(tokens, rt, true);

  // Branch B1 & B2: pure-text semantic/structural trunks (100% invariant to options)
  runPureTextBranches(rt, tokens);

  // Branch A: option-conditioned method router with one-way B1/B2 -> A conditioning
  runAttentionPool(rt, fullView.indices, fullView.weights, rt.poolA);
  runTrunk(s.h0, rt.trunkA, s.projBuf, s.hIn, s.hidden, s.h2, s.featA);

  applyGeluTanh(s.outB1, s.geluB1);
  applyGeluTanh(s.outB2, s.geluB2);
  matVecScaled(rt.fcB1ToA, s.geluB1, s.cross1);
  matVecScaled(rt.fcB2ToA, s.geluB2, s.cross2);
  for (let i = 0; i < s.cross1.length; i++) s.cross1[i] += s.featA[i] + s.cross2[i];
  applyLayerNorm(s.cross1, rt.lnFuseA, s.outA);

  const methodLogits = new Float64Array(rt.heads.method.rows);
  matVecScaled(rt.heads.method, s.outA, methodLogits, rt.temps.method);

  matVecScaled(rt.heads.topic, s.outB1, s.topicLogits, rt.temps.topic);
  matVecScaled(rt.heads.framework, s.outB1, s.fwLogits, rt.temps.framework);
  matVecScaled(rt.heads.relationship, s.outB1, s.relLogits, rt.temps.relationship);
  matVecScaled(rt.heads.emotionalTone, s.outB1, s.toneLogits, rt.temps.emotional_tone);

  matVecScaled(rt.heads.timeIntent, s.outB2, s.tiLogits, rt.temps.time_intent);
  matVecScaled(rt.heads.qualityFlags, s.outB2, s.qfLogits);
  matVecScaled(rt.heads.interactionMode, s.outB2, s.imLogits, rt.temps.interaction_mode);

  return {
    methodLogits,
    methodProbs: softmax(methodLogits),
    topic: buildHeadPrediction(rt.artifact.topics, s.topicLogits),
    framework: buildHeadPrediction(rt.artifact.frameworks, s.fwLogits),
    relationship: buildHeadPrediction(rt.artifact.relationships, s.relLogits),
    timeIntent: buildHeadPrediction(rt.artifact.timeIntents, s.tiLogits),
    qualityFlags: {
      hasStage: sigmoid(s.qfLogits[0] / rt.temps.quality_flags[0]),
      hasTime: sigmoid(s.qfLogits[1] / rt.temps.quality_flags[1]),
    },
    interactionMode: buildHeadPrediction(rt.artifact.interactionModes, s.imLogits),
    emotionalTone: buildHeadPrediction(rt.artifact.emotionalTones, s.toneLogits),
  };
}

const PREDICTION_CACHE = new Map<string, MultiTaskPrediction>();

export function predictQueryMultiTask(
  query: string,
  options: MultiTaskPredictOptions = {},
  prepared?: ReturnType<typeof prepareQuery>,
): MultiTaskPrediction {
  const key = `${query}\0${options.birthTimeStatus ?? 'not_provided'}\0${options.traditionPref ?? 'any'}\0${options.depthPref ?? 'standard'}\0${options.hasManualCast ? 1 : 0}\0${options.hasHouseFacing ? 1 : 0}`;
  const cached = PREDICTION_CACHE.get(key);
  if (cached) return cached;
  const input: RouterInput = {
    query,
    birthTimeStatus: options.birthTimeStatus as RouterInput['birthTimeStatus'],
    traditionPref: options.traditionPref as RouterInput['traditionPref'],
    depthPref: options.depthPref as RouterInput['depthPref'],
    hasManualCast: options.hasManualCast,
    hasHouseFacing: options.hasHouseFacing,
  };
  const prep = prepared ?? prepareQuery(query);
  const tokens = collectFeatureTokens(input, prep);
  const result = predictMultiTaskFromTokens(tokens);
  if (PREDICTION_CACHE.size >= 32) {
    const oldest = PREDICTION_CACHE.keys().next().value;
    if (oldest !== undefined) PREDICTION_CACHE.delete(oldest);
  }
  PREDICTION_CACHE.set(key, result);
  return result;
}

const EMBED_CACHE = new Map<string, Float32Array>();

/** 生成纯文本 L2 归一化 128 维语义向量（仅运行 Branch B1/B2，严格与选项无关）。 */
export function embedQuery(query: string): Float32Array {
  const clean = query.trim();
  const cached = EMBED_CACHE.get(clean);
  if (cached) return cached;

  const rt = ensureDecoded();
  const s = rt.scratch;
  const prep = prepareQuery(clean);
  const tokens = collectFeatureTokens({ query: clean }, prep);
  runPureTextBranches(rt, tokens);

  let out: Float32Array;
  if (rt.embedHead) {
    s.embedIn.set(s.outB1, 0);
    s.embedIn.set(s.outB2, s.outB1.length);
    matVecScaled(rt.embedHead.fc1, s.embedIn, s.embedHid);
    applyGeluTanh(s.embedHid, s.embedGelu);
    matVecScaled(rt.embedHead.fc2, s.embedGelu, s.embedOut);
    out = new Float32Array(s.embedOut.length);
    let normSq = 0;
    for (let i = 0; i < s.embedOut.length; i++) normSq += s.embedOut[i] * s.embedOut[i];
    const inv = 1 / (Math.sqrt(normSq) || 1);
    for (let i = 0; i < s.embedOut.length; i++) out[i] = s.embedOut[i] * inv;
  } else {
    out = new Float32Array(s.outB1.length + s.outB2.length);
    let normSq = 0;
    for (let i = 0; i < s.outB1.length; i++) normSq += s.outB1[i] * s.outB1[i];
    for (let i = 0; i < s.outB2.length; i++) normSq += s.outB2[i] * s.outB2[i];
    const inv = 1 / (Math.sqrt(normSq) || 1);
    for (let i = 0; i < s.outB1.length; i++) out[i] = s.outB1[i] * inv;
    for (let i = 0; i < s.outB2.length; i++) out[s.outB1.length + i] = s.outB2[i] * inv;
  }

  if (EMBED_CACHE.size >= 512) {
    const oldest = EMBED_CACHE.keys().next().value;
    if (oldest !== undefined) EMBED_CACHE.delete(oldest);
  }
  EMBED_CACHE.set(clean, out);
  return out;
}

registerMultiTaskPredictor((query, options) => predictQueryMultiTask(query, options));
registerSemanticEmbedder((query) => embedQuery(query));
