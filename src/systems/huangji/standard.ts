import { inputError } from '../../core/domain-error-base';
import referenceData from './data/standard-data.json';
import { EARTHLY_BRANCHES, SIXTY_CYCLE } from '../ganzhi-foundation';
import { mod } from '../shared/declarative';
import { NEXT_AFTER_CARDINAL, getHexagramByShortName, shortHexagramName, summarizeHexagram, getRelatedHexagrams, flipHexagramLine, type HexagramData } from './hexagram';

export const HUANGJI_STANDARD_EPOCH = Object.freeze(referenceData.HUANGJI_STANDARD_EPOCH as unknown as Readonly<{ model: "先天圆图值年卦通行排法"; yuanStartYear: -67017; annualAnchorYear: 1984; annualAnchorHexagram: "鼎"; calendar: "公元纪年（无公元0年）" }>);

export const HUANGJI_CIRCLE_HEXAGRAMS = Object.freeze(referenceData.HUANGJI_CIRCLE_HEXAGRAMS);
const circleIndices = new Map<string, number>(HUANGJI_CIRCLE_HEXAGRAMS.map((name, index) => [name, index]));

export function getCircleHexagramIndex(name: string): number {
  return circleIndices.get(name) ?? -1;
}

const YEARS_PER_GOVERNING_HEXAGRAM = 2_160;
const YEARS_PER_YUN_HEXAGRAM = 360;
const YEARS_PER_SIXTY_YEAR_HEXAGRAM = 60;
const YEARS_PER_DECADE_HEXAGRAM = 10;
const YEARS_PER_YUAN = 129_600;
const YEARS_PER_HUI = 10_800;

export interface HuangjiHexagramSummary {
  id: number;
  name: string;
  shortName: string;
  symbol: string;
  upper: string;
  lower: string;
  judgment: string;
}

export interface HuangjiPeriodHexagram {
  hexagram: HuangjiHexagramSummary;
  startYear: number;
  endYear: number;
  durationYears: number;
  derivedFrom?: string;
  changedLine?: number;
  changedLineText?: string;
  /** 变爻先得到的四正卦；统卦再从六十卦圆图顺取。 */
  normalizedFrom?: string;
}

export interface HuangjiStandardForecast {
  model: typeof HUANGJI_STANDARD_EPOCH;
  hui: {
    indexInYuan: number;
    branch: string;
    startYear: number;
    endYear: number;
  };
  hexagrams: {
    governing: HuangjiPeriodHexagram;
    yun: HuangjiPeriodHexagram;
    sixtyYear: HuangjiPeriodHexagram;
    decade: HuangjiPeriodHexagram;
    annual: HuangjiHexagramSummary & { year: number; ganzhi: string };
  };
  relatedHexagrams: {
    mutual: HuangjiHexagramSummary;
    opposite: HuangjiHexagramSummary;
    reversed: HuangjiHexagramSummary;
  };
  reading: {
    headline: string;
    cycleContext: string;
    annualFocus: string;
    interpretationOrder: string[];
  };
}

export function civilYearToSerial(year: number): number {
  if (!Number.isSafeInteger(year) || year === 0) throw inputError('公元纪年必须是非零安全整数。', 'huangji.year');
  return year > 0 ? year : year + 1;
}

export function serialYearToCivil(year: number): number {
  if (!Number.isSafeInteger(year)) throw inputError('内部年份超出安全整数范围。', 'huangji.year');
  const civilYear = year > 0 ? year : year - 1;
  if (!Number.isSafeInteger(civilYear)) throw inputError('公元年份超出安全整数范围。', 'huangji.year');
  return civilYear;
}

export function formatHuangjiCivilYear(year: number): string {
  return year < 0 ? `公元前${Math.abs(year)}年` : `公元${year}年`;
}

function normalizeSixtyYearHexagram(hexagram: HexagramData): HexagramData {
  const shortName = shortHexagramName(hexagram);
  const nextName = NEXT_AFTER_CARDINAL[shortName];
  return nextName ? getHexagramByShortName(nextName) : hexagram;
}

function buildPeriod(
  hexagram: HexagramData,
  startSerialYear: number,
  durationYears: number,
  derivedFrom?: HexagramData,
  changedLine?: number,
): HuangjiPeriodHexagram {
  return {
    hexagram: summarizeHexagram(hexagram),
    startYear: serialYearToCivil(startSerialYear),
    endYear: serialYearToCivil(startSerialYear + durationYears - 1),
    durationYears,
    ...(derivedFrom ? { derivedFrom: shortHexagramName(derivedFrom) } : {}),
    ...(changedLine
      ? {
          changedLine,
          ...(derivedFrom?.yaoCi?.[changedLine - 1]
            ? { changedLineText: derivedFrom.yaoCi[changedLine - 1] }
            : {}),
        }
      : {}),
  };
}

function relatedHexagrams(hexagram: HexagramData): HuangjiStandardForecast['relatedHexagrams'] {
  const { mutual, opposite, reversed } = getRelatedHexagrams(hexagram);
  return { mutual: summarizeHexagram(mutual), opposite: summarizeHexagram(opposite), reversed: summarizeHexagram(reversed) };
}

