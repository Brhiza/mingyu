import reference from './data/sanshan-shengbei-reference.json';
import { bulletList, formatSections, indexBy, kvLine, matchRules, fillTemplate } from './shared/declarative';

import { isSnapshotTimestamp, makeSnapshotTimeBasis, verifySnapshotTime } from '../prompt/reprompt/snapshot-verifier';
import { inputError } from '../core/domain-error-base';
import { snapshotTampered } from '../core/snapshot-verify';
import { sameJsonValue } from '../core/json-value';
import type { z } from 'zod';
import { resolvePromptSelection } from '../prompt/prompt-selection';
import type { sanshanShengbeiInput } from '../schemas/index';
import { trueSolarTime } from './astronomy/true-solar';
import {
  EARTHLY_BRANCHES,
  getProlepticGregorianDaySixtyCycle,
  getSolarTermBoundaries,
  getSolarTermPillarsAt,
} from './calendar';
import { getCivilDateTimeAtFixedOffset } from './shared/civil-time';
import { getHourSixtyCycle, JIE_TERM_MONTH_INDEX } from './ganzhi-foundation';
import { randomContext } from './random';
import { buildMethodSituationDigest } from './situation-digest';
import { buildSanshanTopicFocus } from './oracle-topic-focus';

type Input = z.infer<typeof sanshanShengbeiInput>;

export type BeiKind = 'sacred' | 'laugh' | 'yin';
export type BeiFace = 'yang' | 'yin';
export type Trit = 1 | 0 | -1;
export type SlotIndex = 0 | 1 | 2 | 3;
export type DrawMethod = 'random' | 'manual' | 'interactive';
export type RecastStatus = 'resolved' | 'suspended' | 'pending';
export type PatrolStrategyId = 'wenying' | 'wuying' | 'xunjing' | 'anmiao' | 'guanhou';
export type ClimateId = 'ji' | 'lin' | 'feng' | 'wu' | 'huo' | 'lian';

type Four<T> = [T, T, T, T];
type Recast = { slot: SlotIndex; throws: BeiKind[] };
type TimeStandard = 'beijing' | 'true-solar';
type Mode = '界石铁局' | '单眼破局' | '双眼转圜' | '云雾笑山';
type Trend = '铁局守恒' | '活眼未落' | '云开见霁' | '山雨欲来' | '移山易势';
interface Seat { slot: SlotIndex; seat: string; deity: string; title: string; domain: string }
interface BeiMeta { label: string; trit: Trit; pair: readonly [BeiFace, BeiFace] }
export interface BeiCastDetail extends Seat, BeiMeta { kind: BeiKind; meaning: string }
export interface RecastTrace extends Pick<Seat, 'slot' | 'seat' | 'domain'> {
  throws: BeiKind[];
  labels: string[];
  finalKind: BeiKind;
  finalLabel: string;
  finalTrit: Trit;
  status: RecastStatus;
  note: string;
}
export interface FormationItem { id: string; name: string; summary: string }
export interface TripodDiagnosis extends Omit<FormationItem, 'id'> { tripodNumber: number; pattern: string; keyAdvice: string }
export interface PatrolStrategy extends FormationItem { id: PatrolStrategyId; stance: string; actionGuide: string }
export interface ClimateInfo { id: ClimateId; name: string; nature: string; imagery: string; synergy: string }

const BEI_META = reference.BEI_META as unknown as Record<BeiKind, BeiMeta>;
const PATROL_STRATEGIES = reference.PATROL_STRATEGIES as Record<PatrolStrategyId, PatrolStrategy>;
const tripods: Record<string, Omit<TripodDiagnosis, 'tripodNumber'>> = reference.tripods;
const seats = reference.SEAT_SPECS as Array<Seat & Record<`${BeiKind}Meaning`, string>>;
type BaseClimate = Omit<ClimateInfo, 'id' | 'synergy'> & { id: Exclude<ClimateId, 'lian'> };
const baseClimates = reference.BASE_CLIMATES as BaseClimate[];
const lotNumber = (trits: readonly Trit[]) => trits.reduce<number>((n, t) => n * 3 + t + 1, 0) + 1;
const signed = (n: number) => n >= 0 ? `+${n}` : String(n);

