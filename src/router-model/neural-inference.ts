import type { MethodId, RouterInput } from './feature-methods';
import { prepareQuery } from './feature-query';
import { collectFeatureTokens } from './feature-tokens';
import { type HeadPrediction, type MultiTaskPredictOptions, type MultiTaskPrediction } from './runtime-hook';
import { ensureDecoded, type DecodedPool, type DecodedTrunk, type DecodedRuntime } from './neural-decode';
import { applyLayerNorm, applyGeluTanh, matVecScaled, softmax } from './model-kernels';

export function fnv1a32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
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
    let s0: Float64Array;
    let s1: Float64Array;
    if (L <= 512) {
      if (L > s.s0.length) {
        s.s0 = new Float64Array(L);
        s.s1 = new Float64Array(L);
      }
      s0 = s.s0;
      s1 = s.s1;
    } else {
      s0 = new Float64Array(L);
      s1 = new Float64Array(L);
    }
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
const MAX_PREDICTION_CACHE_KEY_LEN = 512;
const MAX_NEURAL_QUERY_CHARS = 2048;

function boundNeuralQuery(query: string): string {
  if (query.length <= MAX_NEURAL_QUERY_CHARS) return query;
  const codePoints = Array.from(query);
  if (codePoints.length <= MAX_NEURAL_QUERY_CHARS) return query;
  return `${codePoints.slice(0, 1536).join('')} ${codePoints.slice(-512).join('')}`;
}

function cloneHeadPrediction<T extends string>(head: HeadPrediction<T>): HeadPrediction<T> {
  return { ...head, probs: { ...head.probs } };
}

function cloneMultiTaskPrediction(pred: MultiTaskPrediction): MultiTaskPrediction {
  return {
    methodLogits: pred.methodLogits.slice(),
    methodProbs: pred.methodProbs.slice(),
    topic: cloneHeadPrediction(pred.topic),
    framework: cloneHeadPrediction(pred.framework),
    relationship: cloneHeadPrediction(pred.relationship),
    timeIntent: cloneHeadPrediction(pred.timeIntent),
    qualityFlags: { ...pred.qualityFlags },
    interactionMode: cloneHeadPrediction(pred.interactionMode),
    emotionalTone: cloneHeadPrediction(pred.emotionalTone),
  };
}

export function predictQueryMultiTask(
  query: string,
  options: MultiTaskPredictOptions = {},
  prepared?: ReturnType<typeof prepareQuery>,
): MultiTaskPrediction {
  const key = `${query}\0${options.birthTimeStatus ?? 'not_provided'}\0${options.traditionPref ?? 'any'}\0${options.depthPref ?? 'standard'}\0${options.hasManualCast ? 1 : 0}\0${options.hasHouseFacing ? 1 : 0}`;
  const canCache = key.length <= MAX_PREDICTION_CACHE_KEY_LEN;
  if (canCache) {
    const cached = PREDICTION_CACHE.get(key);
    if (cached) {
      PREDICTION_CACHE.delete(key);
      PREDICTION_CACHE.set(key, cached);
      return cloneMultiTaskPrediction(cached);
    }
  }
  const boundedQuery = boundNeuralQuery(query);
  const prep = boundedQuery === query && prepared ? prepared : prepareQuery(boundedQuery);
  const input: RouterInput = {
    query: boundedQuery,
    birthTimeStatus: options.birthTimeStatus as RouterInput['birthTimeStatus'],
    traditionPref: options.traditionPref as RouterInput['traditionPref'],
    depthPref: options.depthPref as RouterInput['depthPref'],
    hasManualCast: options.hasManualCast,
    hasHouseFacing: options.hasHouseFacing,
  };
  const tokens = collectFeatureTokens(input, prep);
  const result = predictMultiTaskFromTokens(tokens);
  if (canCache) {
    if (PREDICTION_CACHE.size >= 32) {
      const oldest = PREDICTION_CACHE.keys().next().value;
      if (oldest !== undefined) PREDICTION_CACHE.delete(oldest);
    }
    PREDICTION_CACHE.set(key, result);
    return cloneMultiTaskPrediction(result);
  }
  return result;
}

const EMBED_CACHE = new Map<string, Float32Array>();
const MAX_EMBED_CACHE_KEY_LEN = 512;

/** 生成纯文本 L2 归一化 128 维语义向量（仅运行 Branch B1/B2，严格与选项无关）。 */
export function embedQuery(query: string): Float32Array {
  const clean = query.trim();
  const canCache = clean.length <= MAX_EMBED_CACHE_KEY_LEN;
  if (canCache) {
    const cached = EMBED_CACHE.get(clean);
    if (cached) {
      EMBED_CACHE.delete(clean);
      EMBED_CACHE.set(clean, cached);
      return cached.slice();
    }
  }

  const rt = ensureDecoded();
  const s = rt.scratch;
  const bounded = boundNeuralQuery(clean);
  const prep = prepareQuery(bounded);
  const tokens = collectFeatureTokens({ query: bounded }, prep);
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

  if (canCache) {
    if (EMBED_CACHE.size >= 1024) {
      const oldest = EMBED_CACHE.keys().next().value;
      if (oldest !== undefined) EMBED_CACHE.delete(oldest);
    }
    EMBED_CACHE.set(clean, out);
    return out.slice();
  }
  return out;
}
