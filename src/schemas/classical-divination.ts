import { classicsPromptFields } from './shared';
import { z } from 'zod';
import { randomDivinationMethods } from '../core/random-methods';
import { castingPrompt, castLongitude, pointOrRange, scopeNames, solarLongitudeMessage, sunTimeStandard } from './divination-shared';
import { divinationRange, ianaZone, integer, isoTime, latitude, longitude, requiredQuestionBase, safeInteger, uniqueArray, uniqueSchools, utcOffset, validTrueSolarLongitude, } from './shared';

export const randomDivinationInput = z.object({
  ...requiredQuestionBase,
  methods: uniqueArray(z.array(z.enum(randomDivinationMethods)).min(1).max(randomDivinationMethods.length), '候选术数不能重复。').optional()
    .describe('可限定随机选择的术数；须已在当前服务启用。省略时使用已启用的全部可选术数。'),
}).strict().describe('明确要求随机选一种占法时使用；先选择已启用的术数，再按其默认方式起盘并返回完整结果。');

export const liuyaoInput = z.object({
  ...requiredQuestionBase, divinationTime: isoTime.optional(),
  range: divinationRange.optional().describe('不确定的起卦时间范围；所有分支使用同一次起卦结果。'),
  liuyao: z.object({
    method: z.enum(['time', 'manual', 'coins', 'yarrow']).optional().describe('默认 time：按时间戳确定性模拟三钱，并非线下实摇或按年月日时取数；manual 提供六爻值；coins 随机模拟或提交三钱结果；yarrow 随机模拟或提交蓍草分堆。'),
    yaos: z.array(integer(6, 9)).length(6).optional(),
    yarrowSplits: z.array(z.number().int().positive()).length(18).optional().describe('调用方提供的十八变左堆数；不提供时由程序模拟分堆。'),
    yarrowSplitSource: z.enum(['user-record', 'simulated', 'mixed']).optional().describe('十八变分堆的来源：手工记录、程序模拟或二者混合；随 yarrowSplits 一起提供。'),
    coinThrows: z.array(z.object({
      coins: z.array(z.union([z.literal(2), z.literal(3)])).length(3),
      total: z.union([z.literal(6), z.literal(7), z.literal(8), z.literal(9)]),
    }).strict()).length(6).optional().describe('调用方提供六次三钱结果；不提供时由程序模拟。'),
    timezoneOffsetMinutes: integer(-720, 840).optional().describe('民用时区偏移分钟数；默认 480。'),
    ziHourMode: z.enum(['23:00', '00:00']).optional().describe('早晚子时换日口径：默认 23:00（23点换日柱）；00:00 为0点换日柱。'),
    timeStandard: sunTimeStandard.describe('默认北京时间；true-solar 以经度校正日时，年月仍按实际瞬时。'),
    longitude: castLongitude,
  }).strict().refine(validTrueSolarLongitude, solarLongitudeMessage)
    .refine((value) => value.yarrowSplitSource === undefined || (value.method === 'yarrow' && value.yarrowSplits !== undefined),
      { path: ['yarrowSplitSource'], message: '蓍草分堆来源须随十八变分堆记录一起提供。' }).optional(),
  prompt: z.object({
    ...castingPrompt('liuyao').shape,
    liuyaoTemplate: z.enum(['general', 'ganqing', 'shiye', 'caifu', 'guaishen']).optional(),
  }).strict().optional(),
}).strict().refine(pointOrRange, '范围起卦不能同时提供单一起卦时间').describe('六爻单事占问：支持手工爻值、三钱、蓍草和起卦时间范围；默认时间起卦是时间戳确定性模拟，不代表实摇或传统年月日时取数。');

const noblemanDayNight = {
  dayNightMode: z.enum(['mao-you', 'sunrise-sunset']).optional().describe('默认卯至申为昼、酉至寅为夜；也可按实际占时与当地日出日落。'),
  latitude: latitude.optional().describe('仅日出日落分界可用，省略时使用北京参考纬度。'),
  longitude: longitude.optional().describe('真太阳时必填；日出日落分界可选，省略时使用北京参考经度。'),
};

function validNoblemanLongitude(value: { timeStandard?: string; dayNightMode?: string; longitude?: number }) {
  if (value.timeStandard === 'true-solar') return value.longitude !== undefined;
  return value.dayNightMode === 'sunrise-sunset' || value.longitude === undefined;
}

