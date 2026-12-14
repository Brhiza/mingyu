import { formatClockLike } from '../../../../systems/prompt-format';
import type { calculateBaziFortune } from '../../../../systems/bazi/fortune';
import type { UsefulGodResult } from '../../../../systems/bazi/useful-god';
import type { CivilDateTimeParts } from '../../../../systems/shared/fixed-offset-time';
import type { BaziPillar, BaziRules, PillarName } from '../../../../systems/bazi/pillars';
import { baziRulesForBirth } from '../../../../systems/bazi/range-rules';
import type { EarthRule } from '../../../../systems/ganzhi-foundation';
import type { ShenshaSortMode, TenGodDisplayMode } from '../../../../web/workspace/workspace-preferences';
import { getShenshaTone, sortShenshaNames } from '../shared/shensha-sort';
import { asRecord, formatCandidateClock, unwrapBoardData } from '../shared/types';
import { getWuxing } from '../shared/wuxing';

export { getShenshaTone };

interface BaziStrength {
  status?: string;
  hasRoot?: boolean;
  strongRoot?: boolean;
  month?: { season?: string; commanderStem?: string; commanderEffect?: string };
  roots?: Array<{ branch?: string; stem?: string; hiddenRole?: string; clashStatus?: string }>;
  support?: Array<{ value?: string; effect?: string }>;
  constraint?: Array<{ value?: string; effect?: string }>;
}

type BaziUsefulGod = Partial<Pick<UsefulGodResult,
  'favorableWuxing' | 'unfavorableWuxing' | 'favorable' | 'useful' | 'primaryReason' | 'strategyTrace'>> &
  { matchedRules?: Array<{ label?: string; description?: string }> };

type PillarIdentity = 'ganZhi' | 'gan' | 'zhi';
export type BaziPillarData = Pick<BaziPillar, PillarIdentity> & Partial<Omit<BaziPillar, PillarIdentity>>;
type BaziShenshaEntry = { name: string; position: PillarName; basis?: Array<{ pillar?: string }> };
type BaziGlobalShensha = { name: string };
type FortuneCycle = ReturnType<typeof calculateBaziFortune>['cycles'][number];
type BaziFortuneCycle = Pick<FortuneCycle, 'index' | 'ganZhi' | 'startTimestamp' | 'endTimestamp'> & {
  pillar?: BaziPillarData; latestStartTimestamp?: number; earliestEndTimestamp?: number;
};
type BaziStartAge = Partial<ReturnType<typeof calculateBaziFortune>['startAge']>;
type BaziFortuneData = {
  direction?: 'forward' | 'backward';
  startAge?: BaziStartAge;
  childhood?: { startTimestamp: number; endTimestamp: number } | null;
  cycles?: BaziFortuneCycle[];
};

interface BaziChartData {
  basis?: {
    precision?: string;
    localDateTime?: string;
    timeStandard?: string;
    utcTimestamp?: number;
    candidatesBornBy?: number;
    calculationClock?: unknown;
    timezone?: number;
    timeZoneId?: string;
    earthRule?: EarthRule;
    limitation?: string;
    chinaDstWarning?: string;
    trueSolar?: { longitudeCorrectionMinutes?: number; equationOfTimeMinutes?: number; totalCorrectionMinutes?: number; longitude?: number };
  };
  input?: { gender?: string };
  strength?: BaziStrength;
  patternOverview?: { pattern?: string; source?: string };
  ordinaryPattern?: { selectedStem?: string; monthPrincipal?: { pattern?: string } };
  usefulGod?: BaziUsefulGod;
  climateDecision?: { referenceOrder?: string[] };
  climate?: { currentJieqi?: string | null; candidates?: Array<{ recommendationStems?: string[]; hint?: string }> };
  usefulStrategy?: { disease?: { status?: string; reason?: string }; bridges?: Array<{ elements?: string[]; bridge?: string }> };
  natalFacts?: { relations?: Array<{ name?: string; element?: string; values?: string[]; positions?: PillarKey[] }> };
  extraPalaces?: Partial<Record<'taiYuan' | 'mingGong' | 'shenGong' | 'taiXi', BaziPillarData>>
    & { mingGongCalibers?: { method: NonNullable<BaziRules['mingGongMethod']> } };
  pillars: Record<PillarKey, BaziPillarData>;
  shensha?: {
    entries?: BaziShenshaEntry[];
    global?: BaziGlobalShensha[];
  };
}

