import type { DecodedMatrixWithOptionalBias as DecodedMat, DecodedLayerNorm as DecodedLN } from './model-decode';
import { dotInt8Row, geluTanh, inverseStd } from './model-kernels';

export function conv1dSame(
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

export function layerNormAndGeluInPlace(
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
    const invStd = inverseStd(data, base, D, mean);
    for (let i = 0; i < D; i++) {
      const x = ((data[base + i]! - mean) * invStd) * ln.w[i]! + ln.b[i]!;
      data[base + i] = geluTanh(x);
    }
  }
}

function sigmoid(x: number): number {
  const clamped = x > 60 ? 60 : x < -60 ? -60 : x;
  return 1 / (1 + Math.exp(-clamped));
}

export function matVec(mat: DecodedMat, x: Float64Array, xOffset: number, out: Float64Array): void {
  const { rows, cols, w, scales, bias } = mat;
  for (let r = 0; r < rows; r++) {
    const acc = dotInt8Row(w, r * cols, x, xOffset, cols);
    out[r] = acc * scales[r]! + (bias ? bias[r]! : 0);
  }
}

export function runGruDirection(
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

export function viterbiDecode(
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
