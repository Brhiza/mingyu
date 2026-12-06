import profileHeaders from './profile-headers.json';
import { joinPromptQuestion, splitPromptQuestion } from './prompt-question';
import { renderPromptBlocks } from './prompt-blocks';
import { parsePromptDocument, renderPromptDocument, type PromptSection } from './prompt-document';
import {
  CLASSICS_DROP_HEADERS, cleanBaziOrZiweiHeaderBody, cleanBodyNoise, cleanCastMethodBody,
  cleanTimeSectionBody, cleanTimezoneNoise, replaceIsoTimestamps,
} from './prompt-body-noise';
import { normalizeOutputLanguage, OUTPUT_LANGUAGE_HEADER } from '../core/output-language';
import {
  compactDistilledSection, compactQizhengRangeHeader, compactTimeSectionForBeijing,
  stripClassicsContractRules, trimBodyForBrief,
} from './prompt-section-compactors';

const ALWAYS_DROP_HEADERS = new Set(profileHeaders.ALWAYS_DROP_HEADERS);

/** 当已附带统一【解读与交付契约】或处于 Agent 模式时，同步剔除的冗余子任务/口径变体标题 */
const CONTRACT_REDUNDANT_HEADERS = new Set(profileHeaders.CONTRACT_REDUNDANT_HEADERS);

/** 八字盘面在已有【格局组合与互制关系】与【用神裁定与落位】时，可安全折叠的中间重复推导段 */
const BAZI_REDUNDANT_INTERMEDIATE_HEADERS = new Set(profileHeaders.BAZI_REDUNDANT_INTERMEDIATE_HEADERS);

const duplicateSynthesis = new Map(profileHeaders.duplicateSynthesis as [string, string][]);
const hasBaziSummary = (headers: ReadonlySet<string>) =>
  headers.has('【用神裁定与落位】') && headers.has('【格局组合与互制关系】');

/** Agent 对话模式下需剥离的单轮复制专用指令头（由 Agent 自身 systemPrompt 统一承接） */
const AGENT_STRIP_HEADERS = new Set(profileHeaders.AGENT_STRIP_HEADERS);

/** 「精简」档位剥离的次要推导、重复制衡阐述与长段明细标题 */
const BRIEF_DROP_HEADERS = new Set(profileHeaders.BRIEF_DROP_HEADERS);

function isBriefDroppedHeader(header: string, headers: ReadonlySet<string>): boolean {
  return BRIEF_DROP_HEADERS.has(header) || header.startsWith('【本命神煞')
    || (header === '【运限】' && headers.has('【运限动态与流年四化（压平精要）】'))
    || (header === '【阶段运限】' && headers.has('【阶段运限与流年落宫（压平精要）】'))
    || (hasBaziSummary(headers) && ['【日主旺衰条件模型】', '【十神分布】', '【四柱条件证据】'].includes(header));
}

const HEADER_REMAP: Record<string, string> = profileHeaders.remap;

const PROFILE_PARSE_OPTIONS = {
  maxInlineHeaderLength: 18,
  inlineRootHeaderPattern: /^【[\u4e00-\u9fa5]】$|^【(?:七政四余本命|西洋星盘本命|八字命盘|紫微斗数)/,
} as const;

const sectionCleaners = new Map([
  ['【时间】', cleanTimeSectionBody], ['【起卦方式】', cleanCastMethodBody],
  ...Object.keys(HEADER_REMAP).map((header) => [header, cleanBaziOrZiweiHeaderBody] as const),
  ['【八字命盘概况】', cleanBaziOrZiweiHeaderBody], ['【紫微命盘概况】', cleanBaziOrZiweiHeaderBody],
]);

export interface DistillPromptOptions {
  includeClassics?: boolean;
  outputLanguage?: string;
  preserveTimeZoneId?: boolean;
  /** 'user' 面向普通用户复制/单盘直连；'agent' 面向多轮对话 Agent（额外剥离单轮契约与锚点）；'brief' 极简核心事实卡 */
  mode?: 'user' | 'agent' | 'brief';
  /** 是否在保留全部盘面事实前提下折叠八字等高重复中间推导段（默认 true） */
  dedupeRedundantSections?: boolean;
}

