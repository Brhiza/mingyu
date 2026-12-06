import guidanceRules from './guidance-rules.json';
import { getEvidenceFocus, getEvidenceGroundingRule, getPaginationBoundaryRule, CLASSICS_EVIDENCE_HEADER } from './prompt-evidence';
import { getTopicFocusRule, resolveInstantKind, SECONDARY_TOPIC_HINT } from './prompt-topics';
import type { PromptMeta } from './prompt-meta';
import { movePromptQuestionToEnd } from './prompt-question';
import { parsePromptBlocks, renderPromptBlocks } from './prompt-blocks';
import {
  hasSection, mapSections, parsePromptDocument, prependSection, removeSections, renderPromptDocument,
} from './prompt-document';
import { getBeijingYear } from '../systems/shared/fixed-offset-time';
import type { Method } from '../schemas/index';
import {
  ASTROLOGY_METHODS,
  METHOD_FAMILY,
  type MethodFamily,
  CARD_SIGN_METHODS,
  CHINESE_CARDS_METHODS,
  FENGSHUI_METHODS,
  HORARY_METHODS,
  HUMAN_DESIGN_METHODS,
  MAYA_METHODS,
  RUNES_METHODS,
  MACRO_LUCK_METHODS,
  MULTI_NATAL_METHODS,
  NAMING_METHODS,
  RANGE_COMPARE_METHODS,
  REFERENCE_LOOKUP_METHODS,
  SUYAO_METHODS,
  SYNASTRY_METHODS,
  TRADITIONAL_DIVINATION_METHODS,
  VEDIC_METHODS,
  WESTERN_ASTRO_METHODS,
  ZIWEI_METHODS,
} from '../method-registry';
import { getYearSixtyCycle } from '../systems/ganzhi-foundation';
import { parseQuestionContext, type QuestionTopic } from '../systems/question-context';

const GUIDANCE_HEADER = '【解读与交付契约】';
const TOP_ANCHOR_HEADER = '【顶部任务锚点】';
const CUSTOM_FRAMEWORK_RE = /^【(?:指定|推荐)解读框架：/;
const LONG_PROMPT_ANCHOR_THRESHOLD = 1600;
const GUIDANCE_PARSE_OPTIONS = { maxInlineHeaderLength: 18 } as const;

import {
  getDefaultPromptGuidanceProvider,
  setDefaultPromptGuidanceProvider,
  type PromptGuidanceOptions,
  type PromptGuidanceProvider,
  type PromptReplyStyle,
} from './prompt-guidance-provider';

export {
  setDefaultPromptGuidanceProvider,
  type PromptGuidanceOptions,
  type PromptGuidanceProvider,
  type PromptReplyStyle,
};

function hasUncertainTimeSignal(method: Method, promptText: string, meta?: PromptMeta): boolean {
  if (meta?.uncertainTime !== undefined) return meta.uncertainTime;
  if (method === 'astrolabe-range' || method === 'qizheng-range') return true;
  if (method === 'bazi-reverse') return /候选\s*(?:[2-9]|\d{2,})|候选范围[^\n]*(?:[2-9]|\d{2,})/.test(promptText);
  return /(?:【区间分支\s*1】|【分支\s*1】|【稳定与候选】|【候选时段|【出生时间交集】|【合参出生候选\s*\d+】|该区间并非确定出生时刻|不能将任一候选当作确定出生时刻|出生时段未定|当前出生时刻未锁定单一确切瞬时)/.test(
    promptText,
  );
}

function hasExactBaziZiweiCrossBalance(
  method: Method, promptText: string, uncertainTime: boolean, meta?: PromptMeta,
): boolean {
  if (meta?.hasExactCrossBalance !== undefined) return meta.hasExactCrossBalance;
  if (method !== 'bazi-ziwei' && method !== 'minglu') return false;
  if (uncertainTime) return false;
  if (promptText.includes('［因输入不足无法比较］')) return false;
  if (promptText.includes('按各出生候选分别核验')) return false;
  if (!promptText.includes('【八字×紫微专用结构化互证（同确切出生时刻）】')
    && !promptText.includes('【跨体系同向共振与分歧制衡】')) return false;
  return promptText.includes('资料状态：complete')
    || promptText.includes('［相互印证/同向共振')
    || promptText.includes('［冲突/分歧制衡')
    || promptText.includes('［互补线索');
}

