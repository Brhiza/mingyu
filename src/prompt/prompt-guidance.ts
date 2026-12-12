import { getEvidenceFocus, getEvidenceGroundingRule, getPaginationBoundaryRule } from './prompt-evidence';
import { getTopicFocusRule, SECONDARY_TOPIC_HINT } from './prompt-topics';
import { extractPromptSelection, readPromptSelection, type ParsedPromptSelection } from './prompt-selection';
import { extractChartAge, getReplyStructureRule, getScenarioRule, hasExactBaziZiweiCrossBalance, hasTimingData, hasUncertainTimeSignal, isCardReading, } from './prompt-guidance-scenarios';
import type { PromptMeta } from './prompt-meta';
import { movePromptQuestionToEnd } from './prompt-question';
import { renderPromptBlocks } from './prompt-blocks';
import { hasSection, mapSections, parsePromptDocument, parsePromptSections, promptSection, removeSections, renderPromptDocument, type PromptDocument, type PromptSection, } from './prompt-document';
import type { Method } from '../method-meta';
import { promptSectionHeader } from './prompt-section-ids';
import { FENGSHUI_METHODS, HORARY_METHODS, HUMAN_DESIGN_METHODS, MAYA_METHODS, MULTI_NATAL_METHODS, NAMING_METHODS, REFERENCE_LOOKUP_METHODS, SUYAO_METHODS, SYNASTRY_METHODS, TRADITIONAL_DIVINATION_METHODS, } from '../method-registry';
import { parseQuestionContext, stripNegatedClauses, stripQuestionBackground, type QuestionTopic, } from '../systems/question-context';
import { getDefaultPromptGuidanceProvider, setDefaultPromptGuidanceProvider, type PromptGuidanceOptions, type PromptGuidanceProvider, type PromptReplyStyle, } from './prompt-guidance-provider';

const GUIDANCE_HEADER = promptSectionHeader('contract');
const GUIDANCE_PARSE_OPTIONS = { maxInlineHeaderLength: 18 } as const;

export {
  setDefaultPromptGuidanceProvider,
  type PromptGuidanceOptions,
  type PromptGuidanceProvider,
  type PromptReplyStyle,
};

function hasDstWarning(promptText: string): boolean {
  const unresolvedLines = promptText
    .split('\n')
    .filter((line) => !/(?:四柱完全不变|可直接按原盘直断|不改变四柱)/.test(line))
    .join('\n');
  return /(?:1986–1991[^\n]*夏令时|未校夏令时|未扣夏令时|⚠️\s*夏令时)/u.test(unresolvedLines);
}

function buildRelativeTimeWindowRule(question: string, promptText: string): string {
  if (!question) return '';
  const baseMatch = /(?:基准\s*|排盘基准日快照）：北京时间\s*|推演基准日：\s*|推算基准：\s*)(\d{4})-(\d{2})-(\d{2})/u.exec(promptText);
  if (!baseMatch) return '';
  const [, yStr, mStr, dStr] = baseMatch;
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const baseDate = `${yStr}-${mStr}-${dStr}`;
  const hasMonthly = /(?:【流年十二流月时间线】|近期流月|参考流月|全年流月分布|第1流月)/.test(promptText);
  const grainNote = hasMonthly ? '仅据该窗内流年流月断事' : '当前仅附年度与节点快照、未附流月，严禁细分到具体月份';
  const cleanQ = stripNegatedClauses(stripQuestionBackground(question));
  if (/(?:未来一年|近一年|接下来一年)/.test(cleanQ)) {
    const endDate = `${year + 1}-${mStr}-${dStr}`;
    return `时间窗锁定：问题“未来一年”指 ${baseDate} 至 ${endDate}，${grainNote}，历史快照或超窗年份不作未来窗口。`;
  }
  if (/(?:未来半年|近半年|接下来半年)/.test(cleanQ)) {
    const end = new Date(Date.UTC(year, month - 1 + 6, day)).toISOString().slice(0, 10);
    return `时间窗锁定：问题“近半年”指 ${baseDate} 至 ${end}，${grainNote}，超窗年份不作近期窗口。`;
  }
  if (/明年/.test(cleanQ)) {
    return `时间窗锁定：问题“明年”指 ${year + 1} 年，${grainNote}，勿把往年快照混作明年窗口。`;
  }
  return '';
}

