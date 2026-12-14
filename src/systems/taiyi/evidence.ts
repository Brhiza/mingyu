import tables from './data/evidence-data.json';
import { positiveOneBased } from './bureau';
import { getImprisonedRoles, buildConditionFacts, formatYinYangPair } from './condition-evidence';
export { getImprisonedRoles } from './condition-evidence';
import { renderNote } from '../school-algorithms/shared';
import type {
  TaiyiEvidenceInput, TaiyiEvidenceAnalysis, TaiyiPositionFact,
  TaiyiForceFact, TaiyiSixteenGodFact, TaiyiConditionFact,
  TaiyiCalculationStep, TaiyiCounterEvidenceFact, TaiyiCounterSummaryFact,
  TaiyiLimitationFact, TaiyiSummaryFact,
} from './evidence-types';
export type * from './evidence-types';

type FactText = { force: TaiyiForceFact; counterSummary: TaiyiCounterSummaryFact; summary: TaiyiSummaryFact };

function evidenceText<Key extends keyof FactText>(key: Key) {
  const { limitation, sources } = tables.factText[key];
  return { sources: [...sources], limitation: limitation as FactText[Key]['limitation'] };
}

const conditionSources = tables.conditionSources;
const TAIYI_COUNT_NATURES: Record<number, string> = tables.TAIYI_COUNT_NATURES;

export function getTaiyiCountNature(value: number): string | undefined {
  return TAIYI_COUNT_NATURES[value];
}

function palaceText(position: string, palace: number) {
  return `${position}（第${palace}宫）`;
}

const bureauStep = () => ['taiyi:calculation:bureau'];
const positions = tables.positions as Array<[TaiyiPositionFact['role'], 'taiyi' | 'wenChang' | 'shiJi' | 'jiShen', string]>;
const sides = tables.sides as Array<[TaiyiForceFact['side'], 'lord' | 'guest' | 'set']>;

function buildPositionFacts(data: TaiyiEvidenceInput): TaiyiPositionFact[] {
  return positions.map(([role, prefix, source]) => {
    const position = data[`${prefix}Position`];
    const palace = data[`${prefix}Palace`];
    return {
      key: `核心定位:${role}`, status: '已计算', role, position, palace,
      calculationStepKeys: bureauStep(), promptText: `${role}在${palaceText(position, palace)}`,
      sources: [source, `${data.model.name}当前第${data.bureau}局结果`],
      limitation: tables.factText.position.limitation as TaiyiPositionFact['limitation'],
    };
  });
}

function buildForceFacts(data: TaiyiEvidenceInput): TaiyiForceFact[] {
  return sides.map(([side, prefix]) => {
    const count = data[`${prefix}Count`], nature = data.countNatures?.[prefix];
    const generalPalace = data[`${prefix}General`], assistantPalace = data[`${prefix}Assistant`];
    const generalInCenter = generalPalace === 5, assistantInCenter = assistantPalace === 5;
    const natureNote = nature ? renderNote(tables.prose.countNature, { nature }) : tables.prose.noNature;
    const centerNote = generalInCenter || assistantInCenter ? tables.prose.centerNote : '';
    return {
      key: `三方算将参:${side}`, status: '已计算', side, count, nature, generalPalace, assistantPalace,
      generalInCenter, assistantInCenter, calculationStepKeys: bureauStep(),
      promptText: renderNote(tables.prose.force, { side, count, natureNote, generalPalace, assistantPalace, centerNote }),
      ...evidenceText('force'),
    };
  });
}

function buildSixteenGodFacts(data: TaiyiEvidenceInput): TaiyiSixteenGodFact[] {
  return data.sixteenGods.map(({ branch, god }, index) => ({
    key: `十六神:${index + 1}:${god}`, status: '已计算', index: index + 1, branch, god,
    calculationStepKeys: bureauStep(), promptText: `第${index + 1}位${branch}${god}`,
    sources: [tables.prose.sixteenGodSource, `${data.model.name}基础盘辅助定位`],
    limitation: tables.factText.sixteenGod.limitation as TaiyiSixteenGodFact['limitation'],
  }));
}

