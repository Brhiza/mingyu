import { normalizeLongitude as normalize } from '../astronomy/circle-math';
import { JsonAssetError } from '../../json-asset';
import { freezeJsonValue } from '../../json-value';
import { createTimezoneOffsetReader, formatCivilDateTime, formatFixedTimezoneOffset, getCivilDateTimeAtFixedOffset } from '../shared/civil-time';
import { createPeriodLongitudeSampler, sampleLongitudes } from './positions';
import { mergePeriodFrames, yearlyGrid, YEARLY_PERIOD_STEP_MS, type QizhengPeriodShard } from './period-data/format';

type Mode = 'yearly' | 'monthly' | 'daily';
type Natal = { name: string; longitude: number };
type Palace = { palace: string; signIndex: number; signBranch: string };
export type PeriodEvent = { kind: '换宫' | '停逆' | '精确吊照'; utcTimestamp: number; localDateTime: string; timezone: number; movingStar: string;
  signBranch?: string; palace?: string; stationDirection?: '顺行' | '逆行'; targetStar?: string; aspectType?: string; aspectDirection?: '正向' | '逆向'; text: string };
type Sampler = (timestamp: number, names: readonly string[]) => Array<{ name: string; longitude: number }>;
export const annualBodies = ['太阳', '太白(金)', '荧惑(火)', '岁星(木)', '镇星(土)', '罗睺(火余)'];
const otherBodies = [...annualBodies, '辰星(水)', '太阴', '计都(土余)', '紫炁(木余)'];
const aspectRules = [{ type: '同宫', angle: 0 }, { type: '六合', angle: 60 }, { type: '四正', angle: 90 }, { type: '三方', angle: 120 }, { type: '对照', angle: 180 }] as const;
const signBranches = [...'戌酉申未午巳辰卯寅丑子亥'];
const wrap = (value: number) => { const angle = normalize(value); return angle > 180 ? angle - 360 : angle; };
const signIndex = (value: number) => Math.floor(normalize(value) / 30) % 12;
const nearZero = (value: number) => Math.abs(value) <= Number.EPSILON * Math.max(1, Math.abs(value));
const isSignBoundary = (value: number) => nearZero(normalize(value) / 30 - Math.round(normalize(value) / 30));

/** 只缓存精确时刻的星位；缓存有界且由一次请求持有。 */
export function createPeriodSampleCache(sample: Sampler = createPeriodLongitudeSampler(), maxSamples = 32_768) {
  const cache = new Map<number, Map<string, number>>();
  return (timestamp: number, names: readonly string[]): ReadonlyMap<string, number> => {
    let data = cache.get(timestamp);
    if (!data) { if (cache.size >= maxSamples) cache.delete(cache.keys().next().value!); data = new Map(); cache.set(timestamp, data); }
    let missing: string[] | undefined;
    for (const name of names) if (!data.has(name)) (missing ??= []).push(name);
    if (missing) {
      for (const point of sample(timestamp, missing)) data.set(point.name, point.longitude);
      for (const name of missing) if (!Number.isFinite(data.get(name))) throw new Error(`周期扫描缺少${name}的有效黄经。`);
    }
    return data;
  };
}
export type PeriodSampleCache = ReturnType<typeof createPeriodSampleCache>;

type ScanInput = { startUtcMs: number; endUtcMs: number; intervals?: ReadonlyArray<{ startUtcMs: number; endUtcMs: number }>; mode: Mode; timezone: number; timeZoneId?: string; nodeModel?: 'true' | 'mean'; natalStars: Natal[]; palaces: Palace[]; sample?: Sampler; precomputedWindow?: PeriodWindow };
type Station = { name: string; at: number; direction: '顺行' | '逆行' };
type Segment = { name: string; left: number; right: number; before: number; after: number; ingress?: { at: number; sign: number } };

function bisect(start: number, end: number, evaluate: (timestamp: number) => number, iterations = 32) {
  let left = start, right = end, leftValue = evaluate(left);
  if (nearZero(leftValue)) return left;
  if (nearZero(evaluate(right))) return right;
  for (let i = 0; i < iterations; i++) {
    if (nearZero(leftValue)) return left;
    const mid = (left + right) / 2, value = evaluate(mid);
    if (mid === left || mid === right) break;
    if (Math.sign(leftValue) === Math.sign(value) || nearZero(value)) { left = mid; leftValue = value; } else right = mid;
  }
  return right;
}

