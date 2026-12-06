import { inputError } from '../../core/domain-error-base';
import tables from './data/cycle-data.json';
import { renderNote } from '../school-algorithms/shared';
// Year and explicit-coordinate calculations are self-contained in V2.
import { calculateStandardHuangjiForecast, civilYearToSerial, serialYearToCivil, formatHuangjiCivilYear, HUANGJI_STANDARD_EPOCH, type HuangjiStandardForecast } from './standard';
import { evaluateHuangjiEraTrend, type HuangjiEraTrendResult } from './trend';

import { calculateHuangjiGuayi, formatHuangjiGuayi, HUANGJI_GUAYI_LIMITATION, HUANGJI_GUAYI_SOURCES } from './guayi';

type HuangjiJingshiInput = { epochYear?: number; year?: number; elapsedYears?: number };
export const HUANGJI_CYCLE_YEARS = Object.freeze(tables.HUANGJI_CYCLE_YEARS as unknown as Readonly<{ shi: 30; yun: 360; hui: 10800; yuan: 129600 }>);

export const HUANGJI_CYCLE_COUNTS = Object.freeze(tables.HUANGJI_CYCLE_COUNTS as unknown as Readonly<{ huiPerYuan: 12; yunPerHui: 30; yunPerYuan: 360; shiPerYun: 12; shiPerYuan: 4320; yearsPerShi: 30 }>);

export const HUANGJI_JINGSHI_SOURCES = tables.HUANGJI_JINGSHI_SOURCES;

export interface HuangjiCycleRange {
  startYear: number;
  endYear: number;
}

export interface HuangjiCycleProgress {
  currentYearIndex: number;
  completedYears: number;
  remainingYearsAfterCurrent: number;
  nextCycleStartYear: number;
}

export interface HuangjiJingshiCalculation {
  input: {
    mode: '通行公元年' | '年坐标' | '已过年数';
    calendar: '公元纪年（无公元0年）' | '整数坐标';
    epochYear: number;
    year: number;
    elapsedYears: number;
  };
  position: {
    yuan: HuangjiCycleRange & { indexFromEpoch: number };
    hui: HuangjiCycleRange & { indexInYuan: number };
    yun: HuangjiCycleRange & { indexInYuan: number; indexInHui: number };
    shi: HuangjiCycleRange & { indexInYuan: number; indexInYun: number };
    year: { coordinate: number; indexInShi: number; indexInYuan: number };
  };
  progress: {
    yuan: HuangjiCycleProgress;
    hui: HuangjiCycleProgress;
    yun: HuangjiCycleProgress;
    shi: HuangjiCycleProgress;
  };
  conversion: {
    yearsPerShi: 30;
    shiPerYun: 12;
    yearsPerYun: 360;
    yunPerHui: 30;
    yearsPerHui: 10800;
    huiPerYuan: 12;
    yearsPerYuan: 129600;
  };
  calculationChain: string[];
  sources: Array<{ title: string; scope: string; url?: string }>;
  limitations: string[];
  guayi: ReturnType<typeof calculateHuangjiGuayi>;
  forecast?: HuangjiStandardForecast;
  eraTrend?: HuangjiEraTrendResult;
}

function assertSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value)) throw inputError(`${label}必须是安全范围内的整数。`, 'huangji');
}

function assertNonNegativeSafeInteger(value: number, label: string): void {
  assertSafeInteger(value, label);
  if (value < 0) throw inputError(`${label}不能小于 0。`, 'huangji');
}

function checkedAdd(left: number, right: number, label: string): number {
  const result = left + right;
  assertSafeInteger(result, label);
  return result;
}

type ResolvedHuangjiInput = HuangjiJingshiCalculation['input'] & {
  axisEpochYear: number;
  axisYear: number;
  standardMode: boolean;
};

