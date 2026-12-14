import { schoolGroups } from './prompt/schools';
import { instantSchoolSystems } from './systems/shared/instant-schools';
import { PROMPT_CATALOG as catalog } from './prompt/prompt-catalog';
import { qimenLayoutFields } from './schemas/qimen-settings';
import { meihuaInput } from './schemas/classical-divination';
import { supportsClassicalReferences } from './method-meta';
import { almanacInput, astrolabeIndependentInput, astrolabeSynastryIndependentInput, bazhaiInput, baziIndependentInput, baziSynastryIndependentInput, baziZiweiIndependentInput, calendarInput, chineseNamingInput, fortuneInput, horaryInput, humanDesignInput, instantInput, mayaInput, mingluInput, numberEnergyInput, qimenLifetimeInput, qizhengInput, residentialInput, runesInput, suyaoInput, vedicInput, xuankongInput, yapaiInput, zhouyiInput, ziweiCardsInput, ziweiIndependentInput, ziweiSynastryIndependentInput, type Method, } from './schemas/index';
import { baziTopicIds, baziTopics, baziSchoolIds, baziSchools } from './systems/bazi/prompt-options';
import qizhengTopics from './systems/qizheng/prompt-topics.json';
import { SYNASTRY_RELATIONSHIP_VALUES } from './systems/focus-presets';

