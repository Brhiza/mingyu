import { z } from 'zod';
import { civilDate, civilTimeZones, hasBirthZone, classicsPromptFields, integer, isoTime, latitude, longitude, optionalGender, optionalName, optionalSecondClock, requiredQuestionBase, syncYearsSchema, targetDateSchema, uniqueArray, uniqueSchools, wholeSecondIso, } from './shared';
import { isVedicEphemerisYear, VEDIC_EPHEMERIS_RANGE } from '../systems/vedic/ephemeris-range';

const astroBirth = z.object({
  name: z.string().max(100).optional(), gender: optionalGender,
  year: z.number().int(), month: integer(1, 12), day: integer(1, 31),
  ...optionalSecondClock,
  latitude, longitude,
  ...civilTimeZones,
  locationName: z.string().max(200).optional(), useTrueSolarTime: z.boolean().optional(),
  coordinateAccuracy: z.enum(['user-provided', 'administrative-center', 'province-approximation', 'mixed', 'unspecified']).optional(),
}).strict().refine(hasBirthZone, '需要提供时区偏移或 IANA 时区名');
const astroSchools = uniqueSchools(['modern', 'traditional', 'hellenistic', 'timing']).optional();
const astroTopics = z.enum(['life', 'career', 'job-change', 'startup-partnership', 'investment-partnership', 'wealth', 'relationship', 'relationship-push', 'relationship-decision', 'reconciliation-decision', 'marriage', 'children', 'family', 'home-move', 'settle-relocate', 'social', 'emotion', 'growth', 'talent', 'health', 'study', 'study-advance', 'exam-landing', 'recent', 'chat']);

const astroHouseSystems = z.enum(['placidus', 'whole_sign', 'equal', 'koch', 'porphyry', 'regiomontanus', 'campanus', 'alcabitius', 'morinus', 'meridian', 'polich_page', 'vehlow']);

export const astrolabeIndependentInput = z.object({
  ...requiredQuestionBase,
  birth: astroBirth.refine((value) => value.year >= 1900 && value.year <= 2100, '本命预览支持 1900 至 2100 年。'),
  options: z.object({
    houseSystem: astroHouseSystems.optional(),
    includeAsteroids: z.boolean().optional(),
    termsMode: z.enum(['egyptian', 'ptolemaic']).optional().describe('界主星（Terms）流派：egyptian 为希腊化埃及界（默认），ptolemaic 为托勒密界（古典/中世纪复兴常用）。'),
    lotOfFortuneMode: z.enum(['sect-reversed', 'ptolemy-constant']).optional().describe('福点昼夜公式：sect-reversed 为分昼夜翻转（默认，希腊化主流），ptolemy-constant 为托勒密不分昼夜恒用昼式（Asc + Moon - Sun）。'),
  }).strict().optional(),
  flow: z.object({
    reference: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('instant'), at: wholeSecondIso('参考时刻须精确到秒。') }).strict(),
      z.object({ kind: z.literal('year'), year: integer(1900, 2100) }).strict(),
      z.object({ kind: z.literal('month'), year: integer(1900, 2100), month: integer(1, 12) }).strict(),
      z.object({ kind: z.literal('day'), year: integer(1900, 2100), month: integer(1, 12), day: integer(1, 31) }).strict(),
    ]),
    techniques: uniqueArray(
      z.array(z.enum(['transit', 'solar-return', 'secondary', 'tertiary', 'solar-arc', 'profection', 'zodiacal-releasing', 'astrocartography', 'firdaria'])).min(1).max(9),
      '推运方法不能重复。',
    ).optional(),
    firdariaSchool: z.enum(['al-biruni', 'bonatti']).optional().describe('法达星限流派。仅在选择法达星限或省略推运方法时可指定。'),
    solarReturnLocation: z.object({ latitude, longitude }).strict().optional().describe('返照盘使用的地点经纬度；省略时使用出生地。仅影响返照盘宫位，不改变返照瞬时。'),
    period: z.object({
      start: wholeSecondIso('周期起点须精确到秒。'),
      end: wholeSecondIso('周期终点须精确到秒，不含终点。'),
      cursor: wholeSecondIso('续取游标须精确到秒。').optional(),
      pageDays: integer(1, 7).optional().describe('每页最多 7 个 UTC 日；用 nextCursor 续取。'),
      kinds: uniqueArray(z.array(z.enum(['transit_aspect', 'sky_aspect', 'station', 'sign_ingress', 'house_ingress', 'moon_phase', 'eclipse'])).min(1).max(7), '事件类型不能重复。').optional(),
      bodies: uniqueArray(z.array(z.enum(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'true_node'])).min(1).max(11), '流运行星不能重复。').optional(),
    }).strict().optional().describe('可选周期扫描，半开窗口最多 370 日，每页最多 7 日。'),
  }).strict().refine((value) => !value.solarReturnLocation || !value.techniques || value.techniques.includes('solar-return'), '返照地点仅适用于选择太阳返照的推运。')
    .refine((value) => !value.firdariaSchool || !value.techniques || value.techniques.includes('firdaria'),
      { message: '法达流派仅适用于选择法达星限的推运。', path: ['firdariaSchool'] })
    .meta({
      if: { required: ['firdariaSchool'] },
      then: { properties: { techniques: { contains: { const: 'firdaria' } } } },
    })
    .optional(),
  prompt: z.object({ topic: astroTopics.optional(), schools: astroSchools, eventDetail: z.enum(['summary', 'full']).optional(), ...classicsPromptFields('astrolabe') }).strict().optional(),
}).strict().describe('独立西洋星盘预览：本命与指定参考时点的行运、返照、次限和太阳弧。');