export function diagnoseTripod(t0: Trit, t1: Trit, t2: Trit): TripodDiagnosis {
  return { tripodNumber: lotNumber([t0, t1, t2]), ...tripods[[t0, t1, t2].join(',')] };
}

export function resolvePatrolStrategy([t0, t1, t2, t3]: readonly [Trit, Trit, Trit, Trit]): PatrolStrategy {
  if (t3 === 0) return { ...PATROL_STRATEGIES.guanhou };
  if (t3 === 1) {
    const id = t0 >= 0 && t1 >= 0 && t2 >= 0 ? 'wenying' : 'xunjing';
    return { ...PATROL_STRATEGIES[id] };
  }
  return { ...PATROL_STRATEGIES[t2 === 1 ? 'wuying' : 'anmiao'] };
}

export function rollPhysicalBei(rng: ReturnType<typeof randomContext>): { kind: BeiKind; pair: readonly [BeiFace, BeiFace] } {
  const faceA: BeiFace = rng.integer(2) === 0 ? 'yang' : 'yin';
  const faceB: BeiFace = rng.integer(2) === 0 ? 'yang' : 'yin';
  const kind = faceA !== faceB ? 'sacred' : faceA === 'yang' ? 'laugh' : 'yin';
  return { kind, pair: [faceA, faceB] };
}

function resolveTimeContext(timestamp: number, timeStandard: 'beijing' | 'true-solar', longitude?: number) {
  if (!Number.isSafeInteger(timestamp) || !Number.isFinite(new Date(timestamp).getTime())) {
    throw inputError('起局时间无效。', 'divinationTime');
  }
  let effectiveTs = timestamp;
  if (timeStandard === 'true-solar') {
    if (longitude === undefined) throw inputError('真太阳时必须提供经度。', 'longitude');
    effectiveTs = trueSolarTime(new Date(timestamp), longitude).effectiveTimestamp;
  }
  const dayClock = getCivilDateTimeAtFixedOffset(new Date(effectiveTs));
  const { year, month, jieName } = getSolarTermPillarsAt(timestamp);
  const day = getProlepticGregorianDaySixtyCycle(dayClock);
  const ganzhi = { year, month, day, hour: getHourSixtyCycle(day, dayClock.hour) };
  const { active: activeTerm, next: nextTerm } = getSolarTermBoundaries(timestamp, 'all');
  const currentTermName = activeTerm?.term.getName() ?? jieName;
  const nextTermName = nextTerm?.term.getName() ?? '';
  const nextJieWall = nextTerm ? getCivilDateTimeAtFixedOffset(new Date(nextTerm.utcTimestamp)) : dayClock;
  const nextJieDate = `${String(nextJieWall.year).padStart(4, '0')}-${String(nextJieWall.month).padStart(2, '0')}-${String(nextJieWall.day).padStart(2, '0')}`;
  const jieMonthIndex = JIE_TERM_MONTH_INDEX[jieName] ?? 0;

  return {
    ganzhi, solarTerm: { currentJie: currentTermName, jieMonthIndex, nextJieName: nextTermName, nextJieDate },
  };
}

function recastTrace({ slot, seat, domain }: Seat, throws: BeiKind[]): RecastTrace {
  const finalKind = throws.at(-1) ?? 'laugh';
  const labels = throws.map((kind) => BEI_META[kind].label);
  const status = finalKind !== 'laugh' ? 'resolved' : throws.length >= 3 ? 'suspended' : 'pending';
  const noteKey = !throws.length ? 'none' : finalKind === 'laugh' ? status as 'suspended' | 'pending' : finalKind;
  return {
    slot, seat, domain, throws: [...throws], labels, finalKind, status,
    finalLabel: !throws.length ? '笑杯（未复掷）' : finalKind === 'laugh' ? '重笑悬眼' : BEI_META[finalKind].label,
    finalTrit: BEI_META[finalKind].trit,
    note: fillTemplate(reference.recastNotes[noteKey], { seat, labels: labels.join(' → ') }),
  };
}