export function calculateStandardHuangjiForecast(year: number): HuangjiStandardForecast {
  const yearSerial = civilYearToSerial(year);
  const epochSerial = civilYearToSerial(HUANGJI_STANDARD_EPOCH.yuanStartYear);
  const elapsedYears = yearSerial - epochSerial;
  if (!Number.isSafeInteger(elapsedYears)) throw inputError('纪元差值超出安全整数范围。', 'huangji.year');
  if (elapsedYears < 0) {
    throw inputError(`year 不能早于${formatHuangjiCivilYear(HUANGJI_STANDARD_EPOCH.yuanStartYear)}。`, 'huangji.year');
  }

  const offsetInYuan = mod(elapsedYears, YEARS_PER_YUAN);
  const yuanStartSerial = yearSerial - offsetInYuan;
  const huiIndex = Math.floor(offsetInYuan / YEARS_PER_HUI) + 1;
  const huiStartSerial = yuanStartSerial + (huiIndex - 1) * YEARS_PER_HUI;

  const governingIndex = Math.floor(offsetInYuan / YEARS_PER_GOVERNING_HEXAGRAM);
  const governingHexagram = getHexagramByShortName(HUANGJI_CIRCLE_HEXAGRAMS[governingIndex]);
  const governingStartSerial = yuanStartSerial + governingIndex * YEARS_PER_GOVERNING_HEXAGRAM;
  const periodAt = (parent: HexagramData, parentStart: number, years: number) => {
    const index = Math.floor((yearSerial - parentStart) / years);
    const line = index + 1;
    const start = parentStart + index * years;
    return { line, start, hexagram: flipHexagramLine(parent, line) };
  };
  const yunPeriod = periodAt(governingHexagram, governingStartSerial, YEARS_PER_YUN_HEXAGRAM);
  const sixtyYearPeriod = periodAt(yunPeriod.hexagram, yunPeriod.start, YEARS_PER_SIXTY_YEAR_HEXAGRAM);
  const sixtyYearHexagram = normalizeSixtyYearHexagram(sixtyYearPeriod.hexagram);
  const decadePeriod = periodAt(sixtyYearHexagram, sixtyYearPeriod.start, YEARS_PER_DECADE_HEXAGRAM);
  const offsetInSixtyYears = yearSerial - sixtyYearPeriod.start;
  const sixtyYearName = shortHexagramName(sixtyYearHexagram);
  const annualStartIndex = getCircleHexagramIndex(sixtyYearName);
  if (annualStartIndex < 0) throw new Error(`值年卦序缺少六十年统卦：${sixtyYearName}。`);
  const annualName =
    HUANGJI_CIRCLE_HEXAGRAMS[
      (annualStartIndex + offsetInSixtyYears) % HUANGJI_CIRCLE_HEXAGRAMS.length
    ];
  const annualHexagram = getHexagramByShortName(annualName);
  const ganzhiOffset = yearSerial - civilYearToSerial(HUANGJI_STANDARD_EPOCH.annualAnchorYear);
  const ganzhi = SIXTY_CYCLE[mod(ganzhiOffset, SIXTY_CYCLE.length)];

  const governing = buildPeriod(
    governingHexagram,
    governingStartSerial,
    YEARS_PER_GOVERNING_HEXAGRAM,
  );
  const yun = buildPeriod(
    yunPeriod.hexagram,
    yunPeriod.start,
    YEARS_PER_YUN_HEXAGRAM,
    governingHexagram,
    yunPeriod.line,
  );
  const sixtyYear = {
    ...buildPeriod(
      sixtyYearHexagram,
      sixtyYearPeriod.start,
      YEARS_PER_SIXTY_YEAR_HEXAGRAM,
      yunPeriod.hexagram,
      sixtyYearPeriod.line,
    ),
    ...(sixtyYearPeriod.hexagram.id !== sixtyYearHexagram.id
      ? { normalizedFrom: shortHexagramName(sixtyYearPeriod.hexagram) }
      : {}),
  };
  const decade = buildPeriod(
    decadePeriod.hexagram,
    decadePeriod.start,
    YEARS_PER_DECADE_HEXAGRAM,
    sixtyYearHexagram,
    decadePeriod.line,
  );
  const annual = { ...summarizeHexagram(annualHexagram), year, ganzhi };

  return {
    model: HUANGJI_STANDARD_EPOCH,
    hui: {
      indexInYuan: huiIndex,
      branch: EARTHLY_BRANCHES[huiIndex - 1],
      startYear: serialYearToCivil(huiStartSerial),
      endYear: serialYearToCivil(huiStartSerial + YEARS_PER_HUI - 1),
    },
    hexagrams: { governing, yun, sixtyYear, decade, annual },
    relatedHexagrams: relatedHexagrams(annualHexagram),
    reading: {
      headline: `${formatHuangjiCivilYear(year)}（${ganzhi}）值年卦为${annual.name}`,
      cycleContext: `${EARTHLY_BRANCHES[huiIndex - 1]}会，${governing.hexagram.shortName}统卦、${yun.hexagram.shortName}运卦、${sixtyYear.hexagram.shortName}六十年统卦、${decade.hexagram.shortName}十年卦`,
      annualFocus: `${annual.upper}上${annual.lower}下；卦辞：${annual.judgment}`,
      interpretationOrder: [
        `以${annual.shortName}值年卦为目标年的主要取象`,
        `以${decade.hexagram.shortName}十年卦和${sixtyYear.hexagram.shortName}六十年统卦说明当前阶段`,
        `以${yun.hexagram.shortName}运卦和${governing.hexagram.shortName}统卦说明长期背景`,
        `以互卦、错卦、综卦补充过程、对照与换位观察`,
      ],
    },
  };
}