const validNoblemanLatitude = ({ dayNightMode, latitude }: { dayNightMode?: string; latitude?: number }) =>
  dayNightMode === 'sunrise-sunset' || latitude === undefined;
const singleCastTime = isoTime.optional().describe('实际起课时刻；省略时使用本次 currentTime。');
const guiRenTable = z.enum(['jia-wu-geng-chou-wei', 'jia-yang-wu-geng-niu']).optional()
  .describe('贵人起例口诀：默认 jia-wu-geng-chou-wei（甲戊庚牛羊）；jia-yang-wu-geng-niu 为古本甲羊戊庚牛。');
const noblemanLongitudeMessage = '真太阳时必须提供经度；仅真太阳时或日出日落分界接受经度。';

export const liurenInput = z.object({
  ...requiredQuestionBase, divinationTime: singleCastTime,
  range: divinationRange.optional(),
  liuren: z.object({
    timeStandard: sunTimeStandard.describe('默认北京时间；true-solar 以经度校正日时，节气和月将依据实际时刻。'),
    ...noblemanDayNight,
    shehaiMode: z.enum(['depth', 'meng-zhong-ji']).optional().describe('涉害默认深度优先；亦可先比所临地盘孟仲季。'),
    guiRenTable,
  }).strict().refine(validNoblemanLongitude, noblemanLongitudeMessage)
    .refine(validNoblemanLatitude, '仅日出日落分界接受纬度。').optional(),
  prompt: z.object({
    ...castingPrompt('liuren').shape,
    liurenTemplate: z.enum(['general', 'ganqing', 'shiye', 'caifu']).optional(),
  }).strict().optional(),
}).strict().refine(pointOrRange, '范围起课不能同时提供单一占时').describe('大六壬单事占问：按指定或当前时刻排四课三传，支持真太阳时及起课时间范围。');

export const jinkoujueInput = z.object({
  ...requiredQuestionBase, divinationTime: singleCastTime,
  range: divinationRange.optional(),
  jinkoujue: z.object({
    method: z.enum(['time', 'branch', 'number', 'random']).optional(),
    branch: z.enum(['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥']).optional(),
    number: integer(1, Number.MAX_SAFE_INTEGER).optional(),
    timeStandard: sunTimeStandard.describe('默认北京时间；true-solar 以经度校正日时，节气和月将依据实际时刻。'),
    ...noblemanDayNight,
    guiRenTable,
  }).strict().refine((value) => {
    const method = value.method ?? 'time';
    return method === 'branch' ? value.branch !== undefined && value.number === undefined
      : method === 'number' ? value.number !== undefined && value.branch === undefined
      : value.branch === undefined && value.number === undefined;
  }, '指定地分或数字起课时须提供对应参数，其他起课方式不接受地分或数字')
    .refine(validNoblemanLongitude, noblemanLongitudeMessage)
    .refine(validNoblemanLatitude, '仅日出日落分界接受纬度。').optional(),
  prompt: castingPrompt('jinkoujue').optional(),
}).strict().refine(pointOrRange, '范围起课不能同时提供单一占时').describe('金口诀单事占问：按时间、指定地分、数字或随机方式起课，支持真太阳时与起课时间范围。');

export function taiyiScopeMatches(chartScope: string, promptScope?: string) {
  return promptScope === undefined || scopeNames[chartScope] === promptScope;
}

export const taiyiInput = z.object({
  ...requiredQuestionBase,
  range: divinationRange.optional(),
  taiyi: z.object({
    scope: z.enum(['year', 'month', 'day', 'hour']).optional(),
    year: integer(1900, 2200).optional(),
    date: isoTime.optional().describe('月、日、时计的起局时刻；省略时使用本次 currentTime，按北京时间计算。'),
    ganZhi: z.string().length(2).optional().describe('可选本计干支；须与所选年份或日期一致。'),
    timeStandard: sunTimeStandard.describe('月、日、时计可选择真太阳时；年月节气及阴阳遁仍按实际瞬时。'),
    longitude: castLongitude,
  }).strict().refine((value) => (value.scope ?? 'year') === 'year' ? value.year !== undefined && value.date === undefined && value.timeStandard === undefined && value.longitude === undefined : value.year === undefined, '年计须提供 year，不接受 date 或时间口径；月、日、时计不接受 year')
    .refine(validTrueSolarLongitude, solarLongitudeMessage),
  prompt: castingPrompt('taiyi').optional(),
}).strict().refine((value) => taiyiScopeMatches(value.taiyi.scope ?? 'year', value.prompt?.scope), '提示词时间范围与太乙计式不一致')
  .refine((value) => !value.range || ((value.taiyi.scope ?? 'year') !== 'year' && !value.taiyi.date), '范围起局仅支持月、日、时计，不能同时提供单一日期').describe('太乙神数：按年、月、日、时计排盘；年计须提供年份，月日时计支持起局时间范围。');

