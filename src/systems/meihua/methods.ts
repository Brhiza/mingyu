import { inputError } from '../../core/domain-error-base';
import tables from './data/methods-data.json';
import type { SolarDay } from 'tyme4ts';
import { createLunarDateReader } from '../lunar-calendar';
import { getYearSixtyCycle } from '../ganzhi-foundation';
import type { MeihuaCalculation, MeihuaDirection, MeihuaObjectType, MeihuaSettings } from './types';
import { EARTHLY_BRANCHES as dizhi } from '../calendar';
import { randomContext } from '../random';
import { positiveOneBased } from '../shared/cyclic-count';

export interface MeihuaMethodResult {
  upperTrigramIndex: number;
  lowerTrigramIndex: number;
  movingYaoIndex: number;
  calculation: MeihuaCalculation & { totalWithTimeExact?: string };
}

const branchIndices = new Map(dizhi.map((branch, index) => [branch, index + 1]));

function methodResult(
  upperTrigramIndex: number,
  lowerTrigramIndex: number,
  movingYaoIndex: number,
  calculation: MeihuaCalculation,
): MeihuaMethodResult {
  const indices = { upperTrigramIndex, lowerTrigramIndex, movingYaoIndex };
  return { ...indices, calculation: { ...calculation, ...indices } };
}

type DivinationGanzhi = { year: string; month: string; day: string; hour: string };
const readLunarDate = createLunarDateReader();

function lunarDateParts(date: SolarDay) {
  const lunar = readLunarDate(date);
  return [getYearSixtyCycle(lunar.year)[1], Math.abs(lunar.signedMonth), lunar.day, lunar.signedMonth < 0] as const;
}

function assertIntegerRange(value: number, label: string, min: number, max: number): void {
  if (!Number.isInteger(value) || value < min || value > max) throw inputError(`${label}必须是 ${min}-${max} 之间的整数。`, 'meihua');
}

function positiveSafeInteger(value: number | undefined, label: string): number {
  if (!Number.isSafeInteger(value) || (value ?? 0) <= 0) throw inputError(`${label}必须提供安全范围内的正整数`, 'meihua');
  return value as number;
}

export function resolveTimeMethod(
  ganzhi: DivinationGanzhi,
  date: SolarDay,
): MeihuaMethodResult {
  const [yearZhi, month, day, isLeapMonth] = lunarDateParts(date);
  assertIntegerRange(month, '农历月份', 1, 12);
  assertIntegerRange(day, '农历日期', 1, 30);
  const timeZhi = ganzhi.hour.substring(1, 2);
  const timeZhiIndex = branchIndices.get(timeZhi);
  if (!timeZhiIndex) throw new Error(`梅花易数无法识别时支 "${ganzhi.hour}"。`);
  const yearZhiIndex = branchIndices.get(yearZhi);
  if (!yearZhiIndex) throw new Error(`梅花易数无法识别农历年支 "${yearZhi}"。`);
  const base = yearZhiIndex + month + day;
  const total = base + timeZhiIndex;
  return methodResult(positiveOneBased(base, 8), positiveOneBased(total, 8), positiveOneBased(total, 6), {
    method: '年月日时起卦法', methodKey: 'time', yearZhi, yearZhiIndex, month, day, isLeapMonth, timeZhi, timeZhiIndex,
  });
}

const countedMethods = tables.countedMethods;

function resolveCountedMethod(method: keyof typeof countedMethods, count: number, timeBranch: string): MeihuaMethodResult {
  const spec = countedMethods[method];
  positiveSafeInteger(count, spec.validation);
  const timeZhiIndex = branchIndices.get(timeBranch);
  if (!timeZhiIndex) throw new Error(`${spec.timing}无法识别起卦时辰`);
  // 同一个精确总数用于下卦、动爻及复盘取证，不先相加再纠正舍入。
  const total = count <= Number.MAX_SAFE_INTEGER - timeZhiIndex
    ? count + timeZhiIndex : BigInt(count) + BigInt(timeZhiIndex);
  return methodResult(
    positiveOneBased(count, 8),
    positiveOneBased(spec.sumForLower ? total : timeZhiIndex, 8),
    positiveOneBased(total, 6),
    {
      method: spec.label, methodKey: method, [spec.input]: count,
      timeZhi: timeBranch, timeZhiIndex,
      ...(typeof total === 'bigint' ? { totalWithTimeExact: total.toString() } : { totalWithTime: total }),
    },
  );
}

