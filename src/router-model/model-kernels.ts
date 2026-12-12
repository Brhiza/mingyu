import type { DecodedMatrix, DecodedLayerNorm } from './model-decode';

const SQRT_2_OVER_PI = Math.sqrt(2 / Math.PI);

export function applyLayerNorm(x: Float64Array, ln: DecodedLayerNorm, out: Float64Array, outOffset = 0): void {
  const n = x.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += x[i];
  const mean = sum / n;
  const invStd = inverseStd(x, 0, n, mean);
  for (let i = 0; i < n; i++) {
    out[outOffset + i] = ((x[i] - mean) * invStd) * ln.w[i] + ln.b[i];
  }
}

export function applyGeluTanh(src: Float64Array, dst: Float64Array): void {
  for (let i = 0; i < src.length; i++) {
    const x = src[i];
    dst[i] = geluTanh(x);
  }
}

export function matVecScaled(mat: DecodedMatrix, x: Float64Array, out: Float64Array, temp = 1): void {
  const { rows, cols, w, scales, bias } = mat;
  const invT = temp === 1 ? 1 : 1 / temp;
  for (let r = 0; r < rows; r++) {
    const acc = dotInt8Row(w, r * cols, x, 0, cols);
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

export function dotInt8Row(w: Int8Array, rowOffset: number, x: Float64Array, xOffset: number, cols: number): number {
  let acc = 0;
  for (let c = 0; c < cols; c++) acc += w[rowOffset + c] * x[xOffset + c];
  return acc;
}

export function inverseStd(x: Float64Array, offset: number, length: number, mean: number): number {
  let sq = 0;
  for (let i = 0; i < length; i++) {
    const delta = x[offset + i] - mean;
    sq += delta * delta;
  }
  return 1 / Math.sqrt(sq / length + 1e-5);
}

export function geluTanh(x: number): number {
  return 0.5 * x * (1 + Math.tanh(SQRT_2_OVER_PI * (x + 0.044715 * x * x * x)));
}
