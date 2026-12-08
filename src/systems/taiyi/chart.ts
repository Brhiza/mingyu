import { DomainError, inputError } from '../../core/domain-error-base';
import tables from './data/chart-data.json';
import bureauTables from './data/bureau-tables.json';
import { SIXTY_CYCLE, assertSixtyCycle, getSixtyCycleIndex } from '../ganzhi-foundation';
// 太乙四计：以同一组盘面条件生成证据与提示词。
import { createUtcTimestamp, type CivilDateTimeParts } from '../shared/civil-time';
import { SolarDay } from 'tyme4ts';
import { BEIJING_TIMEZONE_HOURS, HOUR_MS, getUtcDateTimeParts } from '../shared/fixed-offset-time';
import { EARTHLY_BRANCHES, getSplitSolarPillars, getSolarTermBoundaries, historicalBeijingLabelToUtcTimestamp } from '../calendar';
import type { TaiyiModelInfo, TaiyiResult, TaiyiScope } from './types';
import { evaluateTaiyiConditions, type TaiyiRuleConditions } from './conditions';
import { buildTaiyiEvidence, getTaiyiCountNature, getImprisonedRoles } from './evidence';
import { evaluateTaiyiAdjudication } from './adjudication';
import { calculateTaiyiBureau, positiveOneBased, type TaiyiDun } from './bureau';
import { getTaiyiPalaces, getTaiyiSixteenGods, type TaiyiPalaceProfile } from './fixed-data';

export const TAIYI_BASE_YEARS = 10153917;
const TAIYI_MONTH_BRANCHES = '寅卯辰巳午未申酉戌亥子丑';

/** 太乙八宫编号不是洛书九宫编号：1乾、2午、3艮、4卯、6酉、7坤、8子、9巽。 */
const CANONICAL_TAIYI_PALACES: Readonly<Record<number, Readonly<TaiyiPalaceProfile>>> =
  getTaiyiPalaces();

const POINT_TO_PALACE: Record<string, number> = bureauTables.POINT_TO_PALACE;

/** 七十二局太乙、文昌、始击位置，按第 1 局至第 72 局顺序。 */
const TAIYI_POINTS = Array.from(
  '乾乾乾午午午艮艮艮卯卯卯酉酉酉坤坤坤子子子巽巽巽乾乾乾午午午艮艮艮卯卯卯酉酉酉坤坤坤子子子巽巽巽乾乾乾午午午艮艮艮卯卯卯酉酉酉坤坤坤子子子巽巽巽',
);
const YIN_TAIYI_POINTS = [...TAIYI_POINTS].reverse();
const WENCHANG_POINTS = Array.from(
  '申酉戌乾乾亥子丑艮寅卯辰巽巳午未坤坤申酉戌乾乾亥子丑艮寅卯辰巽巳午未坤坤申酉戌乾乾亥子丑艮寅卯辰巽巳午未坤坤申酉戌乾乾亥子丑艮寅卯辰巽巳午未坤坤',
);
const YIN_WENCHANG_POINTS = Array.from(
  '寅卯辰巽巽巳午未坤申酉戌乾亥子丑艮艮寅卯辰巽巽巳午未坤申酉戌乾亥子丑艮艮寅卯辰巽巽巳午未坤申酉戌乾亥子丑艮艮寅卯辰巽巽巳午未坤申酉戌乾亥子丑艮艮',
);
const SHIJI_POINTS = Array.from(
  '坤戌亥丑寅辰巳坤酉乾丑寅辰午坤酉亥子艮辰巳未申戌亥艮卯巽未申戌子艮卯巳午坤戌亥丑寅辰巳坤酉乾丑寅辰午坤酉亥子艮辰巳未申戌亥艮卯巽未申戌子艮卯巳午',
);
/** 七十二局主客算及按《武备志》六合定目、正间逐宫法校正的定算。 */
const YEAR_CALCULATIONS: readonly (readonly number[])[] = bureauTables.YEAR_CALCULATIONS;

const YIN_CALCULATIONS: readonly (readonly number[])[] = bureauTables.YIN_CALCULATIONS;