const DIVINATION_SCENARIO_RULE = '一事一占：紧扣所问主体与当前盘面；应期只按已列条件判断，缺依据时改为提示关键观察节点；追问沿用原盘不重起。';
const CARD_SIGN_SCENARIO_RULE = '温和直白：用生活化语言解读当下处境与心理盲区，不堆砌学术审查腔或免责话术；追问沿用原盘不重抽。';

const SCENARIO_RULES: Partial<Record<MethodFamily, string>> = {
  ...guidanceRules.scenarioRules,
  'card-sign': CARD_SIGN_SCENARIO_RULE,
  'number-energy': CARD_SIGN_SCENARIO_RULE,
  liuyao: DIVINATION_SCENARIO_RULE,
  meihua: DIVINATION_SCENARIO_RULE,
  qimen: DIVINATION_SCENARIO_RULE,
  liuren: DIVINATION_SCENARIO_RULE,
  jinkoujue: DIVINATION_SCENARIO_RULE,
  xiaoliuren: DIVINATION_SCENARIO_RULE,
  taiyi: DIVINATION_SCENARIO_RULE,
  'sanshan-shengbei': DIVINATION_SCENARIO_RULE,
  'random-divination': DIVINATION_SCENARIO_RULE,
};

const SCENARIO_OVERRIDES: Partial<Record<Method, string>> = guidanceRules.scenarioOverrides;

function getScenarioRule(
  method: Method,
  promptText: string,
  uncertainMultiNatalTime: boolean,
  exactCrossBalance: boolean,
  meta?: PromptMeta,
): string {
  if (SYNASTRY_METHODS.has(method)) return '双盘对照：先简述双方底色再析跨盘互动；若含多候选，分别说明差异，不私自选盘。';
  const family = METHOD_FAMILY[method];
  if (family === 'multi-natal' || (family === 'instant' && resolveInstantKind(promptText, meta) === 'mixed')) {
    if (family === 'instant') {
      return '即时多体系证据边界：先按已算即时体系分述当前时刻盘面事实、规则命中与待补条件（不虚构个人出生盘或个人大运）；禁止将不同体系的术语、宫位、星曜、五行标签自创映射、投票或合成一个分数，跨体系维度一律标明“无法比较/依据不足”并分述。';
    }
    if (method === 'fortune') {
      return uncertainMultiNatalTime
        ? '运势多体系边界与未定时辰：上方各维与综合分为引擎既定参考（已按各候选一致事实降级），请按体系分别拆解具体成因、助力与避坑点；严禁私自选定单一时辰候选或脑补缺失的紫微/星盘宫位，禁止自创跨体系术语映射或另行合成新分数，无直接对比依据处明确“依据不足/无法比较”。'
        : '运势多体系边界：上方各维与综合分为引擎既定参考，请按体系分别拆解具体成因、助力与避坑点；禁止自创跨体系术语映射或另行合成新分数，无直接对比依据处明确“依据不足/无法比较”。';
    }
    if (uncertainMultiNatalTime) return '多候选考时与多体系边界：严禁私自选盘，未知时辰不得从候选盘挑一个凑互证；须先按已算体系分述候选共同特征、分化点、适用阶段与待补条件，跨体系标明“无法比较/依据不足”，再引导提供 2–3 件过往大事年份定盘（宝宝/青少年跳过考时）。';
    return exactCrossBalance
      ? '多体系证据边界：先按已算体系分述盘面事实、规则命中、适用阶段与待补条件；禁止将不同体系的术语、宫位、星曜、五行标签自创映射、投票或合成一个分数，仅可复述上方同确切出生时刻八字×紫微专用结构化互证及其反证与成立条件，其余维度一律标明“无法比较/依据不足”。'
      : '多体系证据边界：先按已算体系分述盘面事实、规则命中、适用阶段与待补条件；禁止将不同体系的术语、宫位、星曜、五行标签自创映射、投票或合成一个分数；本次未提供同确切出生时刻八字×紫微专用结构化互证，跨体系维度一律标明“无法比较/依据不足”并分述。';
  }
  const uncertainTime = hasUncertainTimeSignal(method, promptText, meta);
  if (uncertainTime) {
    if (
      family === 'bazi' || family === 'ziwei' || ASTROLOGY_METHODS.has(method)
      || family === 'bazi-reverse' || family === 'qimen-lifetime'
    ) {
      return '多候选考时：不私自选盘；先分出「各候选共同稳定特征」与「因时辰而异的差异点」，再引导提供 2–3 件过往大事年份定盘（宝宝/青少年跳过考时）。';
    }
    if (NAMING_METHODS.has(method)) {
      return '多候选出生时段与起名实用：出生时段未定时严禁私自选定单一八字候选，仅取各候选共同特征参看；不用单姓天格吉凶吓唬家长；评估字义气质、简体书写难度、重名度风险，并提醒用普通话/方言连读排查谐音及长辈避讳。';
    }
    if (TRADITIONAL_DIVINATION_METHODS.has(method) || MACRO_LUCK_METHODS.has(method)) {
      const base = SCENARIO_OVERRIDES[method] ?? SCENARIO_RULES[family] ?? '';
      const rangeGuard = '多分支时间范围：严禁私自选定某一分支当作确切起盘时刻，须先分述各分支共同特征与分化条件，再按实际发生时段对应核验。';
      return base ? `${rangeGuard}${base}` : rangeGuard;
    }
  }
  return SCENARIO_OVERRIDES[method] ?? SCENARIO_RULES[family] ?? '';
}

