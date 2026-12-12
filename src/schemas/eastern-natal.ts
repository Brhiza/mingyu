import { z } from 'zod';
import { parseWholeSecondIso } from '../core/whole-second-iso';
import { baziBirth, baziBirthRange, civilClock, civilDate, civilTimeZones, comparisonPageSchema, detailMode, gender, hasBirthZone, houseSchema, classicsPromptFields, integer, isoTime, latitude, longitude, optionalGender, optionalName, optionalSecondClock, requiredQuestionBase, syncYearsSchema, targetDateSchema, uniqueArray, uniqueSchools, utcOffset, validComparisonPage, validTrueSolarLongitude, wholeSecondIso, } from './shared';
import { astrolabeIndependentInput } from './astro-natal';
import { PROMPT_CATALOG as promptCatalog } from '../prompt/prompt-catalog';
import { baziTopicIds, baziSchoolIds } from '../systems/bazi/prompt-options';
import { SYNASTRY_RELATIONSHIP_VALUES } from '../systems/focus-presets';

const qizhengPrompt = z.object({
  topicId: z.enum(['general', 'relationship', 'career', 'wealth', 'health', 'family', 'academic', 'timing']).optional(),
  subtopicId: z.string().trim().min(1).max(50).optional(),
  scope: z.enum(['natal', 'full', 'yearly', 'monthly', 'daily']).optional(),
  eventDetail: z.enum(['summary', 'full']).optional(),
  schools: uniqueSchools(['guolao', 'qintang']).optional(),
  ...classicsPromptFields('qizheng'),
  includeStarMeanings: z.boolean().optional().describe('附加项目整理的十一曜传统取象参考；未经古籍原文校核。'),
}).strict().optional();

const qizhengBirth = z.object({
  ...civilDate(2200),
  ...optionalSecondClock,
  latitude, longitude,
  ...civilTimeZones,
  timeStandard: z.enum(['civil', 'true-solar']).optional(),
}).strict().refine(hasBirthZone, '需要明确固定时区或 IANA 时区。');

const qizhengFlow = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('year'), year: integer(1900, 2200) }).strict().describe('年度取立春交节瞬时。'),
  z.object({ kind: z.literal('month'), year: integer(1900, 2200), month: integer(1, 12) }).strict().describe('月度取当地 15 日正午。'),
  z.object({ kind: z.literal('day'), ...civilDate(2200),
    clock: z.object({ ...optionalSecondClock }).strict().optional(),
    timezone: utcOffset.describe('仅 IANA 时区存在回拨歧义时用于选择流曜时刻的偏移。') }).strict().describe('日度默认当地正午，可显式指定时分秒。'),
  z.object({ kind: z.literal('instant'), at: wholeSecondIso('流曜时刻须为整秒') }).strict(),
]);

const qizhengOptions = z.object({
  mingGongMethod: z.enum(['mao-palace', 'ascendant']).optional().describe('命宫推算口径：默认 mao-palace（传统太阳加生时顺数至卯安命）；ascendant 为按出生地地平真上升点（ASC）定命宫与命度。'),
  nodeModel: z.enum(['true', 'mean']).optional().describe('罗睺/计都交点模型：默认 true（真月交点）；mean 为 Moshier 平均月交点。'),
}).strict().optional();

const qizhengTimingInput = z.strictObject({
  ...requiredQuestionBase,
  birth: qizhengBirth,
  gender: optionalGender.describe('与 flow 同时提供时计算小限与年分；缺少时仅计算流曜。'),
  flow: qizhengFlow.optional(),
  periodEvents: z.boolean().optional(),
  options: qizhengOptions,
}).refine(({ gender, flow }) => !gender || !!flow, '性别用于行限，须同时提供 flow。')
  .refine(({ periodEvents, flow }) => !periodEvents || !!flow, '周期事件需要提供流曜时点。');

const validQizhengFlowZone = ({ flow, birth }: z.output<typeof qizhengTimingInput>) =>
  flow?.kind !== 'day' || flow.timezone === undefined || !!birth.timeZoneId;
const qizhengFlowZoneMessage = '流曜 timezone 仅用于选择 IANA 时区回拨时刻。';

