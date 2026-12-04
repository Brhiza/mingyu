import { mergePeriodFrames, yearlyGrid } from '../../systems/qizheng/period-data/format';
import qizhengManifest from '../../systems/qizheng/period-data/version.json';

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isString = (value: unknown) => typeof value === 'string';
const nullableString = (value: unknown) => value === null || isString(value);

// The annual encoding stores five planets and one of the two node models.
const periodPlanetCount = 5;
const maxPeriodYearMs = 367 * 86_400_000;

function periodBytes(encoded: unknown): Uint8Array {
  if (typeof encoded !== 'string' || encoded.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) {
    throw new Error('Invalid period encoding');
  }
  return Uint8Array.from(atob(encoded), (byte) => byte.charCodeAt(0));
}

function periodStations(model: unknown, start: number, end: number) {
  if (!isObject(model) || typeof model.coarse !== 'number' || !Number.isInteger(model.coarse) || model.coarse < 0) {
    throw new Error('Invalid period model');
  }
  const bytes = periodBytes(model.stations);
  if (bytes.length % 9 || model.coarse > bytes.length / 9) throw new Error('Invalid station records');
  const records = new DataView(bytes.buffer);
  const times: number[] = [];
  for (let offset = 0; offset < bytes.length; offset += 9) {
    const body = bytes[offset]! >> 1;
    const time = records.getFloat64(offset + 1, true);
    if (body > periodPlanetCount || !Number.isFinite(time) || time < start || time >= end) {
      throw new Error('Invalid station');
    }
    times.push(time);
  }
  return { coarse: times.slice(0, model.coarse), splits: times.slice(model.coarse), node: model.node, ingresses: model.ingresses };
}

function validPeriodSamples(encoded: unknown, count: number): boolean {
  const bytes = periodBytes(encoded);
  const maskSize = Math.ceil(count / 8);
  let tail = maskSize + count * 7;
  if (bytes.length < tail || (count % 8 && bytes[maskSize - 1]! >> (count % 8))) return false;
  const sample = new Uint8Array(8);
  const view = new DataView(sample.buffer);
  for (let i = 0; i < count; i++) {
    const offset = maskSize + i * 7;
    sample.set(bytes.subarray(offset, offset + 7));
    if (bytes[i >> 3]! & (1 << (i & 7))) {
      if (tail >= bytes.length) return false;
      sample[7] = bytes[tail++]!;
    } else {
      sample[7] = 0x40;
    }
    const longitude = view.getFloat64(0, true);
    if (!Number.isFinite(longitude) || longitude < 0 || longitude >= 360) return false;
  }
  return tail === bytes.length;
}

function validPeriodModel(model: ReturnType<typeof periodStations>, grid: number[], end: number): boolean {
  const frames = mergePeriodFrames(grid, model.coarse);
  const nodeTimes = mergePeriodFrames(frames, model.splits);
  if (!validPeriodSamples(model.node, nodeTimes.length)) return false;
  const bytes = periodBytes(model.ingresses);
  if (bytes.length % 10) return false;
  const records = new DataView(bytes.buffer);
  const segments: Array<[number, number]> = [];
  let node = 0;
  for (let i = 1; i < frames.length; i++) {
    const left = frames[i - 1]!, right = frames[i]!;
    for (let j = 0; j < periodPlanetCount; j++) segments.push([left, right]);
    while (nodeTimes[node]! < right) {
      segments.push([nodeTimes[node]!, nodeTimes[node + 1]!]);
      node++;
    }
  }
  const seen = new Set<number>();
  for (let offset = 0; offset < bytes.length; offset += 10) {
    const code = records.getUint16(offset, true);
    const index = code >> 4;
    const segment = segments[index];
    const time = records.getFloat64(offset + 2, true);
    if (!segment || seen.has(index) || (code & 15) >= 12 || !Number.isFinite(time) ||
        time < segment[0] || time > segment[1] || time >= end) return false;
    seen.add(index);
  }
  return true;
}

const qizhengDigests: Readonly<Record<string, string>> = qizhengManifest.sha256;

export async function matchesQizhengShardDigest(response: Response, filename: string): Promise<boolean> {
  if (!Object.hasOwn(qizhengDigests, filename)) return true;
  const digest = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer());
  const actual = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return actual === qizhengDigests[filename];
}