function hasTimingData(promptText: string, meta?: PromptMeta): boolean {
  if (meta?.hasTiming !== undefined) return meta.hasTiming;
  return /(?:【岁运动态|【大运】|【流年|【运限动态|【阶段运限|【指定时刻岁运】|【流年十二流月时间线】|【推运参考】|【行限与流年小限|【黄历|小限年运：|流曜：|Vimshottari|行运焦点：)/.test(
    promptText,
  );
}

const REPLY_BY_METHOD: Partial<Record<Method, string>> = guidanceRules.replyByMethod;

const REPLY_BY_GROUP: Array<[ReadonlySet<Method>, string]> = [
  [RANGE_COMPARE_METHODS, '输出格式：① 一句话差异/范围结论 → ② 共同稳定特征 → ③ 各分支差异与边界核对点 → ④ 考时或下一步使用建议。'],
  [NAMING_METHODS, '输出格式：① 综合印象或精选方案对比 → ② 字义、音律与重名/谐音排查 → ③ 传统数理与五行参考（白话简述）→ ④ 实用取舍建议。'],
  [FENGSHUI_METHODS, '输出格式：① 一句话明确推荐（优选日期吉时 / 优先安全吉位）→ ② 关键依据（大白话拆解）→ ③ 必须避开的冲煞或争议位提醒 → ④ 可直接落地的布置或行动建议。'],
  [MACRO_LUCK_METHODS, '输出格式：① 一句话年度大势总断 → ② 核心气候/趋势依据（转译为现代冷暖干湿体感或行业趋势，不堆砌古文病症/凶辞吓人）→ ③ 顺风点与防备点 → ④ 务实生活或处事建议。'],
];

function isCardReading(method: Method): boolean {
  return RUNES_METHODS.has(method) || CHINESE_CARDS_METHODS.has(method) || CARD_SIGN_METHODS.has(method) || method === 'number-energy';
}