function climateAt(month: number, branch: string, balance: number, lotus: boolean, patrol: PatrolStrategy): ClimateInfo {
  if (lotus) return {
    ...reference.lotusClimate, id: 'lian',
    synergy: `莲候与「${patrol.name}」相合，宜保持定力、不贪侥幸，循新现之机稳步转进。`,
  };
  const index = (month + Math.max(0, EARTHLY_BRANCHES.indexOf(branch)) + Math.abs(balance)) % baseClimates.length;
  const climate = baseClimates[index];
  const copy: { default: string } & Partial<Record<PatrolStrategyId, string>> = reference.synergy[climate.id];
  return { ...climate, synergy: `当前「${climate.name}」照临「${patrol.name}」之局，${copy[patrol.id] ?? copy.default}` };
}

function buildCoreData(params: {
  method: DrawMethod; casts: Four<BeiKind>; recasts: Recast[];
  timestamp: number; timeStandard: TimeStandard; longitude?: number;
}) {
  const { method, casts, recasts, timestamp, timeStandard, longitude } = params;
  const { ganzhi, solarTerm } = resolveTimeContext(timestamp, timeStandard, longitude);
  const slots = seats.map(({ slot, seat, deity, title, domain }, index): BeiCastDetail => ({
    slot, seat, deity, title, domain, kind: casts[index], ...structuredClone(BEI_META[casts[index]]),
    meaning: seats[index][`${casts[index]}Meaning`],
  })) as Four<BeiCastDetail>;
  const laughSlots = slots.filter(({ kind }) => kind === 'laugh').map(({ slot }) => slot);
  const entries = indexBy(recasts, ({ slot }) => slot);
  const recastTraces = laughSlots.map((slot) => recastTrace(seats[slot], entries.get(slot)?.throws ?? []));
  const hasPendingRecast = recastTraces.some(({ status }) => status === 'pending');
  const resolved = recastTraces.some(({ status }) => status === 'resolved');
  const resolvedBySlot = indexBy(recastTraces, ({ slot }) => slot);
  const kinds = casts.map((kind, slot) => resolvedBySlot.get(slot as SlotIndex)?.finalKind ?? kind) as Four<BeiKind>;
  const describe = (source: Four<BeiKind>) => {
    const trits = source.map((kind) => BEI_META[kind].trit) as Four<Trit>;
    const tripod = diagnoseTripod(trits[0], trits[1], trits[2]);
    return {
      juNumber: lotNumber(trits), trits, tripod, tripodNumber: tripod.tripodNumber,
      balance: trits.reduce<number>((sum, value) => sum + value, 0),
    };
  };
  const base = describe(casts), target = describe(kinds);
  const laughCount = laughSlots.length;
  const delta = target.balance - base.balance;
  const [mode, modeCopy] = reference.modes[Math.min(laughCount, 3)] as [Mode, string];
  const trendKey = hasPendingRecast ? 'pending' : laughCount > 0 && !resolved ? 'suspended'
    : delta > 0 ? 'rising' : delta < 0 ? 'falling' : resolved ? 'shifted' : 'steady';
  const [trend, trendCopy] = reference.trends[trendKey] as [Trend, string];
  const basePatrol = resolvePatrolStrategy(base.trits), final = resolvePatrolStrategy(target.trits);
  const lotus = base.trits.includes(-1) && base.balance <= 0 && delta >= 1 && target.trits[3] >= 0 &&
    target.trits.slice(0, 3).filter((t) => t === 1).length >= 2 &&
    target.trits.every((t, i) => t !== -1 || base.trits[i] === -1);
  const formations = matchRules({ base, target }, [
    { when: () => lotus, produce: reference.formations[0] },
    { when: ({ base, target }) => base.juNumber === 81 || target.juNumber === 81, produce: reference.formations[1] },
    { when: ({ base, target }) => base.juNumber === 1 || target.juNumber === 1, produce: reference.formations[2] },
    { when: () => recastTraces.some((t) => t.status === 'suspended' || t.throws.length >= 2), produce: reference.formations[3] },
    { when: ({ base, target }) => base.balance > 0 && target.balance < 0, produce: reference.formations[4] },
    { when: ({ base, target }) => base.balance < 0 && target.balance > 0, produce: reference.formations[5] },
  ]).map((formation) => ({ ...formation }));
  const { nextJieName: name, nextJieDate: date } = solarTerm;
  const pace = recastTraces.some(({ status }) => status !== 'resolved') ? '未定待明 · 忌急定日期'
    : target.balance >= 3 && base.trits[3] === 1 ? '势如顺风 · 近候可见动静'
    : target.balance <= -2 ? '阴藏缓行 · 须待换候再动'
    : delta > 0 ? '先抑后扬 · 过坎即快' : delta < 0 ? '初畅后敛 · 须提前收口' : '循序推进';
  const milestones = recastTraces.length ? recastTraces.map(({ seat, slot }) =>
    `${seat}活眼：${fillTemplate(reference.slotPace[slot], { name, date })}。`) : [`下一节气观测窗：「${name}」（${date}）前后。`];
  milestones.push(`衡平参考数：${Math.max(1, 5 - Math.abs(Math.round((base.balance + target.balance) / 2)))}。`);
  const evidence = reference.evidenceAnalysis;
  return {
    timestamp, timeStandard, ...(longitude !== undefined ? { longitude } : {}), ganzhi, solarTerm, slots,
    draw: { method, casts: [...casts] as Four<BeiKind>, recasts: recasts.map(({ slot, throws }) => ({ slot, throws: [...throws] })) },
    base: { ...base, laughCount, sacredCount: base.trits.filter((t) => t === 1).length, yinCount: base.trits.filter((t) => t === -1).length },
    evolution: {
      laughSlots, recastTraces, hasPendingRecast, mode, trend, trendDelta: delta,
      modeSummary: fillTemplate(modeCopy, { count: laughCount, seat1: seats[laughSlots[0]]?.seat ?? '', seat2: seats[laughSlots[1]]?.seat ?? '' }),
      trendSummary: fillTemplate(trendCopy, { delta }),
    },
    target: { ...target, kinds },
    patrol: { base: basePatrol, final, changed: basePatrol.id !== final.id },
    formations, climate: climateAt(solarTerm.jieMonthIndex, ganzhi.hour.slice(1, 2), base.balance, lotus, final),
    timingClues: { pace, window: `下一节气：${name}（${date}）`, milestones },
    evidenceAnalysis: { ...evidence, limitations: [...evidence.limitations], interpretationOrder: [...evidence.interpretationOrder] },
  };
}