function hasClockOrDegreeBoundaryWarning(promptText: string): boolean {
  return /(?:⚠️\s*(?:临界时辰|换时|临界提示|晚子时分歧|上升点处于星座临界|跨体系真太阳时口径提示)|临界提示|星座交界|Rashi Sandhi|极端交界|距Tone|距爻界)/u.test(promptText);
}

const HIGH_RISK_DOMAIN_GUARDRAIL =
  '高风险现实领域边界：涉及投资理财、商业签约、重大商业决策、重大职业变动、医疗健康、法律诉讼或人身安全时，不给确定指令，明示术数仅供参考、以事实与持牌专业意见为准。';

const HIGH_RISK_HEALTH_GUARDRAIL =
  '高风险现实领域边界：涉及医疗健康、投资理财、商业签约、重大商业决策、重大职业变动、法律诉讼或人身安全时，不给确定指令；术数仅供参考、非医疗诊断，身体不适须及时就医并遵医师指导。';

const HEALTH_MEDICAL_RE =
  /(?:医疗|就医|医院|体检|手术|吃药|用药|处方|开药|生病|患病|疾病|病症|病情|健康|康复|失眠|体质|调养|调理身体|身体不适|不适|治病|看病)/u;

const WUYUN_MEDICAL_GUARDRAIL =
  '医疗与地域边界：若用户已诉胸闷、喘促、胸痛、高热等不适或询问用药，开篇须先建议及时就医并遵医嘱，再谈节气起居参考；五运六气源自中原/北半球温带节气气候（热带、南半球或高原局地须结合当地实测修正），仅作生活偏性参考，绝不替代医师面诊、严禁开具具体中药处方（含司天方）或剂量；《素问》病候属古典气候文献表述，严禁套用运气文字延误诊治。';

function needsHealthGuardrail(topic: QuestionTopic, secondary: QuestionTopic | undefined, allTopics: readonly QuestionTopic[], question: string): boolean {
  if (topic === 'guaishen' || secondary === 'guaishen' || allTopics.includes('guaishen')) return true;
  if (!question) return false;
  return HEALTH_MEDICAL_RE.test(stripNegatedClauses(stripQuestionBackground(question)));
}