function getReplyStructureRule(method: Method, style: PromptReplyStyle, promptText: string): string {
  const fixed = REPLY_BY_METHOD[method] ?? REPLY_BY_GROUP.find(([methods]) => methods.has(method))?.[1];
  if (fixed) return fixed;
  if (isCardReading(method)) {
    return style === 'concise'
      ? '输出格式（精简直白）：分 3 小节清晰排版，每节带简短标题和要点——① 先说结论（1–2 句点题）→ ② 关键线索与盲区（2–3 条生活化依据 + 1 句留意点）→ ③ 眼下建议（1–2 条立刻能做的事）。'
      : '输出格式（易读结构）：用温暖直白的口吻分 4 小节清晰排版，每段不超过 3 句、带简短小标题——① 一句话点题（直给当下核心结论）→ ② 关键线索拆解（用大白话讲清 2–3 个核心信号）→ ③ 容易忽略的盲区（点出心态或外在变量）→ ④ 眼下可以怎么做（2–3 条接地气的具体动作）。';
  }
  if (method === 'fortune' && promptText.includes('【AI 报告输出规范】')) {
    return '输出格式：严格按上方【AI 报告输出规范】分节输出，保持简洁直白、不重复抄录加减分日志。';
  }
  if (style === 'concise') {
    return '输出格式（精简直白）：分 3 小节清晰排版，每节带简短标题和要点——① 先说结论（1–2 句直给定调）→ ② 关键依据与变数（2–3 条生活含义+括号信号，点明最大阻力或反证条件）→ ③ 眼下建议（1–2 条最优先的具体动作）。';
  }
  if (style === 'deep') {
    const hasClassics = CLASSICS_EVIDENCE_HEADER.test(promptText);
    const layerDesc = hasClassics
      ? '分层拆解盘面事实、命中规则与原典/释义（明确标注待核项，未附原文不补造）'
      : '分层拆解盘面事实、命中规则与推演逻辑（未附古籍不补造）';
    return `输出格式（专业详尽）：分 5 小节分层排版，每节带简短标题，先给通俗结论再附专业依据——① 核心定调与现实对照（总断 + 1 条供自检的现实行为对照）→ ② 盘面深度拆解（${layerDesc}）→ ③ 专题与阶段走势（优势配置、短板代价与引动窗口，无推运只给触发条件）→ ④ 变数、流派边界与反证预警（将【反证/制衡】转译为出现何种征兆时结论转向）→ ⑤ 阶段落地策略（短中长期可执行动作）。`;
  }
  return '输出格式（清晰易读）：分 4 小节清晰排版，短段配要点——① 一句话先看结论（2–3 句直给判断）→ ② 为什么这么看（挑 2–3 条核心依据，先讲现实含义再括号点明信号，附 1 条可核验的现实特征对照）→ ③ 机会、阻力与反转信号（顺风点、核心卡点与触发/反证征兆）→ ④ 接下来怎么做（2–3 条具体动作与预案）。';
}

const HIGH_RISK_DOMAIN_GUARDRAIL =
  '高风险现实领域边界：涉及投资理财、医疗健康、法律诉讼或人身安全时，严禁给确定结论或买卖/诊疗/胜诉等指令，须明示术数仅作参考、决策以事实与持牌专业意见为准。';

function needsHighRiskGuardrail(topic: QuestionTopic, question: string): boolean {
  if (topic === 'caifu' || topic === 'guaishen' || topic === 'litigation') return true;
  if (!question) return false;
  return /(投资|理财|股票|基金|炒股|期货|币圈|借贷|债务|买房|卖房|房产|医疗|就医|医院|体检|手术|吃药|病|健康|康复|法律|官司|诉讼|仲裁|维权|律师|报警|人身安全|抑郁|轻生)/.test(
    question,
  );
}

function resolveGuidanceOptions(explicit?: PromptGuidanceOptions): Required<PromptGuidanceOptions> {
  const fromProvider = getDefaultPromptGuidanceProvider()?.() ?? {};
  const merged = { ...fromProvider, ...explicit };
  return {
    enableContract: merged.enableContract ?? true,
    replyStyle:
      merged.replyStyle === 'concise' || merged.replyStyle === 'deep' ? merged.replyStyle : 'standard',
    topTaskAnchor: merged.topTaskAnchor ?? false,
    customFramework: typeof merged.customFramework === 'string' ? merged.customFramework.trim() : '',
  };
}

