export type AgeCountingSystem = 'fullYears' | 'nominalAge';

export interface AgeSolarYearSpan {
  age: number;
  system: AgeCountingSystem;
  label: string;
  startYear: number;
  endYear: number;
  years: number[];
}

export function normalizeAgeSystem(raw?: string): AgeCountingSystem | undefined {
  if (!raw) return undefined;
  if (raw === 'fullYears' || /周岁|实岁/u.test(raw)) return 'fullYears';
  if (raw === 'nominalAge' || /虚岁/u.test(raw)) return 'nominalAge';
  return undefined;
}

/** 按指定年龄口径换算目标公历年区间：虚岁对应单民用年，周岁横跨生日前后两个公历年。 */
export function ageToSolarYearSpan(birthYear: number, age: number, system: AgeCountingSystem): AgeSolarYearSpan {
  if (system === 'nominalAge') {
    const year = birthYear + age - 1;
    return { age, system, startYear: year, endYear: year, years: [year], label: `${age}虚岁（约${year}年）` };
  }
  const startYear = birthYear + age;
  const endYear = startYear + 1;
  return { age, system, startYear, endYear, years: [startYear, endYear], label: `${age}周岁（约${startYear}–${endYear}年，按生日分界）` };
}
