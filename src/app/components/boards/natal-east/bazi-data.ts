import { formatClockLike } from '../../../../systems/prompt-format';
import type { calculateBaziFortune } from '../../../../systems/bazi/fortune';
import type { UsefulGodResult } from '../../../../systems/bazi/useful-god';
import type { CivilDateTimeParts } from '../../../../systems/shared/fixed-offset-time';
import type { BaziPillar, BaziRules, PillarName } from '../../../../systems/bazi/pillars';
import type { EarthRule } from '../../../../systems/ganzhi-foundation';
import { asRecord, formatCandidateClock, unwrapBoardData } from '../shared/types';
import { getWuxing } from '../shared/wuxing';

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
type BaziFortuneCycle = Pick<FortuneCycle, 'index' | 'ganZhi' | 'startTimestamp' | 'endTimestamp'> & { pillar?: BaziPillarData };
type BaziStartAge = Partial<Pick<ReturnType<typeof calculateBaziFortune>['startAge'], 'years' | 'months' | 'days'>>;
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
  climate?: { currentJieqi?: string; candidates?: Array<{ recommendationStems?: string[]; hint?: string }> };
  usefulStrategy?: { disease?: { status?: string; reason?: string }; bridges?: Array<{ elements?: string[]; bridge?: string }> };
  natalFacts?: { relations?: Array<{ name?: string; element?: string; values?: string[]; positions?: PillarKey[] }> };
  extraPalaces?: Partial<Record<'taiYuan' | 'mingGong' | 'shenGong' | 'taiXi', BaziPillarData>>;
  pillars: Record<PillarKey, BaziPillarData>;
  shensha?: {
    entries?: BaziShenshaEntry[];
    global?: BaziGlobalShensha[];
  };
}

export interface BaziChartPayload {
  input?: { gender?: string; rules?: BaziRules };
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
}

export type PillarKey = PillarName;

const LUCKY_SHENSHA = new Set(`天乙贵人 天官贵人 太极贵人 文昌贵人 福星贵人 国印贵人 金舆
天厨贵人 禄神 暗禄 天德贵人 天德合 月德贵人 月德合
天医 学堂 词馆 德秀贵人 红鸾 天喜
龙德 紫微 福德 天赦日 三奇贵人 拱禄 将星
十灵日 六秀日 日德 日贵 进神`.split(/\s+/));

const UNLUCKY_SHENSHA = new Set(`羊刃 飞刃 流霞 亡神 劫煞 灾煞 岁煞
六厄 孤辰 寡宿 丧门 官符 岁破 白虎
吊客 病符 披麻 血刃 勾绞煞 天罗地网 童子煞
隔角煞 铁扫帚 阴差阳错 孤鸾煞 九丑 十恶大败 四废日
天转 地转 八专 元辰 空亡`.split(/\s+/));

export function getShenshaTone(name: string): 'is-lucky' | 'is-unlucky' | 'is-neutral' {
  if (LUCKY_SHENSHA.has(name)) return 'is-lucky';
  if (UNLUCKY_SHENSHA.has(name)) return 'is-unlucky';
  return 'is-neutral';
}

export function isPillar(value: unknown): value is BaziPillarData {
  const record = asRecord(value);
  return typeof record?.gan === 'string' && typeof record.zhi === 'string';
}

type BaziApproxFortune = Omit<BaziFortuneData, 'startAge'> & { minStartAge?: BaziStartAge; maxStartAge?: BaziStartAge };
type BaziUnknownSegment = Pick<BaziChartData, 'pillars' | 'shensha' | 'strength' | 'patternOverview' | 'usefulGod' | 'climateDecision' | 'natalFacts'> & {
  startTimestamp: number; endTimestamp: number; timezone: number; localStart?: CivilDateTimeParts;
};

export interface BaziUnknownBundle {
  input?: { gender?: string; birthRange?: unknown; rules?: BaziRules };
  unknown: {
    input?: { timeStandard?: string };
    source?: { solarDate?: string; shichen?: unknown };
    possible?: Record<string, string[]>;
    segments: BaziUnknownSegment[];
    approximateFortune?: BaziApproxFortune;
  };
}

export { formatAge as formatApproxAgeText } from '../shared/types';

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
    ...(bundle.input ? { input: bundle.input } : {}),
    chart: {
      basis: {
        precision: forThreePillar ? 'unknown' : 'candidate',
        localDateTime: localClock,
        timeStandard: bundle.unknown.input?.timeStandard,
        timezone: seg.timezone,
        utcTimestamp: forThreePillar ? undefined : seg.startTimestamp,
        limitation: forThreePillar ? '时辰未知，暂列主段三柱。' : '所示钟表为候选时段起点。',
      },
      pillars: seg.pillars,
      shensha: seg.shensha,
      strength: seg.strength,
      patternOverview: seg.patternOverview,
      usefulGod: seg.usefulGod,
      climateDecision: seg.climateDecision,
      natalFacts: seg.natalFacts,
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

export function groupShenshaByPosition(entries: BaziShenshaEntry[] | undefined): Record<PillarKey, string[]> {
  const map: Record<PillarKey, string[]> = { year: [], month: [], day: [], hour: [] };
  if (!entries?.length) return map;
  for (const entry of entries) {
    const bucket = map[entry.position];
    if (bucket && entry.name && !bucket.includes(entry.name)) {
      bucket.push(entry.name);
    }
  }
  return map;
}

export interface BaziShellOptions {
  hideHourColumn?: boolean;
  degradedChips?: string[];
  approximateFortune?: BaziApproxFortune;
  subtitleOverride?: string;
}