export function buildPromptGuidance(
  method: Method, question = '', promptText = '', options?: PromptGuidanceOptions, meta?: PromptMeta,
): string {
  const resolved = resolveGuidanceOptions(options);
  const framework = resolved.customFramework && `【用户自定义规则框架】\n${resolved.customFramework}`;
  if (!resolved.enableContract) return framework;

  const customOutputRule =
    resolved.replyStyle === 'concise'
      ? '输出格式（精简直白）：严格按下方【用户自定义规则框架】分步输出。'
      : resolved.replyStyle === 'deep'
        ? '输出格式（专业详尽）：严格按下方【用户自定义规则框架】分步输出。'
        : '输出格式：严格按下方【用户自定义规则框架】分步输出。';
  const outputRule = framework ? customOutputRule : getReplyStructureRule(method, resolved.replyStyle, promptText);
  const render = (rules: string[]) => [
    [GUIDANCE_HEADER, ...rules.filter(Boolean).map((line, index) => `${index + 1}. ${line}`)].join('\n'),
    framework,
  ].filter(Boolean).join('\n\n');

  if (REFERENCE_LOOKUP_METHODS.has(method)) return render([
    '直给事实，不重算或编造：直接依据上方引擎结果回答，不重算或补编原文、页码、版本/卷次或日期；资料有缺或年份不符时如实简短说明。',
    outputRule,
  ]);

  const { inferredTopic: topic = 'general', secondaryTopic } = question ? parseQuestionContext(question) : {};
  const highRiskRule = needsHighRiskGuardrail(topic, question) || (secondaryTopic && needsHighRiskGuardrail(secondaryTopic, ''))
    ? HIGH_RISK_DOMAIN_GUARDRAIL : '';
  const card = isCardReading(method);
  const primary = getTopicFocusRule(method, topic, promptText, meta);
  const secondary = secondaryTopic && SECONDARY_TOPIC_HINT[secondaryTopic];
  const topicRule = secondary
    ? (primary ? `${primary.replace(/[。.]$/, '')}（兼顾${secondary}）。`
      : `兼顾焦点：结合${secondary}${card ? '给出直接可行的提醒。' : '补充可核验判断与实操提醒。'}`)
    : primary;

  if (card) {
    const signGuard = method === 'ssgw' || method === 'zhuge'
      ? '只依签诗与所附资料直解，严禁编造签诗历史典故、古人注疏或出处。' : '';
    return render([
      `温和直白，沿用原盘：紧扣上方「${getEvidenceFocus(method, promptText, false, meta)}」用生活化大白话直断当下处境与可行建议，不重算、不编造出处、不堆砌免责或审查腔；追问沿用原盘不重抽。${signGuard}`,
      highRiskRule, topicRule, outputRule,
    ]);
  }

  const timingGapNote =
    !HORARY_METHODS.has(method)
    && !TRADITIONAL_DIVINATION_METHODS.has(method)
    && !MAYA_METHODS.has(method)
    && !HUMAN_DESIGN_METHODS.has(method)
    && !NAMING_METHODS.has(method)
    && !SUYAO_METHODS.has(method)
    && method !== 'instant'
    && method !== 'bazi-reverse'
    && method !== 'bazhai'
    && !hasTimingData(promptText, meta)
      ? '；缺时间推演数据时直说需补并只断触发条件，不估具体月份'
      : '';

  const uncertainMultiNatalTime = MULTI_NATAL_METHODS.has(method) && hasUncertainTimeSignal(method, promptText, meta);
  const exactCrossBalance = hasExactBaziZiweiCrossBalance(method, promptText, uncertainMultiNatalTime, meta);
  return render([
    `直面推演，沿用原盘：直接按术数逻辑给明确判断（跳过客套空话与原盘抄录），只挑核心「${getEvidenceFocus(method, promptText, exactCrossBalance, meta)}」展开，不重算、不编造出处或古籍原句${timingGapNote}。`,
    '大白话与边界表达：像懂行好沟通的老师讲盘，结论直白落地，不在正文中照抄“未计算项目/资料状态/【反证】”等内部标签；抓 1–2 条主线写透阻力，并把反证线索转译为“出现何种征兆时结论转向”。',
    highRiskRule,
    getEvidenceGroundingRule(method, promptText),
    getPaginationBoundaryRule(promptText, meta),
    getScenarioRule(method, promptText, uncertainMultiNatalTime, exactCrossBalance, meta),
    topicRule, outputRule,
  ]);
}