export interface SanshanShengbeiData extends ReturnType<typeof buildCoreData> {}

function buildPrompt(data: SanshanShengbeiData, question: string, options: Input['prompt'], now: string) {
  const selected = resolvePromptSelection('sanshan-shengbei', options);
  const { base, target, evolution, patrol, climate, timingClues } = data;
  const copy = reference.prompt;
  const slotLines = bulletList(data.slots.map((s) => `${s.seat}（${s.domain}）：${s.label}`));
  const recastLines = bulletList(evolution.recastTraces.map((t) => {
    const trace = t.labels.length === 1 && t.labels[0] === t.finalLabel
      ? t.finalLabel
      : t.labels.length > 1
        ? `${t.labels.join(' → ')}（终得${t.finalLabel}）`
        : `未复掷（${t.finalLabel}）`;
    return `${t.seat}（${t.domain}）：${trace}`;
  }));
  const targetSlots = seats.map(({ seat }, i) => `${seat.slice(0, 2)}${BEI_META[target.kinds[i]].label}`).join(' / ');
  const compare = patrol.changed ? `本局${patrol.base.name} → 之局${patrol.final.name}` : patrol.final.name;
  const visibleMilestones = timingClues.milestones.filter((m) => !m.startsWith('衡平参考数'));
  const solarWallTime = data.timeStandard === 'true-solar' && data.longitude !== undefined
    ? new Date(trueSolarTime(new Date(data.timestamp), data.longitude).effectiveTimestamp + 480 * 60_000).toISOString().slice(0, 19).replace('T', ' ')
    : undefined;
  return { text: formatSections([
    { title: '局势要点', lines: buildMethodSituationDigest('sanshan-shengbei', data, question) },
    { title: '时间与界石候', lines: [fillTemplate(copy.time, {
      clockTime: new Date(data.timestamp + 480 * 60_000).toISOString().slice(0, 19).replace('T', ' '),
      ...data.ganzhi,
      clock: solarWallTime ? `真太阳时 · 经度 ${data.longitude}°（真太阳钟表 ${solarWallTime}）` : '北京时间',
      term: data.solarTerm.currentJie, ...climate,
    })] },
    { title: '三山圣筶 · 局象与格局', lines: [
      fillTemplate(copy.base, {
        ju: base.juNumber, name: base.tripod.name, pattern: base.tripod.pattern, balance: signed(base.balance),
        sacred: base.sacredCount, laugh: base.laughCount, yin: base.yinCount,
      }),
      ...slotLines,
      kvLine('三山象意', base.tripod.summary),
      ...(recastLines.length ? [
        fillTemplate(copy.evolved, { mode: evolution.mode, trend: evolution.trend, delta: signed(evolution.trendDelta) }),
        '复掷：', ...recastLines, fillTemplate(copy.target, {
          ju: target.juNumber, slots: targetSlots, name: target.tripod.name, pattern: target.tripod.pattern, balance: signed(target.balance),
        }),
      ] : ['界石铁局：四筶无笑杯，本之同局。']),
      ...bulletList(data.formations.map(({ name, summary }) => kvLine(name, summary))),
    ] },
    { title: '营盘与观察窗', lines: [
      kvLine('营盘', `${compare}（${patrol.final.stance}）—— ${patrol.final.summary}`),
      kvLine('节奏与节点', `${timingClues.pace}；${timingClues.window}`), ...bulletList(visibleMilestones),
    ] },
    { lines: [buildSanshanTopicFocus(data, question)] },
    { title: '解读选择', lines: [selected?.section] },
    { title: '文化典据', lines: [options?.includeClassics && copy.culture] },
    { lines: [`【问题】\n${question}`] },
  ]) };
}