export const wuyunInput = z.object({
  ...requiredQuestionBase,
  wuyun: z.object({
    year: integer(1, 9999).optional().describe('公历年；按该年年中对应的年柱计算。'),
    yearGanZhi: z.string().trim().length(2).optional().describe('年干支；与年份至少提供一项，同时提供时须一致。'),
  }).strict().refine((value) => value.year !== undefined || value.yearGanZhi !== undefined, '必须提供公历年份或年干支'),
  prompt: castingPrompt('wuyun-liuqi')
    .refine((value) => value.scope === undefined || value.scope === 'yearly', '五运六气只支持年度分析范围').optional(),
}).strict().describe('五运六气：按公历年份或年干支计算年度五运、六气与司天在泉。');

export const huangjiInput = z.object({
  ...requiredQuestionBase,
  range: divinationRange.optional(),
  huangji: z.discriminatedUnion('mode', [
    z.object({ mode: z.literal('year'), year: safeInteger.refine((value) => value !== 0, '通行公元纪年没有公元 0 年') }).strict(),
    z.object({ mode: z.literal('datetime'), date: isoTime.optional().describe('实际起盘时刻，须包含时区偏移；范围起盘不提供单一时刻。'),
      timeStandard: sunTimeStandard, longitude: castLongitude,
    }).strict().refine(validTrueSolarLongitude, solarLongitudeMessage),
    z.object({ mode: z.literal('coordinate'), epochYear: safeInteger, year: safeInteger.optional(), elapsedYears: safeInteger.min(0).optional() }).strict()
      .refine((value) => (value.year === undefined) !== (value.elapsedYears === undefined), '自定义纪元须且只能提供目标年坐标或已过年数'),
    z.object({
      mode: z.literal('six-day'), dateTime: z.string().min(1).max(100),
      calendarModel: z.enum(['six-day-seven-part', 'six-day-explicit-epoch']),
      epochDateTime: z.string().min(1).max(100).optional(),
      timezone: utcOffset, timeZoneId: z.string().min(1).max(100).optional(),
    }).strict().refine((value) => value.calendarModel === 'six-day-explicit-epoch' ? value.epochDateTime !== undefined : value.epochDateTime === undefined, '显式历元模型须提供 epochDateTime；现代比例模型不接受该字段'),
    z.object({
      mode: z.literal('reference'), table: z.enum(['sound-rhythm', 'animal-plant', 'historical-era']),
      shiIndex: integer(2149, 2208).optional(),
    }).strict().refine((value) => value.table === 'historical-era' ? value.shiIndex !== undefined : value.shiIndex === undefined, '历史纪年表须提供经辰序号，其他资料表不接受经辰序号'),
  ]),
  prompt: castingPrompt('huangji-jingshi')
    .refine((value) => value.scope === undefined || value.scope === 'cycle', '皇极经世仅支持周期分析范围').optional(),
}).strict().refine((value) => value.huangji.mode !== 'reference' || !value.prompt || Object.keys(value.prompt).length === 0, '资料表查询不接受排盘主题、流派或时间范围选项')
  .refine((value) => value.huangji.mode === 'datetime' ? Boolean(value.range) !== Boolean(value.huangji.date) : !value.range, '年月日时模式须且只能提供单一时刻或范围；其他模式不接受范围').describe('皇极经世：计算值年、年月日时、自定义纪元或六日逐爻，也可查询固定资料表。');