function aspectRoot(left: number, right: number, f: (time: number) => number, a: number, b: number) {
  let previous = left, current = right, before = a, after = b;
  for (let i = 0; i < 5; i++) {
    const estimate = current - after * ((current - previous) / (after - before));
    if (!(estimate > left && estimate < right)) break;
    if (Math.abs(estimate - current) < 100) {
      const second = Math.floor(estimate / 1000) * 1000;
      const lo = second + 1, hi = second + 999;
      if (lo > left && hi < right && Math.sign(f(lo)) === Math.sign(a) && Math.sign(f(hi)) === Math.sign(b)) return second;
      break;
    }
    previous = current; before = after;
    current = estimate; after = f(current);
  }
  return bisect(left, right, f);
}

// Narrow a smooth station to an occupied bracket on the original dyadic grid.
function stationRoot(left: number, right: number, f: (time: number) => number, a: number, b: number) {
  let previous = left, current = right, before = a, after = b;
  for (let i = 0; i < 6; i++) {
    const estimate = current - after * ((current - previous) / (after - before));
    if (!(estimate > left && estimate < right)) break;
    if (Math.abs(estimate - current) < 100) {
      let lo = left, hi = right, depth = 0;
      while (depth < 24 && hi - lo > 1_000) {
        const mid = (lo + hi) / 2;
        if (estimate < mid) hi = mid; else lo = mid;
        depth++;
      }
      const low = f(lo), high = f(hi);
      if (!nearZero(low) && !nearZero(high) && Math.sign(low) === Math.sign(a) && Math.sign(high) === Math.sign(b)) {
        return bisect(lo, hi, f, 32 - depth);
      }
      break;
    }
    previous = current; before = after;
    current = estimate; after = f(current);
  }
  return bisect(left, right, f);
}

