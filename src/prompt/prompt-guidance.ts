import guidanceRules from './guidance-rules.json';
import { getEvidenceFocus, getEvidenceGroundingRule, getPaginationBoundaryRule, CLASSICS_EVIDENCE_HEADER } from './prompt-evidence';
import { getTopicFocusRule, resolveInstantKind, SECONDARY_TOPIC_HINT } from './prompt-topics';
import type { PromptMeta } from './prompt-meta';
import { movePromptQuestionToEnd } from './prompt-question';
import { parsePromptBlocks, renderPromptBlocks } from './prompt-blocks';
import {
  hasSection, mapSections, parsePromptDocument, removeSections, renderPromptDocument,
} from './prompt-document';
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
} from '../method-registry';
import { parseQuestionContext, type QuestionTopic } from '../systems/question-context';

const GUIDANCE_HEADER = '【解读与交付契约】';
const CUSTOM_FRAMEWORK_RE = /^【(?:指定|推荐)解读框架：/;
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

const DIVINATION_SCENARIO_RULE = '一事一占：应期只按已列条件判断，缺依据时提示观察节点；追问沿用原盘不重起。';

const SCENARIO_RULES: Partial<Record<MethodFamily, string>> = {
  ...guidanceRules.scenarioRules,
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
  if (SYNASTRY_METHODS.has(method)) return '双盘对照：先简述双方底色再析跨盘互动；多候选时分别说明差异，不私自选盘。';
  const family = METHOD_FAMILY[method];
  if (family === 'multi-natal' || (family === 'instant' && resolveInstantKind(promptText, meta) === 'mixed')) {
    if (family === 'instant') {
      return '即时多体系：按已算即时体系分述当前时刻盘面与待补条件，不虚构个人出生盘或大运；禁跨体系自创映射、投票或合分，不可比较处标明“无法比较/依据不足”。';
    }
    if (method === 'fortune') {
      return uncertainMultiNatalTime
        ? '运势多体系与未定时辰：各维与综合分为引擎既定参考；按体系分述成因，严禁私选单一时辰或自创跨体系映射合分，不可比较处标“依据不足/无法比较”。'
        : '运势多体系：各维与综合分为引擎既定参考；按体系分述成因，禁自创跨体系映射或另行合分，不可比较处标“依据不足/无法比较”。';
    }
    if (uncertainMultiNatalTime) {
      return '多候选考时与多体系：严禁私自选盘凑互证；先分述共同特征、分化点与待补条件，不可比较处标“无法比较/依据不足”，引导提供 2–3 件过往大事定盘（幼童跳过）。';
    }
    return exactCrossBalance
      ? '多体系边界：分述各已算体系事实与待补条件，仅可复述已提供的同确切出生时刻八字×紫微结构化互证及其反证，禁跨范式自创映射、投票或合分，其余标“无法比较/依据不足”。'
      : '多体系边界：分述各已算体系事实与待补条件；禁跨范式自创映射、投票或合分，未提供同确切出生时刻互证处一律标明“无法比较/依据不足”。';
  }
  const uncertainTime = hasUncertainTimeSignal(method, promptText, meta);
  if (uncertainTime) {
    if (
      family === 'bazi' || family === 'ziwei' || ASTROLOGY_METHODS.has(method)
      || family === 'bazi-reverse' || family === 'qimen-lifetime'
    ) {
      return '多候选考时：不私自选盘；先列共同稳定特征与时辰分化点，再引导提供 2–3 件过往大事定盘（幼童跳过）。';
    }
    if (NAMING_METHODS.has(method)) {
      return '多候选起名：出生时段未定不私选八字，仅参共同特征；侧重字义、书写难度、重名度及普通话/方言谐音与避讳。';
    }
    if (TRADITIONAL_DIVINATION_METHODS.has(method) || MACRO_LUCK_METHODS.has(method)) {
      const base = SCENARIO_OVERRIDES[method] ?? SCENARIO_RULES[family] ?? '';
      const rangeGuard = '多分支范围：严禁私自选定单一分支，先分述共同特征与分化条件再对应核验。';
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
  [RANGE_COMPARE_METHODS, '输出格式：① 差异/范围结论 → ② 共同特征 → ③ 分支分化与核验点 → ④ 考时或下一步建议。'],
  [NAMING_METHODS, '输出格式：① 综合印象与方案对比 → ② 字义、音律与重名/谐音排查 → ③ 传统数理五行 → ④ 取舍建议。'],
  [FENGSHUI_METHODS, '输出格式：① 优先吉位推荐 → ② 关键依据 → ③ 避开冲煞/争议位 → ④ 落地布置建议。'],
  [MACRO_LUCK_METHODS, '输出格式：① 年度大势总断 → ② 气候/趋势依据 → ③ 顺风点与防备点 → ④ 务实处事建议。'],
];

function isCardReading(method: Method): boolean {
  return RUNES_METHODS.has(method) || CHINESE_CARDS_METHODS.has(method) || CARD_SIGN_METHODS.has(method) || method === 'number-energy';
}

function getReplyStructureRule(method: Method, style: PromptReplyStyle, promptText: string): string {
  const fixed = REPLY_BY_METHOD[method] ?? REPLY_BY_GROUP.find(([methods]) => methods.has(method))?.[1];
  if (fixed) return fixed;
  if (isCardReading(method)) {
    return style === 'concise'
      ? '输出格式（精简直白）：① 结论（1–2 句）→ ② 关键线索与盲区（2–3 条）→ ③ 眼下动作（1–2 条）。'
      : '输出格式：① 一句话点题 → ② 核心线索（2–3 条）→ ③ 易忽略盲区 → ④ 眼下动作。';
  }
  if (method === 'fortune' && promptText.includes('【AI 报告输出规范】')) {
    return '输出格式：严格按上方【AI 报告输出规范】分节输出，不抄录加减分日志。';
  }
  if (style === 'concise') {
    return '输出格式（精简直白）：① 结论（1–2 句）→ ② 关键依据与变数（2–3 条）→ ③ 眼下动作（1–2 条）。';
  }
  if (style === 'deep') {
    const hasClassics = CLASSICS_EVIDENCE_HEADER.test(promptText);
    const layerDesc = hasClassics
      ? '盘面事实、命中规则与原典/释义（未附原文不补造）'
      : '盘面事实、命中规则与推演逻辑（未附古籍不补造）';
    return `输出格式（专业详尽）：① 核心定调与现实对照 → ② 深度拆解（${layerDesc}）→ ③ 阶段走势与触发条件 → ④ 阻力、流派边界与反证 → ⑤ 落地策略。`;
  }
  return '输出格式：① 核心结论（2–3 句）→ ② 关键依据（先说现实含义再点盘面信号）→ ③ 阻力与反转征兆 → ④ 具体建议。';
}

const HIGH_RISK_DOMAIN_GUARDRAIL =
  '高风险现实领域边界：涉及投资理财、医疗健康、法律诉讼或人身安全时，不给确定指令，明示术数仅供参考、以事实与持牌专业意见为准。';

function needsHighRiskGuardrail(topic: QuestionTopic, question: string): boolean {
  if (topic === 'caifu' || topic === 'guaishen' || topic === 'litigation') return true;
  if (!question) return false;
  return /(投资|理财|股票|基金|炒股|期货|币圈|借贷|债务|买房|卖房|房产|医疗|就医|医院|体检|手术|吃药|病|健康|康复|法律|官司|诉讼|仲裁|维权|律师|报警|人身安全|抑郁|轻生)/.test(
    question,
  );
}

function resolveGuidanceOptions(explicit?: PromptGuidanceOptions): Required<Omit<PromptGuidanceOptions, 'topTaskAnchor'>> {
  const fromProvider = getDefaultPromptGuidanceProvider()?.() ?? {};
  const merged = { ...fromProvider, ...explicit };
  return {
    enableContract: merged.enableContract ?? true,
    replyStyle:
      merged.replyStyle === 'concise' || merged.replyStyle === 'deep' ? merged.replyStyle : 'standard',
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
    '直接依上方引擎结果作答，不重算、不编造原文、页码或日期；缺项如实简述。',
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
      : `兼顾焦点：结合${secondary}${card ? '给出可行提醒。' : '补充判断与实操提醒。'}`)
    : primary;

  if (card) {
    const cardGuard = method === 'ssgw' || method === 'zhuge'
      ? '严禁编造签诗历史典故、古人注疏或出处。'
      : method === 'number-energy'
        ? '严禁将“绝命、五鬼、六煞、祸害”及数理“凶/大凶”字面恐吓化或宿命化。'
        : '';
    return render([
      `紧扣上方「${getEvidenceFocus(method, promptText, false, meta)}」用大白话直断当下处境与可行建议，不重算、不编造出处；追问沿用原盘。${cardGuard}`,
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
    `直接依上方盘面给明确结论，紧扣核心「${getEvidenceFocus(method, promptText, exactCrossBalance, meta)}」用大白话讲清现实含义与反转征兆；不重算盘面、不抄录内部标签、不编造出处或古籍原句${timingGapNote}。`,
    highRiskRule,
    getEvidenceGroundingRule(method, promptText),
    getPaginationBoundaryRule(promptText, meta),
    getScenarioRule(method, promptText, uncertainMultiNatalTime, exactCrossBalance, meta),
    topicRule, outputRule,
  ]);
}

/**
 * 将本地推荐解读框架与已有提示词无冲突融合：
 * 若存在【解读与交付契约】中的默认“输出格式”条目，将其替换为指向该框架的衔接语，
 * 避免同一份提示词末尾并排出现两套互相矛盾的输出模板。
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
      '$1输出格式：严格按下方【指定解读框架】分步输出，结论直白、短段配要点。',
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
  meta?: PromptMeta,
): T {
  if (!prompt || typeof prompt.text !== 'string' || !prompt.text.trim()) return prompt;
  const resolved = resolveGuidanceOptions(options);
  const moved = movePromptQuestionToEnd(prompt, question);
  let doc = parsePromptDocument(moved.text!, GUIDANCE_PARSE_OPTIONS);

  if (resolved.customFramework) {
    doc = removeSections(doc, '【AI 报告输出规范】');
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