export const xiaoliurenInput = z.object({
  ...requiredQuestionBase, divinationTime: isoTime.optional(),
  range: divinationRange.optional().describe('不确定的起课时间范围；按节气、换日与时辰分界切分候选分支。'),
  xiaoliuren: z.object({
    rule: z.enum(['common', 'duoneng']).optional().describe('common 为通行掌诀；duoneng 按《多能鄙事》月宫下一宫起初一。'),
    ziHourMode: z.enum(['00:00', '23:00']).optional().describe('晚子时（23:00–24:00）换日口径：默认 00:00（民用零点换日）；23:00 为晚子时换入次日农历日期。'),
    leapMonthMode: z.enum(['same', 'next', 'split-15']).optional().describe('农历闰月折算口径：默认 same（闰月沿用同名月序）；next 为按下一月算；split-15 为前十五日按本月、十五日后按下月。'),
    numbers: z.tuple([z.number().int().positive(), z.number().int().positive(), z.number().int().positive()]).optional().describe('三数起课法：提供三个正整数直接起月宫、日宫、时宫。'),
    timeStandard: sunTimeStandard.describe('默认北京时间；true-solar 以经度校正日时、农历日与时辰。'),
    longitude: castLongitude,
  }).strict().refine(validTrueSolarLongitude, solarLongitudeMessage).optional(),
  prompt: castingPrompt('xiaoliuren').optional(),
}).strict().refine(pointOrRange, '范围起课不能同时提供单一起课时间').describe('小六壬占问：按指定或当前时刻（或三数活起）起课，支持通行或多能鄙事口径、晚子时换日、闰月折算与起课时间范围。');

export const meihuaInput = z.object({
  ...requiredQuestionBase, divinationTime: isoTime.optional(),
  range: divinationRange.optional().describe('不确定的起卦时间范围；按节气、换日与时辰分界切分候选分支。'),
  meihua: z.object({
    method: z.enum(['time', 'number', 'sound', 'character', 'direction', 'random']).optional().describe('时间、数字、声音、文字、方位物象或随机起卦；默认时间起卦。'),
    number: z.number().int().positive().optional().describe('数字起卦时提供正整数。'), soundCount: z.number().int().positive().optional().describe('声音起卦时提供声音次数。'),
    characterText: z.string().min(1).max(200).optional().describe('文字起卦原文；按 Unicode 字符计数。'), characterCount: integer(1, 100).optional().describe('未提供原文时可提供字数；一字提供左右笔画，二至三字提供逐字笔画，四至十字提供传统声数。'),
    characterTones: z.array(integer(1, 4)).max(100).optional().describe('传统平、上、去、入声数 1–4，不等同于普通话四声。'),
    characterStrokeCounts: z.array(z.number().int().positive()).max(100).optional(),
    characterLeftStrokes: z.number().int().positive().optional(), characterRightStrokes: z.number().int().positive().optional(),
    direction: z.enum(['northwest', 'west', 'south', 'east', 'southeast', 'north', 'northeast', 'southwest']).optional(),
    objectType: z.enum(['heaven', 'lake', 'fire', 'thunder', 'wind', 'water', 'mountain', 'earth']).optional(),
    timeStandard: sunTimeStandard.describe('默认北京时间；true-solar 以经度校正日时、农历日与时辰取数，年月仍按实际瞬时。'),
    longitude: castLongitude,
    ziHourMode: z.enum(['23:00', '00:00']).optional().describe('晚子时（23:00–24:00）换日口径：默认 23:00（子初换入次日农历年月日，与次日子时一致）；00:00 为民用零点换日（保留当日农历年月日）。'),
  }).strict().refine(validTrueSolarLongitude, solarLongitudeMessage).optional(),
  prompt: castingPrompt('meihua').optional(),
}).strict().refine(pointOrRange, '范围起卦不能同时提供单一起卦时间').describe('梅花易数占问：按时间、数字、声音、文字、方位物象、随机方式或起卦时间范围起卦。');

export function qimenScopeMatches(chartScope: string, promptScope?: string) {
  return !promptScope || !Object.values(scopeNames).includes(promptScope) || scopeNames[chartScope] === promptScope;
}