const almanacPrompt = almanacInput.shape.prompt.unwrap().shape;
const bazhaiPrompt = bazhaiInput.shape.prompt.unwrap().shape;
const xuankongPrompt = xuankongInput.shape.prompt.unwrap().shape;
const residentialPrompt = residentialInput.shape.prompt.unwrap().shape;
const ziweiPrompt = ziweiIndependentInput.shape.prompt.unwrap().shape;
const ziweiSynastryPrompt = ziweiSynastryIndependentInput.shape.prompt.unwrap().shape;
const astrolabeSynastryPrompt = astrolabeSynastryIndependentInput.shape.prompt.unwrap().shape;
const astrolabePrompt = astrolabeIndependentInput.shape.prompt.unwrap().shape;
const astrolabeFlow = astrolabeIndependentInput.shape.flow.unwrap().shape;
const astrolabeChoices = {
  topicIds: astrolabePrompt.topic.unwrap().options,
  schools: astrolabePrompt.schools.unwrap().element.options,
  eventDetail: astrolabePrompt.eventDetail.unwrap().options,
  techniques: astrolabeFlow.techniques.unwrap().element.options,
  firdariaSchools: astrolabeFlow.firdariaSchool.unwrap().options,
  periodEventKinds: astrolabeFlow.period.unwrap().shape.kinds.unwrap().element.options,
};
const vedicPrompt = vedicInput.shape.prompt.unwrap().shape;
const suyaoPrompt = suyaoInput.shape.prompt.unwrap().shape;
const humanDesignPrompt = humanDesignInput.shape.prompt.unwrap().shape;
const mayaPrompt = mayaInput.shape.prompt.unwrap().shape;
const runesPrompt = runesInput.shape.prompt.unwrap().shape;
const ziweiCardsPrompt = ziweiCardsInput.shape.prompt.unwrap().shape;
const yapaiPrompt = yapaiInput.shape.prompt.unwrap().shape;
const horaryPrompt = horaryInput.shape.prompt.unwrap().shape;
const qizhengPrompt = qizhengInput.shape.prompt.unwrap().shape;
const baziZiweiPrompt = baziZiweiIndependentInput.shape.prompt.unwrap().shape;
const lifetimePrompt = qimenLifetimeInput.shape.prompt.unwrap().shape;
const qimenLayoutChoices = {
  method: qimenLayoutFields.method.unwrap().options,
  feipanMode: qimenLayoutFields.feipanMode.unwrap().options,
  juMethod: qimenLayoutFields.juMethod.unwrap().options,
  centerPalace: qimenLayoutFields.centerPalace.unwrap().options,
};
const baziPrompt = baziIndependentInput.shape.prompt.unwrap().shape;
const vedicOptions = vedicInput.shape.options.unwrap().shape;
const horaryOptions = horaryInput.shape.horary.unwrap().shape;
const mingluPrompt = mingluInput.shape.prompt.unwrap().shape;
const fortunePrompt = fortuneInput.shape.prompt.unwrap().shape;
const promptCatalog = {
  zhouyi: { modes: zhouyiInput.shape.query.options.map((option) => option.shape.kind.value), note: '按卦序、卦名或原文检索，可选爻位；十翼可按篇名、章节、八卦或关键词检索。保留维基文库来源及许可。' },
  calendar: { kinds: calendarInput.shape.calendar.options.map((option) => option.shape.kind.value), note: '可查公农历、节气、月相、时间尺度、真太阳时与太阳光照。公农历按东八区民用日对照，时间尺度标明资料来源和预报范围。' },
  'number-energy': { topicIds: ['general'], subtopics: { general: [{ id: 'number-energy', label: '号码能量' }] }, scopeIds: ['custom'], defaultScope: 'custom', purposes: numberEnergyInput.shape.purpose.unwrap().options, note: '号码由用户提供；八星与数理为民俗取象，不证明现实效果。' },
  'character-query': { actions: ['text', 'search'], note: '可查询字形、笔画和释义；字典原文按需加载，缺文明确标记。筛选支持分页。' },
  'chinese-name': { topicIds: ['general'], subtopics: { general: [{ id: 'name-analysis', label: '姓名解析' }] }, scopeIds: ['natal', 'event', 'custom'], defaultScope: 'natal', note: '单姓或复姓、一字或二字名；可指定五行或提供出生资料。出生模型是条件取向，并非最终喜用。' },
  'chinese-naming': { topicIds: ['general'], subtopics: { general: [{ id: 'naming', label: '起名方案' }] }, scopeIds: ['natal', 'event', 'custom'], defaultScope: 'natal', genders: chineseNamingInput.shape.gender.unwrap().options, note: '支持一字或二字名、偏好字、忌用字、辈分字位置及可选出生资料。' },
  'bazi-reverse': { note: '默认按北京时间 23 点换日。rules 可选早晚子分日、晚子时干、年界与交节口径。提供 longitude 时按真太阳时反推。候选 birthRange 可用于八字、姓名分析与起名，不能当作确定出生时间。' },
  instant: { types: instantInput.shape.type.options, schoolSystems: instantSchoolSystems, note: '按 schoolSystems 匹配 type，bazi-ziwei 可兼选八字和紫微两组。即时紫微按 ziweiRules.horoscopeDivide 定月柱，伤使依性别换位时不列，不排个人运限。astrolabe 可传 astroOptions，qizheng 可传 qizhengOptions。星盘、七政及真太阳时需要观测地点，追问复用保存的起盘时刻。' },
  'random-divination': { note: '首次只选择已启用术数，按默认方式起盘一次，不传 prompt。追问时按 data.selectedMethod 查该项 schoolGuides，传入相应 prompt.schools 沿用原盘。太乙使用北京时间所在年年计，塔罗与雷诺曼默认单张。' },
  'bazi': { topics: baziTopicIds.map((id) => ({ id, label: baziTopics[id].label })), schools: baziSchoolIds.map((id) => ({ id, label: baziSchools[id].label })), detailModes: baziPrompt.detailMode.unwrap().options, scopes: baziPrompt.scope.unwrap().options, note: '支持 birth 或反推候选 birthRange。开启辅助宫位时 rules.mingGongMethod 可选 traditional（默认）、solar-position（中气过宫）或 ziwei-sync（依八字年干、日界与农历生月安命身）。选择具体岁运层级需精确出生、性别与 referenceTime。包含四柱、旺衰、格局、调候、用神裁定、大运流年及 71 项本命神煞。双人合盘使用 bazi-synastry。' },
  'bazi-synastry': { relationships: [...SYNASTRY_RELATIONSHIP_VALUES], schools: baziSchoolIds, detailModes: baziSynastryIndependentInput.shape.prompt.unwrap().shape.detailMode.unwrap().options, note: '出生时段未选择时自动比较全部候选组合；指定各方 candidateIndex 后可查看逐项双盘，含夫妻宫天地德合/天克地冲、双方喜忌覆盖及可选 referenceTime 岁运合参；变化事实通过 comparisonPage 与 nextOffset 分页，最多 2048 组。' },
  bazhai: { schools: bazhaiInput.shape.prompt.unwrap().shape.schools.unwrap().element.options, note: '八宅明镜：支持命卦或出生资料、坐山或角度测量，不含玄空飞星与实地形峦。' },
  xuankong: { modes: xuankongInput.shape.mode.unwrap().options, schools: xuankongPrompt.schools.unwrap().element.options, note: '玄空飞星：交运与山向边界保留候选；替卦须确认兼向，城门仅列盘面，不含实地形峦。' },
  residential: { modes: residentialInput.shape.mode.unwrap().options, schools: residentialPrompt.schools.unwrap().element.options, note: '住宅风水：八宅和玄空分层；未提供建造年不排玄空，不生成综合总分。' },
  almanac: { topics: almanacInput.shape.topic.options, detailModes: almanacPrompt.detailMode.unwrap().options, schools: almanacPrompt.schools.unwrap().element.options, note: '黄历择日：综合宜忌、建除黄黑道、神煞（含四离四绝、十恶大败、杨公忌、三娘煞等）、二十八宿、九星、参与人冲克及优选/次选/慎用分级；支持 page 分页及正午月相背景，超过 7 天提示词默认简版。' },
  'qizheng-range': { ...qizhengTopics, scopeIds: qizhengPrompt.scope.unwrap().options, eventDetail: qizhengPrompt.eventDetail.unwrap().options, schools: qizhengPrompt.schools.unwrap().element.options, defaultScope: 'natal', note: '逐秒分页比较本命及可选流曜时点；提供 flow 时默认 full。范围上限两小时，按 nextCursor 续取全部页面；周期事件须显式启用并缩小分页。includeStarMeanings 可附未校核的项目整理取象。' },
  qizheng: { ...qizhengTopics, scopeIds: qizhengPrompt.scope.unwrap().options, eventDetail: qizhengPrompt.eventDetail.unwrap().options, schools: qizhengPrompt.schools.unwrap().element.options, defaultScope: 'natal', note: '本命包含神煞、恩难、命宫宿度、十干化曜及日月天文资料；提供 flow 时默认 full，可用 periodEvents 启用周期事件。includeStarMeanings 可附未校核的项目整理取象；行限提供洞微百岁定式参考，实测交限岁数未作唯一裁定。' },
  'bazi-ziwei': { topics: baziZiweiPrompt.topic.unwrap().options, detailLevels: baziZiweiPrompt.detailLevel.unwrap().options, baziSchools: baziZiweiPrompt.baziSchools.unwrap().element.options, ziweiSchools: baziZiweiPrompt.ziweiSchools.unwrap().element.options, note: 'MCP/API 合参范围为八字与紫微。未知时辰按两盘时间交集比较。网页多术数合参可另选星盘、印占、宿曜、人类图等体系。' },
  'ziwei-synastry': { relationships: [...SYNASTRY_RELATIONSHIP_VALUES], schools: ziweiSynastryPrompt.schools.unwrap().element.options, detailModes: ziweiSynastryPrompt.detailMode.unwrap().options, note: '本命同支叠宫与生年四化跨盘定位；可比较全部出生时段候选，变化事实按 comparisonPage 分页。' },
  'ziwei': { topicIds: ziweiPrompt.topic.unwrap().options, schools: ziweiPrompt.schools.unwrap().element.options, scopes: ziweiPrompt.scope.unwrap().options, note: '支持精确出生、民用时辰或未知时辰；选择运限须提供不早于全部候选的 referenceTime，可用 candidateIndex 聚焦候选。' },
  'astrolabe-range': { ...astrolabeChoices, note: '出生时间逐秒分页；本命每页最多 20 秒，推运最多 2 秒，周期事件每页 1 秒且周期页为 1 日；出生与周期游标分别续取。' },
  'astrolabe': { ...astrolabeChoices, note: '本命及指定时点推运（含行运、返照、次限、太阳弧、年月小限、黄道释放、星图地理摘要、法达星限）；可指定太阳返照地点，可选四颗小行星和最多 7 日一页的周期扫描；出生范围使用 astrolabe-range。' },
  'astrolabe-synastry': { schools: astrolabeSynastryPrompt.schools.unwrap().element.options, note: '双人本命盘、五种跨盘相位、双向落宫、传统接纳互容、组合中点盘、Davison 时空盘与双人马克思盘；referenceTime 支持双人行运参考，syncYears 支持双人年度同步运限。' },
  vedic: { topicIds: vedicPrompt.topic.unwrap().options, schools: vedicPrompt.schools.unwrap().element.options, ayanamsas: vedicOptions.ayanamsa.unwrap().options, note: '印度占星 D1/D9/D10、月宿与大运。独立 MCP/API 提供 birth2 时计算八部合婚与火星煞互抵。网页综合合盘（multi-compat）可汇总印占与其他双人体系。' },
  suyao: { schools: suyaoPrompt.schools.unwrap().element.options, note: '《宿曜经》二十七宿：支持单人农历查表宿与天文恒星真宿双口径对照、七曜与二十八宿值日、以及双人三九秘法（安坏/荣亲/危成/友衰/业胎）。' },
  'human-design': { schools: humanDesignPrompt.schools.unwrap().element.options, note: '人类图输出 9 大中心、36 通道、类型、权威、人生角色与 PHS 变量。独立 MCP/API 的 referenceTime 指定过境与太阳回归时刻，birth2 启用双人合图。网页可将其纳入综合合盘或多术数合参。' },
  maya: { schools: mayaPrompt.schools.unwrap().element.options, note: '玛雅历（Dreamspell 13月亮卓尔金历）：按公历生日（含 2/29 0.0 Hunab Ku 不递增规则）计算主印记 Kin、太阳图腾、银河音调、波符、五方神谕与双人合盘 Kin。' },
  runes: { schools: runesPrompt.schools.unwrap().element.options, note: '古弗萨克卢恩符文（Elder Futhark 24符）：支持单符/三符/五符/九符与手工录入，严格执行 9 枚对称不可逆符文约束与防篡改追问。' },
  'ziwei-cards': { schools: ziweiCardsPrompt.schools.unwrap().element.options, note: '紫微牌（28张：14主星+14辅煞）：支持单/三/五/关系/抉择牌阵、占时日干四化联动与经典组合制衡检验。' },
  yapai: { schools: yapaiPrompt.schools.unwrap().element.options, note: '牙牌神数采用 32 张文武骨牌，支持三副定局、单副、双牌及古法三轮整排计开（classical-full）。' },
  horary: { schools: horaryPrompt.schools.unwrap().element.options, houseSystems: horaryOptions.houseSystem.unwrap().options, note: '古典卜卦占星（William Lilly 体系）：以 Regiomontanus 宫位与古典七星计算审盘警示、合根性、月亮空亡、尊贵接纳、入出相与光线传递/收集。' },
  'qimen-lifetime': {
    topics: qimenLifetimeInput.shape.topics.unwrap().element.options, schools: lifetimePrompt.schools.unwrap().element.options,
    scopes: lifetimePrompt.scope.unwrap().options, detailModes: lifetimePrompt.detailMode.unwrap().options,
    stageModels: qimenLifetimeInput.shape.stagePolicy.unwrap().options.map((option) => option.shape.model.value),
    calculationRules: qimenLayoutChoices,
    note: '支持精确出生或范围候选秒、四种分运模型及可选流年动态扫描。排局参数在顶层，feipanMode 仅适用于飞盘。年计沿用布宫方式，另依三元定局。',
  },
  minglu: {
    topics: mingluPrompt.topic.unwrap().options, detailModes: mingluPrompt.detailMode.unwrap().options,
    firdariaSchools: mingluInput.shape.firdariaSchool.unwrap().options,
    calculationRules: {
      qimenMethod: qimenLayoutChoices.method, qimenFeipanMode: qimenLayoutChoices.feipanMode,
      qimenJuMethod: qimenLayoutChoices.juMethod, qimenCenterPalace: qimenLayoutChoices.centerPalace,
    },
    note: '综合命录按 include 启用子盘。astroOptions、qizhengOptions、vedicOptions、suyaoOptions、humanDesignOptions 分别沿用对应单人盘设置，生成分节 Markdown 与提示词。启用西洋星盘且提供 referenceTime 时，可在顶层用 firdariaSchool 指定法达表。奇门终身局启用后读取顶层 qimen 前缀参数，qimenFeipanMode 仅适用于飞盘，行限取四柱四限。',
  },
  fortune: { topics: fortunePrompt.topic.unwrap().options, detailModes: fortunePrompt.detailMode.unwrap().options, scopes: fortuneInput.shape.scope.unwrap().options, note: '日运、月运、年运推演：不选案例时按流时历法与五运六气输出通用运势；传入 birth/gender/location 时结合个人八字喜忌、紫微流运与星盘行运输出定制化趋势概览与报告提示词。' },
  ...catalog,
  meihua: { ...catalog.meihua, calculationRules: { meihua: { ziHourMode: meihuaInput.shape.meihua.unwrap().shape.ziHourMode.unwrap().options } } },
  qimen: { ...catalog.qimen, calculationRules: { qimen: qimenLayoutChoices }, note: 'feipanMode 仅适用于飞盘，全飞不用寄宫。juMethod 仅时家、日家可选。' },
} satisfies Record<Method, unknown>;

function catalogEntry(method: Method) {
  const entry = promptCatalog[method];
  const groups = schoolGroups(method);
  const schoolOptions = groups.length ? {
    ...Object.fromEntries(groups.filter(({ field }) => !(field in entry)).map(({ field, options }) => [field, options.map(({ id }) => id)])),
    schoolGuides: groups,
  } : undefined;
  return { ...entry, ...schoolOptions, ...(supportsClassicalReferences(method) ? { includeClassics: true as const } : {}) };
}

export function getPromptCatalog(enabled: readonly Method[]) {
  return Object.fromEntries(enabled.map((method) => [method, catalogEntry(method)]));
}
