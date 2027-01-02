import solarTermEvidenceData from './solar-term-evidence-tables.json';
import { DAY_MS, timestampToJulianDay } from './ephemeris';
import { inputError } from '../../core/domain-error-base';
/**
 * @file 二十四节气交接时刻证据
 * @description 以 tyme4ts 节气表提供初值，再按太阳回归黄经每 15° 的定义用 Astronomy Engine 太阳视黄经独立求根核验。
 */
import { getSolarTermBoundary } from '../calendar';
import { Astronomy } from './engine';
import { signedDegreesDifference } from './ephemeris';

const J2000_UTC_MS = Date.UTC(2000, 0, 1, 12);
const apparentSunLongitudeAt = (utcTimestamp: number): number =>
  Astronomy.SunPosition(Astronomy.MakeTime((utcTimestamp - J2000_UTC_MS) / DAY_MS)).elon;

const TERM_NAMES = solarTermEvidenceData.TERM_NAMES as readonly SolarTermName[];

export type SolarTermName = '冬至' | '小寒' | '大寒' | '立春' | '雨水' | '惊蛰'
  | '春分' | '清明' | '谷雨' | '立夏' | '小满' | '芒种' | '夏至' | '小暑' | '大暑'
  | '立秋' | '处暑' | '白露' | '秋分' | '寒露' | '霜降' | '立冬' | '小雪' | '大雪';

export interface SolarTermCalculationStep {
  key: string;
  stage: '目标黄经' | '历表时刻' | '独立求根' | '差值核验';
  status: '已计算' | '已采用';
  dependsOnStepKeys: string[];
  inputs: Record<string, string | number>;
  result: Record<string, string | number | boolean>;
  promptText: string;
  sources: string[];
  limitation: typeof CALCULATION_STEP_LIMITATION;
}

export interface SolarTermVerificationFact {
  key: string;
  status: '已记录差值';
  adoptedStepKey: string;
  modelStepKey: string;
  seedDifferenceSeconds: number;
  promptText: string;
  sources: string[];
  limitation: typeof VERIFICATION_FACT_LIMITATION;
}

export interface SolarTermLimitationFact {
  key: string;
  type: '数值求根精度' | '星历模型边界';
  status: '适用';
  ownerFactKeys: string[];
  ownerStepKeys: string[];
  promptText: string;
  sources: string[];
  limitation: typeof LIMITATION_FACT_LIMITATION;
}

export interface SolarTermSummaryFact {
  key: string;
  status: '历表已采用并完成独立核验';
  factKeys: string[];
  calculationStepCount: number;
  verificationFactCount: 1;
  limitationFactCount: number;
  promptText: string;
  sources: string[];
  limitation: typeof SUMMARY_FACT_LIMITATION;
}

export interface SolarTermEvidence {
  key: string;
  status: '历表已采用并独立核验';
  name: SolarTermName;
  index: number;
  isJie: boolean;
  targetLongitudeDegrees: number;
  utcTimestamp: number;
  utcDateTime: string;
  julianDayUtc: number;
  modelRootUtcTimestamp: number;
  modelRootUtcDateTime: string;
  solarLongitudeDegrees: number;
  residualDegrees: number;
  seedUtcDateTime: string;
  seedDifferenceSeconds: number;
  searchWindowHours: number;
  refinementToleranceSeconds: number;
  refinementIterations: number;
  method: string;
  source: string;
  calculationSteps: SolarTermCalculationStep[];
  calculationChain: string[];
  verificationFact: SolarTermVerificationFact;
  summaryFact: SolarTermSummaryFact;
  limitations: string[];
  limitationFacts: SolarTermLimitationFact[];
  promptText: string;
}

const CALCULATION_STEP_LIMITATION =
  '节气计算步骤只证明目标黄经、采用历表、独立星历求根和两者差值如何形成；不得把二分区间或输出小数位解释为观测级精度' as const;
const VERIFICATION_FACT_LIMITATION =
  '独立模型差值只用于核验采用历表没有明显偏离节气定义；不得用独立求根覆盖采用历表，也不得据差值生成可信度百分比' as const;
const LIMITATION_FACT_LIMITATION =
  '限制事实用于约束节气历表与独立太阳黄经核验可以支持的精度声明，不得被反向当作现实事件、吉凶或应期证据' as const;
const SUMMARY_FACT_LIMITATION =
  '节气证据汇总只统计目标黄经、采用历表、独立星历求根、差值核验与限制覆盖；不得按差值大小或数值位数生成可信度百分比、观测精度声明、现实吉凶或固定应期' as const;

