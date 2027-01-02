import { astrolabeIndependentInput } from './astro-natal';
import { qizhengInput } from './eastern-natal';
import { instantChartTypes, instantSchoolApplies, instantSchoolIds } from '../systems/shared/instant-schools';
import { instantZiweiRules, natalFocusRules } from './natal-rules';
import { z } from 'zod';
import schoolGuidesB from '../prompt/schools/b.json';
import { normalizeTrigram } from '../systems/zhouyi-text';
import { normalizeNumberEnergyInput, validateNumberEnergyInput } from '../core/number-energy-input';
import {
  base, baziBirth, baziBirthRange, baziZiHourRules, calendarClock, civilTimeZones, integer, latitude,
  longitude, requiredQuestionBase, uniqueArray, uniqueSchools, wholeSecondIso,
} from './shared';

export const zhouyiInput = z.object({
  ...base,
  prompt: z.strictObject({
    schools: uniqueSchools(Object.keys(schoolGuidesB.zhouyi) as Array<keyof typeof schoolGuidesB.zhouyi>).optional(),
  }).optional(),
  query: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('hexagram'), id: integer(1, 64).optional(), name: z.string().trim().min(1).max(12).optional(),
      line: integer(1, 6).optional().describe('仅返回指定爻位，从初爻到上爻依次为 1–6。'),
      movingLines: uniqueArray(z.array(integer(1, 6)).max(6), '动爻不能重复。').optional()
        .describe('按朱熹变占取辞。初爻为 1，上爻为 6，空数组为静卦。与单爻查阅 line 互斥。')
        .meta({ uniqueItems: true }),
    }).strict()
      .refine((value) => (value.id === undefined) !== (value.name === undefined), '卦序与卦名须且只能提供一项。')
      .refine((value) => value.line === undefined || value.movingLines === undefined, '指定爻位与变占不能同时使用。')
      .meta({ oneOf: [{ required: ['id'] }, { required: ['name'] }], not: { required: ['line', 'movingLines'] } }),
    z.object({ kind: z.literal('search'), text: z.string().trim().min(1).max(50), offset: integer(0, 64).optional(), limit: integer(1, 20).optional() }).strict(),
    z.object({
      kind: z.literal('wings'),
      wing: z.string().trim().min(1).max(20).optional().describe('十翼篇名，如：文言传、系辞上传、系辞下传、说卦传、序卦传、杂卦传（亦支持简称如“文言”“说卦”）。'),
      chapter: z.string().trim().min(1).max(20).optional().describe('章节名，如：乾文言、坤文言、第一章、上经、全篇。'),
      trigram: z.string().trim().min(1).max(8).refine((value) => normalizeTrigram(value) !== null, '须为有效的八卦名或别名。').optional().describe('八卦名乾、坤、震、巽、坎、离、艮、兑，接受常用别名、卦符与卦字后缀。'),
      text: z.string().trim().min(1).max(50).optional().describe('按十翼原文关键词检索。'),
      offset: integer(0, 100).optional(),
      limit: integer(1, 50).optional(),
    }).strict(),
  ]),
}).strict().describe('查询周易六十四卦的卦辞、彖辞、大象、爻辞、小象与乾坤用辞，按原文检索，或以 query.kind=wings 检索《文言》《系辞》《说卦》《序卦》《杂卦》十翼原文。');

const explicitCalendarZone = { anyOf: [{ required: ['timezone'] }, { required: ['timeZoneId'] }] };

