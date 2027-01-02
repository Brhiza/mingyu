import weightsJson from './floorplan-vision-weights.json';
import { vectorizeFloorPlanMasks, type CropBox, type VectorizeResult } from './floor-plan-vectorizer';
import {
  bilinearUpsample2x,
  conv3x3Full,
  decodeInt8Base64,
  depthwiseConv3x3,
  pointwiseConv1x1,
  preprocessRgbaToInput,
  type DecodedConv,
  type PackedConvSpec,
} from './floorplan-vision-ops';
import type { FloorPlanVectorSource } from './fengshui-store';

export { preprocessRgbaToInput };

interface FloorPlanWeightsArtifact {
  version: number;
  inputSize: number;
  structClasses: string[];
  roomClasses: string[];
  layers: Record<string, PackedConvSpec>;
}

export interface FloorPlanVisionPrediction {
  inputSize: number;
  cropBox: CropBox;
  structMask: Uint8Array;
  roomMask: Uint8Array;
  structLogits: Float32Array;
  roomLogits: Float32Array;
  inferenceMs: number;
}

const artifact = weightsJson as unknown as FloorPlanWeightsArtifact;
const decodedLayerCache = new Map<string, DecodedConv>();

function getDecodedLayer(name: string): DecodedConv {
  const cached = decodedLayerCache.get(name);
  if (cached) return cached;
  const spec = artifact.layers[name];
  if (!spec) throw new Error(`Missing floorplan layer weights: ${name}`);
  const [outCh, inChPerGroup, kH, kW] = spec.shape as [number, number, number, number];
  const q = decodeInt8Base64(spec.w_b64);
  const weights = new Float32Array(q.length);
  const rowLen = inChPerGroup * kH * kW;
  for (let o = 0; o < outCh; o++) {
    const scale = spec.scales[o]!;
    const base = o * rowLen;
    for (let j = 0; j < rowLen; j++) {
      weights[base + j] = q[base + j]! * scale;
    }
  }
  const decoded: DecodedConv = {
    outCh,
    inChPerGroup,
    kH,
    kW,
    groups: spec.groups,
    stride: spec.stride,
    dilation: spec.dilation,
    padding: spec.padding,
    weights,
    bias: new Float32Array(spec.bias),
  };
  decodedLayerCache.set(name, decoded);
  return decoded;
}

function addTensors(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i]! + b[i]!;
  return out;
}