const YANG_JISHEN_BY_YEAR_BRANCH: Record<string, string> = bureauTables.YANG_JISHEN_BY_YEAR_BRANCH;

const YIN_JISHEN_BY_BRANCH: Record<string, string> = bureauTables.YIN_JISHEN_BY_BRANCH;

/** 十六神固定宫位。 */
const CANONICAL_TAIYI_16_GODS = getTaiyiSixteenGods();

/** 保留立成表供公式全量校勘；表的计支随局数自子顺排。 */
export function readTaiyiBureauTable(bureau: number, dun: TaiyiDun) {
  const index = bureau - 1;
  const yin = dun === '阴遁';
  const taiyiPosition = (yin ? YIN_TAIYI_POINTS : TAIYI_POINTS)[index];
  const [lordCount, guestCount, setCount] = (yin ? YIN_CALCULATIONS : YEAR_CALCULATIONS)[index];
  return {
    taiyiPosition,
    taiyiPalace: pointToPalace(taiyiPosition),
    wenChangPosition: (yin ? YIN_WENCHANG_POINTS : WENCHANG_POINTS)[index],
    shiJiPosition: SHIJI_POINTS[index],
    jiShenPosition: (yin ? YIN_JISHEN_BY_BRANCH : YANG_JISHEN_BY_YEAR_BRANCH)[EARTHLY_BRANCHES[index % 12]],
    lordCount,
    guestCount,
    setCount,
    sixteenGods: CANONICAL_TAIYI_16_GODS.map(({ name, branch }) => ({ name, branch, palace: pointToPalace(branch) })),
  };
}

export interface TaiyiInput {
  date?: Date;
  /** 真太阳时起局时的实际占时；节气与年月干支按此瞬时确定。 */
  termReferenceDate?: Date;
  ganZhi?: string;
  scope?: TaiyiScope;
  year?: number;
}

export const TAIYI_MODEL_INFO: TaiyiModelInfo = tables.TAIYI_MODEL_INFO as TaiyiModelInfo;

function pointToPalace(point: string): number {
  const palace = POINT_TO_PALACE[point];
  if (!palace) throw new Error(`太乙宫位数据缺失：${point}`);
  return palace;
}

/** 《太乙统宗宝鉴》卷五的长短缓急与主客比较依据。 */
export function formatTaiyiTacticBasis(params: {
  lordCount: number;
  guestCount: number;
  lordNature?: string;
  guestNature?: string;
}): string {
  const { lordCount, guestCount, lordNature, guestNature } = params;
  const describe = (side: string, count: number, nature?: string) =>
    `${side}算${count}${nature ? `（${nature}）` : ''}，${count >= 11 ? '为长算，传统取缓而深入' : '为短算，传统取急而浅为'}`;
  return [
    describe('主', lordCount, lordNature),
    describe('客', guestCount, guestNature),
    '主客胜负须合看三门具否、五将发否、阴阳和否；主客吉凶条件相等时，再以算之长短比较',
  ].join('；');
}

export function formatTaiyiConditionSummary(conditions: TaiyiRuleConditions): string {
  return `${conditions.threeGates.status}（直使${conditions.threeGates.directGate}）；五将${conditions.fiveGenerals.launched ? '发' : '不发'}；阴阳${conditions.yinYangHarmony.matched ? '和' : '不和'}。`;
}

/** 按长短缓急法描述主客算，并结合门将条件审其胜负。 */
export function evaluateTaiyiTacticGuidance(params: {
  lordCount: number;
  guestCount: number;
  lordNature?: string;
  guestNature?: string;
  conditions?: TaiyiRuleConditions;
}): string {
  const { conditions } = params;
  const conditionText = conditions
    ? `盘面条件：${conditions.threeGates.status}（直使${conditions.threeGates.directGate}，${conditions.threeGates.blockedRoles.length ? `涉及${conditions.threeGates.blockedRoles.join('、')}` : '太乙与文昌主目均未落三吉门，始击门位单列'}）；五将${conditions.fiveGenerals.launched ? '发' : '不发'}；阴阳${conditions.yinYangHarmony.matched ? '和' : '不和'}`
    : '当前未传入三门、五将、阴阳和盘面事实，不能据长短单独断胜负';
  return `${formatTaiyiTacticBasis(params)}；${conditionText}`;
}