export function distillPromptForUser(
  rawText: string,
  options?: DistillPromptOptions,
): string {
  if (!rawText || !rawText.trim()) return '';
  const includeClassics = Boolean(options?.includeClassics);
  const mode = options?.mode ?? 'user';
  const isCompactMode = mode === 'agent' || mode === 'brief';
  const dedupeRedundant = options?.dedupeRedundantSections ?? true;

  const { sections: parsedBlocks, questionSection } = parsePromptDocument(rawText, PROFILE_PARSE_OPTIONS);
  const headerSet = new Set(parsedBlocks.map((b) => b.header).filter(Boolean));
  const hasExplicitSelection = headerSet.has('【解读选择】');
  const hasContract = headerSet.has('【解读与交付契约】') || isCompactMode;
  const hasBaziSummaryCore = hasBaziSummary(headerSet);
  const hasCompactDayun = headerSet.has('【岁运动态与格局引动（压平精要）】');

  const cleanedSections: PromptSection[] = [];
  let strippedClassics = false;

  for (const { header: rawHeader, body: rawBody } of parsedBlocks) {
    if (!rawHeader) {
      const text = replaceIsoTimestamps(rawBody);
      if (text) cleanedSections.push({ header: '', body: text });
      continue;
    }

    if (ALWAYS_DROP_HEADERS.has(rawHeader) && !(hasExplicitSelection && rawHeader === '【任务】')) continue;
    if (!includeClassics && CLASSICS_DROP_HEADERS.has(rawHeader)) {
      strippedClassics = true;
      continue;
    }
    if (isCompactMode && AGENT_STRIP_HEADERS.has(rawHeader)) continue;
    if (mode === 'brief' && isBriefDroppedHeader(rawHeader, headerSet)) continue;
    if (hasContract && CONTRACT_REDUNDANT_HEADERS.has(rawHeader)) continue;
    if (dedupeRedundant && ((hasBaziSummaryCore && BAZI_REDUNDANT_INTERMEDIATE_HEADERS.has(rawHeader))
      || headerSet.has(duplicateSynthesis.get(rawHeader) ?? ''))) continue;

    let body = rawBody;
    if (!body) {
      // 章节分隔符（如【一、八字资料】【二、紫微斗数资料】）允许无正文保留；【汉字资料】空头略去
      if (/^【[一二三四五六七八九十]+、/.test(rawHeader)) {
        cleanedSections.push({ header: rawHeader, body: '' });
      }
      continue;
    }

    if (rawHeader === '【七政四余出生时间范围】') {
      body = compactQizhengRangeHeader(body);
    }
    const language = normalizeOutputLanguage(options?.outputLanguage);
    const chineseForBody = options?.outputLanguage !== undefined ? language === undefined || language === 'zh-TW'
      : !headerSet.has(OUTPUT_LANGUAGE_HEADER) || rawText.includes('Traditional Chinese (zh-TW / 繁體中文)');
    const cleaner = sectionCleaners.get(rawHeader);
    if (cleaner) {
      body = cleaner(body);
      if (rawHeader === '【时间】') {
        body = compactTimeSectionForBeijing(body, chineseForBody);
      }
    } else {
      body = cleanBodyNoise(rawHeader, body, includeClassics);
      body = compactDistilledSection(rawHeader, body, chineseForBody);
      if (strippedClassics && rawHeader === '【解读与交付契约】') body = stripClassicsContractRules(body);
      if (mode === 'brief') body = trimBodyForBrief(rawHeader, body);
      if (dedupeRedundant && rawHeader === '【大运】' && hasCompactDayun) {
        // The summary already contains the detailed cycles. Keep only the direction and starting age.
        const firstLine = body.split('\n')[0]?.trim();
        if (firstLine && /顺行|逆行|起运/.test(firstLine)) body = firstLine;
      }
    }
    if (!body) continue;

    let header = HEADER_REMAP[rawHeader] ?? rawHeader;
    if (/^【本命神煞（\d+项）】$/.test(header) && body.split('\n').length <= 3) {
      header = '【本命神煞（命中项）】';
    }
    cleanedSections.push({ header, body });
  }

  const body = renderPromptBlocks(cleanedSections);
  const language = normalizeOutputLanguage(options?.outputLanguage);
  const chinese = options?.outputLanguage !== undefined ? language === undefined || language === 'zh-TW'
    : !headerSet.has(OUTPUT_LANGUAGE_HEADER) || rawText.includes('Traditional Chinese (zh-TW / 繁體中文)');
  return joinPromptQuestion(mode === 'user' && chinese && !options?.preserveTimeZoneId ? cleanTimezoneNoise(body) : body, questionSection);
}

/** 面向站内对话式 AI Agent 的高密度纯事实精炼器（剥离单轮锚点、交付契约与噪声）。 */
export function distillPromptForAgent(
  rawText: string,
  options?: { includeClassics?: boolean },
): string {
  return distillPromptForUser(rawText, {
    includeClassics: Boolean(options?.includeClassics),
    mode: 'agent',
    dedupeRedundantSections: true,
  });
}

/** 面向提示词「精简」档位及超紧凑接口的高压缩核心事实精炼器（省约 45%–60% 字数）。 */
export function distillPromptForBrief(rawText: string): string {
  return distillPromptForUser(rawText, {
    includeClassics: false,
    mode: 'brief',
    dedupeRedundantSections: true,
  });
}

const SYSTEM_ROLE_HEADERS = new Set([
  '【解读与交付契约】', '【用户自定义规则框架】', '【AI 报告输出规范】',
  OUTPUT_LANGUAGE_HEADER,
]);

/**
 * 将完整单盘提示词拆分为 system（解读契约与框架规范）与 user（纯盘面事实与用户提问），
 * 用于站内直连 AI 对话，提升模型对规则契约的遵循度并减少多轮追问时的角色混淆。
 */