export const calendarInput = z.object({
  ...base,
  calendar: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('lunar-conversion'), from: z.enum(['solar', 'lunar']),
      year: integer(1900, 2100), month: integer(1, 12), day: integer(1, 31), leapMonth: z.boolean().optional(),
    }).strict().refine(value => value.from === 'lunar' ? value.day <= 30 : value.year >= 1901 && !value.leapMonth,
      '公历支持 1901 至 2100 年。农历日期最多为三十，只有农历可选闰月。')
      .meta({ anyOf: [
        { properties: { from: { const: 'solar' }, year: { minimum: 1901 }, leapMonth: { const: false } } },
        { properties: { from: { const: 'lunar' }, day: { maximum: 30 } } },
      ] }).describe('按东八区历日双向对照排盘历表和香港天文台。范围以公历 1901 至 2100 年为准。'),
    z.object({ kind: z.literal('solar-term'), year: integer(1900, 2200), index: integer(0, 23).optional().describe('单个节气索引；0 是序列起点冬至，通常位于上一公历年。省略时返回公历年份的 24 个节气。') }).strict()
      .refine((value) => value.index !== undefined || value.year <= 2199, '全年节气仅支持 1900 至 2199 年。')
      .meta({ anyOf: [{ required: ['index'] }, { properties: { year: { maximum: 2199 } } }] }),
    z.object({ kind: z.literal('moon-phase'), at: wholeSecondIso('月相时刻须精确到整秒。') }).strict(),
    z.object({ kind: z.literal('time-scales'), time: calendarClock
      .refine((value) => value.timezone !== undefined || value.timeZoneId !== undefined, '时间尺度须提供固定时区或 IANA 时区。')
      .meta(explicitCalendarZone) }).strict(),
    z.object({ kind: z.literal('true-solar'), birth: calendarClock.extend({ calendar: z.enum(['solar', 'lunar']).optional(), leapMonth: z.boolean().optional() }).strict(), longitude }).strict(),
    z.object({ kind: z.literal('solar-illumination'), time: calendarClock
      .refine((value) => value.timezone !== undefined || value.timeZoneId !== undefined, '太阳光照须提供固定时区或 IANA 时区。')
      .meta(explicitCalendarZone), latitude, longitude }).strict(),
  ]),
}).strict().describe('历法与天文资料：公农历互查、节气、月相、时间尺度、真太阳时和太阳光照。');

export const instantInput = z.object({
  ...requiredQuestionBase,
  type: z.enum(instantChartTypes).describe('按同一即时起盘，结果不代表个人出生盘。'),
  at: wholeSecondIso('起盘时刻须精确到整秒。').optional().describe('不填则采用调用当刻的整秒。'),
  timeStandard: z.enum(['beijing', 'true-solar']).optional(),
  observer: z.object({ longitude, latitude: latitude.optional(),
    ...civilTimeZones, locationName: z.string().trim().min(1).max(100).optional(),
  }).strict().refine((value) => value.timezone !== undefined || value.timeZoneId !== undefined, '观测地点须提供固定时区或 IANA 时区。').optional(),
  astroOptions: astrolabeIndependentInput.shape.options,
  qizhengOptions: qizhengInput.shape.options,
  baziRules: natalFocusRules.optional(),
  ziweiRules: instantZiweiRules.optional(),
  prompt: z.object({ schools: uniqueSchools(instantSchoolIds).optional().describe('八字用 ziping、tiaohou，紫微用 sanhe、feixing，合盘可并选。星盘用 western-classical、western-modern，七政用 guolao、qintang。') }).strict().optional(),
}).strict().refine((value) => value.timeStandard !== 'true-solar' || !!value.observer, '真太阳时须提供观测地点。')
  .refine((value) => !['astrolabe', 'qizheng'].includes(value.type) || value.observer?.latitude !== undefined, '西洋星盘和七政四余即时盘须提供观测地点的经纬度与时区。')
  .refine((value) => !value.prompt?.schools?.some(id => !instantSchoolApplies(value.type, id)), { message: '解读流派须与即时盘类型匹配。', path: ['prompt', 'schools'] })
  .refine(value => !value.astroOptions || value.type === 'astrolabe', { path: ['astroOptions'], message: '星盘参数仅适用于西洋即时盘。' })
  .refine(value => !value.qizhengOptions || value.type === 'qizheng', { path: ['qizhengOptions'], message: '七政参数仅适用于七政即时盘。' })
  .refine((value) => !value.baziRules || ['bazi', 'bazi-ziwei'].includes(value.type), '八字规则仅适用于八字即时盘。')
  .refine((value) => !value.ziweiRules || ['ziwei', 'bazi-ziwei'].includes(value.type), '排星算法仅适用于紫微即时盘。')
  .describe('即时起盘：按当前或指定时刻计算，不是个人出生盘。');

export const numberEnergyInput = z.object({
  ...requiredQuestionBase,
  value: z.string().max(256, '号码原始长度不能超过 256 个字符。').superRefine((value, ctx) => {
    const error = validateNumberEnergyInput(normalizeNumberEnergyInput(value));
    if (error) ctx.addIssue({ code: 'custom', message: error });
  }).describe('号码或数字字母串；去掉空白与连字符后须为 1 至 64 位，并保留原始标记。'),
  purpose: z.enum(['phone', 'plate', 'general']).optional().describe('手机号、车牌或一般编号；默认一般编号。'),
  prompt: z.object({
    topicId: z.literal('general').optional(), subtopicId: z.literal('number-energy').optional(), scope: z.literal('custom').optional(),
    schools: uniqueSchools(['bagua-pairs', 'numerology-80']).optional(),
  }).strict().optional(),
}).strict().describe('数字能量：后天卦数、八宅变卦、夹数和八十数理，作为传统民俗取象。');