function generalPalaceFromCount(value: number): number {
  const remainder = value % 10;
  // 主、客、定算逢整十以九去之：十、二十、三十、四十分别入一至四宫。
  return remainder === 0 ? value % 9 : remainder;
}

function assistantPalaceFromGeneral(general: number): number {
  const remainder = (general * 3) % 10;
  return remainder === 0 ? 5 : remainder;
}

function formatGeneralPalace(value: number): string {
  if (value === 5) return '5中宫';
  const profile = CANONICAL_TAIYI_PALACES[value];
  return profile ? `${value}宫（${profile.gua}卦、${profile.dir}）` : `${value}宫`;
}

function createYearProbeDate(year: number): Date {
  // 东八区 7 月 1 日正午，与下游 readCivilParts 的日期口径一致。
  return new Date(createUtcTimestamp(year, 6, 1, 4));
}

// 民用字段固定按东八区读取，以保持各运行环境的积日与积时一致。
function readCivilParts(date: Date) {
  return getUtcDateTimeParts(new Date(date.getTime() + BEIJING_TIMEZONE_HOURS * HOUR_MS));
}

function formatTaiyiDateTime({ year, month, day, hour, minute, second }: CivilDateTimeParts) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)} ${pad(hour)}:${pad(minute)}:${pad(second)}`;
}

function withTaiyiCalendarSupport<T>(operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.startsWith('illegal solar year:') ||
        error.message.startsWith('illegal solar day:'))
    ) {
      throw new DomainError('INPUT_VALIDATION_ERROR', '太乙日期无法在当前历法库支持的范围内换算为干支或节气。', {
        path: 'taiyi.date',
        cause: error,
      });
    }
    throw error;
  }
}

/** 按东八区民用字段推四柱，并以指定瞬时核对节气年、月。 */
export function getTaiyiGanZhiFromDate(date: Date, termReferenceDate = date) {
  const parts = readCivilParts(date);
  const termParts = termReferenceDate.getTime() === date.getTime() ? parts : readCivilParts(termReferenceDate);
  return withTaiyiCalendarSupport(() => getSplitSolarPillars(termParts, parts));
}

function daysSince(date: Date, year: number, month: number, day: number): number {
  const parts = readCivilParts(date);
  // 与推干支所用历法一致：1582-10-04 后的下一日是 1582-10-15。
  return SolarDay.fromYmd(parts.year, parts.month, parts.day).subtract(
    SolarDay.fromYmd(year, month, day),
  );
}

export function getTaiyiSolsticeBoundaries(referenceDate: Date) {
  // 太乙民用日期沿用历表的历史日期标签。二至比较在连续 UTC 上进行。
  return getSolarTermBoundaries(historicalBeijingLabelToUtcTimestamp(referenceDate.getTime()), 'solstice');
}

const SCOPE_LABELS = tables.SCOPE_LABELS as Record<TaiyiScope, {
  title: string; accumulated: TaiyiResult['accumulatedLabel'];
}>;

function validateInput(input: TaiyiInput) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw inputError('太乙参数必须是对象。', 'taiyi');
  const scope = input.scope ?? 'year';
  if (!Object.hasOwn(SCOPE_LABELS, scope)) throw inputError(`太乙计式无效：${String(scope)}`, 'taiyi.scope');
  for (const [value, label] of [[input.date, '日期'], [input.termReferenceDate, '实际占时']] as const) {
    if (value !== undefined && (!(value instanceof Date) || Number.isNaN(value.getTime()))) {
      throw inputError(`太乙${label}无效。`, 'taiyi.date');
    }
  }
  if (input.termReferenceDate !== undefined && input.date === undefined) throw inputError('太乙实际占时必须与起局日期同时提供。', 'taiyi.date');
  if (scope === 'year' && input.year === undefined) throw inputError('太乙年计必须提供公历年份。', 'taiyi.year');
  if (scope === 'year' && input.date !== undefined) throw inputError('太乙年计只接受 year；月计、日计和时计使用 date。', 'taiyi.date');
  if (scope !== 'year' && input.date === undefined) throw inputError(`太乙${SCOPE_LABELS[scope].title}需要提供有效日期和时间。`, 'taiyi.date');
  const dateYear = input.date ? readCivilParts(input.date).year : undefined;
  if (input.year !== undefined && dateYear !== undefined && input.year !== dateYear) {
    throw inputError('太乙 year 与 date 的公历年份不一致。', 'taiyi.year');
  }
  const year = input.year ?? dateYear;
  if (typeof year !== 'number' || !Number.isSafeInteger(year) || year < 1 || year > 9999) {
    throw inputError('太乙年份必须是 1-9999 之间的整数。', 'taiyi.year');
  }
  const date = input.date ?? createYearProbeDate(year);
  const termReferenceDate = input.termReferenceDate ?? date;
  const pillars = getTaiyiGanZhiFromDate(date, termReferenceDate);
  const calculatedGanZhi = pillars[scope];
  if (input.ganZhi !== undefined) {
    assertSixtyCycle(input.ganZhi, '太乙干支');
    if (input.ganZhi !== calculatedGanZhi) {
      throw inputError(`太乙${SCOPE_LABELS[scope].title}干支与日期不一致：应为 ${calculatedGanZhi}。`, 'taiyi.ganZhi');
    }
  }
  return { scope, year, date, termReferenceDate, ganZhi: input.ganZhi ?? calculatedGanZhi, yearGanZhi: pillars.year };
}

function alignToGanZhi(value: number, ganZhi: string): number {
  const ganZhiIndex = getSixtyCycleIndex(ganZhi);
  const expectedRemainder = ganZhiIndex + 1;
  const currentRemainder = positiveOneBased(value, 60);
  return value + ((expectedRemainder - currentRemainder + 60) % 60);
}

function calculateAccumulatedValue(
  scope: TaiyiScope,
  date: Date,
  year: number,
  ganZhi: string,
  yearGanZhi: string,
): number {
  if (scope === 'year') return TAIYI_BASE_YEARS + year;
  if (scope === 'month') {
    const monthOrder = TAIYI_MONTH_BRANCHES.indexOf(ganZhi[1]) + 1;
    if (monthOrder === 0) throw new Error(`太乙月建地支无效：${ganZhi}`);
    const solarYear =
      yearGanZhi ===
      getTaiyiGanZhiFromDate(createYearProbeDate(year)).year
        ? year
        : year - 1;
    return (TAIYI_BASE_YEARS + solarYear - 1) * 12 + 2 + monthOrder;
  }

  if (scope === 'day') {
    // 本计日干支在子初 23 时换日，积日也须在同一时刻进一日。
    const dayOffset = readCivilParts(date).hour === 23 ? 1 : 0;
    const rawValue = 708011105 - 185 + daysSince(date, 1900, 6, 19) + dayOffset;
    return alignToGanZhi(rawValue, ganZhi);
  }

  const accumulatedDays = 708011105 + daysSince(date, 1900, 12, 21);
  const timeIndex = Math.floor((readCivilParts(date).hour + 1) / 2);
  return (accumulatedDays - 1) * 12 + timeIndex + 1;
}

/** 生成太乙年、月、日、时四计七十二局基础盘。 */
export function buildTaiyiChart(input: TaiyiInput) {
  const { scope, year, date, termReferenceDate, ganZhi, yearGanZhi } = validateInput(input);
  const accumulatedValue = calculateAccumulatedValue(scope, date, year, ganZhi, yearGanZhi);
  const entryYears = positiveOneBased(accumulatedValue, 360);
  const bureau = positiveOneBased(accumulatedValue, 72);
  const solstice = scope === 'hour' ? getTaiyiSolsticeBoundaries(termReferenceDate).active : undefined;
  if (scope === 'hour' && !solstice) throw new Error('无法定位太乙时计起积的二至。');
  const yinYang: TaiyiDun = solstice?.term.getIndex() === 12 ? '阴遁' : '阳遁';
  const { taiyiPosition, taiyiPalace, wenChangPosition, shiJiPosition, jiShenPosition, setEyePosition,
    lordCount, guestCount, setCount } = calculateTaiyiBureau(bureau, yinYang, ganZhi[1]);
  const wenChangPalace = pointToPalace(wenChangPosition);
  const shiJiPalace = pointToPalace(shiJiPosition);
  const jiShenPalace = pointToPalace(jiShenPosition);
  const lordGeneral = generalPalaceFromCount(lordCount);
  const lordAssistant = assistantPalaceFromGeneral(lordGeneral);
  const guestGeneral = generalPalaceFromCount(guestCount);
  const guestAssistant = assistantPalaceFromGeneral(guestGeneral);
  const setGeneral = generalPalaceFromCount(setCount);
  const setAssistant = assistantPalaceFromGeneral(setGeneral);
  const yuan = Math.ceil(entryYears / 72);
  const ji = Math.ceil(entryYears / 60);
  const conditionInput = {
    scope, ganZhi, accumulatedValue, taiyiPosition, taiyiPalace, wenChangPosition, wenChangPalace,
    shiJiPosition, shiJiPalace, lordCount, guestCount, lordGeneral, lordAssistant, guestGeneral, guestAssistant,
  };
  const conditions = evaluateTaiyiConditions(conditionInput);
  const adjudication = evaluateTaiyiAdjudication({ conditions, taiyiPosition, wenChangPosition, shiJiPosition, lordCount, guestCount, setCount });
  const judgments: string[] = [];
  if (shiJiPosition === taiyiPosition) judgments.push('掩：始击与太乙同宫，传统称客目掩太乙。');
  const imprisonedRoles = getImprisonedRoles(conditionInput);
  if (imprisonedRoles.length > 0) judgments.push(`囚：${imprisonedRoles.join('、')}与太乙同宫。`);
  for (const formation of adjudication.formations) {
    const leftPos = formation.eyePosition ? `${formation.eyePosition}位/第${formation.leftPalace}宫` : `第${formation.leftPalace}宫`;
    const rightPos = formation.targetPosition ? `${formation.targetPosition}位/第${formation.rightPalace}宫` : `第${formation.rightPalace}宫`;
    if (formation.relation === '击' || formation.relation === '迫' || formation.relation === '格') {
      judgments.push(`${formation.relation}：${formation.left}（${leftPos}）与${formation.right}（${rightPos}）成${formation.classification}。`);
    } else if (formation.kind === '关') {
      judgments.push(`关：${formation.left}与${formation.right}同落第${formation.leftPalace}宫成关。`);
    } else if (formation.relation === '对') {
      judgments.push(`对：${formation.left}（第${formation.leftPalace}宫）与${formation.right}（第${formation.rightPalace}宫）对冲成对。`);
    }
  }
  const specialJudgments = [...judgments];
  const lordNature = getTaiyiCountNature(lordCount);
  const guestNature = getTaiyiCountNature(guestCount);
  const setNature = getTaiyiCountNature(setCount);
  const sides = [
    ['主', lordCount, lordNature, lordGeneral, lordAssistant],
    ['客', guestCount, guestNature, guestGeneral, guestAssistant],
    ['定', setCount, setNature, setGeneral, setAssistant],
  ] as const;
  for (const [side, count, nature] of sides) {
    if (nature) judgments.push(`${side}算 ${count} 为${nature}。`);
  }
  for (const [side, , , general, assistant] of sides.slice(0, 2)) {
    if (general === 5 || assistant === 5) judgments.push(`${side}大将或${side}参将居中宫。`);
  }
  const conditionSummary = formatTaiyiConditionSummary(conditions);
  judgments.push(conditionSummary);

  const sixteenGods = CANONICAL_TAIYI_16_GODS.map(({ branch, name }) => ({ branch, god: name }));
  const taiyiProfile = CANONICAL_TAIYI_PALACES[taiyiPalace];
  const scopeInfo = SCOPE_LABELS[scope];
  const dateTime = formatTaiyiDateTime(readCivilParts(date));
  const termReferenceDateTime = input.termReferenceDate
    ? formatTaiyiDateTime(readCivilParts(termReferenceDate)) : undefined;
  const fields = {
    scope, ganZhi, dateTime, ...(termReferenceDateTime ? { termReferenceDateTime } : {}),
    accumulatedValue, accumulatedLabel: scopeInfo.accumulated, entryYears, yinYang, bureau,
    taiyiPosition, taiyiPalace, taiyiGua: taiyiProfile.gua, taiyiDir: taiyiProfile.dir,
    wenChangPosition, wenChangPalace, shiJiPosition, shiJiPalace, jiShenPosition, jiShenPalace,
    setEyePosition, lordCount, guestCount, setCount,
    countNatures: { lord: lordNature, guest: guestNature, set: setNature },
    lordGeneral, lordAssistant, guestGeneral, guestAssistant, setGeneral, setAssistant,
    sixteenGods, conditions, adjudication,
  };
  const evidenceAnalysis = buildTaiyiEvidence({ ...fields, yuan, ji, model: TAIYI_MODEL_INFO });
  const tacticGuidance = evaluateTaiyiTacticGuidance({
    lordCount,
    guestCount,
    lordNature,
    guestNature,
    conditions,
  });
  const mainGateRoles = conditions.threeGates.roles
    .filter((role) => role.usedForThreeGate)
    .map((role) => `${role.role}${role.gate ?? '门位未定'}`)
    .join('、');
  const guestGateRole =
    conditions.threeGates.roles[2]?.gate ?? '门位未定';
  const threeGateNote = conditions.threeGates.complete
    ? '主门具（太乙、文昌主目均未临开、休、生三吉门，门路无阻）'
    : `${conditions.threeGates.status}（${conditions.threeGates.blockedRoles.join('、') || '主目'}临开/休/生吉门，门路受阻）`;
  const conditionHeadline = scope === 'hour'
    ? `门将阴阳和（240周积数对照，主客宫位与三门判据依此口径）：${conditionSummary.replace(/直使/u, '240周对照直使').replace(/。$/u, '')}`
    : `门将阴阳和：${conditionSummary.replace(/。$/u, '')}`;
  const gateSummary = [
    conditionHeadline,
    threeGateNote,
    `主门位：${mainGateRoles}`,
    `始击（客目）门位单列：${guestGateRole}。`,
  ].join('；');
  const prompt = [
    `【太乙神数 · ${scopeInfo.title}】`,
    scope === 'year'
      ? `分析目标：${year}年年计。`
      : `分析目标：${dateTime}（东八区）起局的${scopeInfo.title}盘。`,
    ...(termReferenceDateTime
      ? [`节气与年月干支参照实际占时：${termReferenceDateTime}（东八区）。`]
      : []),
    `本计干支：${ganZhi}。`,
    `${yinYang}第 ${bureau} 局。`,
    `核心宫位：太乙在${taiyiPosition}（第${taiyiPalace}宫，${taiyiProfile.gua}卦，${taiyiProfile.dir}，五行${taiyiProfile.wu}）；文昌（主目）在${wenChangPosition}（第${wenChangPalace}宫）；始击（客目）在${shiJiPosition}（第${shiJiPalace}宫）；计神在${jiShenPosition}（第${jiShenPalace}宫）。`,
    `主客定算：${sides.map(([side, count, nature]) => `${side}算 ${count}${nature ? `（${nature}）` : ''}`).join('；')}。`,
    `大局攻守：${formatTaiyiTacticBasis({ lordCount, guestCount, lordNature, guestNature })}。`,
    gateSummary,
    `将参：${sides.map(([side, , , general, assistant]) =>
      `${side}大将${formatGeneralPalace(general)}、${side}参将${formatGeneralPalace(assistant)}`).join('；')}。`,
    ...(specialJudgments.length ? [`判断：${specialJudgments.map((s) => s.replace(/[。！!]+$/u, '')).join('；')}`] : []),
  ].join('\n');

  const chart: TaiyiResult = {
    ...fields,
    tacticGuidance,
    judgments,
    model: structuredClone(TAIYI_MODEL_INFO),
    evidenceAnalysis,
    prompt,
  };
  return {
    chart,
    hourSolstice: solstice ? { name: yinYang === '阴遁' ? '夏至' as const : '冬至' as const, utcTimestamp: solstice.utcTimestamp } : undefined,
  };
}

export function generateTaiyi(input: TaiyiInput): TaiyiResult {
  return buildTaiyiChart(input).chart;
}