export const qizhengInput = qizhengTimingInput.safeExtend({
  periodEvents: qizhengTimingInput.shape.periodEvents
    .describe('选择流曜时可启用周期事件扫描；Worker 年度扫描支持已有预计算的 1900–2100 立春年，其他年份可在浏览器和本地 CLI/MCP 实时计算。'),
  prompt: qizhengPrompt,
}).refine(validQizhengFlowZone, qizhengFlowZoneMessage)
  .describe('七政四余预览：本命、指定时点流曜、行限及可选周期事件。');

export const qizhengRangeInput = qizhengTimingInput.safeExtend({
  flow: qizhengTimingInput.shape.flow.describe('可选指定流曜时点；逐秒比较本命候选对应的流曜与行限。'),
  periodEvents: qizhengTimingInput.shape.periodEvents
    .describe('逐候选扫描流曜周期事件，启用时每页默认 1 秒，最多 4 秒；Worker 年度扫描每页最多 2 秒，月度扫描请在本地运行。'),
  range: z.strictObject({
    start: wholeSecondIso('起点须为整秒。'),
    end: wholeSecondIso('终点须为整秒，不包含终点。'),
    cursor: z.number().int().min(0).optional().describe('从起点开始的秒数；使用上一页 nextCursor 续取。'),
    pageSize: integer(1, 30).optional().describe('每页计算的秒数；通常默认 30，启用周期事件时默认 1、最多 4。'),
  }),
  prompt: qizhengPrompt,
}).refine(({ periodEvents, range }) => !periodEvents || (range.pageSize ?? 1) <= 4, '周期事件扫描每页最多 4 秒。')
  .refine(validQizhengFlowZone, qizhengFlowZoneMessage)
  .describe('七政四余出生范围：逐秒分页比较本命和指定时点流曜，终点不含，最多两小时。');

const ymdString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式须为 YYYY-MM-DD。');

const dailyRangeSchema = z.union([
  z.object({
    startDate: ymdString.describe('流日起始日期（YYYY-MM-DD）。'),
    endDate: ymdString.describe('流日结束日期（YYYY-MM-DD），单次最多 31 天。'),
  }).strict(),
  z.object({
    preset: z.literal('week'),
    anchorDate: ymdString.optional().describe('整周流日起始日（YYYY-MM-DD，省略时默认从今天起算7天）。'),
  }).strict(),
  z.object({
    preset: z.literal('month'),
    year: integer(1900, 2100).optional().describe('整月流日年份（省略时取 anchorDate 或当前年）。'),
    month: integer(1, 12).optional().describe('整月流日月份 1–12（省略时取 anchorDate 或当前月）。'),
    anchorDate: ymdString.optional().describe('整月流日锚定日期（YYYY-MM-DD）。'),
  }).strict(),
]).describe('可选手动流日区间：支持自定义 1–31 天（startDate/endDate）、整周 7 天（preset: week）或整月 28–31 天（preset: month）。');

const ziweiTopics = z.enum(['life', 'destiny', 'relationship', 'relationship-push', 'relationship-decision', 'children', 'career-wealth', 'job-change', 'startup-partnership', 'investment-partnership', 'recent', 'family', 'home-move', 'settle-relocate', 'social', 'emotion', 'health', 'study', 'study-advance', 'exam-landing', 'reconciliation-decision', 'growth', 'talent', 'chat']);
const ziweiSchoolIds = ['sanhe', 'feixing', 'sihua', 'zhongzhou'] as const;
const ziweiSchools = uniqueSchools(ziweiSchoolIds);