function resolveInput(input: HuangjiJingshiInput): ResolvedHuangjiInput {
  if (!input || typeof input !== 'object') throw inputError('皇极经世输入不能为空。', 'huangji');
  const hasYear = input.year !== undefined;
  const hasElapsedYears = input.elapsedYears !== undefined;

  if (input.epochYear === undefined) {
    if (!hasYear || hasElapsedYears) throw inputError('通行公元值年卦模式必须只提供 year。', 'huangji');
    assertSafeInteger(input.year as number, 'year');
    const axisYear = civilYearToSerial(input.year as number);
    const axisEpochYear = civilYearToSerial(HUANGJI_STANDARD_EPOCH.yuanStartYear);
    const elapsedYears = axisYear - axisEpochYear;
    assertSafeInteger(elapsedYears, '纪元差值');
    if (elapsedYears < 0) {
      throw inputError(`year 不能早于${formatHuangjiCivilYear(HUANGJI_STANDARD_EPOCH.yuanStartYear)}。`, 'huangji.year');
    }
    return {
      mode: '通行公元年',
      calendar: '公元纪年（无公元0年）',
      epochYear: HUANGJI_STANDARD_EPOCH.yuanStartYear,
      year: input.year as number,
      elapsedYears,
      axisEpochYear,
      axisYear,
      standardMode: true,
    };
  }

  assertSafeInteger(input.epochYear, 'epochYear');
  if (hasYear === hasElapsedYears) throw inputError('year 与 elapsedYears 必须且只能提供一个。', 'huangji');


  const epochYear = input.epochYear;
  let year: number, elapsedYears: number;
  if (hasElapsedYears) {
    elapsedYears = input.elapsedYears!;
    assertNonNegativeSafeInteger(elapsedYears, 'elapsedYears');
    year = checkedAdd(epochYear, elapsedYears, '目标年坐标');
  } else {
    year = input.year!;
    assertSafeInteger(year, 'year');
    elapsedYears = year - epochYear;
    assertSafeInteger(elapsedYears, '纪元差值');
    if (elapsedYears < 0) throw inputError('year 不能早于 epochYear。', 'huangji.year');
  }
  return {
    mode: hasElapsedYears ? '已过年数' : '年坐标', calendar: '整数坐标',
    epochYear, year, elapsedYears, axisEpochYear: epochYear, axisYear: year, standardMode: false,
  };
}

function buildRange(startYear: number, length: number, label: string): HuangjiCycleRange {
  return { startYear, endYear: checkedAdd(startYear, length - 1, `${label}结束年`) };
}

function buildProgress(
  range: HuangjiCycleRange,
  year: number,
  length: number,
  label: string,
): HuangjiCycleProgress {
  const completedYears = year - range.startYear;
  assertNonNegativeSafeInteger(completedYears, `${label}内已过年数`);
  if (completedYears >= length || year > range.endYear) throw new Error(`${label}进度超出当前周期范围。`);
  const currentYearIndex = completedYears + 1;
  return {
    currentYearIndex,
    completedYears,
    remainingYearsAfterCurrent: length - currentYearIndex,
    nextCycleStartYear: checkedAdd(range.endYear, 1, `下一${label}开始年`),
  };
}