function concatTensors(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function runDSBlock(
  inp: Float32Array,
  prefix: string,
  h: number,
  w: number,
  residual: boolean,
): { data: Float32Array; outH: number; outW: number } {
  const dwLayer = getDecodedLayer(`${prefix}.dw`);
  const pwLayer = getDecodedLayer(`${prefix}.pw`);
  const dw = depthwiseConv3x3(inp, dwLayer.outCh, h, w, dwLayer, true);
  let pw = pointwiseConv1x1(dw.data, dwLayer.outCh, dw.outH, dw.outW, pwLayer, true);
  if (residual) pw = addTensors(pw, inp);
  return { data: pw, outH: dw.outH, outW: dw.outW };
}

function argmaxClasses(logits: Float32Array, numClasses: number, spatial: number): Uint8Array {
  const mask = new Uint8Array(spatial);
  for (let p = 0; p < spatial; p++) {
    let bestC = 0;
    let bestV = logits[p]!;
    for (let c = 1; c < numClasses; c++) {
      const v = logits[c * spatial + p]!;
      if (v > bestV) {
        bestV = v;
        bestC = c;
      }
    }
    mask[p] = bestC;
  }
  return mask;
}

const yieldToMain = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

function buildPrediction(
  inputSize: number,
  cropBox: CropBox,
  structLogits: Float32Array,
  roomLogits: Float32Array,
  t0: number,
): FloorPlanVisionPrediction {
  const spatial = inputSize * inputSize;
  const structMask = argmaxClasses(structLogits, 5, spatial);
  const roomMask = argmaxClasses(roomLogits, 6, spatial);
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    inputSize,
    cropBox,
    structMask,
    roomMask,
    structLogits,
    roomLogits,
    inferenceMs: Math.round((t1 - t0) * 10) / 10,
  };
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export function inferFloorPlanFromRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): FloorPlanVisionPrediction {
  const t0 = nowMs();
  const S = artifact.inputSize || 128;
  const { input, cropBox } = preprocessRgbaToInput(rgba, width, height, S);

  const stem0 = conv3x3Full(input, 4, S, S, getDecodedLayer('stem'), true);
  const s0 = runDSBlock(stem0, 'stem_ref', S, S, true);
  const s1 = runDSBlock(runDSBlock(s0.data, 'd1_a', 128, 128, false).data, 'd1_b', 64, 64, true);
  const s2 = runDSBlock(runDSBlock(s1.data, 'd2_a', 64, 64, false).data, 'd2_b', 32, 32, true);
  const s3 = runDSBlock(runDSBlock(s2.data, 'd3_a', 32, 32, false).data, 'd3_b', 16, 16, true);
  const d4a = runDSBlock(s3.data, 'd4_a', 16, 16, false);
  const b = runDSBlock(runDSBlock(d4a.data, 'd4_b', 8, 8, true).data, 'd4_c', 8, 8, true);

  const x3 = runDSBlock(concatTensors(bilinearUpsample2x(b.data, 160, 8, 8), s3.data), 'u3', 16, 16, false);
  const x2 = runDSBlock(concatTensors(bilinearUpsample2x(x3.data, 80, 16, 16), s2.data), 'u2', 32, 32, false);
  const x1 = runDSBlock(concatTensors(bilinearUpsample2x(x2.data, 48, 32, 32), s1.data), 'u1', 64, 64, false);
  const x0 = runDSBlock(concatTensors(bilinearUpsample2x(x1.data, 28, 64, 64), s0.data), 'u0', 128, 128, false);

  const structLogits = pointwiseConv1x1(x0.data, 20, 128, 128, getDecodedLayer('struct_head'), false);
  const roomLogits = pointwiseConv1x1(x0.data, 20, 128, 128, getDecodedLayer('room_head'), false);

  return buildPrediction(S, cropBox, structLogits, roomLogits, t0);
}

/**
 * 分片让出主线程的异步推理入口：与同步版共享完全一致的算子与层权重，
 * 确保数值与 ml/eval_floorplan_vision_parity.ts 逐像素一致，同时避免长帧阻塞 UI 交互。
 */
export async function inferFloorPlanFromRgbaAsync(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  options?: { shouldAbort?: () => boolean },
): Promise<FloorPlanVisionPrediction | null> {
  const aborted = () => Boolean(options?.shouldAbort?.());
  const t0 = nowMs();
  const S = artifact.inputSize || 128;
  const { input, cropBox } = preprocessRgbaToInput(rgba, width, height, S);
  await yieldToMain();
  if (aborted()) return null;

  const stem0 = conv3x3Full(input, 4, S, S, getDecodedLayer('stem'), true);
  const s0 = runDSBlock(stem0, 'stem_ref', S, S, true);
  await yieldToMain();
  if (aborted()) return null;

  const s1 = runDSBlock(runDSBlock(s0.data, 'd1_a', 128, 128, false).data, 'd1_b', 64, 64, true);
  await yieldToMain();
  if (aborted()) return null;

  const s2 = runDSBlock(runDSBlock(s1.data, 'd2_a', 64, 64, false).data, 'd2_b', 32, 32, true);
  const s3 = runDSBlock(runDSBlock(s2.data, 'd3_a', 32, 32, false).data, 'd3_b', 16, 16, true);
  const d4a = runDSBlock(s3.data, 'd4_a', 16, 16, false);
  const b = runDSBlock(runDSBlock(d4a.data, 'd4_b', 8, 8, true).data, 'd4_c', 8, 8, true);
  await yieldToMain();
  if (aborted()) return null;

  const x3 = runDSBlock(concatTensors(bilinearUpsample2x(b.data, 160, 8, 8), s3.data), 'u3', 16, 16, false);
  const x2 = runDSBlock(concatTensors(bilinearUpsample2x(x3.data, 80, 16, 16), s2.data), 'u2', 32, 32, false);
  await yieldToMain();
  if (aborted()) return null;

  const x1 = runDSBlock(concatTensors(bilinearUpsample2x(x2.data, 48, 32, 32), s1.data), 'u1', 64, 64, false);
  await yieldToMain();
  if (aborted()) return null;

  const x0 = runDSBlock(concatTensors(bilinearUpsample2x(x1.data, 28, 64, 64), s0.data), 'u0', 128, 128, false);
  await yieldToMain();
  if (aborted()) return null;

  const structLogits = pointwiseConv1x1(x0.data, 20, 128, 128, getDecodedLayer('struct_head'), false);
  const roomLogits = pointwiseConv1x1(x0.data, 20, 128, 128, getDecodedLayer('room_head'), false);
  return buildPrediction(S, cropBox, structLogits, roomLogits, t0);
}