export const ziweiIndependentInput = z.object({
  ...requiredQuestionBase,
  birth: baziBirth,
  gender: gender,
  referenceTime: isoTime.optional().describe('运限参考瞬时；按出生地时区转换为当地日期与时辰。'),
  includeTimeline: z.boolean().optional().describe('是否附带十二大限时间线；默认 false。'),
  dailyRange: dailyRangeSchema.optional(),
  rules: z.object({
    algorithm: z.enum(['default', 'zhongzhou', 'beipai']).optional().describe('安星流派：default 为通行全书版，zhongzhou 为中州派，beipai 为北派飞星精简。'),
    mutagenSchool: z.enum(['default', 'zhongzhou', 'zhanyan', 'quanshu', 'tianfu']).optional().describe('四化口诀流派：default 为通行/飞星主流，zhongzhou 为王亭之中州派（戊贪阴阳机、庚阳武府同、壬梁紫府武），zhanyan 为占验四化（庚阳武同相），quanshu 为《全书》古法，tianfu 为天府化科派。'),
    brightnessSchool: z.enum(['default', 'quanshu', 'zhongzhou']).optional().describe('庙旺表流派：default 为现行标准表，quanshu 为《紫微斗数全书·星垣论》校勘口径，zhongzhou 为王亭之中州星表口径。'),
    kuiYueMode: z.enum(['default', 'quanshu']).optional().describe('魁钺安星法：default 为通用（辛年魁午钺寅），quanshu 为《全书》古本异说（辛年魁寅钺午）。'),
    shangShiMode: z.enum(['auto', 'fixed', 'zhongzhou']).optional().describe('天伤天使安星法：auto 随安星流派（中州阴男阳女互换，其余固定），fixed 固定天伤仆役/天使疾厄，zhongzhou 强制阴男阳女互换。'),
    fixLeap: z.boolean().optional(),
    leapMonthMode: z.enum(['split-15', 'same', 'next']).optional().describe('闰月折算口径：split-15 为十五日前按本月、后按下月（默认），same 为沿用本月，next 为闰月全按次月处理。'),
    plateType: z.enum(['heaven', 'earth', 'human']).optional().describe('天地人三盘：heaven 为天盘（命宫立极，默认），earth 为地盘（身宫立极），human 为人盘（福德宫立极）。'),
    tianmaMode: z.enum(['year', 'month']).optional().describe('天马起法：year 为按生年地支起年马（默认），month 为按生月地支起月马。'),
    yearDivide: z.enum(['normal', 'exact']).optional(),
    horoscopeDivide: z.enum(['normal', 'exact']).optional(),
    ageDivide: z.enum(['normal', 'birthday']).optional().describe('虚岁/小限年龄分界口径：normal 为按农历新年换岁（默认），birthday 为按公历出生日换岁。'),
    dayDivide: z.enum(['current', 'forward']).optional(),
  }).strict().optional(),
  prompt: z.object({
    scope: z.enum(['origin', 'full', 'decadal', 'yearly', 'monthly', 'daily', 'hourly', 'age']).optional(),
    topic: ziweiTopics.optional(),
    schools: ziweiSchools.optional(),
    ...classicsPromptFields('ziwei'),
    candidateIndex: integer(0, 200).optional().describe('出生时间不确定时选择一个候选，省略时比较全部候选。'),
  }).strict().optional(),
}).strict().refine((input) => !input.prompt?.scope || input.prompt.scope === 'origin' || !!input.referenceTime, '选择运限层级必须提供 referenceTime。')
  .refine((input) => input.birth.clock.kind !== 'exact' || input.prompt?.candidateIndex === undefined, '精确出生不接受候选索引。')
  .describe('独立紫微预览：精确或不确定出生、本命十二宫、星曜四化和指定瞬时运限。');

const ziweiIndependentPerson = z.object({
  name: optionalName, birth: ziweiIndependentInput.shape.birth,
  gender: ziweiIndependentInput.shape.gender, rules: ziweiIndependentInput.shape.rules,
  candidateIndex: integer(0, 200).optional().describe('可选：聚焦出生时段候选；精确出生不接受。'),
}).strict().refine((person) => person.birth.clock.kind !== 'exact' || person.candidateIndex === undefined, '精确出生不接受候选索引。');

