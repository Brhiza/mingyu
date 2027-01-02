import { baziRulesSchema } from './natal-rules';
import { z } from 'zod';
import { supportsClassicalReferences, type Method, type MethodWithClassics } from '../method-meta';
import { OUTPUT_LANGUAGE_PATTERN } from '../core/output-language';
import { parseWholeSecondIso } from '../core/whole-second-iso';
import { isBaziBirthRangeDuration } from '../systems/birth-time';

export const integer = (min: number, max: number) => z.number().int().min(min).max(max);
export const utcOffset = z.number().min(-12).max(14).optional();
export const ianaZone = z.string().trim().min(1).max(100).optional();
export const latitude = z.number().min(-90).max(90);
export const longitude = z.number().min(-180).max(180);
export const civilDate = (maxYear: number) => ({ year: integer(1900, maxYear), month: integer(1, 12), day: integer(1, 31) });
export const civilClock = { hour: integer(0, 23), minute: integer(0, 59), second: integer(0, 59) };
export const optionalSecondClock = { ...civilClock, second: civilClock.second.optional() };
export const civilTimeZones = { timezone: utcOffset, timeZoneId: ianaZone };
export const hasBirthZone = ({ timezone, timeZoneId }: { timezone?: number; timeZoneId?: string }) =>
  timezone !== undefined || timeZoneId !== undefined;
export const gender = z.enum(['male', 'female']);
export const optionalGender = gender.optional();
export const optionalName = z.string().trim().min(1).max(100).optional();
const includeClassics = z.boolean().optional();

export function classicsPromptFields<M extends Method>(method: M): M extends MethodWithClassics ? { includeClassics: typeof includeClassics } : {};
export function classicsPromptFields(method: Method) {
  return supportsClassicalReferences(method) ? { includeClassics } : {};
}
export const detailMode = z.enum(['compact', 'full']).optional();

export const isoTime = z.iso.datetime({ offset: true });
export const wholeSecondIso = (message: string) =>
  isoTime.refine((value) => Number.isFinite(parseWholeSecondIso(value)), message);

export function uniqueArray<T extends z.ZodTypeAny>(schema: z.ZodArray<T>, message: string) {
  return schema.refine((items) => new Set(items).size === items.length, message);
}

export function uniqueSchools<const T extends string>(schools: readonly T[]) {
  return uniqueArray(z.array(z.enum(schools)).max(schools.length), '解读流派不得重复。');
}

export const question = z.string().max(2000).optional();
export const requiredQuestion = z.string().min(1).max(2000).regex(/\S/, '问题不能为空。');
export { OUTPUT_LANGUAGE_PATTERN };
export const outputLanguage = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(OUTPUT_LANGUAGE_PATTERN, '输出语言仅支持单行语言标签或名称，不能包含引号、换行或特殊符号。')
  .optional()
  .describe('Optional AI reading output language (e.g. "en", "zh-TW", "ja", "ko", "vi", or any language tag/name). Defaults to Simplified Chinese (zh-CN). / 可选 AI 解读输出语言，支持任意语言标签或名称，省略默认简体中文。');
export const base = { question, currentTime: isoTime.optional(), outputLanguage };
export const requiredQuestionBase = { ...base, question: requiredQuestion };
export const safeInteger = z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER);

export const calendarClock = z.object({
  ...civilDate(2200),
  ...civilClock, second: civilClock.second.optional(),
  ...civilTimeZones,
}).strict();

export const divinationRange = z.object({
  start: isoTime.describe('含起点，必须携带 UTC 偏移，精度为整秒。'),
  end: isoTime.describe('不含终点，必须携带 UTC 偏移，区间最长两小时。'),
  pillars: z.object({ year: z.string().length(2), month: z.string().length(2), day: z.string().length(2), hour: z.string().length(2) }).strict().optional().describe('可选的四柱来源；区间内所有盘面必须一致。'),
}).strict().refine(({ start, end }) => {
  const a = parseWholeSecondIso(start), b = parseWholeSecondIso(end);
  return Number.isSafeInteger(a) && Number.isSafeInteger(b) && b > a && b - a <= 7200_000;
}, '范围须为整秒、起点在前且不超过两小时的半开区间');

export function validTrueSolarLongitude(value: { timeStandard?: string; longitude?: number }) {
  return (value.timeStandard === 'true-solar') === (value.longitude !== undefined);
}