export function resolveNumberMethod(number: number, timeBranch: string): MeihuaMethodResult {
  return resolveCountedMethod('number', number, timeBranch);
}

export function resolveSoundMethod(soundCount: number, timeBranch: string): MeihuaMethodResult {
  return resolveCountedMethod('sound', soundCount, timeBranch);
}

function sum(values: number[], label: string): number {
  return values.reduce((total, value) => {
    const next = total + value;
    if (!Number.isSafeInteger(next)) throw inputError(`${label}超出安全整数范围`, 'meihua');
    return next;
  }, 0);
}

export function resolveCharacterMethod(settings: MeihuaSettings): MeihuaMethodResult {
  const rawText = settings.characterText;
  const characterText = rawText === undefined ? undefined : rawText.trim();
  const textCharacters = characterText === undefined ? undefined : Array.from(characterText);
  if (textCharacters && textCharacters.length === 0) throw inputError('字数起卦的文字不能为空', 'meihua.characterText');

  const characterCount = positiveSafeInteger(
    settings.characterCount ?? textCharacters?.length ?? settings.characterStrokeCounts?.length ?? settings.characterTones?.length,
    '字数起卦的字符数',
  );
  if (characterCount > 100) throw inputError('字数起卦的字符数必须不超过100', 'meihua.characterCount');
  if (textCharacters && textCharacters.length !== characterCount) {
    throw inputError('字数起卦的 characterCount 必须与 characterText 的字符数一致', 'meihua.characterCount');
  }
  if (
    characterCount !== 1 &&
    (settings.characterLeftStrokes !== undefined || settings.characterRightStrokes !== undefined)
  ) {
    throw inputError('左右分笔数只适用于单字起卦', 'meihua');
  }

  const { characterTones: tones, characterStrokeCounts: strokeCounts } = settings;
  const measures = [
    { values: tones, min: 4, max: 10, label: '传统平上去入声数', countLabel: '声调数',
      verify: (value: number, index: number) => assertIntegerRange(value, `第${index + 1}字传统平上去入声数`, 1, 4) },
    { values: strokeCounts, min: 2, max: 3, label: '逐字笔画数', countLabel: '逐字笔画数',
      verify: (value: number, index: number) => positiveSafeInteger(value, `第${index + 1}字笔画数`) },
  ];
  for (const { values, min, max, label, countLabel, verify } of measures) {
    if (values === undefined) continue;
    if (values.length !== characterCount) throw inputError(`字数起卦的${countLabel}必须与字符数一致`, 'meihua');
    if (characterCount < min || characterCount > max) throw inputError(`字数起卦仅支持${min}-${max}字输入${label}`, 'meihua');
    Array.from(values).forEach(verify);
  }

  const half = Math.floor(characterCount / 2);
  let upperNumber: number;
  let lowerNumber: number;
  let characterRule: string;
  if (characterCount === 1) {
    upperNumber = positiveSafeInteger(settings.characterLeftStrokes, '单字左侧笔画数');
    lowerNumber = positiveSafeInteger(settings.characterRightStrokes, '单字右侧笔画数');
    characterRule = tables.characterRules.splitStrokes;
  } else if (characterCount <= 10) {
    const useStrokes = characterCount <= 3;
    const values = useStrokes ? strokeCounts : tones;
    if (!values) throw inputError(useStrokes
      ? '2-3字起卦必须提供 characterStrokeCounts 逐字笔画数'
      : '4-10字起卦必须提供 characterTones 传统平上去入声数', 'meihua');
    upperNumber = sum(values.slice(0, half), '字数起卦的上卦取数');
    lowerNumber = sum(values.slice(half), '字数起卦的下卦取数');
    characterRule = useStrokes ? tables.characterRules.strokes : tables.characterRules.tones;
  } else {
    upperNumber = half;
    lowerNumber = characterCount - half;
    characterRule = tables.characterRules.count;
  }

  const totalNumber = sum([upperNumber, lowerNumber], '字数起卦的总取数');
  return methodResult(positiveOneBased(upperNumber, 8), positiveOneBased(lowerNumber, 8), positiveOneBased(totalNumber, 6), {
    method: '字数起卦法',
    methodKey: 'character',
    ...(characterText ? { characterText } : {}),
    characterCount,
    ...(tones ? { characterTones: [...tones] } : {}),
    ...(strokeCounts ? { characterStrokeCounts: [...strokeCounts] } : {}),
    ...(characterCount === 1 ? { characterLeftStrokes: upperNumber, characterRightStrokes: lowerNumber } : {}),
    characterUpperNumber: upperNumber,
    characterLowerNumber: lowerNumber,
    characterRule,
  });
}