export const ziweiSynastryIndependentInput = z.object({
  ...requiredQuestionBase, person1: ziweiIndependentPerson, person2: ziweiIndependentPerson,
  relationship: z.enum(SYNASTRY_RELATIONSHIP_VALUES).optional(),
  referenceTime: isoTime.optional().describe('运限合参参考瞬时；按双方出生地时区转换为当地日期与时辰。'),
  syncYears: syncYearsSchema.optional().describe('可选双人多年流年与大限同步对比（最多 10 年）；须选定双方出生盘。'),
  compareCandidates: z.boolean().optional().describe('比较全部出生候选组合；一方未指定候选时默认启用。'),
  comparisonPage: comparisonPageSchema,
  prompt: z.object({ schools: ziweiSchools.optional(), detailMode, ...classicsPromptFields('ziwei-synastry') }).strict().optional(),
}).strict().refine((input) => input.compareCandidates !== false || [input.person1, input.person2].every((person) => person.birth.clock.kind === 'exact' || person.candidateIndex !== undefined), '不比较全部候选时，每位出生时间不确定的人须指定 candidateIndex。')
  .refine(validComparisonPage, '关闭候选比较时不能提供比较分页。')
  .describe('独立紫微双盘：双方同支宫位、生年四化跨盘定位与出生候选组合比较。');

export const baziZiweiIndependentInput = z.object({
  ...requiredQuestionBase, birth: baziBirth, gender: gender,
  referenceTime: wholeSecondIso('运限参考时刻须为整秒。').optional(),
  ziweiRules: ziweiIndependentInput.shape.rules,
  prompt: z.object({
    topic: z.enum(['overview', 'character', 'career', 'wealth', 'relationships', 'family', 'wellbeing', 'mobility', 'inner-world', 'timing']).optional(),
    detailLevel: z.enum(['concise', 'standard', 'professional']).optional(),
    baziSchools: uniqueArray(z.array(z.enum(baziSchoolIds)).max(baziSchoolIds.length), '八字流派不得重复。').optional(),
    ziweiSchools: uniqueArray(z.array(z.enum(ziweiSchoolIds)).max(ziweiSchoolIds.length), '紫微流派不得重复。').optional(),
    ...classicsPromptFields('bazi-ziwei'),
    candidateIndex: integer(0, 200).optional().describe('出生时段不确定时聚焦一个八字、紫微时间交集候选。'),
  }).strict().optional(),
}).strict().refine((input) => input.birth.clock.kind !== 'exact' || input.prompt?.candidateIndex === undefined, '精确出生不接受候选索引。')
  .describe('独立八字紫微合参：共用出生瞬时，未知时辰按两套分段的真实时间交集匹配。');

type GenderedBirth = { gender?: z.output<typeof gender>; clock?: { kind: string } };
const hasGenderedExactBirth = ({ clock, gender }: GenderedBirth) => clock?.kind === 'exact' && gender !== undefined;

const baziTimeInput = z.strictObject({
  ...requiredQuestionBase,
  birth: baziBirth.optional(),
  birthRange: baziBirthRange.optional(),
  gender: optionalGender,
  referenceTime: isoTime.optional(),
  timelineYear: integer(1900, 2199).optional(),
}).refine((value) => !!value.birth !== !!value.birthRange, '出生资料与出生范围必须且只能提供一种')
  .refine((value) => !value.referenceTime || (hasGenderedExactBirth({ ...value.birth, gender: value.gender }) && Number.isFinite(parseWholeSecondIso(value.referenceTime))), '指定岁运时刻需要性别、精确出生时分秒和整秒参考时刻')
  .refine((value) => value.timelineYear === undefined || (hasGenderedExactBirth({ ...value.birth, gender: value.gender })), '查询流月时间线需要性别和精确出生时分秒');