function resolveAnchorYear(referenceTime?: string): number {
  if (referenceTime) {
    const trimmed = referenceTime.trim();
    if (/^\d{4}$/.test(trimmed)) {
      const y = Number(trimmed);
      if (y >= 1900 && y <= 2200) return y;
    }
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed)) {
      const y = getBeijingYear(new Date(parsed));
      if (y >= 1900 && y <= 2200) return y;
    }
  }
  return getBeijingYear();
}

function isNonChineseSolarTermMethod(method: Method): boolean {
  return WESTERN_ASTRO_METHODS.has(method)
    || VEDIC_METHODS.has(method)
    || HORARY_METHODS.has(method)
    || HUMAN_DESIGN_METHODS.has(method)
    || MAYA_METHODS.has(method)
    || RUNES_METHODS.has(method)
    || CARD_SIGN_METHODS.has(method)
    || CHINESE_CARDS_METHODS.has(method)
    || method === 'sanshan-shengbei'
    || method === 'zhouyi'
    || method === 'number-energy'
    || method === 'character-query';
}

function buildTopTaskAnchorBody(method: Method, anchorYear?: number, promptText = '', meta?: PromptMeta): string {
  const baseYear = anchorYear ?? getBeijingYear();
  const gregorianAnchor = `紧扣文中问题直接推演；（时间基准：${baseYear}年，次年为${baseYear + 1}年）严格沿用下方引擎既定盘面与指标作答。`;
  const dualTrackAnchor = `紧扣文中问题直接推演；（时间基准：${baseYear}年为${getYearSixtyCycle(baseYear)}年，八字以立春换年、紫微以农历正月初一换年，界前仍属${getYearSixtyCycle(baseYear - 1)}年，${baseYear + 1}年为${getYearSixtyCycle(baseYear + 1)}年）严格沿用下方引擎既定盘面与指标作答。`;
  if (isNonChineseSolarTermMethod(method)) {
    return gregorianAnchor;
  }
  if (method === 'instant') {
    const isWesternInstant = meta?.instantType === 'astrolabe'
      || (!meta?.instantType && promptText.includes('西洋星盘') && !promptText.includes('七政四余')
        && !promptText.includes('即时四柱') && !promptText.includes('即时紫微'));
    if (isWesternInstant) return gregorianAnchor;
    const instantKind = resolveInstantKind(promptText, meta);
    if (instantKind === 'mixed') return dualTrackAnchor;
    const boundary = instantKind === 'ziwei' ? '农历正月初一' : '立春';
    const yearNote = `（时间基准：${baseYear}年为${getYearSixtyCycle(baseYear)}年，${boundary}前仍属${getYearSixtyCycle(baseYear - 1)}年，${baseYear + 1}年为${getYearSixtyCycle(baseYear + 1)}年）`;
    return `紧扣文中问题直接推演；${yearNote}严格沿用下方引擎既定盘面与指标作答。`;
  }
  if (method === 'huangji-jingshi') {
    const isWinterSolsticeMode = promptText.includes('【六日逐爻】') || promptText.includes('【年月日时卦】');
    const ruleNote = isWinterSolsticeMode ? '按冬至换年定值年卦（冬至后入次年岁周）' : '以公历年定值年卦';
    const yearNote = `（时间基准：${baseYear}年为${getYearSixtyCycle(baseYear)}年，${ruleNote}，${baseYear + 1}年为${getYearSixtyCycle(baseYear + 1)}年）`;
    return `紧扣文中问题直接推演；${yearNote}严格沿用下方引擎既定盘面与指标作答。`;
  }
  if (method === 'meihua') {
    const yearNote = `（时间基准：${baseYear}年为${getYearSixtyCycle(baseYear)}年，四柱与月令以立春换年、时间起卦年数依农历正月初一，界前仍属${getYearSixtyCycle(baseYear - 1)}年，${baseYear + 1}年为${getYearSixtyCycle(baseYear + 1)}年）`;
    return `紧扣文中问题直接推演；${yearNote}严格沿用下方引擎既定盘面与指标作答。`;
  }
  if (MULTI_NATAL_METHODS.has(method)) {
    if (method !== 'fortune' || promptText.includes('紫微')) {
      return dualTrackAnchor;
    }
  }
  const boundary = method === 'wuyun-liuqi'
    ? '大寒'
    : ZIWEI_METHODS.has(method) || SUYAO_METHODS.has(method) || method === 'xiaoliuren'
      ? '农历正月初一'
      : '立春';
  const yearNote = `（时间基准：${baseYear}年为${getYearSixtyCycle(baseYear)}年，${boundary}前仍属${getYearSixtyCycle(baseYear - 1)}年，${baseYear + 1}年为${getYearSixtyCycle(baseYear + 1)}年）`;
  return `紧扣文中问题直接推演；${yearNote}严格沿用下方引擎既定盘面与指标作答。`;
}