export function isQizhengPeriodShard(data: unknown, filename = ''): boolean {
  if (!isObject(data) || !isObject(data.years)) return false;
  const years = Object.entries(data.years);
  if (Object.hasOwn(qizhengDigests, filename)) {
    const [, start, end] = filename.split(/[-.]/);
    if (years.length !== Number(end) - Number(start) + 1 ||
        years.some(([year], index) => year !== String(Number(start) + index))) return false;
  }
  try {
    return years.length > 0 && years.every(([year, row]) => {
      if (!/^\d{4}$/.test(year) || !isObject(row) || typeof row.start !== 'number' || typeof row.end !== 'number' ||
          !Number.isSafeInteger(row.start) || !Number.isSafeInteger(row.end) || row.start >= row.end ||
          row.end - row.start > maxPeriodYearMs) return false;
      const grid = yearlyGrid(row.start, row.end);
      const trueModel = periodStations(row.true, row.start, row.end);
      const meanModel = periodStations(row.mean, row.start, row.end);
      const planetFrames = mergePeriodFrames(grid, trueModel.coarse, meanModel.coarse);
      return validPeriodSamples(row.planets, planetFrames.length * periodPlanetCount) &&
        validPeriodModel(trueModel, grid, row.end) && validPeriodModel(meanModel, grid, row.end);
    });
  } catch {
    return false;
  }
}

export function isAsteroidData(data: unknown): boolean {
  return isObject(data) && Number.isFinite(data.jd0) &&
    typeof data.seg_days === 'number' && Number.isFinite(data.seg_days) && data.seg_days > 0 &&
    Array.isArray(data.segments) && data.segments.length > 0 &&
    data.segments.every((segment) => Array.isArray(segment) && segment.length === 3 &&
      segment.every((axis) => Array.isArray(axis) && axis.length > 0 && axis.every(Number.isFinite)));
}

export function isCharacterShard(data: unknown): data is Record<string, string | null> {
  if (!isObject(data)) return false;
  const entries = Object.entries(data);
  return entries.length > 0 && entries.every(([id, value]) => /^\d+$/.test(id) && nullableString(value));
}

function isCharacterRecord(row: unknown) {
  if (!Array.isArray(row) || row.length < 13 || row.length > 15) return false;
  const [char, simplified, traditional, strokes, radical, element, pinyin, simplifiedStrokes, traditionalStrokes,
    structure, volume, section, common, readingNote, strokeNote] = row;
  return [char, simplified, traditional].every((value) => typeof value === 'string' && value.length > 0)
    && Number.isInteger(strokes) && (simplifiedStrokes === null || Number.isInteger(simplifiedStrokes))
    && (traditionalStrokes === null || Number.isInteger(traditionalStrokes))
    && [radical, element, pinyin, structure, volume, section].every(nullableString)
    && typeof common === 'boolean'
    && (row.length < 14 || nullableString(readingNote))
    && (row.length < 15 || nullableString(strokeNote));
}

export function isCharacterIndex(data: unknown): boolean {
  if (!isObject(data) || !isObject(data.glyphs) || !Array.isArray(data.records) ||
      !data.records.length || !data.records.every(isCharacterRecord)) return false;
  const recordCount = data.records.length;
  const ids = Object.values(data.glyphs);
  return ids.length > 0 && ids.every((id) => typeof id === 'number' && Number.isInteger(id) && id >= 0 && id < recordCount);
}

export function isCharacterSearchOrder(data: unknown): data is number[] {
  return Array.isArray(data) && data.length > 0 && data.every((id) => Number.isInteger(id) && id >= 0);
}

export function isStructuredDataShardPath(path: string): boolean {
  return /^\/(?:qizheng-period-data|asteroid-data|character-data)\//.test(path);
}

export function isValidDataShard(path: string, data: unknown): boolean {
  if (path.startsWith('/qizheng-period-data/')) return isQizhengPeriodShard(data, path.split('/').at(-1));
  if (path.startsWith('/asteroid-data/')) return isAsteroidData(data);
  if (path.endsWith('/index.json')) return isCharacterIndex(data);
  if (path.endsWith('/search-order.json')) return isCharacterSearchOrder(data);
  return isCharacterShard(data);
}