export const baziBirth = z.object({
  ...civilDate(2100),
  clock: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('exact'), ...civilClock }).strict(),
    z.object({ kind: z.literal('shichen'), index: integer(0, 12) }).strict().describe('当地民用钟表时辰，0 为 00:00–01:00，1 至 11 为 01:00–23:00 的两小时段，12 为 23:00–24:00。'),
    z.object({ kind: z.literal('unknown') }).strict(),
  ]),
  calendar: z.enum(['solar', 'lunar']).optional(), leapMonth: z.boolean().optional(),
  ...civilTimeZones,
  applyChinaDst: z.boolean().optional().describe('是否对 1986–1991 年中国历史夏令时期间的东八区钟表时间减 1 小时校正；与 timeZoneId 互斥。'),
  timeStandard: z.enum(['civil', 'true-solar']).optional(), longitude: longitude.optional(),
}).strict().refine(validTrueSolarLongitude, '真太阳时须提供经度；民用时间不接受经度');

export const baziZiHourRules = baziRulesSchema.pick({
  yearBoundary: true, solarTermMode: true, ziHourMode: true, nightZiStemMode: true,
}).optional();

export const baziBirthRange = z.object({
  start: isoTime.describe('范围起点，含；需带 UTC 偏移，精度为整秒。'), end: isoTime.describe('范围终点，不含；需带 UTC 偏移，最长两小时。'),
  ...civilTimeZones,
  timeStandard: z.enum(['civil', 'true-solar']).optional(), longitude: longitude.optional(),
  rules: baziZiHourRules.describe('从四柱反推传入的换年、交节、换日和晚子时起时干口径。'),
  pillars: z.object({ year: z.string().length(2), month: z.string().length(2), day: z.string().length(2), hour: z.string().length(2) }).strict().optional().describe('可选四柱反推来源，仅用于标准北京时间；整个范围须与来源一致。'),
}).strict().refine(({ start, end, timeStandard }) => {
  const a = parseWholeSecondIso(start), b = parseWholeSecondIso(end);
  return Number.isSafeInteger(a) && Number.isSafeInteger(b) && isBaziBirthRangeDuration(b - a, timeStandard);
}, '出生范围须为整秒、起点在前且不超过两小时的半开区间')
  .refine((value) => value.timeZoneId === undefined || value.timezone === undefined, '出生范围只能选择固定偏移或 IANA 时区')
  .refine(validTrueSolarLongitude, '真太阳时须提供经度；民用时间不接受经度')
  .refine((value) => !value.pillars || (value.timeZoneId === undefined && (value.timezone === undefined || value.timezone === 8) && value.timeStandard !== 'true-solar'), '四柱反推来源仅支持标准北京时间');

export const syncYearsSchema = z.object({
  startYear: integer(1900, 2100),
  endYear: integer(1900, 2100),
}).strict().refine((v) => v.endYear >= v.startYear && v.endYear - v.startYear <= 9, '流年同步范围须在 1 至 10 年之间。');

export const targetDateSchema = z.object({
  ...civilDate(2100),
}).strict().refine(({ year, month, day }) => z.iso.date().safeParse(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`).success, '目标公历日期不存在。');

export const comparisonPageSchema = z.object({ offset: z.number().int().min(0).optional(), limit: integer(1, 200).optional() }).strict().optional().describe('候选变化事实分页；默认从 0 开始，每页 100 条。');

export const mingGuaYearBoundary = z.enum(['lichun', 'lunar-new-year']).optional()
  .describe('八宅命卦年界。默认按立春瞬时，可对照农历新年（北京时间正月初一零点）。不改变八字年柱、玄空宅运及流年。');

export const measurementFields = {
  degree: z.number().min(0).max(360),
  northReference: z.enum(['unspecified', 'true', 'magnetic']).optional(),
  magneticDeclinationDegrees: z.number().min(-30).max(30).optional(),
  uncertaintyDegrees: z.number().min(0).max(45).optional(),
};

export const houseSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('mountain'), sitMountain: z.string().length(1) }).strict(),
  z.object({ kind: z.literal('measurement'), reading: z.enum(['sit', 'door-to-interior']), ...measurementFields }).strict(),
]);

export function validComparisonPage(input: { compareCandidates?: boolean; comparisonPage?: unknown }) {
  return input.compareCandidates !== false || input.comparisonPage === undefined;
}