export interface BaziChartPayload {
  input?: { gender?: string; rules?: BaziRules };
  sampleTime?: string;
  chart: BaziChartData;
  fortune?: BaziFortuneData;
  located?: Partial<Record<PillarKey, BaziPillarData>> & {
    timestamp?: number; flowYear?: number; cycle?: BaziFortuneCycle | null; inChildhood?: boolean;
    smallFortune?: { nominalAge?: number; pillar?: BaziPillarData };
    monthCommander?: { stem?: string; branch?: string; previousJie?: { name?: string }; nextJie?: { name?: string } };
    shensha?: { layers?: Array<{ id: string; ganZhi: string; entries?: Array<{ name: string; target?: string }> }> };
    evidence?: { formations?: Array<{
      name?: string; element?: string; branches?: string[]; triggers?: Array<{ layer?: string; branch?: string }>;
    }> };
  } | null;
  timeline?: { year?: Partial<Pick<BaziPillarData, PillarIdentity | 'tenGod'>> };
  dailyContext?: { validFrom: number; pillars: BaziChartData['pillars'][] };
  dailyRange?: { startDate?: string; endDate?: string; daysCount?: number; label?: string; dates?: Array<{ year: number; month: number; day: number }> };
}

export type PillarKey = PillarName;

export function isPillar(value: unknown): value is BaziPillarData {
  const record = asRecord(value);
  return typeof record?.gan === 'string' && typeof record.zhi === 'string';
}

type BaziApproxFortune = Omit<BaziFortuneData, 'startAge'> & { minStartAge?: BaziStartAge; maxStartAge?: BaziStartAge };
type BaziUnknownSegment = Pick<BaziChartData, 'pillars' | 'shensha' | 'strength' | 'patternOverview' | 'usefulGod' | 'climate' | 'climateDecision' | 'natalFacts' | 'extraPalaces'> & {
  startTimestamp: number; endTimestamp: number; timezone: number; localStart?: CivilDateTimeParts;
};

export interface BaziUnknownBundle {
  dailyRange?: BaziChartPayload['dailyRange'];
  sampleTime?: string;
  input?: { gender?: string; birthRange?: { rules?: BaziRules }; rules?: BaziRules };
  unknown: {
    input?: { timeStandard?: string };
    source?: { solarDate?: string; shichen?: unknown };
    possible?: Record<string, string[]>;
    segments: BaziUnknownSegment[];
    approximateFortune?: BaziApproxFortune;
  };
}

export { formatDecadalAge as formatApproxAgeText } from '../../../../systems/bazi/decadal-window';

function normalizeBaziPayload(value: unknown) {
  const rec = unwrapBoardData(value);
  if (!rec || rec.chart || !rec.pillars) return rec;
  const clock = formatClockLike(rec.calculationClock);
  return {
    input: rec.input,
    chart: { ...rec, basis: rec.basis ?? (clock ? { localDateTime: clock } : undefined) },
    fortune: rec.fortune,
    located: rec.located,
    timeline: rec.timeline,
  };
}

function hasFourPillars(value: unknown): value is BaziChartData['pillars'] {
  const pillars = asRecord(value);
  return !!pillars && [pillars.year, pillars.month, pillars.day, pillars.hour].every(isPillar);
}

export function extractBaziPayload(value: unknown): BaziChartPayload | undefined {
  const data = normalizeBaziPayload(value);
  return data && hasFourPillars(asRecord(data.chart)?.pillars) ? data as unknown as BaziChartPayload : undefined;
}

export function extractBaziUnknownBundle(value: unknown): BaziUnknownBundle | undefined {
  const data = unwrapBoardData(value);
  const unknown = asRecord(data?.unknown);
  if (!data || data.chart || !Array.isArray(unknown?.segments)) return undefined;
  const segments = unknown.segments.filter((segment): segment is BaziUnknownSegment => {
    const item = asRecord(segment);
    return !!item && hasFourPillars(item.pillars);
  });
  if (!segments.length) return undefined;
  return { ...data, unknown: { ...unknown, segments } } as BaziUnknownBundle;
}

