import tables from './data/evidence-data.json';
import methods from './data/methods-data.json';
import { countRemainder } from '../shared/cyclic-count';
import { renderNote } from '../school-algorithms/shared';
import type {
  MeihuaData, MeihuaDivinationMethod, MeihuaCalculationFact,
  MeihuaCalculationStep,
} from './evidence-types';

const directionLabels = new Map<string, string>(tables.directionLabels as [string, string][]);
const objectLabels = new Map<string, string>(tables.objectLabels as [string, string][]);

function hasFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isSafeIntOrBigInt(value: unknown): value is number | bigint {
  return typeof value === 'bigint' || Number.isSafeInteger(value);
}

const exactInteger = /^\d+$/u;

function parseTotalWithTime(calculation: MeihuaData['calculation'] | undefined): number | bigint | undefined {
  if (!calculation) return undefined;
  if (Number.isSafeInteger(calculation.totalWithTime)) return calculation.totalWithTime as number;
  if (typeof calculation.totalWithTimeExact === 'string' && exactInteger.test(calculation.totalWithTimeExact)) {
    return BigInt(calculation.totalWithTimeExact);
  }
  return undefined;
}

function formatRemainderCalculation(
  target: MeihuaCalculationStep['target'],
  expression: string,
  value: unknown,
  modulus: 6 | 8,
  index: unknown,
): string {
  if (!isSafeIntOrBigInt(value) || !Number.isSafeInteger(index)) return `${target}取数资料不完整`;
  const remainder = countRemainder(value, modulus);
  if (target === '动爻') return `动爻=(${expression})除以${modulus}，余 ${remainder}，取第 ${index} 爻`;
  const zeroRemainderNote = remainder === 0 ? `（余0按${modulus}计索引）` : '';
  return `${target}=(${expression})除以${modulus}，余数为${remainder}${zeroRemainderNote}，索引为${index as number}`;
}

function sumSafeIntegers(...values: unknown[]): number | undefined {
  if (!values.every(Number.isSafeInteger)) return undefined;
  const total = values.reduce<number>((current, value) => current + (value as number), 0);
  return Number.isSafeInteger(total) ? total : undefined;
}

const calculationIndices = [
  ['upper', '上卦', 'upperTrigramIndex', 8],
  ['lower', '下卦', 'lowerTrigramIndex', 8],
  ['moving', '动爻', 'movingYaoIndex', 6],
] as const;

type Calculation = MeihuaData['calculation'];
type Formula = {
  expression: string;
  value: number | bigint;
  directText?: string;
  displayValue?: number;
};

function sumFormula(...parts: number[]): Formula {
  return {
    expression: parts.join('+'),
    value: parts.reduce((sum, part) => sum + part, 0),
    displayValue: sumSafeIntegers(...parts),
  };
}

function valueFormula(value: number | bigint, directText?: string): Formula {
  return { expression: String(value), value, directText };
}
type MethodSpec = { source: string; fields: readonly string[]; description?: string | null; missing?: string };
const methodSpecs: Record<MeihuaDivinationMethod, MethodSpec> = tables.calculationMethods;

const formulasByMethod: Record<MeihuaDivinationMethod, (c: Calculation) => Formula[]> = {
  time({ yearZhiIndex, month, day, timeZhiIndex }) {
    if (![yearZhiIndex, month, day, timeZhiIndex].every(Number.isFinite)) return [];
    const base = [yearZhiIndex!, month!, day!], total = sumFormula(...base, timeZhiIndex!);
    return [sumFormula(...base), total, total];
  },
  number: (c) => countedFormulas(c, 'number'),
  sound: (c) => countedFormulas(c, 'sound'),
  character({ characterUpperNumber: upper, characterLowerNumber: lower }) {
    if (sumSafeIntegers(upper, lower) === undefined) return [];
    return [valueFormula(upper!), valueFormula(lower!), sumFormula(upper!, lower!)];
  },
  direction({ objectTrigramIndex: upper, directionTrigramIndex: lower, timeZhiIndex: hour }) {
    if (!hasFiniteNumber(upper) || !hasFiniteNumber(lower) || !hasFiniteNumber(hour)) return [];
    return [
      valueFormula(upper, `所见物类取上卦数${upper}`), valueFormula(lower, `方位取下卦数${lower}`),
      sumFormula(upper, lower, hour),
    ];
  },
  random: (c) => calculationIndices.map(([, target, index, max]) => ({
    expression: `随机整数1-${max}`, value: c[index]!, directText: `随机取${target}索引${c[index]}`,
  })),
};

function countedFormulas(c: Calculation, method: keyof typeof methods.countedMethods): Formula[] {
  const { input, sumForLower } = methods.countedMethods[method];
  const total = parseTotalWithTime(c);
  const count = c[input as 'number' | 'soundCount'];
  if (!hasFiniteNumber(count) || total === undefined || (!sumForLower && !hasFiniteNumber(c.timeZhiIndex))) return [];
  const sum = valueFormula(total);
  return [valueFormula(count), sumForLower ? sum : valueFormula(c.timeZhiIndex!), sum];
}

