/** 即时四柱和姓名喜用只取出生盘所用字段。运势另有起运折算。 */
export const NATAL_FOCUS_KEYS = {
  yearBoundary: true, ziHourMode: true, nightZiStemMode: true, solarTermMode: true,
  patternMode: true, commanderMode: true, earthRule: true,
} as const;

/** 即时盘不计算个人岁限。月柱仍有农历/节气之别，伤使可固定安置或因性别未明而略。 */
export const INSTANT_ZIWEI_OMIT = { ageDivide: true } as const;