export async function calculateSanshanShengbei(
  input: Input,
  now: string,
  source?: () => number,
) {
  const cfg = input.sanshanShengbei;
  const method: DrawMethod = cfg?.method ?? 'random';
  const timeStandard = cfg?.timeStandard ?? 'beijing';
  const longitude = cfg?.longitude;
  const { timestamp, timeBasis } = makeSnapshotTimeBasis(now, input.divinationTime, '起局时间无效。');

  let casts: [BeiKind, BeiKind, BeiKind, BeiKind];
  let recasts: Array<{ slot: SlotIndex; throws: BeiKind[] }> = [];

  if (method === 'random') {
    const rng = randomContext(source);
    casts = [
      rollPhysicalBei(rng).kind,
      rollPhysicalBei(rng).kind,
      rollPhysicalBei(rng).kind,
      rollPhysicalBei(rng).kind,
    ];
    for (let i = 0; i < 4; i++) {
      if (casts[i] === 'laugh') {
        const throws: BeiKind[] = [];
        for (let attempt = 0; attempt < 3; attempt++) {
          const rolled = rollPhysicalBei(rng).kind;
          throws.push(rolled);
          if (rolled !== 'laugh') break;
        }
        recasts.push({ slot: i as SlotIndex, throws });
      }
    }
  } else {
    casts = [...cfg!.casts!] as [BeiKind, BeiKind, BeiKind, BeiKind];
    recasts = (cfg?.recasts ?? [])
      .map((item) => ({ slot: item.slot as SlotIndex, throws: [...item.throws] }))
      .sort((a, b) => a.slot - b.slot);
  }

  const data = buildCoreData({ method, casts, recasts, timestamp, timeStandard, longitude });
  const summaryTitle = data.base.juNumber === data.target.juNumber
    ? `第${data.base.juNumber}局 · ${data.patrol.final.name}`
    : `第${data.base.juNumber}局→第${data.target.juNumber}局 · ${data.patrol.final.name}`;

  return {
    data: { ...data, timeBasis },
    summary: {
      title: '三山圣筶',
      tags: [summaryTitle, data.target.tripod.name, data.climate.name],
      lines: [
        `四筶：${data.slots.map((s) => `${s.seat.slice(0, 2)}${s.label}`).join(' · ')}`,
        `策略：${data.patrol.final.name}（${data.patrol.final.stance}）｜${data.evolution.mode}：${data.evolution.trend}`,
      ],
    },
    prompt: buildPrompt(data, input.question, input.prompt, now),
  };
}

