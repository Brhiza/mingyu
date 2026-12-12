type PackedLinear = PackedMatrix & { bias: number[] };

export interface PackedMatrix {
  rows: number;
  cols: number;
  wInt8: string;
  scales: number[];
  bias?: number[];
}
export interface PackedLayerNorm {
  weight: number[];
  bias: number[];
}

export type DecodedMatrix = DecodedMatrixWithOptionalBias & { bias: Float64Array };

export interface DecodedMatrixWithOptionalBias {
  rows: number;
  cols: number;
  w: Int8Array;
  scales: Float64Array;
  bias?: Float64Array;
}

export interface DecodedLayerNorm {
  w: Float64Array;
  b: Float64Array;
}

export function decodeBase64Int8(base64: string): Int8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int8Array(bytes.buffer);
}

export function decodeMatrix(spec: PackedLinear): DecodedMatrix;
export function decodeMatrix(spec: PackedMatrix): DecodedMatrixWithOptionalBias;
export function decodeMatrix(spec: PackedMatrix): DecodedMatrixWithOptionalBias {
  return {
    rows: spec.rows,
    cols: spec.cols,
    w: decodeBase64Int8(spec.wInt8),
    scales: Float64Array.from(spec.scales),
    ...(spec.bias && { bias: Float64Array.from(spec.bias) }),
  };
}

export function decodeLayerNorm(spec: PackedLayerNorm): DecodedLayerNorm {
  return {
    w: Float64Array.from(spec.weight),
    b: Float64Array.from(spec.bias),
  };
}