function needsHighRiskGuardrail(topic: QuestionTopic, question: string): boolean {
  if (topic === 'caifu' || topic === 'guaishen' || topic === 'litigation') return true;
  if (!question) return false;
  return /(投资|理财|股票|基金|炒股|期货|币圈|借贷|债务|财务|资金链|现金流|破产|亏损|抵押|买房|卖房|房产|盈利|开店|开新店|回本|并购|股权|创业|合伙|合资|合作经营|谈合作|商务合作|签约|合同|协议|代理|授权|条款|法务|对赌|新品|产品上线|新产品|上线推广|商业决策|定价|上市|融资|立项|出海|跳槽|裸辞|竞聘|转岗|调动|医疗|就医|医院|体检|手术|吃药|病|健康|康复|法律|官司|诉讼|仲裁|维权|律师|报警|人身安全|抑郁|轻生)/.test(
    stripNegatedClauses(stripQuestionBackground(question)),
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
  return renderPromptBlocks(buildGuidanceSections(method, question, promptText, options, meta));
}

function buildGuidanceSections(
  method: Method, question: string, promptText: string, options?: PromptGuidanceOptions, meta?: PromptMeta,
  selection?: ParsedPromptSelection | null,
): PromptSection[] {
  const resolved = resolveGuidanceOptions(options);
  const framework = resolved.customFramework
    ? [promptSection({ id: 'custom-framework', header: promptSectionHeader('custom-framework'), body: resolved.customFramework })]
    : [];
  if (!resolved.enableContract) return framework;

  const customOutputRule =
    resolved.replyStyle === 'concise'
      ? '输出格式（精简直白）：严格按下方【用户自定义规则框架】分步输出。'
      : resolved.replyStyle === 'deep'
        ? '输出格式（专业详尽）：严格按下方【用户自定义规则框架】分步输出。'
        : '输出格式：严格按下方【用户自定义规则框架】分步输出。';
  const uncertainMultiNatalTime = MULTI_NATAL_METHODS.has(method) && hasUncertainTimeSignal(method, promptText, meta);
  const uncertainForStructure = uncertainMultiNatalTime || hasUncertainTimeSignal(method, promptText, meta);
  const outputRule = framework.length
    ? customOutputRule
    : getReplyStructureRule(method, resolved.replyStyle, promptText, uncertainForStructure);
  const render = (rules: string[]): PromptSection[] => [
    promptSection({
      id: 'contract', header: GUIDANCE_HEADER,
      body: rules.filter(Boolean).map((line, index) => `${index + 1}. ${line}`).join('\n'),
    }),
    ...framework,
  ];

  if (REFERENCE_LOOKUP_METHODS.has(method)) return render([
    '直接依上方引擎结果作答，不重算、不编造原文、页码或日期；缺项如实简述。',
    outputRule,
  ]);

  const guidanceQuestion = FENGSHUI_METHODS.has(method)
    ? question.replace(/(?:按命卦|风水|居家|住宅|布局|方位)调理/gu, '调适布局')
    : question;
  const { inferredTopic: topic = 'general', secondaryTopic, allTopics = [] } = guidanceQuestion ? parseQuestionContext(guidanceQuestion) : {};
  const highRiskRule = method === 'wuyun-liuqi'
    ? WUYUN_MEDICAL_GUARDRAIL
    : needsHealthGuardrail(topic, secondaryTopic, allTopics, guidanceQuestion)
      ? HIGH_RISK_HEALTH_GUARDRAIL
      : needsHighRiskGuardrail(topic, guidanceQuestion)
        || (secondaryTopic && needsHighRiskGuardrail(secondaryTopic, ''))
        || allTopics.some((item) => needsHighRiskGuardrail(item, ''))
        ? HIGH_RISK_DOMAIN_GUARDRAIL : '';
  const card = isCardReading(method);
  const age = extractChartAge(promptText);
  const isMinor = age !== null && age < 16;
  selection = selection === undefined ? extractPromptSelection(promptText) : selection;
  const selectionRule = selection
    ? (selection.topicLabel === '通用'
      ? `选择聚焦：先理清整体主线与相互制约，以${selection.scopeLabel}为问题边界，区分盘面事实、传统取义与条件判断；未提供对应时间资料时明确说明缺口。`
      : `选择聚焦：围绕${selection.topicLabel}${selection.subtopicLabel ? `（${selection.subtopicLabel}）` : ''}说明主线、成立条件与现实核验点，以${selection.scopeLabel}为问题边界，区分盘面事实、传统取义与条件判断；未提供对应时间资料时明确说明缺口。`)
    : '';
  const primary = selectionRule ? '' : getTopicFocusRule(method, topic, promptText, meta, question);
  const secondaryHints = (allTopics.length >= 2 ? allTopics.slice(1, 3) : secondaryTopic ? [secondaryTopic] : [])
    .map((item) => SECONDARY_TOPIC_HINT[item])
    .filter((hint): hint is string => Boolean(hint));
  const rawTopicRule = secondaryHints.length
    ? (primary ? `${primary.replace(/[。.]$/, '')}（兼顾${secondaryHints.join('、')}）。`
      : `兼顾焦点：结合${secondaryHints.join('、')}${card ? '给出可行提醒。' : '补充判断与实操提醒。'}`)
    : primary;
  const topicRule = isMinor && (/(?:婚恋|感情焦点|配偶星|情侣|婚姻|财务分工|情感与磨合)/.test(rawTopicRule) || topic === 'ganqing' || allTopics.includes('ganqing'))
    ? '成长与潜质焦点：立足先天禀赋、性格底色与学业习惯作长期方向参考；涉及未来事业或成年后人际相处时仅谈气质潜质，不以成人恋爱婚姻或财务分工直断。'
    : rawTopicRule;

  if (card) {
    const cardGuard = method === 'ssgw' || method === 'zhuge'
      ? '严禁编造签诗历史典故、古人注疏或出处。'
      : method === 'number-energy'
        ? '严禁将“绝命、五鬼、六煞、祸害”及数理“凶/大凶”字面恐吓化或宿命化。'
        : '';
    return render([
      `紧扣上方「${getEvidenceFocus(method, promptText, false, meta)}」${highRiskRule ? '用大白话拆解牌面处境与思考维度' : '用大白话直断处境与建议'}，不重算、不抄录内部标签、不编造出处；追问沿用原盘。${cardGuard}`,
      highRiskRule, selectionRule, topicRule, outputRule,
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
    && !FENGSHUI_METHODS.has(method)
    && !hasTimingData(promptText, meta)
      ? '；缺时间推演数据时直说需补并只断触发条件，不估具体月份'
      : '';

  const ziweiSynMonthlyGap = method === 'ziwei-synastry'
    && hasTimingData(promptText, meta)
    && !/(?:流月|参考流月|月柱|流日)/.test(promptText)
    ? '；未附流月数据时只断年度与触发条件，不估具体月份'
    : '';

  const isHd = HUMAN_DESIGN_METHODS.has(method);
  const dstWarn = !uncertainForStructure && hasDstWarning(promptText);
  const hdCoreStableOnly = isHd
    && promptText.includes('核心类型、人生角色、内在权威、已定义通道与开放中心结构稳定不变')
    && !/(?:变量|箭头|PHS|饮食|消化|环境|动机|视角|色调|Tone)/iu.test(question);
  const boundaryWarn = !uncertainForStructure && !hdCoreStableOnly && hasClockOrDegreeBoundaryWarning(promptText);
  const hasDegreeBoundary = /(?:星座交界|Rashi Sandhi|上升点处于星座临界|距Tone|距爻界|宿界)/u.test(promptText);
  const boundaryKind = dstWarn && boundaryWarn
    ? (hasDegreeBoundary ? '夏令时与临界换时/度界偏移' : '夏令时与临界换时偏移')
    : dstWarn
      ? '夏令时偏移'
      : boundaryWarn
        ? (hasDegreeBoundary ? '临界换时/度界偏移' : '临界换时偏移')
        : '';
  const boundaryScopeNote = isHd
    ? (dstWarn
        ? '若出生精确时刻（UTC/夏令时）待核则明示切换条件、不跨盘强断（人类图按地心UTC排盘，不受真太阳时或出生地经度影响）'
        : '若出生精确时刻（UTC）待核则明示切换条件、不跨盘强断（人类图按地心UTC排盘，不受真太阳时或出生地经度影响）')
    : dstWarn
      ? '若出生地或夏令时待核则明示切换条件、不跨盘强断'
      : '若出生时刻或出生地待核则明示切换条件、不跨盘强断';
  const boundaryLead = boundaryKind
    ? `前置定盘核验：开篇先提示${boundaryKind}与核验锚点，声明以当前盘成立为前提（${boundaryScopeNote}）；如前提成立，`
    : '';
  const conclusionLead = boundaryLead
    ? '按前提直接依上方盘面给明确结论'
    : '直接依上方盘面给明确结论';
  const exactCrossBalance = hasExactBaziZiweiCrossBalance(method, promptText, uncertainMultiNatalTime, meta);
  const noFabricatePhrase = method === 'human-design' || method === 'maya' ? '不编造出处或体系外概念' : '不编造出处或古籍原句';
  const timeWindowRule = !uncertainForStructure ? buildRelativeTimeWindowRule(guidanceQuestion, promptText) : '';
  const synastryTopicWeight = SYNASTRY_METHODS.has(method)
    && (topic === 'shiye' || topic === 'caifu')
    && promptText.includes('婚恋合婚')
    ? '场景权重：当前问题聚焦事业/合伙，跨盘婚恋情缘神煞仅作相处默契背景，勿替代分工与利害边界。'
    : '';
  return render([
    `${boundaryLead}${conclusionLead}：「${getEvidenceFocus(method, promptText, exactCrossBalance, meta)}」用大白话讲清要点；不重算盘面、不抄录内部标签、${noFabricatePhrase}${timingGapNote}${ziweiSynMonthlyGap}。`,
    highRiskRule,
    timeWindowRule,
    synastryTopicWeight,
    getEvidenceGroundingRule(method, promptText),
    getPaginationBoundaryRule(promptText, meta),
    getScenarioRule(method, promptText, uncertainMultiNatalTime, exactCrossBalance, meta),
    selectionRule, topicRule, outputRule,
  ]);
}

/** 为对话式 Agent 工具结果生成术数专属护栏（体系隔离、候选防选盘、古籍与分页边界），不重复通用排版。 */
export function buildAgentMethodGuardrails(method: Method, promptText = '', meta?: PromptMeta): string {
  if (REFERENCE_LOOKUP_METHODS.has(method)) {
    return '仅依上方工具返回作答，不重算、不编造原文、页码或日期。';
  }
  const selection = extractPromptSelection(promptText);
  const selectionNote = selection
    ? `聚焦「${selection.topicLabel}${selection.subtopicLabel ? `·${selection.subtopicLabel}` : ''}」，以「${selection.scopeLabel}」为问题边界。`
    : '';
  if (isCardReading(method)) {
    const cardGuard = method === 'ssgw' || method === 'zhuge'
      ? '严禁编造签诗典故或注疏出处。'
      : method === 'number-energy'
        ? '严禁将凶星或数理吉凶字面恐吓化、宿命化。'
        : '';
    return [cardGuard, selectionNote].filter(Boolean).join(' ');
  }
  const uncertainMultiNatalTime = MULTI_NATAL_METHODS.has(method) && hasUncertainTimeSignal(method, promptText, meta);
  const exactCrossBalance = hasExactBaziZiweiCrossBalance(method, promptText, uncertainMultiNatalTime, meta);
  const timingGap =
    !HORARY_METHODS.has(method) && !TRADITIONAL_DIVINATION_METHODS.has(method)
    && !MAYA_METHODS.has(method) && !HUMAN_DESIGN_METHODS.has(method)
    && !NAMING_METHODS.has(method) && !SUYAO_METHODS.has(method)
    && method !== 'instant' && method !== 'bazi-reverse' && !FENGSHUI_METHODS.has(method)
    && !hasTimingData(promptText, meta)
      ? '缺时间推演数据时直说需补并只断触发条件，不估具体月份。'
      : '';
  return [
    getScenarioRule(method, promptText, uncertainMultiNatalTime, exactCrossBalance, meta),
    getEvidenceGroundingRule(method, promptText),
    getPaginationBoundaryRule(promptText, meta),
    timingGap,
    selectionNote,
  ].filter(Boolean).join(' ');
}

/**
 * 将本地推荐解读框架与已有提示词无冲突融合：
 * 若存在【解读与交付契约】中的默认“输出格式”条目，将其替换为指向该框架的衔接语，
 * 避免同一份提示词末尾并排出现两套互相矛盾的输出模板。
 */
export function mergeFrameworkIntoPrompt(promptText: string, frameworkBlock: string): string {
  if (!promptText.trim() || !frameworkBlock.trim()) return promptText;
  let doc = parsePromptDocument(promptText, GUIDANCE_PARSE_OPTIONS);
  if (hasSection(doc, 'named-framework')) return promptText;
  doc = removeSections(doc, 'report-format');
  doc = mapSections(doc, (section) => {
    if (section.id !== 'contract') return section;
    const body = section.body.replace(
      /^(\d+\.\s*)输出格式(?:（[^）]+）)?[：:][^\n]+$/mu,
      '$1输出格式：严格按下方【指定解读框架】分步输出，结论直白、短段配要点。',
    );
    return body === section.body ? section : { ...section, body };
  });
  const additions = parsePromptSections(frameworkBlock, GUIDANCE_PARSE_OPTIONS);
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
  const moved = movePromptQuestionToEnd(prompt, question);
  const doc = parsePromptDocument(moved.text!, GUIDANCE_PARSE_OPTIONS);
  const text = renderPromptDocument(guidePromptDocument(method, doc, question, options, meta));
  return text === prompt.text ? prompt : { ...prompt, text };
}

export function guidePromptDocument(
  method: Method, doc: PromptDocument, question: string, options?: PromptGuidanceOptions, meta?: PromptMeta,
): PromptDocument {
  doc = removeSections(doc, 'report-format');
  if (hasSection(doc, 'contract')) return doc;

  // Legacy scenario and evidence rules still inspect rendered labels and body lines.
  const evidence = doc.sections.flatMap(({ header, body }) => [header, body].filter(Boolean)).join('\n');
  const guidance = buildGuidanceSections(method, question, evidence, options, meta, readPromptSelection(doc.sections));
  const additions = guidance.flatMap((section) => section.id === 'custom-framework'
    ? parsePromptSections(`${section.header}\n${section.body}`, GUIDANCE_PARSE_OPTIONS)
    : [section]);
  return additions.length ? { ...doc, sections: [...doc.sections, ...additions] } : doc;
}