export const astrolabeRangeInput = z.object({
  ...requiredQuestionBase,
  birth: astrolabeIndependentInput.shape.birth,
  ...astrolabeIndependentInput.pick({ options: true, flow: true, prompt: true }).shape,
  range: z.object({
    start: wholeSecondIso('范围起点须精确到秒。'),
    end: wholeSecondIso('范围终点须精确到秒，不含终点。'),
    cursor: z.number().int().min(0).optional().describe('从起点算起的秒数，使用返回的 nextCursor。'),
    pageSize: integer(1, 20).optional().describe('本命每页最多 20 秒；推运最多 2 秒，周期事件最多 1 秒。'),
  }).strict(),
}).strict().refine((value) => !value.flow || (value.range.pageSize ?? 1) <= 2, '出生范围附加推运时每页最多 2 秒。')
  .refine((value) => !value.flow?.period || (value.range.pageSize ?? 1) === 1, '出生范围附加周期事件时每页只能计算 1 秒。')
  .refine((value) => !value.flow?.period || value.flow.period.pageDays === 1, '出生范围附加周期事件时，period.pageDays 须为 1。')
  .describe('西洋星盘出生范围逐秒分页；连续变化与离散分支分开记录。');

const astroPointId = z.enum(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'chiron', 'ceres', 'pallas', 'juno', 'vesta', 'true_node', 'south_node', 'true_lilith', 'fortune', 'spirit', 'asc', 'mc', 'desc', 'ic']);
export const astrolabeSynastryIndependentInput = z.object({
  ...requiredQuestionBase,
  person1: astrolabeIndependentInput.shape.birth, person2: astrolabeIndependentInput.shape.birth,
  referenceTime: wholeSecondIso('推运参考时刻须精确到秒。').optional().describe('可选双人行运参考时刻；提供时计算该时刻流年天象（Transit）并分别比对双方本命计算点。'),
  syncYears: syncYearsSchema.optional().describe('可选双人多年外行星行运同步对比（最多 10 年）。'),
  options: z.object({
    houseSystem: astroHouseSystems.optional(),
    termsMode: z.enum(['egyptian', 'ptolemaic']).optional().describe('界主星（Terms）流派：egyptian 为希腊化埃及界（默认），ptolemaic 为托勒密界（古典/中世纪复兴常用）。'),
    lotOfFortuneMode: z.enum(['sect-reversed', 'ptolemy-constant']).optional().describe('福点昼夜公式：sect-reversed 为分昼夜翻转（默认，希腊化主流），ptolemy-constant 为托勒密不分昼夜恒用昼式（Asc + Moon - Sun）。'),
    points: uniqueArray(z.array(astroPointId).min(1).max(24), '计算点不能重复。').optional(),
    aspectOrbs: z.object({ conjunction: z.number().positive().max(15).optional(), sextile: z.number().positive().max(15).optional(), square: z.number().positive().max(15).optional(), trine: z.number().positive().max(15).optional(), opposition: z.number().positive().max(15).optional() }).strict().optional(),
    includeHouseOverlays: z.boolean().optional(),
    includeComposite: z.boolean().optional().describe('是否计算双方最短圆弧中点组合盘（Composite Chart）及组合盘内部相位；默认开启。'),
    includeDavison: z.boolean().optional().describe('是否计算双方时空盘（Davison Chart）；默认开启。'),
    includeMarks: z.boolean().optional().describe('是否计算双方各自对彼此的马克思盘（Marks Chart）；默认开启。'),
    maxAspects: integer(1, 200).optional(),
  }).strict().optional(),
  prompt: z.object({ schools: astroSchools, ...classicsPromptFields('astrolabe-synastry') }).strict().optional(),
}).strict().describe('独立西洋双盘：五种跨盘相位、双向落宫、传统入庙互溶与接纳、组合中点盘、时空盘、马克思盘及可选双人行运合参。');

