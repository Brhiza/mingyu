import { baziRulesSchema, ziweiRulesSchema, fortuneBaziRules } from './natal-rules';
import { qimenLayoutFields } from './qimen-settings';
import schoolGuidesB from '../prompt/schools/b.json';
import { z } from 'zod';
import { parseWholeSecondIso } from '../core/whole-second-iso';
import { baziBirth, baziBirthRange, civilClock, civilDate, civilTimeZones, comparisonPageSchema, detailMode, gender, hasBirthZone, houseSchema, classicsPromptFields, integer, isoTime, latitude, longitude, mingGuaYearBoundary, optionalGender, optionalName, optionalSecondClock, requiredQuestionBase, syncYearsSchema, targetDateSchema, uniqueArray, uniqueSchools, utcOffset, validComparisonPage, validTrueSolarLongitude, wholeSecondIso, } from './shared';
import { astrolabeIndependentInput, humanDesignInput, suyaoInput, vedicInput } from './astro-natal';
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
  gender: optionalGender.describe('提供性别须同时指定不早于出生的流曜。生日小限与洞微年分不依赖性别。未填性别可列出生前流曜星位，行限仅可按出生后的有效时点取用。'),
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
    .describe('逐候选扫描流曜周期事件。本地每页默认 1 秒，最多 4 秒。Worker 按年度扫描预算每页 1 至 2 秒，月度扫描请在本地运行。'),
  range: z.strictObject({
    start: wholeSecondIso('起点须为整秒。'),
    end: wholeSecondIso('终点须为整秒，不包含终点。'),
    cursor: z.number().int().min(0).optional().describe('从起点开始的秒数；使用上一页 nextCursor 续取。'),
    pageSize: integer(1, 30).optional().describe('本地每页默认 30 秒，周期事件默认 1、最多 4。Worker 按预算分页，本命固定时区 12 秒，IANA 或真太阳时 10 秒，流曜 6 秒，周期事件 1 至 2 秒。未覆盖全区间时按 nextCursor 续取。'),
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
  rules: ziweiRulesSchema.optional(),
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
  baziRules: baziRulesSchema.optional(),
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
  rules: baziRulesSchema.optional(),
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
  estimateAtMidpoint: z.literal(true).optional().describe('仅配合 birthRange 显式启用。八字保留完整区间，其他章节按区间中点整秒估算。省略时不推断单一时刻。'),
  location: z.object({
    latitude,
    longitude,
    locationName: z.string().max(200).optional(),
  }).strict().optional().describe('可选出生地经纬度；提供精确出生时刻与经纬度时自动聚合西洋星盘。'),
  baziRules: baziIndependentInput.shape.rules,
  ziweiRules: ziweiIndependentInput.shape.rules,
  astroOptions: astrolabeIndependentInput.shape.options,
  firdariaSchool: astrolabeIndependentInput.shape.flow.unwrap().shape.firdariaSchool
    .describe('西洋推运的法达口径。启用西洋星盘且提供有效推运参考时刻时生效，夜盘交点在水星后（al-biruni，默认）或火星后（bonatti）。'),
  qizhengOptions: qizhengInput.shape.options,
  vedicOptions: vedicInput.shape.options.unwrap().omit({ perspective: true }).optional().describe('启用印度占星时使用单人岁差与交点口径。'),
  suyaoOptions: suyaoInput.shape.options,
  humanDesignOptions: humanDesignInput.shape.options,
  qimenJuMethod: qimenLayoutFields.juMethod,
  qimenMethod: qimenLayoutFields.method,
  qimenCenterPalace: qimenLayoutFields.centerPalace,
  qimenFeipanMode: qimenLayoutFields.feipanMode,
  bazhaiYearBoundary: mingGuaYearBoundary,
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
    schools: uniqueSchools(Object.keys(schoolGuidesB.minglu) as Array<keyof typeof schoolGuidesB.minglu>).optional(),
    ...classicsPromptFields('minglu'),
  }).strict().optional(),
})
  .refine((value) => !value.estimateAtMidpoint || !!value.birthRange, '命录中点估算仅适用于出生区间。')
  .refine((value) => !value.estimateAtMidpoint || value.birthRange?.timeStandard !== 'true-solar' ||
    !value.location || value.location.longitude === value.birthRange.longitude, '真太阳时估算时，出生区间与地点的经度必须一致。')
  .refine((value) => !value.qimenFeipanMode || value.qimenMethod === 'feipan', 'qimenFeipanMode 仅适用于奇门终身局飞盘法（qimenMethod=feipan）')
  .describe('命录综合资料：birth 与 birthRange 只能提供一种。仅在明确接受中点估算时，才将 estimateAtMidpoint 与 birthRange 同传。')
  .meta({
    oneOf: [
      { required: ['birth'], not: { anyOf: [{ required: ['birthRange'] }, { required: ['estimateAtMidpoint'] }] } },
      { required: ['birthRange'], not: { anyOf: [{ required: ['birth'] }, { required: ['referenceTime'] }, { required: ['timelineYear'] }] } },
    ],
  });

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
  }).optional().describe('日运按公历日期，月运按公历月，年运按指定年份立春至下次立春。历法基准取北京正午，月运默认15日，年运默认6月15日，可显式指定月日。年运一月及立春前日期取该节气年尾段。省略目标时按当前北京时间定位。'),
  birth: baziBirth.optional().describe('可选个人出生资料；提供时生成结合个人命局喜忌、紫微流运与星盘行运的定制运势。'),
  birthRange: baziBirthRange.optional().describe('可选出生时间范围；提供时对各候选时段比较通用共性与差异。'),
  gender: optionalGender,
  baziRules: fortuneBaziRules.optional().describe('个人运势八字排盘规则，不改变通用黄历。'),
  ziweiRules: ziweiRulesSchema.optional().describe('个人运势紫微规则，须有出生资料和性别。'),
  caseName: optionalName.describe('可选案例名称，用于定制化报告与提示词称呼。'),
  location: z.object({
    latitude,
    longitude,
    locationName: z.string().trim().min(1).max(200).optional(),
  }).strict().optional().describe('可选出生地经纬度；提供精确出生资料与经纬度时叠加西洋星盘行运。'),
  prompt: z.object({
    topic: z.enum(['general', 'career', 'wealth', 'relationship', 'academic', 'health', 'decision']).optional(),
    detailMode,
    schools: uniqueSchools(['huangli', 'suiyun', 'hecan']).optional(),
    ...classicsPromptFields('fortune'),
  }).strict().optional(),
}).strict()
  .refine((value) => !value.baziRules || !!value.birth || !!value.birthRange, '八字规则需要个人出生资料。')
  .refine((value) => !value.ziweiRules || (!!value.birth && !!value.gender), '紫微规则需要出生资料和性别。')
  .refine((value) => !(value.birth && value.birthRange), '出生资料与出生范围不能同时提供')
  .refine((value) => {
    if (!value.target) return true;
    const scope = value.scope ?? 'daily';
    if (scope === 'daily') return value.target.month !== undefined && value.target.day !== undefined;
    if (scope === 'monthly') return value.target.month !== undefined;
    return value.target.day === undefined || value.target.month !== undefined;
  }, '日运目标需提供年/月/日，月运目标需提供年/月，年运指定基准日时须同时提供月份')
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
    applyChinaDst: baziBirth.shape.applyChinaDst,
    timeStandard: z.enum(['civil', 'true-solar']).optional(), longitude: longitude.optional(),
  }).strict().refine(validTrueSolarLongitude, '真太阳时须提供经度；民用时间不接受经度').describe('精确出生钟表时间；默认北京时间。IANA 时区的夏令时回拨需同时指定正确的 timezone。'),
  birthRange: z.object({
    start: isoTime, end: isoTime, index: z.number().int().min(0).optional(),
  }).strict().refine(({ start, end, index }) => {
    const a = parseWholeSecondIso(start), b = parseWholeSecondIso(end);
    return Number.isSafeInteger(a) && Number.isSafeInteger(b) && b > a && b - a <= 7200_000 && (index ?? 0) < (b - a) / 1000;
  }, '出生范围须为整秒、最长两小时的半开区间，索引须在范围内').optional().describe('可选出生范围；birth 必须对应起点，每次计算 index 指定的候选秒。'),
  gender: gender.optional().describe('九宫巡行和十年干支大运需要提供。'),
  ...qimenLayoutFields,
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
}).strict()
  .refine((value) => !value.feipanMode || value.method === 'feipan', 'feipanMode 仅适用于飞盘法（method=feipan）')
  .refine((value) => value.stagePolicy?.model !== 'decadalGanzhi' || value.gender !== undefined, '选择十年干支大运时必须提供性别。')
  .refine((value) => value.stagePolicy?.model !== 'palaceWalk' || value.gender !== undefined, '选择九宫巡行时必须提供性别。')
  .describe('奇门终身局预览：支持精确出生或出生区间候选秒、本命盘、阶段与可选动态日期扫描。');