type WindowInput = Pick<ScanInput, 'mode' | 'nodeModel' | 'startUtcMs' | 'endUtcMs'>;
export function prepareWindow(input: WindowInput, at: PeriodSampleCache = samplesByModel[input.nodeModel ?? 'true'], customSample = false, onCoarseCount?: (count: number) => void) {
  const moving = input.mode === 'yearly' ? annualBodies : otherBodies;
  const nodeVelocities = new Map<number, number>();
  const velocity = (timestamp: number, name: string) => {
    const node = name === '罗睺(火余)' && !customSample;
    const cached = node ? nodeVelocities.get(timestamp) : undefined;
    if (cached !== undefined) return cached;
    const delta = 60_000, before = at(timestamp - delta, [name]).get(name)!, after = at(timestamp + delta, [name]).get(name)!;
    const speed = wrap(after - before);
    const result = Math.abs(speed) < 1e-10 ? 0 : speed;
    if (node) nodeVelocities.set(timestamp, result);
    return result;
  };
  const step = input.mode === 'yearly' ? YEARLY_PERIOD_STEP_MS : input.mode === 'monthly' ? 12 * 3_600_000 : 3_600_000;
  const times: number[] = [];
  for (let timestamp = input.startUtcMs; timestamp < input.endUtcMs; timestamp += step) times.push(timestamp);
  times.push(input.endUtcMs);
  const skipStationBodies = new Set<string>(['太阳', '太阴', '紫炁(木余)']);
  if (input.nodeModel === 'mean') {
    skipStationBodies.add('罗睺(火余)');
    skipStationBodies.add('计都(土余)');
  }
  const stations: Station[] = [];
  const stationBetween = (left: number, right: number, name: string): Station | undefined => {
    const a = velocity(left, name), b = velocity(right, name);
    const before = a === 0 ? velocity(left - 60_000, name) : a, after = b === 0 ? velocity(right + 60_000, name) : b;
    if (before === 0 || after === 0 || Math.sign(before) === Math.sign(after)) return;
    const residual = (time: number) => velocity(time, name);
    const smooth = !customSample && name !== '罗睺(火余)' && name !== '计都(土余)';
    const crossing = a === 0 ? left : b === 0 ? right :
      smooth ? stationRoot(left, right, residual, a, b) : bisect(left, right, residual);
    if (crossing >= input.startUtcMs && crossing < input.endUtcMs) return { name, at: crossing, direction: after < 0 ? '逆行' : '顺行' };
  };

  const extraStations: Station[] = [];
  const nodeStep = 2 * 3_600_000, nodeProbeStep = 6 * nodeStep;
  for (let i = 1; i < times.length; i++) for (const name of moving) {
    if (!customSample && skipStationBodies.has(name)) continue;
    const left = times[i - 1], right = times[i];
    const coarse = stationBetween(left, right, name);
    if (coarse) stations.push(coarse);
    if (customSample || input.nodeModel === 'mean' || step <= nodeStep || (name !== '罗睺(火余)' && name !== '计都(土余)')) continue;

    const probes: Array<{ start: number; end: number; rate: number }> = [];
    let before = at(left, [name]).get(name)!;
    for (let a = left; a < right; a += nodeProbeStep) {
      const end = Math.min(right, a + nodeProbeStep), after = at(end, [name]).get(name)!;
      probes.push({ start: a, end, rate: wrap(after - before) * 86_400_000 / (end - a) });
      before = after;
    }
    for (let j = 0; j < probes.length; j++) {
      const { start, end, rate } = probes[j];
      const previous = probes[j - 1]?.rate ?? rate, following = probes[j + 1]?.rate ?? rate;
      // Probe rates use one longitude at each grid point; near zero or a steep
      // rate change, use the actual two-minute velocity on a two-hour grid.
      const margin = Math.max(0.015, Math.abs(previous - rate) / 2, Math.abs(following - rate) / 2);
      if (Math.abs(rate) > margin && (!coarse || coarse.at < start || coarse.at > end)) continue;
      for (let x = start; x < end; x += nodeStep) {
        const y = Math.min(end, x + nodeStep);
        if (coarse && coarse.at >= x && coarse.at <= y) continue;
        const fine = stationBetween(x, y, name);
        if (fine) extraStations.push(fine);
      }
    }
  }
  const frames = [...new Set([...times, ...stations.map((station) => station.at)])].sort((a, b) => a - b);
  const extraByBody = new Map(moving.map((name) => [name, extraStations.filter((station) => station.name === name).map((station) => station.at)]));
  const segments: Segment[] = [];
  const addSegment = (name: string, left: number, right: number, before: number, after: number) => {
    const segment: Segment = { name, left, right, before, after };
    const beforeSign = signIndex(before), afterSign = signIndex(after);
    const entersAtStart = isSignBoundary(before) && beforeSign === afterSign && wrap(after - before) > 0;
    if ((beforeSign !== afterSign || entersAtStart) && !(right === input.endUtcMs && isSignBoundary(after))) {
      const crossing = isSignBoundary(before) ? left : isSignBoundary(after) ? right
        : bisect(left, right, (time) => signIndex(at(time, [name]).get(name)!) === beforeSign ? -1 : 1);
      const preSign = signIndex(at(crossing - 2000, [name]).get(name)!), postSign = signIndex(at(crossing + 2000, [name]).get(name)!);
      if (preSign !== postSign) segment.ingress = { at: crossing, sign: postSign };
    }
    segments.push(segment);
  };
  let beforeFrame = at(frames[0], moving);
  for (let i = 1; i < frames.length; i++) {
    const left = frames[i - 1], right = frames[i], afterFrame = at(right, moving);
    for (const name of moving) {
      let start = left, before = beforeFrame.get(name)!;
      for (const time of extraByBody.get(name)!) {
        if (time <= left || time >= right) continue;
        const value = at(time, [name]).get(name)!;
        addSegment(name, start, time, before, value);
        start = time; before = value;
      }
      addSegment(name, start, right, before, afterFrame.get(name)!);
    }
    beforeFrame = afterFrame;
  }
  onCoarseCount?.(stations.length);
  return { stations: [...stations, ...extraStations], segments };
}

const samplesByModel = {
  true: createPeriodSampleCache(createPeriodLongitudeSampler(), 8192),
  mean: createPeriodSampleCache((ts, names) => sampleLongitudes(ts, names, { nodeModel: 'mean' }), 8192),
};
type PeriodWindow = ReturnType<typeof prepareWindow>;
const windows = new Map<string, PeriodWindow>();

function periodWindow(input: WindowInput, at: PeriodSampleCache, precomputed?: PeriodWindow) {
  if (precomputed) return freezeJsonValue(precomputed);
  const key = `${input.nodeModel ?? 'true'}:${input.mode}:${input.startUtcMs}:${input.endUtcMs}`;
  const cached = windows.get(key);
  const window = cached ?? freezeJsonValue(prepareWindow(input, at));
  windows.delete(key);
  if (windows.size >= 8) windows.delete(windows.keys().next().value!);
  windows.set(key, window);
  return window;
}