export function calculateSolarTermEvidence(year: number, index: number): SolarTermEvidence {
  if (!Number.isInteger(year) || year < 1900 || year > 2200) {
    throw inputError('节气证据年份需在 1900-2200 之间。', 'year');
  }
  if (!Number.isInteger(index) || index < 0 || index > 23) {
    throw inputError('节气索引需为 0-23 的整数。', 'index');
  }
  return buildSolarTermEvidence(year, index);
}

function buildSolarTermEvidence(year: number, index: number): SolarTermEvidence {
  const name = TERM_NAMES[index];
  const targetLongitudeDegrees = (270 + index * 15) % 360;
  const { utcTimestamp: seedTimestamp } = getSolarTermBoundary(year, index);
  const searchWindowHours = 18;
  let left = seedTimestamp - searchWindowHours * 3600000;
  let right = seedTimestamp + searchWindowHours * 3600000;
  let leftDifference = signedDegreesDifference(apparentSunLongitudeAt(left), targetLongitudeDegrees);
  const rightDifference = signedDegreesDifference(apparentSunLongitudeAt(right), targetLongitudeDegrees);
  if (leftDifference === 0) right = left;
  else if (rightDifference !== 0 && leftDifference * rightDifference > 0) {
    throw new Error(`${year}年${name}初值附近未找到太阳黄经过零区间。`);
  }

  const refinementToleranceSeconds = 1;
  let refinementIterations = 0;
  while (right - left > refinementToleranceSeconds * 1000 && refinementIterations < 64) {
    const middle = Math.round((left + right) / 2);
    const middleDifference = signedDegreesDifference(
      apparentSunLongitudeAt(middle),
      targetLongitudeDegrees,
    );
    if (leftDifference * middleDifference <= 0) {
      right = middle;
    } else {
      left = middle;
      leftDifference = middleDifference;
    }
    refinementIterations += 1;
  }

  const modelRootUtcTimestamp = Math.round((left + right) / 2 / 1000) * 1000;
  const modelRootUtcDateTime = new Date(modelRootUtcTimestamp).toISOString();
  const modelRootResidualDegrees = Math.abs(
    signedDegreesDifference(apparentSunLongitudeAt(modelRootUtcTimestamp), targetLongitudeDegrees),
  );
  // 排盘边界继续采用 tyme4ts 历表；Astronomy Engine 视黄经求根只作为独立核验，不覆盖历表结果。
  const utcTimestamp = seedTimestamp;
  const solarLongitudeDegrees = apparentSunLongitudeAt(utcTimestamp);
  const residualDegrees = Math.abs(signedDegreesDifference(solarLongitudeDegrees, targetLongitudeDegrees));
  const utcDateTime = new Date(utcTimestamp).toISOString();
  const seedUtcDateTime = new Date(seedTimestamp).toISOString();
  const seedDifferenceSeconds = Number(((modelRootUtcTimestamp - seedTimestamp) / 1000).toFixed(3));
  const method = solarTermEvidenceData.method;
  const source = solarTermEvidenceData.source;
  const limitations = [...solarTermEvidenceData.limitations];
  const prefix = `solar-term:${year}:${index}`;
  const stepKey = (id: string) => `${prefix}:calculation:${id}`;
  const isJie = index % 2 === 1;
  const signedDifference = `${seedDifferenceSeconds >= 0 ? '+' : ''}${seedDifferenceSeconds.toFixed(1)}`;
  const roundedLongitude = Number(solarLongitudeDegrees.toFixed(8));
  const roundedResidual = Number(residualDegrees.toFixed(8));
  const stepEvidence: Pick<SolarTermCalculationStep, 'inputs' | 'result' | 'promptText'>[] = [
    { inputs: { year, index, name }, result: { targetLongitudeDegrees, isJie },
      promptText: `${name}按二十四节气序列定位目标回归黄经${targetLongitudeDegrees}°` },
    { inputs: { year, index }, result: { utcDateTime, utcTimestamp, solarLongitudeDegrees: roundedLongitude, residualDegrees: roundedResidual },
      promptText: `排盘边界采用 tyme4ts 历表 UTC ${utcDateTime}` },
    { inputs: { searchWindowHours, refinementToleranceSeconds, targetLongitudeDegrees },
      result: { modelRootUtcDateTime, refinementIterations, residualDegrees: Number(modelRootResidualDegrees.toFixed(8)) },
      promptText: `Astronomy Engine 太阳视黄经在前后${searchWindowHours}小时窗口二分至${refinementToleranceSeconds}秒区间，独立求根为${modelRootUtcDateTime}` },
    { inputs: { adoptedUtcDateTime: utcDateTime, modelRootUtcDateTime }, result: { seedDifferenceSeconds },
      promptText: `独立模型与采用历表相差${signedDifference}秒` },
  ];
  const calculationSteps: SolarTermCalculationStep[] = solarTermEvidenceData.steps.map((step, i) => ({
    key: stepKey(step.id), stage: step.stage as SolarTermCalculationStep['stage'], status: step.status as SolarTermCalculationStep['status'],
    dependsOnStepKeys: step.dependencies.map(stepKey), ...stepEvidence[i],
    sources: [...step.sources], limitation: CALCULATION_STEP_LIMITATION,
  }));
  const verificationFact: SolarTermVerificationFact = {
    key: `${prefix}:verification`, status: '已记录差值',
    adoptedStepKey: stepKey('adopted-table'), modelStepKey: stepKey('model-root'), seedDifferenceSeconds,
    promptText: `采用历表与独立星历模型差值为${signedDifference}秒；排盘仍采用历表`,
    sources: ['tyme4ts 节气历表', 'Astronomy Engine 太阳视黄经独立求根'], limitation: VERIFICATION_FACT_LIMITATION,
  };
  const limitationFacts: SolarTermLimitationFact[] = solarTermEvidenceData.limitationFacts.map((fact, i) => ({
    key: `${prefix}:limitation:${fact.id}`, type: fact.type as SolarTermLimitationFact['type'], status: '适用',
    ownerFactKeys: [verificationFact.key], ownerStepKeys: fact.steps.map(stepKey),
    promptText: limitations[i], sources: [...fact.sources], limitation: LIMITATION_FACT_LIMITATION,
  }));
  const summaryFact: SolarTermSummaryFact = {
    key: `solar-term:${year}:${index}:evidence-summary`,
    status: '历表已采用并完成独立核验',
    factKeys: [
      ...calculationSteps.map((item) => item.key),
      verificationFact.key,
      ...limitationFacts.map((item) => item.key),
    ],
    calculationStepCount: calculationSteps.length,
    verificationFactCount: 1,
    limitationFactCount: limitationFacts.length,
    promptText: `${name}节气证据已采用历表并完成独立星历核验；记录计算步骤${calculationSteps.length}项、差值核验1项、限制${limitationFacts.length}项`,
    sources: ['二十四节气目标黄经、采用历表、独立太阳星历模型、差值与限制逐项汇总'],
    limitation: SUMMARY_FACT_LIMITATION,
  };

  return {
    key: `solar-term:${year}:${index}:${name}`,
    status: '历表已采用并独立核验',
    name,
    index,
    isJie,
    targetLongitudeDegrees,
    utcTimestamp,
    utcDateTime,
    julianDayUtc: Number(timestampToJulianDay(utcTimestamp).toFixed(9)),
    modelRootUtcTimestamp,
    modelRootUtcDateTime,
    solarLongitudeDegrees: roundedLongitude,
    residualDegrees: roundedResidual,
    seedUtcDateTime,
    seedDifferenceSeconds,
    searchWindowHours,
    refinementToleranceSeconds,
    refinementIterations,
    method,
    source,
    calculationSteps,
    calculationChain: calculationSteps.map((item) => item.promptText),
    verificationFact,
    summaryFact,
    limitations,
    limitationFacts,
    promptText: `节气交接证据：${name}定义为太阳回归黄经${targetLongitudeDegrees}°，排盘采用 tyme4ts 历表 UTC ${utcDateTime}；该时刻按 Astronomy Engine 太阳视黄经得${solarLongitudeDegrees.toFixed(6)}°，差目标${residualDegrees.toFixed(6)}°。独立模型求根为${modelRootUtcDateTime}，与采用历表相差${signedDifference}秒，迭代${refinementIterations}次。计算链：${calculationSteps.map((item) => item.promptText).join(' → ')}。差值核验：${verificationFact.promptText}。证据汇总：${summaryFact.promptText}。方法：${method}。来源：${source}。限制：${limitations.join('；')}`,
  };
}

export function calculateSolarTermsForYear(year: number): SolarTermEvidence[] {
  if (!Number.isInteger(year) || year < 1900 || year > 2199) {
    throw inputError('全年节气证据年份需在 1900-2199 之间。', 'year');
  }
  return [
    ...Array.from({ length: 23 }, (_, offset) => calculateSolarTermEvidence(year, offset + 1)),
    calculateSolarTermEvidence(year + 1, 0),
  ];
}

/** 民用 2200 年末的冬至在历表序列中编号为 2201 年第 0 项。 */
export function findCivilSolarTermEvidence(name: SolarTermName, year: number): SolarTermEvidence {
  const index = TERM_NAMES.indexOf(name);
  if (index < 0) throw inputError(`无法识别节气 ${name}。`, 'name');
  return year === 2201 && index === 0
    ? buildSolarTermEvidence(year, index)
    : calculateSolarTermEvidence(year, index);
}