export function inferAndVectorizeFromRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  source: FloorPlanVectorSource = 'ai_photo',
): VectorizeResult & { inferenceMs: number } {
  const pred = inferFloorPlanFromRgba(rgba, width, height);
  const vec = vectorizeFloorPlanMasks(pred.structMask, pred.roomMask, pred.cropBox, pred.inputSize, source);
  return { ...vec, inferenceMs: pred.inferenceMs };
}

function extractImageSourceRgba(
  source: HTMLImageElement | HTMLCanvasElement,
  vectorSource: FloorPlanVectorSource,
):
  | { ok: true; data: Uint8ClampedArray; width: number; height: number }
  | { ok: false; result: VectorizeResult & { inferenceMs: number } } {
  const w = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const h = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  if (!w || !h) {
    return {
      ok: false,
      result: { plan: null, source: vectorSource, roomCount: 0, openingCount: 0, inferenceMs: 0, warning: '图片尺寸无效，无法识别。' },
    };
  }
  const downScale = Math.min(1, 512 / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * downScale));
  const ch = Math.max(1, Math.round(h * downScale));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    return {
      ok: false,
      result: { plan: null, source: vectorSource, roomCount: 0, openingCount: 0, inferenceMs: 0, warning: '当前浏览器不支持离屏画布解析。' },
    };
  }
  try {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(source, 0, 0, cw, ch);
    const { data } = ctx.getImageData(0, 0, cw, ch);
    return { ok: true, data, width: cw, height: ch };
  } catch (err) {
    const detail = err instanceof Error && err.name === 'SecurityError'
      ? '图片受跨域限制，请下载后本地上传。'
      : '图片内容损坏或无法读取像素，请更换图片后重试。';
    return {
      ok: false,
      result: { plan: null, source: vectorSource, roomCount: 0, openingCount: 0, inferenceMs: 0, warning: detail },
    };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function inferAndVectorizeFromImageSource(
  source: HTMLImageElement | HTMLCanvasElement,
  vectorSource: FloorPlanVectorSource = 'ai_photo',
): VectorizeResult & { inferenceMs: number } {
  const extracted = extractImageSourceRgba(source, vectorSource);
  if (!extracted.ok) return extracted.result;
  return inferAndVectorizeFromRgba(extracted.data, extracted.width, extracted.height, vectorSource);
}

export async function inferAndVectorizeFromImageSourceAsync(
  source: HTMLImageElement | HTMLCanvasElement,
  vectorSource: FloorPlanVectorSource = 'ai_photo',
  options?: { shouldAbort?: () => boolean },
): Promise<(VectorizeResult & { inferenceMs: number }) | null> {
  const extracted = extractImageSourceRgba(source, vectorSource);
  if (!extracted.ok) return extracted.result;
  const pred = await inferFloorPlanFromRgbaAsync(extracted.data, extracted.width, extracted.height, options);
  if (!pred) return null;
  const vec = vectorizeFloorPlanMasks(pred.structMask, pred.roomMask, pred.cropBox, pred.inputSize, vectorSource);
  return { ...vec, inferenceMs: pred.inferenceMs };
}