function decodeSamples(encoded: string, count: number) {
  // 黄经通常在 [2°, 512°) 内，Float64 的最高字节均为 0x40。例外值保存在位图后的尾部。
  const bytes = atob(encoded);
  const maskLength = Math.ceil(count / 8);
  const view = new DataView(new ArrayBuffer(count * 8));
  const output = new Uint8Array(view.buffer);
  let input = maskLength, exceptions = maskLength + count * 7;
  for (let i = 0; i < count; i++) {
    const offset = i * 8;
    for (let j = 0; j < 7; j++) output[offset + j] = bytes.charCodeAt(input++);
    const mask = bytes.charCodeAt(i >> 3);
    output[offset + 7] = mask & (1 << (i & 7)) ? bytes.charCodeAt(exceptions++) : 0x40;
  }
  if (input > bytes.length || exceptions !== bytes.length) throw new Error('采样点数不匹配');
  for (let i = 0; i < count; i++) {
    const longitude = view.getFloat64(i * 8, true);
    if (!Number.isFinite(longitude) || longitude < 0 || longitude >= 360) throw new Error('采样黄经越界');
  }
  return view;
}

function decodeRecords(encoded: string, recordSize: number) {
  const bytes = atob(encoded);
  if (bytes.length % recordSize) throw new Error('事件记录长度不匹配');
  const buffer = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) buffer[i] = bytes.charCodeAt(i);
  return new DataView(buffer.buffer);
}

function unpackStations(encoded: string, coarse: number, start: number, end: number): Station[] {
  const records = decodeRecords(encoded, 9);
  if (!Number.isInteger(coarse) || coarse < 0 || coarse > records.byteLength / 9) throw new Error('停驻段索引越界');
  const stations: Station[] = [];
  for (let i = 0; i < records.byteLength; i += 9) {
    const code = records.getUint8(i);
    const name = annualBodies[code >> 1], at = records.getFloat64(i + 1, true);
    if (!name || !Number.isFinite(at) || at < start || at >= end) throw new Error('停驻星体或时刻越界');
    stations.push({ name, at, direction: code & 1 ? '逆行' : '顺行' });
  }
  return stations;
}

const decodedYearlyWindows = new Map<string, {
  packed: QizhengPeriodShard['years'][string];
  encoded: Array<number | string>;
  window: PeriodWindow;
}>();