export function calculateCycle(input: HuangjiJingshiInput): HuangjiJingshiCalculation {
  const { axisEpochYear, axisYear, standardMode, ...publicInput } = resolveInput(input);
  const { elapsedYears: elapsed, year } = publicInput;
  const yuanOffset = Math.floor(elapsed / HUANGJI_CYCLE_YEARS.yuan);
  const offsetInYuan = elapsed % HUANGJI_CYCLE_YEARS.yuan;
  const huiIndex = Math.floor(offsetInYuan / HUANGJI_CYCLE_YEARS.hui) + 1;
  const yunIndexInYuan = Math.floor(offsetInYuan / HUANGJI_CYCLE_YEARS.yun) + 1;
  const yunIndexInHui =
    Math.floor((offsetInYuan % HUANGJI_CYCLE_YEARS.hui) / HUANGJI_CYCLE_YEARS.yun) + 1;
  const shiIndexInYuan = Math.floor(offsetInYuan / HUANGJI_CYCLE_YEARS.shi) + 1;
  const shiIndexInYun =
    Math.floor((offsetInYuan % HUANGJI_CYCLE_YEARS.yun) / HUANGJI_CYCLE_YEARS.shi) + 1;
  const yearIndexInShi = (offsetInYuan % HUANGJI_CYCLE_YEARS.shi) + 1;

  const { yuan, hui, yun, shi } = HUANGJI_CYCLE_YEARS;
  const yuanStart = checkedAdd(axisEpochYear, yuanOffset * yuan, '元开始年');
  const starts = {
    yuan: yuanStart,
    hui: checkedAdd(yuanStart, (huiIndex - 1) * hui, '会开始年'),
    yun: checkedAdd(yuanStart, (yunIndexInYuan - 1) * yun, '运开始年'),
    shi: checkedAdd(yuanStart, (shiIndexInYuan - 1) * shi, '世开始年'),
  };
  const labels = tables.labels;
  const range = (key: keyof typeof starts) => buildRange(starts[key], HUANGJI_CYCLE_YEARS[key], labels[key]);
  const yuanRange = range('yuan'), huiRange = range('hui'), yunRange = range('yun'), shiRange = range('shi');
  const displayYear = standardMode ? serialYearToCivil : (year: number) => year;
  const displayRange = ({ startYear, endYear }: HuangjiCycleRange): HuangjiCycleRange => ({
    startYear: displayYear(startYear), endYear: displayYear(endYear),
  });
  const progressFor = (range: HuangjiCycleRange, key: keyof typeof starts): HuangjiCycleProgress => {
    const progress = buildProgress(range, axisYear, HUANGJI_CYCLE_YEARS[key], labels[key]);
    return { ...progress, nextCycleStartYear: displayYear(progress.nextCycleStartYear) };
  };

  const forecast = standardMode
    ? calculateStandardHuangjiForecast(year)
    : undefined;
  const guayi = calculateHuangjiGuayi(offsetInYuan);
  return {
    input: publicInput,
    position: {
      yuan: { indexFromEpoch: yuanOffset + 1, ...displayRange(yuanRange) },
      hui: { indexInYuan: huiIndex, ...displayRange(huiRange) },
      yun: { indexInYuan: yunIndexInYuan, indexInHui: yunIndexInHui, ...displayRange(yunRange) },
      shi: { indexInYuan: shiIndexInYuan, indexInYun: shiIndexInYun, ...displayRange(shiRange) },
      year: { coordinate: year, indexInShi: yearIndexInShi, indexInYuan: offsetInYuan + 1 },
    },
    progress: {
      yuan: progressFor(yuanRange, 'yuan'), hui: progressFor(huiRange, 'hui'),
      yun: progressFor(yunRange, 'yun'), shi: progressFor(shiRange, 'shi'),
    },
    conversion: {
      yearsPerShi: 30,
      shiPerYun: 12,
      yearsPerYun: 360,
      yunPerHui: 30,
      yearsPerHui: 10800,
      huiPerYuan: 12,
      yearsPerYuan: 129600,
    },
    calculationChain: forecast
      ? formatYearChain(forecast, year, offsetInYuan, huiIndex)
      : tables.coordinateChain.map((row) => renderNote(row, {
          ...publicInput, yuanIndex: yuanOffset + 1, offsetInYuan, huiIndex, yunIndexInYuan,
          shiIndexInYuan, shiIndexInYun, yearIndexInShi,
        })),
    guayi,
    sources: [...HUANGJI_JINGSHI_SOURCES, ...HUANGJI_GUAYI_SOURCES].map((source) => ({ ...source })),
    limitations: [formatHuangjiGuayi(guayi), HUANGJI_GUAYI_LIMITATION,
      ...(forecast ? tables.standardLimitations : tables.coordinateLimitations)],
    ...(forecast ? { forecast, eraTrend: evaluateHuangjiEraTrend(forecast) } : {}),
  };
}

function formatYearChain(forecast: HuangjiStandardForecast, year: number, offsetInYuan: number, huiIndex: number) {
  const { governing, yun, sixtyYear, decade, annual } = forecast.hexagrams;
  const period = {
    yun: yun.hexagram.shortName, sixtyYear: sixtyYear.hexagram.shortName, sixtyYearLine: sixtyYear.changedLine,
    cardinal: sixtyYear.normalizedFrom,
  };
  const switchNote = renderNote(sixtyYear.normalizedFrom ? tables.normalizedTransition : tables.transition, period);
  return tables.standardChain.map((row) => renderNote(row, {
    ...period, civilYear: formatHuangjiCivilYear(year), offsetInYuan, huiIndex, huiBranch: forecast.hui.branch,
    governing: governing.hexagram.shortName, yunLine: yun.changedLine, switchNote,
    decade: decade.hexagram.shortName, decadeLine: decade.changedLine, annual: annual.shortName,
  }));
}