export const baziReverseInput = z.object({
  ...base,
  pillars: z.object({ year: z.string().trim().length(2), month: z.string().trim().length(2), day: z.string().trim().length(2), hour: z.string().trim().length(2) }).strict().describe('完整年、月、日、时四柱；须符合五虎遁与五鼠遁。'),
  startYear: integer(1, 2100).describe('查询的公历起始年，包含。'),
  endYear: integer(1, 2100).describe('查询的公历结束年，包含。'),
  longitude: longitude.optional().describe('可选出生地经度（东正西负）；提供时按真太阳时反推对应的北京时间范围。'),
  applyChinaDst: z.boolean().optional().describe('可选标注 1986–1991 年中国历史夏令时期间对应的拨快 1 小时民用钟表范围。'),
  rules: baziZiHourRules,
}).strict().refine((value) => value.startYear <= value.endYear, '起始年不能晚于结束年')
  .describe('从四柱反推公历候选时间范围；默认按标准北京时间和 23 点换日，可选按出生地经度真太阳时反推或标注中国历史夏令时。');

export const characterQueryInput = z.object({
  ...requiredQuestionBase,
  query: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('text'), text: z.string().max(128, '查询文字不能超过 128 个字符。').trim().min(1).refine((value) => [...value].length <= 20 && [...value].every((char) => /\p{Script=Han}/u.test(char)), '请输入 1 至 20 个汉字'), includeReferences: z.boolean().optional().describe('是否加载收录的康熙字典原文；默认加载。') }).strict(),
    z.object({ kind: z.literal('search'), strokes: integer(1, 64).optional(), strokesMin: integer(1, 64).optional(), strokesMax: integer(1, 64).optional(), wuxing: z.enum(['金', '木', '水', '火', '土']).optional(), radical: z.string().trim().min(1).max(8).optional(), pinyin: z.string().trim().min(1).max(20).optional(), commonOnly: z.boolean().optional(), offset: integer(0, 10000).optional(), limit: integer(1, 100).optional() }).strict(),
  ]),
}).strict().describe('查询汉字字形、笔画、释义和收录的字典原文，或按笔画、五行及拼音筛选。');

const namingSchools = uniqueSchools(['wuge', 'sancai', 'yinxingyi', 'mingli']).optional();
const namingElements = uniqueArray(z.array(z.enum(['金', '木', '水', '火', '土'])).max(5), '五行不能重复');
const namingBirth = baziBirth.optional().describe('可选出生资料；缺失时辰须明确标为 unknown，结果保留条件候选。');

export const chineseNameInput = z.object({
  ...requiredQuestionBase, fullName: z.string().trim().min(2).max(8),
  surnameLength: z.union([z.literal(1), z.literal(2)]).optional(), preferredElements: namingElements.optional(), birth: namingBirth, birthRange: baziBirthRange.optional(),
  baziRules: natalFocusRules.optional(),
  prompt: z.object({ schools: namingSchools, topicId: z.literal('general').optional(), subtopicId: z.literal('name-analysis').optional(), scope: z.enum(['natal', 'event', 'custom']).optional() }).strict().optional(),
}).strict().refine((value) => !value.baziRules || !!value.birth || !!value.birthRange, '八字规则需要出生资料。').refine((value) => !value.birth || !value.birthRange, '出生资料与出生范围不能同时提供').describe('姓名字形、五格三才和数理分析；可结合用户指定五行或出生资料。');

export const chineseNamingInput = z.object({
  ...requiredQuestionBase, surname: z.string().trim().min(1).max(4),
  gender: z.enum(['male', 'female', 'general']).optional(), givenNameLength: z.union([z.literal(1), z.literal(2)]).optional(),
  preferredElements: namingElements.optional(), preferredCharacters: z.string().trim().max(100).optional(), forbiddenCharacters: z.string().trim().max(100).optional(),
  generationCharacter: z.string().trim().max(2).optional(), generationPosition: z.enum(['first', 'second']).optional(),
  limit: integer(1, 50).optional(), birth: namingBirth, birthRange: baziBirthRange.optional(),
  baziRules: natalFocusRules.optional(),
  prompt: z.object({ schools: namingSchools, topicId: z.literal('general').optional(), subtopicId: z.literal('naming').optional(), scope: z.enum(['natal', 'event', 'custom']).optional() }).strict().optional(),
}).strict().refine((value) => !value.baziRules || !!value.birth || !!value.birthRange, '八字规则需要出生资料。').refine((value) => !value.birth || !value.birthRange, '出生资料与出生范围不能同时提供').describe('依姓氏、偏好、忌用字和辈分字生成候选，并计算五格与三才。');