/** 两个交点模型共用行星黄经；保留各自的停逆切点及原始段顺序。 */
export function unpackPrecomputedYearlyWindow(shardData: QizhengPeriodShard, year: number, nodeModel: 'true' | 'mean', startUtcMs: number, endUtcMs: number, dataVersion?: string): PeriodWindow {
  try {
    if (!Number.isFinite(startUtcMs) || !Number.isFinite(endUtcMs) || startUtcMs >= endUtcMs || endUtcMs - startUtcMs > 367 * 86_400_000) {
      throw new Error('周期窗口无效');
    }
    const packed = shardData.years[year];
    if (!packed || packed.start !== startUtcMs || packed.end !== endUtcMs) throw new Error('立春窗口不匹配');
    const key = dataVersion && `${dataVersion}:${nodeModel}:${year}:${startUtcMs}:${endUtcMs}`;
    const model = packed[nodeModel];
    const other = packed[nodeModel === 'true' ? 'mean' : 'true'];
    const encoded = [packed.planets, model.coarse, model.stations, model.node, model.ingresses, other.coarse, other.stations];
    const cached = key ? decodedYearlyWindows.get(key) : undefined;
    if (key && cached?.packed === packed && encoded.every((value, i) => value === cached.encoded[i])) {
      decodedYearlyWindows.delete(key);
      decodedYearlyWindows.set(key, cached);
      return cached.window;
    }
    const grid = yearlyGrid(startUtcMs, endUtcMs);
    const stations = unpackStations(model.stations, model.coarse, startUtcMs, endUtcMs);
    const frameTimes = stations.slice(0, model.coarse).map(({ at }) => at);
    const otherTimes = unpackStations(other.stations, other.coarse, startUtcMs, endUtcMs).slice(0, other.coarse).map(({ at }) => at);
    const planetFrames = mergePeriodFrames(grid, frameTimes, otherTimes);
    const frames = mergePeriodFrames(grid, frameTimes);
    const frameSet = new Set(frames);
    const splits = mergePeriodFrames([], stations.slice(model.coarse).map(({ at }) => at)).filter((time) => !frameSet.has(time));
    const nodeTimes = mergePeriodFrames(frames, splits);
    const planetCount = annualBodies.length - 1;
    const planets = decodeSamples(packed.planets, planetFrames.length * planetCount);
    const nodes = decodeSamples(model.node, nodeTimes.length);
    const planetIndex = new Map(planetFrames.map((time, index) => [time, index * planetCount]));
    const nodeIndex = new Map(nodeTimes.map((time, index) => [time, index]));
    const nodeAt = (time: number) => nodes.getFloat64(nodeIndex.get(time)! * 8, true);
    const segments: Segment[] = [];
    let split = 0;
    const node = annualBodies[planetCount];
    for (let i = 1; i < frames.length; i++) {
      const left = frames[i - 1], right = frames[i];
      const before = planetIndex.get(left)!, after = planetIndex.get(right)!;
      for (let body = 0; body < planetCount; body++) {
        segments.push({ name: annualBodies[body], left, right, before: planets.getFloat64((before + body) * 8, true), after: planets.getFloat64((after + body) * 8, true) });
      }
      let from = left;
      while (splits[split] < right) {
        const to = splits[split++];
        segments.push({ name: node, left: from, right: to, before: nodeAt(from), after: nodeAt(to) });
        from = to;
      }
      segments.push({ name: node, left: from, right, before: nodeAt(from), after: nodeAt(right) });
    }
    const ingresses = decodeRecords(model.ingresses, 10);
    for (let i = 0; i < ingresses.byteLength; i += 10) {
      const code = ingresses.getUint16(i, true);
      const segment = segments[code >> 4], sign = code & 15, at = ingresses.getFloat64(i + 2, true);
      if (!segment || segment.ingress || sign >= 12 || !Number.isFinite(at) || at < segment.left || at > segment.right || at >= endUtcMs) {
        throw new Error('换宫宫序、时刻或段索引越界');
      }
      segment.ingress = { at, sign };
    }
    const window = freezeJsonValue({ stations, segments });
    if (key) {
      decodedYearlyWindows.delete(key);
      if (decodedYearlyWindows.size >= 8) decodedYearlyWindows.delete(decodedYearlyWindows.keys().next().value!);
      decodedYearlyWindows.set(key, { packed, encoded, window });
    }
    return window;
  } catch (cause) {
    throw new JsonAssetError('七政周期分片与立春窗口不匹配或格式无效。', { cause });
  }
}