export function splitPromptIntoSystemAndUser(promptText: string): {
  system?: string;
  user: string;
} {
  if (!promptText.trim()) return { user: '' };
  const { sections, questionSection } = parsePromptDocument(promptText, PROFILE_PARSE_OPTIONS);
  const systemParts: PromptSection[] = [];
  const userParts: PromptSection[] = [];

  for (const section of sections) {
    if (!section.header && !section.body) continue;
    const systemRole = SYSTEM_ROLE_HEADERS.has(section.header) || /^【(?:指定|推荐)解读框架：/.test(section.header);
    (systemRole ? systemParts : userParts).push(section);
  }
  if (!systemParts.length) return { user: promptText };

  // 已有独立 system 规则时，剔除 user 顶部冗余的【顶部任务锚点】（避免重复说教），但把时间基准同步进 system 头部
  const anchorPart = userParts.find((part) => part.header === '【顶部任务锚点】');
  const yearNoteMatch = anchorPart?.body.match(/（时间基准：\d{4}年[^）]*）/);
  const filteredUserParts = userParts.filter((part) => part.header !== '【顶部任务锚点】');
  const user = renderPromptDocument({
    sections: filteredUserParts.length ? filteredUserParts : userParts,
    questionSection,
  });
  const baseSystemLead =
    '你是专业且善于把复杂术数讲成大白话的解读助手。请严格遵循以下交付契约与框架，仅基于用户提供的引擎既定盘面与指标作答。';
  const systemLead =
    yearNoteMatch && !systemParts.some((part) => part.body.includes('时间基准：'))
      ? `${baseSystemLead}${yearNoteMatch[0]}`
      : baseSystemLead;
  const system = `${systemLead}\n\n${renderPromptBlocks(systemParts)}`.trim();

  return { system, user };
}

/**
 * 统一提示词输出档位（第一性原理：源头分档，不再让外层反复打补丁）：
 * - standard：默认核心模式（calculate / reprompt / MCP / CLI / HTTP 默认值），
 *   保留全部盘面事实、【任务】、【限制】、【计算口径】、【历表说明】与精确时间戳，
 *   但源头清除内部代码/库名泄露、残缺语病与纯噪声填充；
 * - user：面向人类复制与站内单盘 AI 面板的精炼模式（北京时间友好化、折叠中间推导段）；
 * - agent：供对话 Agent / 工具调用消费的超紧凑事实版（去掉重复交付契约）；
 * - ultra-compact：面向本地/小参数模型的极致事实卡口径；
 * - audit：完整审计模式（对应 detailMode: 'full'），一字不改保留全部底层原始输出。
 */
export type PromptProfile = 'standard' | 'user' | 'agent' | 'ultra-compact' | 'audit';

/**
 * 源头无损清理（用于默认 standard 档位）：
 * 只清除内部实现泄露与明显噪声，不删减任何领域事实、任务要求、边界限制或精确时间戳。
 */
function sanitizeSourcePromptStandard(rawText: string): string {
  const { body, questionSection } = splitPromptQuestion(rawText);
  let out = body;
  out = out
    .replace(/[；;，,]?\s*完整资料见结构化结果。?/g, '')
    .replace(/（\s*）/g, '').replace(/\(\s*\)/g, '')
    .replace(/[；;]{2,}/g, '；')
    .replace(/\n{3,}/g, '\n\n');
  return joinPromptQuestion(out.trim(), questionSection);
}

export function resolveEffectivePromptProfile(promptOptions: unknown, explicitProfile?: PromptProfile): PromptProfile {
  if (explicitProfile) return explicitProfile;
  const audit = promptOptions && typeof promptOptions === 'object' && !Array.isArray(promptOptions)
    && (promptOptions as { detailMode?: unknown }).detailMode === 'full';
  return audit ? 'audit' : 'standard';
}

export function applyPromptProfileToPrompt<T extends { text?: string; renderedOutputLanguage?: string }>(
  prompt: T,
  profile: PromptProfile,
  options?: { includeClassics?: boolean; outputLanguage?: string },
): T {
  if (!prompt || typeof prompt.text !== 'string' || !prompt.text.trim()) return prompt;
  if (profile === 'audit') return prompt;
  const includeClassics = Boolean(options?.includeClassics);
  let nextText: string;
  if (profile === 'ultra-compact') {
    nextText = distillPromptForBrief(prompt.text);
  } else if (profile === 'agent') {
    nextText = distillPromptForAgent(prompt.text, { includeClassics });
  } else if (profile === 'user') {
    const outputLanguage = options?.outputLanguage ?? prompt.renderedOutputLanguage;
    // The finalizer chooses the output language after profiling an unrendered prompt.
    nextText = distillPromptForUser(prompt.text, { includeClassics, outputLanguage, preserveTimeZoneId: outputLanguage === undefined });
  } else {
    nextText = sanitizeSourcePromptStandard(prompt.text);
  }
  if (nextText === prompt.text) return prompt;
  return { ...prompt, text: nextText };
}

/** 移除引擎自动填充的兜底【问题】/【所问】分段，便于用户直接复制完整盘面与规则而无需附加默认提问。 */
export function stripQuestionSectionFromPrompt(promptText: string): string {
  return splitPromptQuestion(promptText).body || promptText;
}