const vedicSchools = uniqueSchools(['parashari', 'kp', 'jaimini', 'timing']).optional();
const vedicAyanamsa = z.enum(['lahiri', 'raman', 'krishnamurti', 'fagan_bradley', 'yukteshwar']).optional();

const vedicBirth = astroBirth.refine(({ year }) => isVedicEphemerisYear(year), `印度占星出生年须在 ${VEDIC_EPHEMERIS_RANGE}。`);
const vedicReferenceTime = isoTime.refine((value) => isVedicEphemerisYear(new Date(value).getUTCFullYear()),
  `印度占星参考时刻须在星历覆盖范围（UTC ${VEDIC_EPHEMERIS_RANGE}）内。`);

const vedicInputShape = {
  ...requiredQuestionBase,
  birth: vedicBirth,
  birth2: vedicBirth.optional(),
  referenceTime: vedicReferenceTime.optional().describe('运限与过境参考瞬时，省略时使用当前时刻。'),
  options: z.object({
    perspective: z.enum(['symmetric', 'p1_as_groom', 'p2_as_groom']).optional()
      .describe('八部合婚主评分视角，默认无性别对称口径。两个传统有向分始终并列。'),
    ayanamsa: vedicAyanamsa.describe('恒星黄道岁差口径：默认 lahiri。'),
    nodeModel: z.enum(['true', 'mean']).optional().describe('罗睺/计都交点模型：默认 true（真交点）。'),
  }).strict().optional(),
  prompt: z.object({
    topic: astroTopics.optional(),
    schools: vedicSchools,
    ...classicsPromptFields('vedic'),
  }).strict().optional(),
};

export const vedicInput = z.object(vedicInputShape).strict().describe('印度占星：恒星黄道本命与分盘、月宿、大运、古典格局、八分盘、过境与煞格；提供 birth2 时附双人八部合婚及火星煞互抵。');

const suyaoPerson = z.object({
  name: optionalName,
  ...civilDate(2100),
  hour: integer(0, 23).optional(),
  minute: integer(0, 59).optional(),
  second: integer(0, 59).optional(),
  ...civilTimeZones,
}).strict().refine((value) => (value.minute === undefined && value.second === undefined) || value.hour !== undefined, '提供出生分钟或秒数时必须同时提供小时。');

const suyaoSchools = uniqueSchools(['lunar', 'sidereal', 'synastry', 'yanqin']).optional();