export const baziIndependentInput = baziTimeInput.safeExtend({
  birthRange: baziBirthRange.optional().describe('出生时间半开范围，最长两小时；可直接使用四柱反推结果。'),
  gender: optionalGender.describe('提供精确出生时分秒及性别时计算大运；元辰神煞需提供性别。'),
  referenceTime: isoTime.optional().describe('整秒运限参考时刻；须有性别与精确出生时间。'),
  timelineYear: integer(1900, 2199).optional().describe('可选按立春年查询一年的流月与大运；须提供性别和精确出生时间。'),
  dailyRange: dailyRangeSchema.optional(),
  rules: z.object({
    yearBoundary: z.enum(['lichun', 'lunar-new-year', 'dongzhi']).optional().describe('年柱换年口径：默认 lichun（立春换年）；lunar-new-year 为正月初一；dongzhi 为冬至换年。'),
    ziHourMode: z.enum(['23:00', 'split-zi']).optional().describe('早晚子时换日口径：默认 23:00（23点换次日日柱）；split-zi 为分早晚子时（23–24点晚子保留当日日柱，时干按五鼠遁）。'),
    nightZiStemMode: z.enum(['next-day', 'current-day']).optional().describe('晚子时（23–24点）五鼠遁起时干口径：默认 next-day（按次日日干）；current-day 为按当日日干起时干。'),
    solarTermMode: z.enum(['exact-instant', 'civil-day']).optional().describe('节气历法口径：默认 exact-instant（定气交节精确瞬时）；civil-day 为交节当日整日换月。'),
    patternMode: z.enum(['standard', 'main-qi-first', 'special-first']).optional().describe('格局取法口径：默认 standard（先特殊格后普通格）；main-qi-first 为月令本气优先；special-first 为外格优先。'),
    includeExtraPalaces: z.boolean().optional().describe('是否计算八字命宫、身宫、胎元与胎息（默认开启）。'),
    mingGongMethod: z.enum(['traditional', 'solar-position']).optional().describe('命宫推算口径：默认 traditional（卯宫安命）；solar-position 为按太阳过宫校正。'),
    kongWangMode: z.enum(['day', 'day-and-year']).optional().describe('旬空查法：默认 day（仅以日柱查旬空）；day-and-year 为年日互换兼查年柱旬空。'),
    fortuneRule: z.enum(['exact-3days', 'round-day']).optional().describe('大运起运折算口径：默认 exact-3days（按交节时差精确到分秒折算）；round-day 为按整日取整折算（三日一年，不计余时）。'),
    yangRenMode: z.enum(['all-stems', 'yang-only', 'all-stems-guandai']).optional().describe('羊刃查法口径：默认 all-stems（十干皆按阳顺阴逆帝旺位取刃）；yang-only 为子平正统五阳干有刃、五阴干无刃；all-stems-guandai 为五阴干顺取冠带位（辰未戌丑）。'),
    shenshaBaseMode: z.enum(['year-and-day', 'day-only', 'year-only']).optional().describe('神煞起例基准柱：默认 year-and-day（年柱与日柱同查贵人及三合神煞）；day-only 为子平重日主（仅以日柱查）；year-only 为古法重年命（仅以年柱查）。'),
    xueTangMode: z.enum(['nayin', 'stem-changsheng', 'zheng-xuetang', 'nayin-and-stem']).optional().describe('学堂与词馆查法：默认 nayin（按年柱纳音五行查长生/临官地支）；stem-changsheng 为十天干十二长生查法（含丁酉学堂）；zheng-xuetang 为《三命通会》正学堂/正词馆（干支同见、纳音同五行）；nayin-and-stem 为纳音与天干长生双查。'),
    tianYiMode: z.enum(['standard', 'classical-geng-yinwu']).optional().describe('天乙贵人口诀：默认 standard（甲戊庚牛羊、六辛逢马虎）；classical-geng-yinwu 为古诀（甲戊兼牛羊、庚辛逢马虎）。'),
    tianGuanMode: z.enum(['standard', 'jingji-variant']).optional().describe('天官贵人口诀：默认 standard（《三命通会》五虎遁正官位：丁寅戊卯己戌）；jingji-variant 为《五行精纪》别本口诀（丁酉戊丑己戌）。'),
    hongYanMode: z.enum(['standard', 'yi-shen', 'year-and-day']).optional().describe('红艳煞查法：默认 standard（甲乙皆午，仅查日干）；yi-shen 为古诀甲午乙申（仅查日干）；year-and-day 为按主流表年干日干同查。'),
    tongZiMode: z.enum(['standard', 'hour-only', 'strict-both']).optional().describe('童子煞查法：默认 standard（季节与年柱纳音口诀合并查日支与时支）；hour-only 为古法仅查时支；strict-both 为须季节与纳音口诀同中（真童子）。'),
    deXiuMode: z.enum(['single-stem', 'strict']).optional().describe('德秀贵人查法：默认 single-stem（按月支三合对应德秀天干单见即中，与主流排盘软件一致）；strict 为古法严论（须德干与完整秀对同见方命中）。'),
    tianLuoMode: z.enum(['standard', 'nayin', 'any-pair']).optional().describe('天罗地网查法：默认 standard（年柱或日柱地支互见戌亥/辰巳）；nayin 为《三命通会》年柱纳音查法（火命见戌亥、水土命见辰巳）；any-pair 为四柱任意地支互见。'),
    sanQiMode: z.enum(['standard', 'strict-order', 'any-order']).optional().describe('三奇贵人查法：默认 standard（顺排连珠：甲戊庚、乙丙丁、壬癸辛或辛壬癸）；strict-order 为古本严序（不含辛壬癸）；any-order 为四柱三干同见不限顺逆与隔位。'),
    guChenMode: z.enum(['year-only', 'year-and-day']).optional().describe('孤辰寡宿起例基准：默认 year-only（传统仅以年支起例）；year-and-day 为年支与日支同查。'),
    commanderMode: z.enum(['standard', 'yuanhai']).optional().describe('月令人元司令分野表：默认 standard（通会/滴天髓折中表）；yuanhai 为《渊海子平·详论节气歌》古法（四孟月 7/5/18）。'),
    earthRule: z.enum(['follow-fire', 'follow-water', 'independent']).optional().describe('十二长生土行寄生口径：默认 follow-fire（火土同宫）；follow-water 为水土同宫（戊申己卯）；independent 为五行全顺行（不分阴阳，土随火起寅）。'),
  }).strict().optional(),
  prompt: z.object({ topic: z.enum(baziTopicIds).optional(), schools: uniqueSchools(baziSchoolIds).optional(), detailMode, ...classicsPromptFields('bazi'),
    scope: z.enum(['natal', 'full', 'dayun', 'year', 'month', 'day', 'hour']).optional().describe('默认 full；选择具体岁运层级需要已保存的 referenceTime。') }).strict().optional(),
})
  .describe('八字排盘：birth 与 birthRange 必须且只能提供一种；支持四柱、十神、旺衰格局、调候用神裁定、大运流年流月与 71 项本命神煞（出生范围不计算精确起运及岁运）。');