function buildCounterEvidenceFacts(conditionFacts: TaiyiConditionFact[]): TaiyiCounterEvidenceFact[] {
  return conditionFacts.map((condition) => ({
    key: `taiyi:counter:${condition.kind}`,
    type: condition.kind,
    status: condition.status,
    ownerConditionKey: condition.key,
    ownerFactKeys: [condition.key],
    promptText: condition.matched
      ? `${condition.kind}条件已命中：${condition.promptText}`
      : `未见${condition.kind}：${condition.promptText}`,
    sources: condition.sources,
    limitation: tables.factText.counterEvidence.limitation as TaiyiCounterEvidenceFact['limitation'],
  }));
}

function buildCounterSummaryFact(counterEvidenceFacts: TaiyiCounterEvidenceFact[]): TaiyiCounterSummaryFact {
  const unmatched = counterEvidenceFacts.filter((item) => item.status === '未命中');
  return {
    key: 'taiyi:counter-summary',
    status: unmatched.length ? '存在未命中条件' : '条件均有命中',
    factKeys: unmatched.map((item) => item.key),
    promptText: unmatched.length
      ? `未见${unmatched.map((item) => item.type).join('、')}；未命中不代表现实有利或不利，只保留条件事实`
      : '掩、囚、三门、五将、阴阳和与主客将参中宫条件均有命中记录；不得据命中数量生成综合判断',
    ...evidenceText('counterSummary'),
  };
}

type KeyedFact = { key: string };

function buildLimitationFacts(data: TaiyiEvidenceInput, steps: KeyedFact[], otherFacts: KeyedFact[]): TaiyiLimitationFact[] {
  const allFactKeys = [...steps, ...otherFacts].map(({ key }) => key);
  const timeScale = {
    type: '时间尺度边界', ownerFactKeys: steps.map(({ key }) => key),
    promptText: renderNote(tables.prose.timeScale, { scope: tables.SCOPE_LABELS[data.scope] }),
    sources: [tables.prose.timeScaleSource, data.model.precision],
  };
  return Object.entries({ 'time-scale': timeScale, ...tables.limitations }).map(([id, definition]) => ({
    key: `taiyi:limitation:${id}`, status: '适用',
    type: definition.type as TaiyiLimitationFact['type'],
    ownerFactKeys: 'ownerFactKeys' in definition ? definition.ownerFactKeys : allFactKeys,
    promptText: definition.promptText, sources: [...definition.sources],
    limitation: tables.factText.limitation.limitation as TaiyiLimitationFact['limitation'],
  }));
}