const VALID_BEI_KINDS = new Set<BeiKind>(['sacred', 'laugh', 'yin']);

export async function promptForSanshanShengbei(
  value: unknown,
  question: string,
  options: Input['prompt'],
  now: string,
  savedCurrentTime?: string,
) {
  const data = (value && typeof value === 'object' ? value : undefined) as (Partial<SanshanShengbeiData> & { timeBasis?: unknown }) | undefined;
  if (
    !data ||
    !isSnapshotTimestamp(data.timestamp) ||
    !data.draw ||
    !['random', 'manual', 'interactive'].includes(data.draw.method) ||
    !Array.isArray(data.draw.casts) ||
    data.draw.casts.length !== 4 ||
    !data.draw.casts.every((k) => VALID_BEI_KINDS.has(k))
  ) {
    throw snapshotTampered('三山圣筶结果缺少有效的四筶记录或起局时间。');
  }

  verifySnapshotTime(data.timestamp, data.timeBasis, savedCurrentTime, '三山圣筶起局时间与原计算时间资料不一致。');
  const timeStandard = data.timeStandard === 'true-solar' ? 'true-solar' : 'beijing';
  if (timeStandard === 'true-solar' && (typeof data.longitude !== 'number' || !Number.isFinite(data.longitude))) {
    throw snapshotTampered('真太阳时结果缺少经度信息。');
  }
  if (timeStandard === 'beijing' && data.longitude !== undefined) {
    throw snapshotTampered('北京时间结果不应包含经度信息。');
  }

  const rawRecasts = Array.isArray(data.draw.recasts) ? data.draw.recasts : [];
  const seenSlots = new Set<number>();
  const recasts: Array<{ slot: SlotIndex; throws: BeiKind[] }> = [];
  for (const item of rawRecasts) {
    if (
      !item ||
      ![0, 1, 2, 3].includes(item.slot) ||
      seenSlots.has(item.slot) ||
      data.draw.casts[item.slot] !== 'laugh' ||
      !Array.isArray(item.throws) ||
      item.throws.length < 1 ||
      item.throws.length > 3 ||
      !item.throws.every((k) => VALID_BEI_KINDS.has(k)) ||
      item.throws.slice(0, -1).some((k) => k !== 'laugh')
    ) {
      throw snapshotTampered('三山圣筶复掷记录无效或与笑杯槽位不匹配。');
    }
    seenSlots.add(item.slot);
    recasts.push({ slot: item.slot as SlotIndex, throws: [...item.throws] });
  }
  recasts.sort((a, b) => a.slot - b.slot);

  const canonical = buildCoreData({
    method: data.draw.method,
    casts: [...data.draw.casts] as [BeiKind, BeiKind, BeiKind, BeiKind],
    recasts,
    timestamp: data.timestamp,
    timeStandard,
    longitude: data.longitude,
  });

  const matchesCore = (candidate: SanshanShengbeiData) => {
    const { timeBasis: _ignoredTimeBasis, ...restData } = data;
    return sameJsonValue(restData, candidate);
  };

  if (!matchesCore(canonical)) throw snapshotTampered('局号、鼎势、营盘或时间资料与四筶记录不一致。');

  return buildPrompt(canonical, question, options, now);
}