export const suyaoInput = z.object({
  ...requiredQuestionBase,
  person1: suyaoPerson,
  person2: suyaoPerson.optional().describe('可选第二人出生资料；提供时计算三九秘法双人星宿关系。'),
  targetDate: targetDateSchema
    .optional().describe('可选目标公历日期，用于查看当日值日宿、甘露/金刚峰/罗刹日及对本命宿的三九关系。'),
  options: z.object({
    leapMonthPolicy: z.enum(['base_month', 'split_15']).optional().describe('闰月查表策略：默认 base_month（按本月），split_15 为十六日起归下月。'),
    oxMergeRule: z.enum(['nv', 'dou']).optional().describe('二十八宿遇牛宿时的归并规则。省略时，值日默认 nv（归女宿），值年默认 dou（归斗宿）。'),
  }).strict().optional(),
  prompt: z.object({
    schools: suyaoSchools,
    ...classicsPromptFields('suyao'),
  }).strict().optional(),
}).strict().describe('宿曜占星（《宿曜经》二十七宿）：支持单人双口径对照（农历查表 vs 恒星真宿）、值日宿与双人三九秘法（安坏/荣亲/危成/友衰/业胎）。');

const humanDesignSchools = uniqueSchools(['rave', 'gene-keys', 'phs']).optional();
const humanDesignBirth = astroBirth.refine(({ year }) => year >= 1900 && year <= 2100, '人类图支持 1900 至 2100 年。');

export const humanDesignInput = z.object({
  ...requiredQuestionBase,
  birth: humanDesignBirth,
  birth2: humanDesignBirth.optional().describe('可选第二人出生资料；提供时计算双人合图（通道电磁/伴侣/主导/妥协分类与 9 大中心定义叠加）。'),
  referenceTime: isoTime.optional().describe('可选每日过境与流年太阳回归参考瞬时（UTC ISO 字符串）。'),
  options: z.object({
    nodeModel: z.enum(['true', 'mean']).optional().describe('南北交点口径：默认 true（真交点）。'),
  }).strict().optional(),
  prompt: z.strictObject({ schools: humanDesignSchools }).optional(),
}).strict().describe('人类图（Human Design）：基于回归黄道出生盘与 -88° 太阳弧设计时间，计算 64 闸门、36 通道、9 大中心连通图谱、类型策略、内在权威、人生角色、轮回交叉与 PHS 四箭头变量（支持可选双人合图）。');

const mayaPerson = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  ...civilDate(2100),
  hour: integer(0, 23).optional().describe('当地出生小时，二月二十九日以正午区分本命印记。'),
  shichenIndex: integer(0, 12).optional().describe('当地民用时辰，0早子、1丑至11亥、12晚子。仅知时辰时填写，不与小时并用。闰日午时跨正午，保留两候选。'),
  minute: integer(0, 59).optional(),
  second: integer(0, 59).optional(),
  ...civilTimeZones,
}).strict().refine((person) => (person.minute === undefined && person.second === undefined) || person.hour !== undefined, '填写出生分钟或秒数时须同时提供小时。')
  .refine((person) => person.hour === undefined || person.shichenIndex === undefined, '当地小时与时辰择一填写。');

const mayaSchools = uniqueSchools(['dreamspell', 'oracle', 'classic-calendar']).optional();

export const mayaInput = z.object({
  ...requiredQuestionBase,
  person1: mayaPerson,
  person2: mayaPerson.optional().describe('可选第二人公历出生年月日，用于计算玛雅合盘 Kin 与关系特征。'),
  targetDate: targetDateSchema
    .optional().describe('可选目标公历日期，用于计算个人流年、每日过境合盘与流年主印记。'),
  prompt: z.strictObject({ schools: mayaSchools }).optional(),
}).strict().describe('玛雅历（Dreamspell 13月亮卓尔金历）：按公历生日（含 2/29 0.0 Hunab Ku 闰日不递增规则）计算主印记 Kin、太阳图腾、银河音调、波符、五方神谕与可选双人合盘 Kin。');
