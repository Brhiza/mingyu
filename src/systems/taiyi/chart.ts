import tables from './data/chart-data.json';
import bureauTables from './data/bureau-tables.json';
// 太乙四计：以同一组盘面条件生成证据与提示词。
import { type CivilDateTimeParts } from '../shared/civil-time';
import { EARTHLY_BRANCHES } from '../calendar';
import type { TaiyiModelInfo, TaiyiResult } from './types';
import { evaluateTaiyiConditions, type TaiyiRuleConditions } from './conditions';
import { buildTaiyiEvidence, getTaiyiCountNature, getImprisonedRoles } from './evidence';
import { evaluateTaiyiAdjudication } from './adjudication';
import { calculateTaiyiBureau, positiveOneBased, type TaiyiDun } from './bureau';
import { getTaiyiPalaces, getTaiyiSixteenGods, type TaiyiPalaceProfile } from './fixed-data';
import { calculateAccumulatedValue, formatTaiyiDateTime, getTaiyiSolsticeBoundaries, readCivilParts, SCOPE_LABELS, validateInput, type TaiyiInput } from './chart-clock';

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

export { getTaiyiGanZhiFromDate, getTaiyiSolsticeBoundaries, TAIYI_BASE_YEARS, type TaiyiInput } from './chart-clock';

/** 生成太乙年、月、日、时四计七十二局基础盘。 */
export function buildTaiyiChart(input: TaiyiInput & { civilParts?: CivilDateTimeParts; termReferenceParts?: CivilDateTimeParts }) {
  const { scope, year, date, civilParts, termReferenceDate, ganZhi, yearGanZhi } = validateInput(input);
  const accumulatedValue = calculateAccumulatedValue(scope, date, year, ganZhi, yearGanZhi, civilParts);
  const entryYears = positiveOneBased(accumulatedValue, 360);
  const bureau = positiveOneBased(accumulatedValue, 72);
  const solstice = scope === 'hour' && termReferenceDate ? getTaiyiSolsticeBoundaries(termReferenceDate).active : undefined;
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
  const dateTime = date ? formatTaiyiDateTime(readCivilParts(date, civilParts)) : undefined;
  const termReferenceDateTime = input.termReferenceDate
    ? formatTaiyiDateTime(readCivilParts(input.termReferenceDate, input.termReferenceParts)) : undefined;
  const fields = {
    scope, ganZhi, ...(dateTime ? { dateTime } : { year }), ...(termReferenceDateTime ? { termReferenceDateTime } : {}),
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
  const blockedRoleItems = conditions.threeGates.roles
    .filter((role) => role.usedForThreeGate && role.gate && ['开门', '休门', '生门'].includes(role.gate))
    .map((role) => `${role.role}临${role.gate}`);
  const threeGateNote = conditions.threeGates.complete
    ? '主门具（太乙法以神目不临开、休、生三吉门方为无阻；本局太乙、文昌主目均未临三吉门，门路无阻）'
    : `神目塞门：${blockedRoleItems.join('、') || '主目'}（太乙法以神目加临开、休、生三吉门反为塞吉门，主门路受阻）`;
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
      : `分析目标：${dateTime}（${termReferenceDateTime ? '真太阳钟表' : '东八区'}）起局的${scopeInfo.title}盘。`,
    ...(termReferenceDateTime
      ? [`节气与年月干支参照实际占时：${termReferenceDateTime}（东八区）。`]
      : []),
    `本计干支：${ganZhi}；${yinYang}第 ${bureau} 局。`,
    `核心宫位：太乙在${taiyiPosition}（第${taiyiPalace}宫，${taiyiProfile.gua}卦，${taiyiProfile.dir}，五行${taiyiProfile.wu}）；文昌（主目）在${wenChangPosition}（第${wenChangPalace}宫）；始击（客目）在${shiJiPosition}（第${shiJiPalace}宫）；计神在${jiShenPosition}（第${jiShenPalace}宫）。`,
    gateSummary,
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