const baziIndependentPerson = baziBirth.safeExtend({
  name: optionalName,
  gender: optionalGender.describe('可选；用于本命神煞中的元辰，不提供时元辰未计算。'),
  candidateIndex: z.number().int().min(0).optional().describe('可选：从 0 开始选择出生时段候选；不选择时比较全部候选，精确时刻不可提供。'),
}).refine((value) => value.clock.kind !== 'exact' || value.candidateIndex === undefined, '精确时刻不接受候选索引。');

const bothHaveExactBirth = ({ person1, person2 }: { person1: z.output<typeof baziIndependentPerson>; person2: z.output<typeof baziIndependentPerson> }) =>
  [person1, person2].every(hasGenderedExactBirth);

export const baziSynastryIndependentInput = z.object({
  ...requiredQuestionBase, person1: baziIndependentPerson, person2: baziIndependentPerson,
  rules: baziIndependentInput.shape.rules,
  relationship: z.enum(SYNASTRY_RELATIONSHIP_VALUES).optional(),
  referenceTime: wholeSecondIso('运限参考时刻须为整秒。').optional().describe('可选岁运合参参考时刻；须双方均提供精确出生时分秒与性别。'),
  syncYears: syncYearsSchema.optional().describe('可选双人多年流年同步对比（最多 10 年）；须双方均提供精确出生时分秒与性别。'),
  compareCandidates: z.boolean().optional().describe('比较双方全部出生候选组合；一方未选择候选或提供 comparisonPage 时默认启用。'),
  comparisonPage: comparisonPageSchema,
  prompt: z.object({ schools: uniqueSchools(baziSchoolIds).optional(), detailMode, ...classicsPromptFields('bazi-synastry') }).strict().optional(),
}).strict().refine((input) => input.compareCandidates !== false || [input.person1, input.person2].every((person) => person.clock.kind === 'exact' || person.candidateIndex !== undefined), '关闭全部候选比较时，每位出生时间不确定的人须指定 candidateIndex。')
  .refine(validComparisonPage, '关闭候选比较时不能提供比较分页。')
  .refine((input) => !input.referenceTime || bothHaveExactBirth(input), '指定双人岁运参考时刻需要双方均提供性别与精确出生时分秒。')
  .refine((input) => !input.syncYears || bothHaveExactBirth(input), '指定双人流年同步范围需要双方均提供性别与精确出生时分秒。')
  .describe('独立八字双人合盘预览：精确时刻或出生候选组合比较，支持双方用神覆盖与可选岁运合参。');

