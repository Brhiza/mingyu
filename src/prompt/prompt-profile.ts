import profileHeaders from './profile-headers.json';
import { joinPromptQuestion, splitPromptQuestion } from './prompt-question';
import {
  CLASSICS_DROP_HEADERS, cleanBaziOrZiweiHeaderBody, cleanBodyNoise, cleanCastMethodBody,
  cleanTimeSectionBody, cleanTimezoneNoise, replaceIsoTimestamps,
} from './prompt-body-noise';
import { normalizeOutputLanguage, OUTPUT_LANGUAGE_HEADER } from '../core/output-language';
import { formatCivilDateTime, getCivilDateTimeAtFixedOffset } from '../systems/shared/fixed-offset-time';

function beijingTimestamp(iso: string): string {
  const local = formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(iso))).replace('T', ' ');
  const fraction = /\.(\d+)Z$/.exec(iso)?.[1];
  return fraction && /[1-9]/.test(fraction) ? `${local}.${fraction}` : local;
}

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
    || (hasBaziSummary(headers) && ['【日主旺衰条件模型】', '【十神分布】', '【四柱条件证据】'].includes(header));
}

function trimBodyForBrief(header: string, body: string): string {
  let out = body;
  if (header === '【体用与阶段】') {
    out = out.replace(/\n?(?:《梅花易数·万物属类》本局涉卦类象：|本局涉卦八卦万物属类类象：)[\s\S]*$/, '');
    out = out.replace(/^旁通与反观：[^\n]*\n?/gm, '');
  } else if (header === '【指定时刻岁运】') {
    const kept = out
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .filter((line) => !line.startsWith('未由所列岁运补全'));
    out = (kept.length > 0 ? kept.slice(0, 8) : out.split('\n').slice(0, 8)).join('\n');
  } else if (header === '【用神裁定与落位】') {
    out = out.replace(/^用神落位（[^\n]*\n?/gm, '');
  } else if (header === '【占卜资料】') {
    out = out.replace(/[；;]\s*洗牌模式：[^。\n]*/g, '');
    out = out.replace(/^牌阵结构统计：[^\n]*\n?/gm, '');
  } else if (header === '【牌面组合】') {
    out = out
      .split('\n')
      .filter((line) => line.trim() && !line.trim().endsWith('不视为固定组合。'))
      .join('\n');
  }
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

const HEADER_REMAP: Record<string, string> = profileHeaders.remap;

/**
 * 兼容空行与单换行分隔的【标题】段落切分，杜绝相邻单换行标题（如【任务】\n...\n【问题】）粘连误删。
 */
function splitPromptBlocks(rawText: string): Array<{ header: string; body: string }> {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  const lines = normalized.split('\n');
  const blocks: Array<{ header: string; bodyLines: string[] }> = [];

  for (const line of lines) {
    // 匹配独立成行的【标题】，或形如【知】简体知... 的字库条目行
    const standalone = /^(【[^】\n]+】)\s*$/.exec(line.trim());
    const inlineHeading = !standalone ? /^(【[^】\n]{1,18}】)(.+)$/.exec(line.trim()) : null;
    if (standalone) {
      blocks.push({ header: standalone[1], bodyLines: [] });
    } else if (inlineHeading && !/^[，。；：、）】》]/.test(inlineHeading[2].trim()) && (blocks.length === 0 || blocks[blocks.length - 1].bodyLines.length === 0 || /^【[\u4e00-\u9fa5]】$/.test(inlineHeading[1]) || /^【(?:七政四余本命|西洋星盘本命|八字命盘|紫微斗数)/.test(inlineHeading[1]))) {
      blocks.push({ header: inlineHeading[1], bodyLines: [inlineHeading[2].trim()] });
    } else if (blocks.length === 0) {
      blocks.push({ header: '', bodyLines: [line] });
    } else {
      blocks[blocks.length - 1].bodyLines.push(line);
    }
  }

  return blocks.map((b) => ({
    header: b.header,
    body: b.bodyLines.join('\n').trim(),
  }));
}

const sectionCleaners = new Map([
  ['【时间】', cleanTimeSectionBody], ['【起卦方式】', cleanCastMethodBody],
  ...Object.keys(HEADER_REMAP).map((header) => [header, cleanBaziOrZiweiHeaderBody] as const),
  ['【八字命盘概况】', cleanBaziOrZiweiHeaderBody], ['【紫微命盘概况】', cleanBaziOrZiweiHeaderBody],
]);

function stripClassicsContractRules(body: string): string {
  let number = 0;
  return body.split('\n').map((line) => line.trim()).filter(Boolean)
    .filter((line) => !/^\d+\.\s*证据分层与古籍核验[：:]/.test(line) && !line.includes('本次没有可核验的古籍原文'))
    .map((line) => line.replace(/^\d+\.\s*/, () => `${++number}. `)).join('\n');
}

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

  const { body: promptBody, questionSection } = splitPromptQuestion(rawText);
  const parsedBlocks = splitPromptBlocks(promptBody);
  const headerSet = new Set(parsedBlocks.map((b) => b.header).filter(Boolean));
  const hasExplicitSelection = headerSet.has('【解读选择】');
  const hasContract = headerSet.has('【解读与交付契约】') || isCompactMode;
  const hasBaziSummaryCore = hasBaziSummary(headerSet);
  const hasCompactDayun = headerSet.has('【岁运动态与格局引动（压平精要）】');

  const cleanedBlocks: string[] = [];
  let strippedClassics = false;

  for (const { header: rawHeader, body: rawBody } of parsedBlocks) {
    if (!rawHeader) {
      const text = replaceIsoTimestamps(rawBody);
      if (text) cleanedBlocks.push(text);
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
        cleanedBlocks.push(rawHeader);
      }
      continue;
    }

    if (rawHeader === '【七政四余出生时间范围】' && /^出生时区：(?:Asia\/Shanghai|UTC\+8)。$/m.test(body)) {
      body = body.replace(/^UTC (\S+Z) 至 (\S+Z)/, (match, start: string, end: string) =>
        Number.isFinite(Date.parse(start)) && Number.isFinite(Date.parse(end))
          ? `${beijingTimestamp(start)} 至 ${beijingTimestamp(end)}（UTC+08:00）` : match);
    }
    const cleaner = sectionCleaners.get(rawHeader);
    if (cleaner) {
      body = cleaner(body);
    } else {
      body = cleanBodyNoise(rawHeader, body, includeClassics);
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
    cleanedBlocks.push(`${header}\n${body}`);
  }

  const body = cleanedBlocks.join('\n\n');
  const language = normalizeOutputLanguage(options?.outputLanguage);
  const chinese = options?.outputLanguage !== undefined ? language === undefined || language === 'zh-TW'
    : !promptBody.includes(OUTPUT_LANGUAGE_HEADER) || promptBody.includes('Traditional Chinese (zh-TW / 繁體中文)');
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
  const { body, questionSection } = splitPromptQuestion(promptText);
  const blocks = splitPromptBlocks(body);
  const systemParts: string[] = [];
  const userParts: string[] = [];

  for (const { header, body } of blocks) {
    const full = header ? (body ? `${header}\n${body}` : header) : body;
    if (!full) continue;
    const systemRole = SYSTEM_ROLE_HEADERS.has(header) || /^【(?:指定|推荐)解读框架：/.test(header);
    (systemRole ? systemParts : userParts).push(full);
  }
  if (!systemParts.length) return { user: promptText };

  // 已有独立 system 规则时，剔除 user 顶部冗余的【顶部任务锚点】（避免重复说教），但把时间基准同步进 system 头部
  const anchorPart = userParts.find((part) => part.startsWith('【顶部任务锚点】'));
  const yearNoteMatch = anchorPart?.match(/（时间基准：\d{4}年为[^）]+）/);
  const filteredUserParts = userParts.filter((part) => !part.startsWith('【顶部任务锚点】'));
  const userText = (filteredUserParts.length ? filteredUserParts : userParts).join('\n\n').trim();
  const baseSystemLead =
    '你是专业且善于把复杂术数讲成大白话的解读助手。请严格遵循以下交付契约与框架，仅基于用户提供的引擎既定盘面与指标作答。';
  const systemLead =
    yearNoteMatch && !systemParts.some((part) => part.includes('时间基准：'))
      ? `${baseSystemLead}${yearNoteMatch[0]}`
      : baseSystemLead;
  const systemText = [systemLead, ...systemParts].join('\n\n').trim();

  return { system: systemText, user: joinPromptQuestion(userText, questionSection) };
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
export function sanitizeSourcePromptStandard(rawText: string): string {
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