/** 周期扫描只使用半开窗口；求根后以秒为分辨率记录，不声称亚秒精度。 */
export function scanPeriodEvents(input: ScanInput, sharedSamples?: PeriodSampleCache) {
  if (!Number.isFinite(input.startUtcMs) || !Number.isFinite(input.endUtcMs) || input.startUtcMs >= input.endUtcMs || input.endUtcMs - input.startUtcMs > 370 * 86_400_000) throw new Error('七政周期窗口无效或超过一年。');
  if (input.palaces.length !== 12 || input.natalStars.some((star) => !Number.isFinite(star.longitude))) throw new Error('周期扫描需要完整本命宫位及有效星曜黄经。');
  const moving = input.mode === 'yearly' ? annualBodies : otherBodies;
  const natal = input.mode === 'yearly' ? input.natalStars.filter((star) => ['太阳', '太阴', '岁星(木)', '镇星(土)'].includes(star.name)) : input.natalStars;
  const rules = input.mode === 'yearly' ? aspectRules.filter((item) => ['同宫', '三方', '对照'].includes(item.type)) : aspectRules;
  const aspects = natal.flatMap((target) => rules.flatMap((rule) =>
    (rule.angle === 0 || rule.angle === 180 ? [rule.angle] : [rule.angle, -rule.angle]).map((angle) => ({ target, rule, angle }))));
  const at = input.sample ? createPeriodSampleCache(input.sample) :
    (input.nodeModel !== 'mean' ? sharedSamples : undefined) ?? samplesByModel[input.nodeModel ?? 'true'];
  const { stations, segments } = !input.precomputedWindow && (input.sample || (sharedSamples && input.nodeModel !== 'mean'))
    ? prepareWindow(input, at, Boolean(input.sample)) : periodWindow(input, at, input.precomputedWindow);
  const offsetAt = input.timeZoneId ? createTimezoneOffsetReader(input.timeZoneId) : () => input.timezone;
  const describeTime = (timestamp: number) => {
    const timezone = offsetAt(timestamp), local = getCivilDateTimeAtFixedOffset(new Date(timestamp), timezone);
    return { timezone, localDateTime: formatCivilDateTime(local) };
  };
  const eventTime = (raw: number) => Math.floor(raw / 1000) * 1000;
  const events: PeriodEvent[] = [];
  const add = (raw: number, event: Omit<PeriodEvent, 'utcTimestamp' | 'localDateTime' | 'timezone' | 'text'>, text: string) => {
    if (raw < input.startUtcMs || raw >= input.endUtcMs) return;
    const utcTimestamp = eventTime(raw);
    if (input.intervals && !input.intervals.some((span) => utcTimestamp >= span.startUtcMs && utcTimestamp < span.endUtcMs)) return;
    const time = describeTime(utcTimestamp);
    events.push({ ...event, utcTimestamp, ...time, text: `${time.localDateTime} UTC${formatFixedTimezoneOffset(time.timezone)} ${text}` });
  };
  for (const station of stations) add(station.at, { kind: '停逆', movingStar: station.name, stationDirection: station.direction }, `流曜${station.name}${station.direction === '逆行' ? '由顺转逆' : '由逆转顺'}`);
  for (const { name, left, right, before, after, ingress } of segments) {
    if (ingress) {
      const palace = input.palaces.find((item) => item.signIndex === ingress.sign), branch = palace?.signBranch ?? signBranches[ingress.sign];
      add(ingress.at, { kind: '换宫', movingStar: name, signBranch: branch, ...(palace ? { palace: palace.palace } : {}) }, `流曜${name}换入本命${branch}宫${palace?.palace ?? ''}`);
    }
    for (const { target, rule, angle } of aspects) {
      const a = wrap(wrap(before - target.longitude) - angle), b = wrap(wrap(after - target.longitude) - angle);
      if (Math.sign(a) === Math.sign(b) || (right === input.endUtcMs && nearZero(b)) || Math.abs(b - a) >= 180) continue;
      const residual = (time: number) => wrap(wrap(at(time, [name]).get(name)! - target.longitude) - angle);
      const crossing = nearZero(a) ? left : nearZero(b) ? right
        : input.sample ? bisect(left, right, residual) : aspectRoot(left, right, residual, a, b);
      const direction = angle >= 0 ? '正向' as const : '逆向' as const;
      add(crossing, { kind: '精确吊照', movingStar: name, targetStar: target.name, aspectType: rule.type, aspectDirection: direction }, `流曜${name}与本命${target.name}成${rule.type === '同宫' ? '合相' : rule.type}（${direction}），目标角${rule.angle}°`);
    }
  }
  const unique = new Map<string, PeriodEvent>();
  for (const event of events.sort((a, b) => a.utcTimestamp - b.utcTimestamp)) {
    const key = [event.kind, event.movingStar, event.targetStar, event.aspectType, event.aspectDirection, event.stationDirection, event.signBranch, event.utcTimestamp].join(':');
    if (!unique.has(key)) unique.set(key, event);
  }
  const ordered = [...unique.values()];
  const groups: PeriodEvent[][] = [];
  for (const event of ordered) {
    const group = groups.at(-1), last = group?.at(-1);
    if (group && last && event.utcTimestamp - last.utcTimestamp <= 5 * 86_400_000) group.push(event);
    else groups.push([event]);
  }
  const windows = groups.filter((group) => group.length >= 2).map((group) => ({ startUtcMs: group[0].utcTimestamp, endUtcMs: group.at(-1)!.utcTimestamp,
    count: group.length, kinds: [...new Set(group.map((event) => event.kind))].map((kind) => ({ kind, count: group.filter((event) => event.kind === kind).length })),
    movingStars: [...new Set(group.map((event) => event.movingStar))] })).sort((a, b) => b.count - a.count || a.startUtcMs - b.startUtcMs).slice(0, 8);
  return { mode: input.mode, startUtcMs: input.startUtcMs, endUtcMs: input.endUtcMs, endExclusive: true as const,
    movingStars: [...moving], natalStars: natal.map((star) => star.name), aspectTypes: rules.map((rule) => rule.type), events: ordered, windows,
    limitation: '按固定采样步长扫描所列星曜及相位，事件时刻以秒为分辨率；窗口按相邻事件不超过五日串联，不是现实应期。未列星曜或相位不代表无事件，也不保证现实结果。' };
}