export function resolveDirectionMethod(
  direction: MeihuaDirection,
  objectType: MeihuaObjectType,
  timeBranch: string,
): MeihuaMethodResult {
  const directionTrigramIndex = tables.DIRECTION_TRIGRAM_INDEX[direction];
  const objectTrigramIndex = tables.OBJECT_TRIGRAM_INDEX[objectType];
  if (!directionTrigramIndex || !objectTrigramIndex) throw inputError('方位起卦必须提供有效的后天八卦方位和所见物类', 'meihua');
  const timeZhiIndex = branchIndices.get(timeBranch) ?? 0;
  if (timeZhiIndex <= 0) throw new Error('方位起卦无法识别起卦时辰');
  const totalWithTime = objectTrigramIndex + directionTrigramIndex + timeZhiIndex;
  const movingYaoIndex = positiveOneBased(totalWithTime, 6);
  return methodResult(objectTrigramIndex, directionTrigramIndex, movingYaoIndex, {
    method: '方位取象起卦法',
    methodKey: 'direction',
    direction,
    objectType,
    objectTrigramIndex,
    directionTrigramIndex,
    timeZhi: timeBranch,
    timeZhiIndex,
    totalWithTime,
  });
}

export function getDirectionTiming(calculation: MeihuaCalculation) {
  if (calculation.methodKey !== 'direction') return undefined;
  const { objectTrigramIndex, directionTrigramIndex, timeZhiIndex, totalWithTime } = calculation;
  if (objectTrigramIndex === undefined || directionTrigramIndex === undefined || timeZhiIndex === undefined) {
    throw new Error('方位起卦应期缺少物象、方位或时支序。');
  }
  const total = objectTrigramIndex + directionTrigramIndex + timeZhiIndex;
  if (totalWithTime !== undefined && totalWithTime !== total) throw new Error('方位起卦总数与时支取数不一致。');
  return { totalWithTime: totalWithTime ?? total, timeZhiIndex };
}

export function resolveRandomMethod(saved?: Pick<MeihuaMethodResult, 'upperTrigramIndex' | 'lowerTrigramIndex' | 'movingYaoIndex'>): MeihuaMethodResult {
  const random = saved ? undefined : randomContext();
  const { upperTrigramIndex, lowerTrigramIndex, movingYaoIndex } = saved ?? {
    upperTrigramIndex: random!.integer(8) + 1,
    lowerTrigramIndex: random!.integer(8) + 1,
    movingYaoIndex: random!.integer(6) + 1,
  };
  assertIntegerRange(upperTrigramIndex, '上卦索引', 1, 8);
  assertIntegerRange(lowerTrigramIndex, '下卦索引', 1, 8);
  assertIntegerRange(movingYaoIndex, '动爻索引', 1, 6);
  return methodResult(upperTrigramIndex, lowerTrigramIndex, movingYaoIndex, {
    method: '随机起卦法', methodKey: 'random',
  });
}