/**
 * 将本地推荐解读框架与已有提示词无冲突融合：
 * 若存在【解读与交付契约】中的默认“输出格式”条目，将其替换为指向该框架的衔接语，
 * 避免同一份提示词末尾并排出现两套互相矛盾的四步输出模板。
 */
export function mergeFrameworkIntoPrompt(promptText: string, frameworkBlock: string): string {
  if (!promptText.trim() || !frameworkBlock.trim()) return promptText;
  let doc = parsePromptDocument(promptText, GUIDANCE_PARSE_OPTIONS);
  if (hasSection(doc, CUSTOM_FRAMEWORK_RE)) return promptText;
  doc = removeSections(doc, '【AI 报告输出规范】');
  doc = mapSections(doc, (section) => {
    if (section.header !== GUIDANCE_HEADER) return section;
    const body = section.body.replace(
      /^(\d+\.\s*)输出格式(?:（[^）]+）)?[：:][^\n]+$/mu,
      '$1输出格式：严格按下方【指定解读框架】分步结构输出，每节带简短小标题与清晰要点，先给通俗结论再顺带点明盘面依据，每段不超过 3 句，不机械罗列审查标签。',
    );
    return body === section.body ? section : { ...section, body };
  });
  const additions = parsePromptBlocks(frameworkBlock.trim(), GUIDANCE_PARSE_OPTIONS)
    .map(({ header, body }) => ({ header, body }));
  return renderPromptDocument({ ...doc, sections: [...doc.sections, ...additions] });
}

export function applyPromptGuidance<T extends { text?: string } | undefined>(
  method: Method,
  prompt: T,
  question = '',
  options?: PromptGuidanceOptions,
  referenceTime?: string,
  meta?: PromptMeta,
): T {
  if (!prompt || typeof prompt.text !== 'string' || !prompt.text.trim()) return prompt;
  const resolved = resolveGuidanceOptions(options);
  const moved = movePromptQuestionToEnd(prompt, question);
  let doc = parsePromptDocument(moved.text!, GUIDANCE_PARSE_OPTIONS);

  if (resolved.customFramework) {
    doc = removeSections(doc, '【AI 报告输出规范】');
  }

  if (
    resolved.topTaskAnchor
    && prompt.text.length >= LONG_PROMPT_ANCHOR_THRESHOLD
    && !hasSection(doc, TOP_ANCHOR_HEADER)
  ) {
    doc = prependSection(doc, {
      header: TOP_ANCHOR_HEADER,
      body: buildTopTaskAnchorBody(method, resolveAnchorYear(referenceTime), renderPromptBlocks(doc.sections), meta),
    });
  }

  if (!hasSection(doc, GUIDANCE_HEADER)) {
    const guidance = buildPromptGuidance(method, question, renderPromptBlocks(doc.sections), resolved, meta);
    if (guidance) {
      const additions = parsePromptBlocks(guidance, GUIDANCE_PARSE_OPTIONS)
        .map(({ header, body }) => ({ header, body }));
      doc = { ...doc, sections: [...doc.sections, ...additions] };
    }
  }

  const text = renderPromptDocument(doc);
  return text === prompt.text ? prompt : { ...prompt, text };
}