export function segmentToChartPayload(
  seg: BaziUnknownSegment,
  bundle: BaziUnknownBundle,
  forThreePillar: boolean,
): BaziChartPayload {
  const approx = bundle.unknown.approximateFortune;
  const dateOnly = bundle.unknown.source?.solarDate;
  const startTime = formatCandidateClock(seg.startTimestamp, seg.timezone, seg.localStart, true);
  const localClock = forThreePillar ? dateOnly ?? startTime.split(' ')[0] : startTime;
  return {
    sampleTime: bundle.sampleTime,
    ...(bundle.input ? { input: { ...bundle.input, rules: baziRulesForBirth(bundle.input.rules, bundle.input.birthRange) } } : {}),
    ...(bundle.dailyRange ? {
      dailyRange: bundle.dailyRange,
      dailyContext: {
        validFrom: bundle.unknown.segments.at(-1)!.endTimestamp - 1000,
        pillars: bundle.unknown.segments.map(candidate => candidate.pillars),
      },
    } : {}),
    chart: {
      basis: {
        precision: forThreePillar ? 'unknown' : 'candidate',
        localDateTime: localClock,
        timeStandard: bundle.unknown.input?.timeStandard,
        timezone: seg.timezone,
        utcTimestamp: forThreePillar ? undefined : seg.startTimestamp,
        candidatesBornBy: bundle.unknown.segments.at(-1)!.endTimestamp - 1000,
        limitation: forThreePillar ? '时辰未知，暂列首段三柱。' : '所示钟表为候选时段起点。',
      },
      pillars: seg.pillars,
      // 三柱视图借首段排年、月、日，不可把首段时柱参与的旺衰喜忌等当成所有候选的结论。
      ...(!forThreePillar ? {
        extraPalaces: seg.extraPalaces,
        shensha: seg.shensha,
        strength: seg.strength,
        patternOverview: seg.patternOverview,
        usefulGod: seg.usefulGod,
        climate: seg.climate,
        climateDecision: seg.climateDecision,
        natalFacts: seg.natalFacts,
      } : {}),
    },
    fortune: approx?.cycles?.length ? { direction: approx.direction, startAge: approx.minStartAge, cycles: approx.cycles } : undefined,
  };
}

export function formatYear(timestamp: number): string {
  const date = new Date(timestamp + 8 * 3600 * 1000);
  return String(date.getUTCFullYear());
}

const FORTUNE_LAYER_LABELS: Record<string, string> = {
  dayun: '大运', cycle: '大运', decade: '大运', year: '流年',
  month: '流月', day: '流日', hour: '流时', smallFortune: '小运',
  'small-fortune': '小运', 'natal-year': '年柱', 'natal-month': '月柱', 'natal-day': '日柱',
  'natal-hour': '时柱',
};

const TEN_GOD_ABBR_MAP: Record<string, string> = {
  比肩: '比', 劫财: '劫', 食神: '食', 伤官: '伤', 正财: '财',
  偏财: '才', 正官: '官', 七杀: '杀', 正印: '印', 偏印: '枭',
};

export function formatTenGodAbbr(god?: string): string {
  if (!god) return '';
  return TEN_GOD_ABBR_MAP[god] ?? god;
}

export function formatTenGod(
  god?: string,
  mode: TenGodDisplayMode = 'auto',
  context: 'table' | 'strip' = 'table',
): string {
  if (!god) return '';
  if (mode === 'abbr' || (mode === 'auto' && context === 'strip')) {
    return formatTenGodAbbr(god);
  }
  return god;
}

export function formatFortuneLayerLabel(id?: string): string {
  if (!id) return '';
  return FORTUNE_LAYER_LABELS[id] ?? id;
}

export function toComparablePillar(p: BaziPillarData): BaziPillar {
  return {
    ...p,
    stemElement: p.stemElement ?? getWuxing(p.gan) ?? '',
    branchElement: p.branchElement ?? getWuxing(p.zhi) ?? '',
    stemYinYang: p.stemYinYang ?? '阳', branchYinYang: p.branchYinYang ?? '阳',
    tenGod: p.tenGod ?? '',
    hiddenStems: p.hiddenStems ?? [],
    naYin: p.naYin ?? '',
    voidBranches: p.voidBranches ?? [],
    lifeStage: p.lifeStage ?? '',
    selfLifeStage: p.selfLifeStage ?? '',
  };
}

export function groupShenshaByPosition(
  entries: BaziShenshaEntry[] | undefined,
  mode: ShenshaSortMode = 'tone-length',
): Record<PillarKey, string[]> {
  const map: Record<PillarKey, string[]> = { year: [], month: [], day: [], hour: [] };
  if (!entries?.length) return map;
  for (const entry of entries) {
    const bucket = map[entry.position];
    if (bucket && entry.name && !bucket.includes(entry.name)) {
      bucket.push(entry.name);
    }
  }
  for (const key of ['year', 'month', 'day', 'hour'] as const) {
    map[key] = sortShenshaNames(map[key], mode);
  }
  return map;
}

export interface BaziShellOptions {
  hideHourColumn?: boolean;
  degradedChips?: string[];
  approximateFortune?: BaziApproxFortune;
  subtitleOverride?: string;
}