function describeFormulas(spec: MethodSpec, c: Calculation, formulas: Formula[]) {
  const detail = Array.isArray(c.characterTones)
    ? renderNote(tables.measureText.tones, { values: c.characterTones.join('、') })
    : Array.isArray(c.characterStrokeCounts) ? renderNote(tables.measureText.strokes, { values: c.characterStrokeCounts.join('、') }) : '';
  return renderNote(spec.description!, { ...c, detail, total: formulas[2].expression });
}

const inputNames: Record<string, string> = tables.inputNames;
const textFields = new Set(tables.textFields);

function calculationInputs(calculation: Calculation, spec: MethodSpec) {
  const inputs: MeihuaCalculationFact['inputs'] = {};
  if (typeof calculation.timezoneOffsetMinutes === 'number') inputs.timezoneOffsetMinutes = calculation.timezoneOffsetMinutes;
  for (const field of spec.fields) {
    const value = calculation[field];
    const name = inputNames[field] ?? field;
    if (field === 'characterTones' || field === 'characterStrokeCounts') {
      if (Array.isArray(value)) inputs[name] = value.join(',');
    } else if (textFields.has(field) ? hasText(value) : hasFiniteNumber(value)) {
      inputs[name] = value as string | number;
    }
  }
  return inputs;
}

export function buildMeihuaCalculation(data: MeihuaData) {
  const calculation = data.calculation;
  const methodKey = calculation?.methodKey;
  const spec = methodKey && Object.hasOwn(methodSpecs, methodKey) ? methodSpecs[methodKey] : undefined;
  const formulas = spec && methodKey ? formulasByMethod[methodKey](calculation) : undefined;
  if (!methodKey || !spec || !formulas?.length || (
    methodKey !== 'character' && !calculationIndices.every(([, , index]) => hasFiniteNumber(calculation[index]))
  )) throw new Error('梅花起卦计算步骤不完整。');

  const steps: MeihuaCalculationStep[] = calculationIndices.map(([key, target, index, modulus], i) => {
    const { expression, value, directText } = formulas[i];
    const result = calculation[index];
    const fields = directText === undefined ? { modulus, remainder: countRemainder(value, modulus) } : {};
    return {
      key: `meihua:calculation:${key}`, target, expression, ...fields, result,
      promptText: directText ?? formatRemainderCalculation(target, expression, value, modulus, result),
    };
  });
  const resolvedResult = {
    upperTrigram: data.mainHexagram.upper, lowerTrigram: data.mainHexagram.lower, movingYao: data.movingYao.position,
  };
  const calculationFacts = [`起卦方式：${calculation.method}`];
  if (methodKey === 'number') calculationFacts.push(`输入数字：${calculation.number}`);
  const incomplete = methodKey !== 'character' && methodKey !== 'random' && (
    !hasText(calculation.timeZhi) || !hasFiniteNumber(calculation.timeZhiIndex) ||
    (methodKey === 'time' && !hasText(calculation.yearZhi)) ||
    (methodKey === 'direction' && (!hasText(calculation.direction) || !hasText(calculation.objectType) ||
      !hasFiniteNumber(calculation.totalWithTime)))
  );
  if (incomplete) {
    calculationFacts.push(
      `现有资料未附完整${spec.missing}，仅保留已确定卦象与动爻结果`,
      `已确定起卦结果：上卦${resolvedResult.upperTrigram}、下卦${resolvedResult.lowerTrigram}、动爻第${resolvedResult.movingYao}爻`,
    );
  } else if (methodKey === 'direction') {
    const object = objectLabels.get(calculation.objectType!) ?? resolvedResult.upperTrigram;
    const direction = directionLabels.get(calculation.direction!) ?? resolvedResult.lowerTrigram;
    calculationFacts.push(
      `方位取象：所见物类${object}取数${calculation.objectTrigramIndex}，方位${direction}取数${calculation.directionTrigramIndex}，时支${calculation.timeZhi}序${calculation.timeZhiIndex}`,
      `上卦=${formulas[0].expression}`, `下卦=${formulas[1].expression}`,
      steps[2].promptText,
    );
  } else {
    calculationFacts.push(describeFormulas(spec, calculation, formulas));
    if (methodKey === 'time') {
      calculationFacts.push(...calculationIndices.map(([, target, index, modulus], i) => {
        const { expression, displayValue } = formulas[i];
        return formatRemainderCalculation(target, expression, displayValue, modulus, calculation[index]);
      }));
    } else if (methodKey !== 'random') {
      calculationFacts.push(...steps.map((step) => step.promptText));
    }
  }
  const calculationFact: MeihuaCalculationFact = {
    key: `calculation:meihua:${methodKey}`, status: '完整', methodKey,
    methodLabel: calculation.method ?? '未记录起卦方式', inputs: calculationInputs(calculation, spec),
    steps, resolvedResult, promptText: calculationFacts.join('；'),
    sources: [spec.source, '当前主卦上下经卦与动爻结果'], limitation: tables.factText.calculation.limitation as MeihuaCalculationFact['limitation'],
  };
  return { calculationFact, calculationFacts };
}
