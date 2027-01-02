import type { CropBox } from './floor-plan-mask-geometry';

export interface PackedConvSpec {
  shape: number[];
  groups: number;
  stride: number;
  dilation: number;
  padding: number;
  w_b64: string;
  scales: number[];
  bias: number[];
}

export interface DecodedConv {
  outCh: number;
  inChPerGroup: number;
  kH: number;
  kW: number;
  groups: number;
  stride: number;
  dilation: number;
  padding: number;
  weights: Float32Array;
  bias: Float32Array;
}

export function decodeInt8Base64(b64: string): Int8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Int8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const bin = atob(b64);
  const out = new Int8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    const code = bin.charCodeAt(i);
    out[i] = code >= 128 ? code - 256 : code;
  }
  return out;
}

export function preprocessRgbaToInput(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  targetSize = 128,
): { input: Float32Array; cropBox: CropBox } {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error('户型图尺寸无效，无法进行视觉识别。');
  }
  if (!rgba || rgba.length < width * height * 4) {
    throw new Error('户型图像素数据不完整，无法进行视觉识别。');
  }
  if (!Number.isInteger(targetSize) || targetSize <= 0) {
    throw new Error('户型图目标推理尺寸无效。');
  }
  const scale = Math.min(targetSize / width, targetSize / height);
  const nw = Math.max(1, Math.round(width * scale));
  const nh = Math.max(1, Math.round(height * scale));
  const padX = Math.floor((targetSize - nw) / 2);
  const padY = Math.floor((targetSize - nh) / 2);

  const cornerRgbOverWhite = (idx: number, ch: number) => {
    const a = rgba[idx + 3]! / 255;
    return rgba[idx + ch]! * a + 255 * (1 - a);
  };
  const cornerIdx = (x: number, y: number) => (y * width + x) * 4;
  const c0 = cornerIdx(0, 0);
  const c1 = cornerIdx(Math.max(0, width - 1), 0);
  const c2 = cornerIdx(0, Math.max(0, height - 1));
  const c3 = cornerIdx(Math.max(0, width - 1), Math.max(0, height - 1));
  const bgR = (cornerRgbOverWhite(c0, 0) + cornerRgbOverWhite(c1, 0) + cornerRgbOverWhite(c2, 0) + cornerRgbOverWhite(c3, 0)) * 0.25;
  const bgG = (cornerRgbOverWhite(c0, 1) + cornerRgbOverWhite(c1, 1) + cornerRgbOverWhite(c2, 1) + cornerRgbOverWhite(c3, 1)) * 0.25;
  const bgB = (cornerRgbOverWhite(c0, 2) + cornerRgbOverWhite(c1, 2) + cornerRgbOverWhite(c2, 2) + cornerRgbOverWhite(c3, 2)) * 0.25;

  const totalPx = targetSize * targetSize;
  const rCanvas = new Float32Array(totalPx);
  const gCanvas = new Float32Array(totalPx);
  const bCanvas = new Float32Array(totalPx);
  rCanvas.fill(bgR);
  gCanvas.fill(bgG);
  bCanvas.fill(bgB);

  const maxSx = Math.max(0, width - 1);
  const maxSy = Math.max(0, height - 1);
  for (let ty = 0; ty < nh; ty++) {
    const sy = Math.min(maxSy, Math.max(0, ((ty + 0.5) * height) / nh - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(maxSy, y0 + 1);
    const wy = sy - y0;
    const oneMinusWy = 1 - wy;
    const dstRow = (padY + ty) * targetSize + padX;
    for (let tx = 0; tx < nw; tx++) {
      const sx = Math.min(maxSx, Math.max(0, ((tx + 0.5) * width) / nw - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(maxSx, x0 + 1);
      const wx = sx - x0;
      const oneMinusWx = 1 - wx;
      const i00 = (y0 * width + x0) * 4;
      const i01 = (y0 * width + x1) * 4;
      const i10 = (y1 * width + x0) * 4;
      const i11 = (y1 * width + x1) * 4;
      const w00 = oneMinusWy * oneMinusWx;
      const w01 = oneMinusWy * wx;
      const w10 = wy * oneMinusWx;
      const w11 = wy * wx;
      const a00 = rgba[i00 + 3]! / 255;
      const a01 = rgba[i01 + 3]! / 255;
      const a10 = rgba[i10 + 3]! / 255;
      const a11 = rgba[i11 + 3]! / 255;
      const w00Inv = 255 * (1 - a00);
      const w01Inv = 255 * (1 - a01);
      const w10Inv = 255 * (1 - a10);
      const w11Inv = 255 * (1 - a11);
      const dst = dstRow + tx;
      rCanvas[dst] =
        (rgba[i00]! * a00 + w00Inv) * w00 +
        (rgba[i01]! * a01 + w01Inv) * w01 +
        (rgba[i10]! * a10 + w10Inv) * w10 +
        (rgba[i11]! * a11 + w11Inv) * w11;
      gCanvas[dst] =
        (rgba[i00 + 1]! * a00 + w00Inv) * w00 +
        (rgba[i01 + 1]! * a01 + w01Inv) * w01 +
        (rgba[i10 + 1]! * a10 + w10Inv) * w10 +
        (rgba[i11 + 1]! * a11 + w11Inv) * w11;
      bCanvas[dst] =
        (rgba[i00 + 2]! * a00 + w00Inv) * w00 +
        (rgba[i01 + 2]! * a01 + w01Inv) * w01 +
        (rgba[i10 + 2]! * a10 + w10Inv) * w10 +
        (rgba[i11 + 2]! * a11 + w11Inv) * w11;
    }
  }

  const gray = new Float32Array(totalPx);
  for (let i = 0; i < totalPx; i++) {
    gray[i] = 0.299 * rCanvas[i]! + 0.587 * gCanvas[i]! + 0.114 * bCanvas[i]!;
  }

  const inv81 = 1 / 81;
  const input = new Float32Array(4 * totalPx);
  const off1 = totalPx;
  const off2 = totalPx * 2;
  const off3 = totalPx * 3;
  const inv127_5 = 1 / 127.5;
  const inv64 = 1 / 64;

  for (let y = 0; y < targetSize; y++) {
    for (let x = 0; x < targetSize; x++) {
      let sum = 0;
      for (let dy = -4; dy <= 4; dy++) {
        const sy = y + dy < 0 ? 0 : y + dy >= targetSize ? targetSize - 1 : y + dy;
        const rowBase = sy * targetSize;
        for (let dx = -4; dx <= 4; dx++) {
          const sx = x + dx < 0 ? 0 : x + dx >= targetSize ? targetSize - 1 : x + dx;
          sum += gray[rowBase + sx]!;
        }
      }
      const idx = y * targetSize + x;
      input[idx] = rCanvas[idx]! * inv127_5 - 1;
      input[off1 + idx] = gCanvas[idx]! * inv127_5 - 1;
      input[off2 + idx] = bCanvas[idx]! * inv127_5 - 1;
      const dark = (sum * inv81 - gray[idx]!) * inv64;
      input[off3 + idx] = dark < -1 ? -1 : dark > 1 ? 1 : dark;
    }
  }

  return {
    input,
    cropBox: { padX, padY, nw, nh, origWidth: width, origHeight: height },
  };
}

export function conv3x3Full(
  inp: Float32Array,
  inCh: number,
  h: number,
  w: number,
  layer: DecodedConv,
  relu6: boolean,
): Float32Array {
  const { outCh, weights, bias } = layer;
  const spatial = h * w;
  const out = new Float32Array(outCh * spatial);
  const rowSize = inCh * 9;

  for (let o = 0; o < outCh; o++) {
    const outBase = o * spatial;
    out.fill(bias[o]!, outBase, outBase + spatial);
    const wBase = o * rowSize;
    for (let ic = 0; ic < inCh; ic++) {
      const inBase = ic * spatial;
      const kwBase = wBase + ic * 9;
      for (let y = 0; y < h; y++) {
        const dstRow = outBase + y * w;
        for (let x = 0; x < w; x++) {
          let acc = 0;
          for (let ky = -1; ky <= 1; ky++) {
            const sy = y + ky;
            if (sy < 0 || sy >= h) continue;
            const srcRow = inBase + sy * w;
            const kOff = kwBase + (ky + 1) * 3;
            for (let kx = -1; kx <= 1; kx++) {
              const sx = x + kx;
              if (sx < 0 || sx >= w) continue;
              acc += inp[srcRow + sx]! * weights[kOff + kx + 1]!;
            }
          }
          out[dstRow + x]! += acc;
        }
      }
    }
    if (relu6) {
      for (let i = outBase; i < outBase + spatial; i++) {
        const v = out[i]!;
        out[i] = v <= 0 ? 0 : v >= 6 ? 6 : v;
      }
    }
  }
  return out;
}

export function depthwiseConv3x3(
  inp: Float32Array,
  ch: number,
  h: number,
  w: number,
  layer: DecodedConv,
  relu6: boolean,
): { data: Float32Array; outH: number; outW: number } {
  const { stride, dilation, padding, weights, bias } = layer;
  const outH = Math.floor((h + 2 * padding - dilation * 2 - 1) / stride) + 1;
  const outW = Math.floor((w + 2 * padding - dilation * 2 - 1) / stride) + 1;
  const inSpatial = h * w;
  const outSpatial = outH * outW;
  const out = new Float32Array(ch * outSpatial);

  for (let c = 0; c < ch; c++) {
    const inBase = c * inSpatial;
    const outBase = c * outSpatial;
    const bVal = bias[c]!;
    const kwBase = c * 9;
    const k0 = weights[kwBase]!;
    const k1 = weights[kwBase + 1]!;
    const k2 = weights[kwBase + 2]!;
    const k3 = weights[kwBase + 3]!;
    const k4 = weights[kwBase + 4]!;
    const k5 = weights[kwBase + 5]!;
    const k6 = weights[kwBase + 6]!;
    const k7 = weights[kwBase + 7]!;
    const k8 = weights[kwBase + 8]!;

    for (let oy = 0; oy < outH; oy++) {
      const cy = oy * stride - padding + dilation;
      const y0 = cy - dilation;
      const y2 = cy + dilation;
      const r0Valid = y0 >= 0 && y0 < h;
      const r1Valid = cy >= 0 && cy < h;
      const r2Valid = y2 >= 0 && y2 < h;
      const r0Base = inBase + y0 * w;
      const r1Base = inBase + cy * w;
      const r2Base = inBase + y2 * w;
      const dstRow = outBase + oy * outW;

      for (let ox = 0; ox < outW; ox++) {
        const cx = ox * stride - padding + dilation;
        const x0 = cx - dilation;
        const x2 = cx + dilation;
        const c0Valid = x0 >= 0 && x0 < w;
        const c1Valid = cx >= 0 && cx < w;
        const c2Valid = x2 >= 0 && x2 < w;

        let acc = bVal;
        if (r0Valid) {
          if (c0Valid) acc += inp[r0Base + x0]! * k0;
          if (c1Valid) acc += inp[r0Base + cx]! * k1;
          if (c2Valid) acc += inp[r0Base + x2]! * k2;
        }
        if (r1Valid) {
          if (c0Valid) acc += inp[r1Base + x0]! * k3;
          if (c1Valid) acc += inp[r1Base + cx]! * k4;
          if (c2Valid) acc += inp[r1Base + x2]! * k5;
        }
        if (r2Valid) {
          if (c0Valid) acc += inp[r2Base + x0]! * k6;
          if (c1Valid) acc += inp[r2Base + cx]! * k7;
          if (c2Valid) acc += inp[r2Base + x2]! * k8;
        }
        if (relu6) acc = acc <= 0 ? 0 : acc >= 6 ? 6 : acc;
        out[dstRow + ox] = acc;
      }
    }
  }
  return { data: out, outH, outW };
}

export function pointwiseConv1x1(
  inp: Float32Array,
  inCh: number,
  h: number,
  w: number,
  layer: DecodedConv,
  relu6: boolean,
): Float32Array {
  const { outCh, weights, bias } = layer;
  const spatial = h * w;
  const out = new Float32Array(outCh * spatial);

  for (let o = 0; o < outCh; o++) {
    const outBase = o * spatial;
    out.fill(bias[o]!, outBase, outBase + spatial);
    const wBase = o * inCh;
    let ic = 0;
    for (; ic + 3 < inCh; ic += 4) {
      const w0 = weights[wBase + ic]!;
      const w1 = weights[wBase + ic + 1]!;
      const w2 = weights[wBase + ic + 2]!;
      const w3 = weights[wBase + ic + 3]!;
      const i0 = ic * spatial;
      const i1 = (ic + 1) * spatial;
      const i2 = (ic + 2) * spatial;
      const i3 = (ic + 3) * spatial;
      for (let p = 0; p < spatial; p++) {
        out[outBase + p]! += inp[i0 + p]! * w0 + inp[i1 + p]! * w1 + inp[i2 + p]! * w2 + inp[i3 + p]! * w3;
      }
    }
    for (; ic < inCh; ic++) {
      const w0 = weights[wBase + ic]!;
      const i0 = ic * spatial;
      for (let p = 0; p < spatial; p++) out[outBase + p]! += inp[i0 + p]! * w0;
    }
    if (relu6) {
      for (let p = outBase; p < outBase + spatial; p++) {
        const v = out[p]!;
        out[p] = v <= 0 ? 0 : v >= 6 ? 6 : v;
      }
    }
  }
  return out;
}

export function bilinearUpsample2x(inp: Float32Array, ch: number, h: number, w: number): Float32Array {
  const outH = h * 2;
  const outW = w * 2;
  const inSpatial = h * w;
  const outSpatial = outH * outW;
  const out = new Float32Array(ch * outSpatial);

  const y0Arr = new Int32Array(outH);
  const y1Arr = new Int32Array(outH);
  const wyArr = new Float32Array(outH);
  for (let oy = 0; oy < outH; oy++) {
    const sy = Math.min(h - 1, Math.max(0, (oy + 0.5) * 0.5 - 0.5));
    const y0 = Math.floor(sy);
    y0Arr[oy] = y0;
    y1Arr[oy] = Math.min(h - 1, y0 + 1);
    wyArr[oy] = sy - y0;
  }

  const x0Arr = new Int32Array(outW);
  const x1Arr = new Int32Array(outW);
  const wxArr = new Float32Array(outW);
  for (let ox = 0; ox < outW; ox++) {
    const sx = Math.min(w - 1, Math.max(0, (ox + 0.5) * 0.5 - 0.5));
    const x0 = Math.floor(sx);
    x0Arr[ox] = x0;
    x1Arr[ox] = Math.min(w - 1, x0 + 1);
    wxArr[ox] = sx - x0;
  }

  for (let c = 0; c < ch; c++) {
    const inBase = c * inSpatial;
    const outBase = c * outSpatial;
    for (let oy = 0; oy < outH; oy++) {
      const r0 = inBase + y0Arr[oy]! * w;
      const r1 = inBase + y1Arr[oy]! * w;
      const wy = wyArr[oy]!;
      const omwy = 1 - wy;
      const dstRow = outBase + oy * outW;
      for (let ox = 0; ox < outW; ox++) {
        const x0 = x0Arr[ox]!;
        const x1 = x1Arr[ox]!;
        const wx = wxArr[ox]!;
        const omwx = 1 - wx;
        out[dstRow + ox] =
          inp[r0 + x0]! * (omwy * omwx) +
          inp[r0 + x1]! * (omwy * wx) +
          inp[r1 + x0]! * (wy * omwx) +
          inp[r1 + x1]! * (wy * wx);
      }
    }
  }
  return out;
}