export const qimenInput = z.object({
  ...requiredQuestionBase, divinationTime: isoTime.optional(),
  range: divinationRange.optional(),
  qimen: z.object({
    method: z.enum(['zhuanpan', 'feipan']).optional(),
    feipanMode: z.enum(['star-only', 'all-fly']).optional().describe('飞盘细分子口径（仅 method=feipan 适用）：默认 star-only（九星飞宫、八门八神环转）；all-fly 为九星、八门、九神皆按洛书九宫飞布。'),
    scope: z.enum(['hour', 'day', 'month', 'year']).optional().describe('hour、day、month、year 分别是时家、日家、月家、年家。'),
    juMethod: z.enum(['chaibu', 'zhirun', 'maoshan']).optional().describe('拆补、置闰或茅山道人法，仅时家和日家可选。'),
    centerPalace: z.enum(['kun2', 'yang-gen8-yin-kun2']).optional().describe('中五宫寄宫口径：默认 kun2（一律寄坤二）；yang-gen8-yin-kun2 为阳遁寄艮八、阴遁寄坤二。'),
    timeStandard: z.enum(['beijing', 'civil', 'true-solar']).optional().describe('默认北京时间；civil 使用指定时区；true-solar 使用经度校正日、时干支，节气仍按真实瞬时确定。'),
    longitude: castLongitude,
    timezone: z.number().min(-12).max(14).refine((value) => Math.abs(value * 60 - Math.round(value * 60)) < 1e-8, '时区偏移须精确到整分钟。').optional().describe('civil 模式可指定固定 UTC 偏移小时，与 timeZoneId 二选一。'),
    timeZoneId: ianaZone.describe('civil 模式可指定 IANA 时区，自动处理夏令时，与 timezone 二选一。'),
  }).strict().refine((value) => !value.feipanMode || value.method === 'feipan', 'feipanMode 仅适用于飞盘法（method=feipan）')
    .refine((value) => !value.juMethod || !['month', 'year'].includes(value.scope ?? 'hour'), '月家和年家不能指定拆补或置闰')
    .refine(validTrueSolarLongitude, '真太阳时必须提供经度；其他口径不接受经度')
    .refine((value) => value.timeStandard === 'civil' ? (value.timezone !== undefined) !== (value.timeZoneId !== undefined) : value.timezone === undefined && value.timeZoneId === undefined, 'civil 模式需要且只能提供 timezone 或 timeZoneId；其他口径不接受时区参数').optional(),
  prompt: castingPrompt('qimen').optional(),
}).strict().refine((value) => qimenScopeMatches(value.qimen?.scope ?? 'hour', value.prompt?.scope), '提示词时间范围与奇门盘层级不一致')
  .refine(pointOrRange, '范围起局不能同时提供单一占时').describe('奇门遁甲时局：按年、月、日、时及转盘或飞盘排局，支持地方时、真太阳时和时间范围。');

export const horaryInput = z.object({
  ...requiredQuestionBase,
  divinationTime: isoTime.optional().describe('起卦时刻（须带 UTC 偏移）；省略时使用本次 currentTime。'),
  horary: z.object({
    latitude: latitude.optional().describe('起卦地点纬度，默认北京 39.9042。'),
    longitude: longitude.optional().describe('起卦地点经度（东正西负），默认北京 116.4074。'),
    timezone: utcOffset.describe('起卦地点固定 UTC 偏移小时。'),
    timeZoneId: ianaZone.describe('起卦地点 IANA 时区，用于确定日出所属的民用星期。'),
    quesitedHouse: integer(1, 12).optional().describe('事体对应本义或转宫宫位（1~12宫），默认第7宫（合作/伴侣/对手）。'),
    houseSystem: z.enum(['regiomontanus', 'alcabitius', 'whole_sign']).optional().describe('宫位制：默认 regiomontanus（雷格蒙塔努斯古典卜卦标准制）。'),
    termsMode: z.enum(['egyptian', 'ptolemaic']).optional().describe('界主星（Terms）流派：egyptian 为希腊化埃及界（默认），ptolemaic 为托勒密界（William Lilly 体系常用）。'),
  }).strict().refine((value) => value.timezone === undefined || value.timeZoneId === undefined, '地点时区只能指定 timezone 或 timeZoneId 之一。').optional(),
  prompt: z.object({
    schools: uniqueSchools(['lilly', 'modern-horary']).optional(),
    ...classicsPromptFields('horary'),
  }).strict().optional(),
}).strict().describe('古典卜卦占星（William Lilly 体系）：以 Regiomontanus 宫位与古典七星计算审盘警示、合根性、月亮空亡、尊贵接纳、入出相与光线传递/收集。');