export const mingluInput = baziTimeInput.safeExtend({
  location: z.object({
    latitude,
    longitude,
    locationName: z.string().max(200).optional(),
  }).strict().optional().describe('可选出生地经纬度；提供精确出生时刻与经纬度时自动聚合西洋星盘。'),
  baziRules: baziIndependentInput.shape.rules,
  ziweiRules: ziweiIndependentInput.shape.rules,
  astroOptions: astrolabeIndependentInput.shape.options,
  qizhengOptions: qizhengInput.shape.options,
  qimenJuMethod: z.enum(['chaibu', 'zhirun']).optional(),
  house: houseSchema.optional(),
  include: z.object({
    all: z.boolean().optional().describe('一键启用全部 10 项可算本命体系（八字、紫微、西洋星盘、七政四余、奇门终身局、印度占星、宿曜、人类图、玛雅历、八宅命卦）。'),
    ziwei: z.boolean().optional(),
    astrolabe: z.boolean().optional(),
    qizheng: z.boolean().optional(),
    qimenLifetime: z.boolean().optional(),
    vedic: z.boolean().optional(),
    suyao: z.boolean().optional(),
    humanDesign: z.boolean().optional(),
    maya: z.boolean().optional(),
    bazhai: z.boolean().optional(),
  }).strict().optional(),
  prompt: z.object({
    topic: z.enum(['overview', 'career', 'wealth', 'relationships', 'family', 'health', 'timing']).optional(),
    detailMode,
    ...classicsPromptFields('minglu'),
  }).strict().optional(),
})
  .describe('命录综合资料：以八字为基础，按实际资料按需聚合紫微、西洋星盘与八宅命卦，生成分节 Markdown 与提示词。');

export const fortuneInput = z.object({
  ...requiredQuestionBase,
  scope: z.enum(['daily', 'monthly', 'yearly']).optional().describe('运势周期：daily 日运（默认）、monthly 月运、yearly 年运。'),
  target: z.object({
    year: integer(1900, 2100),
    month: integer(1, 12).optional(),
    day: integer(1, 31).optional(),
  }).strict().superRefine((value, ctx) => {
    if (
      value.day !== undefined
      && value.month !== undefined
      && !targetDateSchema.safeParse({ year: value.year, month: value.month, day: value.day }).success
    ) {
      ctx.addIssue({ code: 'custom', message: `${value.year}年${value.month}月没有第 ${value.day} 日。` });
    }
  }).optional().describe('目标公历日期/月份/年份；省略时按当前北京时间定位。'),
  birth: baziBirth.optional().describe('可选个人出生资料；提供时生成结合个人命局喜忌、紫微流运与星盘行运的定制运势。'),
  birthRange: baziBirthRange.optional().describe('可选出生时间范围；提供时对各候选时段比较通用共性与差异。'),
  gender: optionalGender,
  caseName: optionalName.describe('可选案例名称，用于定制化报告与提示词称呼。'),
  location: z.object({
    latitude,
    longitude,
    locationName: z.string().trim().min(1).max(200).optional(),
  }).strict().optional().describe('可选出生地经纬度；提供精确出生资料与经纬度时叠加西洋星盘行运。'),
  prompt: z.object({
    topic: z.enum(['general', 'career', 'wealth', 'relationship', 'academic', 'health', 'decision']).optional(),
    detailMode,
    ...classicsPromptFields('fortune'),
  }).strict().optional(),
}).strict()
  .refine((value) => !(value.birth && value.birthRange), '出生资料与出生范围不能同时提供')
  .refine((value) => {
    if (!value.target) return true;
    const scope = value.scope ?? 'daily';
    if (scope === 'daily') return value.target.month !== undefined && value.target.day !== undefined;
    if (scope === 'monthly') return value.target.month !== undefined;
    return true;
  }, '日运目标需提供年/月/日，月运目标需提供年/月')
  .describe('运势推演（日运/月运/年运）：支持通用流时运势与选择个人案例的定制化运势，提供本地算法五维速览、时间轴趋势与定制 AI 报告提示词。');