export function buildTaiyiEvidence(data: TaiyiEvidenceInput): TaiyiEvidenceAnalysis {
  const scopeLabel = tables.SCOPE_LABELS[data.scope];
  const mainGateRolesText = data.conditions.threeGates.roles
    .filter((role) => role.usedForThreeGate)
    .map((role) => `${role.role}${role.gate ?? '门位未定'}`)
    .join('、');
  const guestGate = data.conditions.threeGates.roles.find((role) => !role.usedForThreeGate)?.gate ?? '门位未定';
  const isCover = data.shiJiPosition === data.taiyiPosition;
  const imprisonedRoles = getImprisonedRoles(data);
  const isImprison = imprisonedRoles.length > 0;
  const positionFacts = buildPositionFacts(data);
  const forceFacts = buildForceFacts(data);
  const sixteenGodFacts = buildSixteenGodFacts(data);
  const conditionFacts = buildConditionFacts(data, imprisonedRoles, mainGateRolesText, guestGate);
  const { accumulatedValue, accumulatedLabel, entryYears, bureau, yuan, ji, yinYang, model } = data;
  const { threeGates, fiveGenerals, yinYangHarmony } = data.conditions;
  const calculation = tables.calculation;
  const step = (
    id: string, name: TaiyiCalculationStep['name'], input: number, operation: string, result: number | string,
    basis: string, promptText: string, sources: string[], dependency?: string,
  ): TaiyiCalculationStep => ({
    key: `taiyi:calculation:${id}`, name, input, operation, result,
    dependsOnStepKeys: dependency ? [`taiyi:calculation:${dependency}`] : [],
    basis, promptText, sources, status: '已复算',
    limitation: tables.factText.calculationStep.limitation as TaiyiCalculationStep['limitation'],
  });
  const segments = ([['yuan', 72, yuan], ['ji', 60, ji]] as const).map(([id, span, segment]) => {
    const name = `${span}数段` as const;
    return step(id, name, entryYears, `ceil(${entryYears} / ${span})`, segment, calculation[id].basis,
      `${name}：360周期余数${entryYears}落在第${segment}段`, [`太乙${span === 72 ? '七十二局' : '六十数'}循环规则`, model.name], 'entry');
  });
  const launch = fiveGenerals.launched ? '发' : '不发';
  const harmony = yinYangHarmony.matched ? '和' : '不和';
  const launchDetails = [
    `始击${fiveGenerals.shiJiNoCoverOrHit ? '无掩击' : '有掩击'}`,
    `文昌${fiveGenerals.wenChangNoImprisonOrPressure ? '无囚迫' : '有囚迫'}`,
    `主客四将${fiveGenerals.hostGuestNoSamePalaceRelation ? '无同宫关' : '有同宫关'}`,
    `中宫${fiveGenerals.noCenterBlockage ? '无杜塞' : '有将杜塞'}`,
  ].join('；');
  const calculationSteps = [
    step('entry', '360周期余数', accumulatedValue, `(${accumulatedValue} - 1) mod 360 + 1`, entryYears,
      calculation.entry.basis, `360周期余数：${accumulatedValue}按三百六十循环得${entryYears}`,
      [`${scopeLabel}${accumulatedLabel}规则`, '太乙三百六十数入纪循环规则']),
    ...segments,
    step('bureau', '局数', accumulatedValue, `(${accumulatedValue} - 1) mod 72 + 1`, bureau,
      calculation.bureau.basis, `局数：${accumulatedValue}按七十二局循环得${yinYang}第${bureau}局`,
      [`${scopeLabel}${accumulatedLabel}与阴阳遁规则`, '太乙七十二局循环规则'], 'entry'),
    step('three-gates', '三门', accumulatedValue,
      `floor((${threeGates.directGateRemainder} - 1) / 30) + 1 定位直使${threeGates.directGate}`,
      threeGates.status, threeGates.basis,
      `三门：直使${threeGates.directGate}；${threeGates.status}；主门位${mainGateRolesText}；始击（客目）另临${guestGate}`,
      [...conditionSources.三门], 'bureau'),
    step('five-generals', '五将', bureau, calculation['five-generals'].operation, launch,
      fiveGenerals.basis, `五将：${launch}；${launchDetails}`, [...conditionSources.五将], 'bureau'),
    step('yin-yang-harmony', '阴阳和', bureau, calculation['yin-yang-harmony'].operation, harmony,
      yinYangHarmony.basis, `阴阳和：${harmony}；${yinYangHarmony.pairFacts.map(formatYinYangPair).join('、')}`,
      [...calculation['yin-yang-harmony'].sources], 'bureau'),
  ];
  if (positiveOneBased(accumulatedValue, 360) !== entryYears || Math.ceil(entryYears / 72) !== yuan ||
    Math.ceil(entryYears / 60) !== ji || positiveOneBased(accumulatedValue, 72) !== bureau) {
    throw new Error('太乙积数、360周期余数、数段或局数计算链不一致。');
  }
  if (data.scope === 'year' ? !Number.isSafeInteger(data.year) || !!data.dateTime : !data.dateTime || data.year !== undefined) {
    throw new Error('太乙年计需公历年号，月、日、时计需实际起局钟表。');
  }
  const calculationChain = [
    data.scope === 'year'
      ? `${scopeLabel}以${data.year}年及本计干支${data.ganZhi}作为时间输入`
      : `${scopeLabel}以${data.dateTime}及本计干支${data.ganZhi}作为时间输入${data.termReferenceDateTime ? `，节气与年月干支参照实际占时${data.termReferenceDateTime}` : ''}`,
    `按${scopeLabel}独立规则得到${data.accumulatedLabel}${data.accumulatedValue}，折算360周期余数${data.entryYears}`,
    `360周期余数${data.entryYears}分别落在第${data.yuan}个72数段、第${data.ji}个60数段；数段不冒充已统一口径的元纪`,
    `积数按七十二局循环定位${data.yinYang}第${data.bureau}局`,
    '按对应阴阳遁七十二局立成定位太乙、文昌、始击与主客算；定算立成采用六合定目、正间逐宫取算法',
    '由主客定算余数定位主客定大将与参将，计神及十六神作为辅助定位资料',
    `按余数定位直使并将直门加临太乙，按${threeGates.gateScope}逐项复算，${threeGates.status}；始击门位单列，客方专用门具不并入本栏`,
    `按卷四三项发将条件复算五将${launch}；主客四将同宫关、客目/客将格、文昌对及二目五行关系分别记录`,
    `按太乙、两目宫辰与主客算奇偶复算阴阳${harmony}`,
  ];
  const primaryFacts = [
    `${data.yinYang}第${data.bureau}局，太乙在${palaceText(data.taiyiPosition, data.taiyiPalace)}`,
    `文昌（主目）在${palaceText(data.wenChangPosition, data.wenChangPalace)}，始击（客目）在${palaceText(data.shiJiPosition, data.shiJiPalace)}`,
    `主算${data.lordCount}、客算${data.guestCount}、定算${data.setCount}`,
    `主大将${data.lordGeneral}宫、主参将${data.lordAssistant}宫；客大将${data.guestGeneral}宫、客参将${data.guestAssistant}宫；定大将${data.setGeneral}宫、定参将${data.setAssistant}宫`,
  ];
  if (isCover) primaryFacts.push('掩成立：始击与太乙同宫');
  if (isImprison) primaryFacts.push(`囚成立：${imprisonedRoles.join('、')}与太乙同宫`);
  primaryFacts.push(
    `${threeGates.status}：直使${threeGates.directGate}；五将${launch}；阴阳${harmony}`,
  );

  const supportingFacts = [
    `计神在${palaceText(data.jiShenPosition, data.jiShenPalace)}`,
    `十六神固定定位：${data.sixteenGods.map((item) => `${item.branch}${item.god}`).join('、')}`,
    `门将条件来源与计算基础：${threeGates.basis}`,
    `五将条件来源与计算基础：${fiveGenerals.basis}`,
    `阴阳和条件来源与计算基础：${yinYangHarmony.basis}`,
  ];
  const counterEvidenceFacts = buildCounterEvidenceFacts(conditionFacts);
  const counterSummaryFact = buildCounterSummaryFact(counterEvidenceFacts);
  const counterEvidence = counterEvidenceFacts
    .filter((item) => item.status === '未命中')
    .map((item) => item.promptText);
  const limitationFacts = buildLimitationFacts(data, calculationSteps, [...positionFacts, ...forceFacts, ...sixteenGodFacts]);
  const counts = {
    positionFactCount: positionFacts.length, forceFactCount: forceFacts.length, sixteenGodFactCount: sixteenGodFacts.length,
    conditionFactCount: conditionFacts.length, counterEvidenceCount: counterEvidenceFacts.length,
    limitationFactCount: limitationFacts.length,
  };
  const expected = tables.expectedCoverage;
  const complete = calculationSteps.length === expected.steps && positionFacts.length === expected.positions &&
    forceFacts.length === expected.sides && sixteenGodFacts.length === expected.gods && conditionFacts.length === expected.conditions;
  const status = complete ? '证据链完整' : '证据链有缺口';
  const summaryFact: TaiyiSummaryFact = {
    key: 'taiyi:evidence-summary', status, ...counts,
    factKeys: [...new Set([
      ...calculationSteps, ...positionFacts, ...forceFacts, ...sixteenGodFacts,
      ...conditionFacts, ...counterEvidenceFacts, counterSummaryFact, ...limitationFacts,
    ].map(({ key }) => key))],
    promptText: renderNote(tables.prose.summary, { status, ...counts }), ...evidenceText('summary'),
  };
  const limitations = limitationFacts.map((item) => item.promptText);

  return {
    key: 'taiyi:evidence',
    status: '已计算',
    calculationChain,
    calculationSteps,
    positionFacts,
    forceFacts,
    sixteenGodFacts,
    conditionFacts,
    primaryFacts,
    supportingFacts,
    counterEvidence,
    counterEvidenceFacts,
    counterSummaryFact,
    limitations,
    limitationFacts,
    summaryFact,
    adjudication: data.adjudication,
    methodology: [...tables.methodology],
  };
}