const lifetimeTopics = ['career', 'wealth', 'marriage', 'health', 'academic', 'relocation', 'family', 'children', 'partnership'] as const;
const lifetimeAnchor = z.enum(['birthInstant', 'solarTermBoundary', 'lunarNewYear']).optional();
const lifetimeAge = z.enum(['fullYears', 'nominalAge']).optional();
const qimenLifetimeSchoolIds = Object.keys(promptCatalog.qimen.schools) as Array<keyof typeof promptCatalog.qimen.schools>;

export const qimenLifetimeInput = z.object({
  ...requiredQuestionBase, name: optionalName,
  birth: z.object({
    ...civilDate(2200),
    ...civilClock,
    calendar: z.enum(['solar', 'lunar']).optional(), leapMonth: z.boolean().optional(),
    ...civilTimeZones,
    timeStandard: z.enum(['civil', 'true-solar']).optional(), longitude: longitude.optional(),
  }).strict().refine(validTrueSolarLongitude, '真太阳时须提供经度；民用时间不接受经度').describe('精确出生钟表时间；默认北京时间。IANA 时区的夏令时回拨需同时指定正确的 timezone。'),
  birthRange: z.object({
    start: isoTime, end: isoTime, index: z.number().int().min(0).optional(),
  }).strict().refine(({ start, end, index }) => {
    const a = parseWholeSecondIso(start), b = parseWholeSecondIso(end);
    return Number.isSafeInteger(a) && Number.isSafeInteger(b) && b > a && b - a <= 7200_000 && (index ?? 0) < (b - a) / 1000;
  }, '出生范围须为整秒、最长两小时的半开区间，索引须在范围内').optional().describe('可选出生范围；birth 必须对应起点，每次计算 index 指定的候选秒。'),
  gender: gender.optional().describe('九宫巡行和十年干支大运需要提供。'),
  method: z.enum(['zhuanpan', 'feipan']).optional(), juMethod: z.enum(['chaibu', 'zhirun']).optional(),
  topics: z.array(z.enum(lifetimeTopics)).max(9).optional(),
  periodRange: z.object({ startDate: z.iso.date(), endDate: z.iso.date() }).strict().optional().describe('动态扫描的当地公历日期，两端包含，最多连续 31 个年份。'),
  stagePolicy: z.discriminatedUnion('model', [
    z.object({ model: z.literal('pillarFourLimits'), anchorRule: lifetimeAnchor, ageSystem: lifetimeAge }).strict(),
    z.object({ model: z.literal('palaceWalk'), anchorRule: lifetimeAnchor, ageSystem: lifetimeAge, yearsPerStage: integer(1, 100).optional() }).strict(),
    z.object({ model: z.literal('fushiAlternating'), anchorRule: lifetimeAnchor, ageSystem: lifetimeAge }).strict(),
    z.object({ model: z.literal('decadalGanzhi'), ageSystem: lifetimeAge }).strict(),
  ]).optional(),
  prompt: z.object({
    scope: z.enum(['full', 'natal', 'stage']).optional(), stageIndex: z.number().int().min(0).optional(),
    detailMode: z.enum(['compact', 'full']).optional().describe('动态日支日期：compact 汇总数量，full 列出全部实际命中日期。'),
    schools: uniqueSchools(qimenLifetimeSchoolIds).optional(), ...classicsPromptFields('qimen-lifetime'),
  }).strict().refine((value) => value.scope === 'stage' ? value.stageIndex !== undefined : value.stageIndex === undefined, '选择单一阶段时必须提供 stageIndex，其他范围不能提供').optional(),
}).strict().refine((value) => value.stagePolicy?.model !== 'decadalGanzhi' || value.gender !== undefined, '选择十年干支大运时必须提供性别。').describe('奇门终身局预览：支持精确出生或出生区间候选秒、本命盘、阶段与可选动态日期扫描。');
