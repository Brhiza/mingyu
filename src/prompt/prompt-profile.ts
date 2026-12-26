import profileHeaders from './profile-headers.json';
import { joinPromptQuestion, splitPromptQuestion } from './prompt-question';
import { parsePromptDocument, renderPromptDocument, type PromptDocument, type PromptSection } from './prompt-document';
import { promptSectionId, type PromptSectionId } from './prompt-section-ids';
import { classifyUserSection, isPromptChapter, isRangeOrCandidateSection, isSystemPromptSection, PROFILE_PARSE_OPTIONS, stripInternalLabelsForLlm, } from './prompt-role-sections';
import { cleanBaziOrZiweiHeaderBody, cleanBodyNoise, cleanTimeSectionBody, cleanTimezoneNoise, replaceIsoTimestamps, } from './prompt-body-noise';
import { normalizeOutputLanguage } from '../core/output-language';
import { compactClassicsForUser, compactContractForBrief, compactDistilledSection, compactQizhengRangeHeader, compactTimeSectionForBeijing, stripClassicsContractRules, trimBodyForBrief, upgradeContractForDeep, } from './prompt-section-compactors';
import { compactBranchDiffForBrief } from './prompt-brief-compactors';
import { compactBaziZiweiCorroborationForBrief, compactMingluCrossTableForBrief } from './prompt-brief-synthesis';
import type { PromptTier } from './prompt-tiers';
export { splitPromptIntoSystemAndUser } from './prompt-role-sections';

const alwaysDrop = new Set(profileHeaders.ALWAYS_DROP_HEADERS.map(promptSectionId));
const baziIntermediates = new Set(profileHeaders.BAZI_REDUNDANT_INTERMEDIATE_HEADERS.map(promptSectionId));
const agentStrip = new Set(profileHeaders.AGENT_STRIP_HEADERS.map(promptSectionId));
const briefDrop = new Set(profileHeaders.BRIEF_DROP_HEADERS.map(promptSectionId));

const BRANCH_HEADER_RE = /^【分支 \d+ · (.+)】$/;

function unwrapBranchHeader(header: string): string {
  const match = BRANCH_HEADER_RE.exec(header);
  return match ? `【${match[1]}】` : header;
}

const hasBaziSummary = (ids: ReadonlySet<PromptSectionId>) =>
  ids.has('bazi-useful-god') && ids.has('bazi-pattern-relations');

function isBriefDroppedSection({ header, id }: PromptSection, headers: ReadonlySet<string>, ids: ReadonlySet<PromptSectionId>): boolean {
  const baseHeader = unwrapBranchHeader(header);
  const baseId = baseHeader === header ? id : promptSectionId(baseHeader);
  if (baseHeader === '【相位格局与能量制衡关系】' && headers.has('【跨盘相位】')) return false;
  const hasVedicSynastry = headers.has('【双人八部合婚】') || headers.has('【双人缘分与成长互动】');
  if (hasVedicSynastry && ['【命格枢纽与灵魂星】', '【古典格局实证】', '【土星与木星过境】', '【火星煞与蛇局】', '【火位分布与蛇局】'].includes(baseHeader)) {
    return true;
  }
  return (briefDrop.has(baseId) && (baseId !== 'qizheng-balance' || baseHeader === '【恩用仇难与星曜制衡关系】'))
    || baseHeader === '【恩用仇难与星曜制衡关系（替换）】'
    || baseHeader.startsWith('【本命神煞')
    || /^【马克思盘（/.test(baseHeader)
    || /^【分支 \d+ · (?:恩用仇难与星曜制衡关系|神煞)/.test(header)
    || (baseHeader === '【运限】' && headers.has('【运限动态与流年四化（压平精要）】'))
    || (baseHeader === '【岁运引动证据】' && headers.has('【岁运动态与格局引动（压平精要）】'))
    || (baseHeader === '【奇门专轴用神生克】' && headers.has('【事项用神落宫】'))
    || /^【(?:问事专轴聚焦|固定三柱专轴聚焦|占事专轴核验|(?:六壬|梅花|金口诀|太乙|小六壬|卜卦|星盘|印占|七政|宿曜|人类图|玛雅|择日|八宅|玄空|阳宅合参|塔罗|雷诺曼|卢恩|紫微牌|牙牌|三山灵签|三山圣筶|诸葛|姓名|起名|数能|运气|皇极)占事专轴|星盘关系专轴|关系专轴计算|关系专轴合参|双盘同题互证)/.test(baseHeader)
    || (hasBaziSummary(ids) && ['【日主旺衰条件模型】', '【十神分布】', '【四柱条件证据】'].includes(baseHeader));
}

const sectionCleaners = new Map<PromptSectionId, (body: string) => string>([
  ['time', cleanTimeSectionBody],
  ['bazi-overview', cleanBaziOrZiweiHeaderBody], ['ziwei-overview', cleanBaziOrZiweiHeaderBody],
]);

export interface DistillPromptOptions {
  includeClassics?: boolean;
  outputLanguage?: string;
  preserveTimeZoneId?: boolean;
  /** 'user' 面向普通用户复制/单盘直连；'agent' 面向多轮对话 Agent（额外剥离单轮契约与锚点）；'brief' 极简核心事实卡 */
  mode?: 'user' | 'agent' | 'brief';
  /** 是否在保留全部盘面事实前提下折叠八字等高重复中间推导段（默认 true） */
  dedupeRedundantSections?: boolean;
  /** 是否在典籍档对典籍列表执行控量与重复元数据去重（默认 false） */
  compactClassics?: boolean;
  /** 是否将通用输出格式自动升级为专业详尽结构（默认 false） */
  preferDeepFormat?: boolean;
}

export function distillPromptForUser(
  rawText: string,
  options?: DistillPromptOptions,
): string {
  if (!rawText || !rawText.trim()) return '';
  const doc = parsePromptDocument(rawText, PROFILE_PARSE_OPTIONS);
  return renderPromptDocument(distillPromptDocument(doc, options));
}

function isChinesePrompt(doc: PromptDocument, outputLanguage?: string): boolean {
  if (outputLanguage !== undefined) {
    const language = normalizeOutputLanguage(outputLanguage);
    return language === undefined || language === 'zh-TW';
  }
  return !doc.sections.some(({ id }) => id === 'output-language')
    || doc.sections.some(({ id, body }) => id === 'output-language' && body.includes('Traditional Chinese (zh-TW / 繁體中文)'));
}

function contractWindow(doc: PromptDocument) {
  const contract = doc.sections.find(({ id }) => id === 'contract');
  if (!contract || contract.window) return contract?.window;
  // 兼容已经序列化为纯文本的旧提示词。不可从问题、称谓或自定义规则中提取窗口。
  const match = /^(?:\d+\.\s*)?时间窗锁定：问题“[^”]+”指\s*(\d{4}-\d{2}-\d{2})\s*至\s*(\d{4}-\d{2}-\d{2})/m.exec(contract.body);
  return match ? { start: match[1], endExclusive: match[2] } : undefined;
}

export function distillPromptDocument(doc: PromptDocument, options?: DistillPromptOptions): PromptDocument {
  const includeClassics = Boolean(options?.includeClassics);
  const mode = options?.mode ?? 'user';
  const dedupeRedundant = options?.dedupeRedundantSections ?? true;
  const ids = new Set(doc.sections.map(({ id }) => id));
  const headers = new Set(doc.sections.map(({ header }) => header));
  const hasBaziSummaryCore = hasBaziSummary(ids);
  const hasCompactDayun = ids.has('bazi-timing-summary');
  const hasMultiSystemSections = doc.sections.some(isPromptChapter);
  const window = contractWindow(doc);
  const chinese = isChinesePrompt(doc, options?.outputLanguage);

  const cleanedSections: PromptSection[] = [];
  let strippedClassics = false;
  const branchBaseline = new Map<string, string>();
  let inSubsequentBranch = false;

  for (const section of doc.sections) {
    const { id, header: rawHeader, body: rawBody } = section;
    if (!rawHeader) {
      const text = replaceIsoTimestamps(rawBody);
      if (text) cleanedSections.push({ ...section, body: text });
      continue;
    }

    if (alwaysDrop.has(id)) continue;
    if (!includeClassics && id === 'classics') {
      strippedClassics = true;
      continue;
    }
    if (mode === 'agent' && agentStrip.has(id)) continue;
    if (mode === 'brief' && isBriefDroppedSection(section, headers, ids)) continue;
    if (dedupeRedundant && hasBaziSummaryCore && baziIntermediates.has(id)) continue;

    if (id === 'qizheng-range-branch' && !/^【(?:区间|本页)分支 1】$/.test(rawHeader)) {
      inSubsequentBranch = true;
    }
    const baseHeader = mode === 'brief' ? stripInternalLabelsForLlm(unwrapBranchHeader(rawHeader)) : rawHeader;
    const baseId = baseHeader === rawHeader ? id : promptSectionId(baseHeader);

    let body = rawBody;
    if (!body) {
      // 章节分隔符（如【一、八字资料】【二、紫微斗数资料】）允许无正文保留
      if (isPromptChapter(section)) {
        cleanedSections.push(section);
      }
      continue;
    }

    if (id === 'qizheng-range') {
      body = compactQizhengRangeHeader(body);
    }
    const cleaner = sectionCleaners.get(id);
    if (cleaner) {
      body = cleaner(body);
      if (id === 'time') {
        body = compactTimeSectionForBeijing(body, chinese);
      }
    } else {
      body = cleanBodyNoise(rawHeader, body, includeClassics);
      body = compactDistilledSection({ ...section, body }, chinese);
      if (strippedClassics && id === 'contract') body = stripClassicsContractRules(body);
      if (mode === 'brief') {
        if (id === 'contract') {
          body = compactContractForBrief(body);
        } else if (baseHeader.startsWith('【跨体系同题合参对照（')) {
          body = compactMingluCrossTableForBrief(body, ids.has('situation'));
        } else if (baseHeader.startsWith('【八字×紫微专用结构化互证')) {
          body = compactBaziZiweiCorroborationForBrief(body);
        } else {
          body = trimBodyForBrief({ ...section, id: baseId, header: baseHeader, body });
          if (ids.has('minglu-overview') && baseId === 'bazi-pattern-relations') {
            body = body.split('\n').filter((line) => !line.startsWith('层级优先级：')).join('\n').trim();
          }
        }
        if (BRANCH_HEADER_RE.test(rawHeader)) {
          const baseline = branchBaseline.get(baseHeader);
          if (baseline !== undefined) {
            body = compactBranchDiffForBrief(baseHeader, body, baseline);
          }
        } else if (!inSubsequentBranch) {
          branchBaseline.set(baseHeader, body);
        }
      }
      if (mode === 'user' && includeClassics && options?.compactClassics && id === 'classics') {
        body = compactClassicsForUser(rawHeader, body, {
          maxItems: hasMultiSystemSections ? 8 : 6,
          questionText: doc.question?.text,
        });
      }
      if (dedupeRedundant && id === 'bazi-cycles' && hasCompactDayun) {
        // The summary already contains the detailed cycles. Keep only the direction and starting age.
        const firstLine = body.split('\n')[0]?.trim();
        if (firstLine && /顺行|逆行|起运/.test(firstLine)) body = firstLine;
      }
      if (window && id === 'bazi-timing-snapshot') {
        const date = /(\d{4}-\d{2}-\d{2})/.exec(rawBody)?.[1];
        if (date && (date < window.start || date >= window.endExclusive)) {
          if (mode === 'brief') continue;
          body = `[窗外快照（${date}），仅供对照]\n${body}`;
        }
      }
    }
    if (!body) continue;

    let header = mode === 'user' || mode === 'brief' ? stripInternalLabelsForLlm(rawHeader) : rawHeader;
    if (/^【本命神煞（\d+项）】$/.test(header) && body.split('\n').length <= 3) {
      header = '【本命神煞（命中项）】';
    }
    cleanedSections.push({ ...section, header, body });
  }

  if (mode === 'brief' && branchBaseline.has('【星体与计算点】')) {
    const basePoints = branchBaseline.get('【星体与计算点】')!;
    for (const section of cleanedSections) {
      if (section.header === '【跨分支核心差异对照】') {
        section.body = section.body.replace(
          /(星体与计算点：)([^\n]+)/g,
          (_m, prefix: string, pts: string) =>
            `${prefix}${compactBranchDiffForBrief('【星体与计算点】', pts, basePoints)}`,
        );
      }
    }
  }

  if (mode === 'user' && options?.preferDeepFormat) {
    const hasKeptClassics = cleanedSections.some(
      (section) => section.id === 'classics' && !section.body.includes('本次没有可核验的古籍原文'),
    );
    for (const section of cleanedSections) {
      if (section.id === 'contract') {
        section.body = upgradeContractForDeep(section.body, hasKeptClassics);
      }
    }
  }

  const isRangeOrCandidate = cleanedSections.some(isRangeOrCandidateSection);
  const shouldReorderUser =
    mode === 'user'
    && !hasMultiSystemSections
    && !isRangeOrCandidate
    && !cleanedSections.some((s) => !s.header)
    && cleanedSections.length >= 4
    && cleanedSections.some((s) => classifyUserSection(s) === 'adjudication')
    && cleanedSections.some((s) => classifyUserSection(s) === 'raw');
  const orderedSections = shouldReorderUser
    ? (() => {
        const order: Record<'anchor' | 'adjudication' | 'dynamic' | 'raw' | 'system', PromptSection[]> = {
          anchor: [], adjudication: [], dynamic: [], raw: [], system: [],
        };
        for (const section of cleanedSections) {
          if (isSystemPromptSection(section)) {
            order.system.push(section);
          } else {
            order[classifyUserSection(section)].push(section);
          }
        }
        return [...order.anchor, ...order.adjudication, ...order.dynamic, ...order.raw, ...order.system];
      })()
    : cleanedSections;

  const sections = (mode === 'user' || mode === 'brief') && chinese && !options?.preserveTimeZoneId
    ? orderedSections.map((section) => ({ ...section, body: cleanTimezoneNoise(section.body) }))
    : orderedSections;
  return { ...doc, sections };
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
export function distillPromptForBrief(
  rawText: string,
  options?: { outputLanguage?: string; preserveTimeZoneId?: boolean },
): string {
  return distillPromptForUser(rawText, {
    includeClassics: false,
    mode: 'brief',
    dedupeRedundantSections: true,
    outputLanguage: options?.outputLanguage,
    preserveTimeZoneId: options?.preserveTimeZoneId,
  });
}

/** 统一三档提示词精炼入口：精简（brief）、标准（standard）、典籍（deep）。 */
export function distillPromptForTier(
  rawText: string,
  tier: PromptTier,
  options?: { outputLanguage?: string; preserveTimeZoneId?: boolean },
): string {
  if (tier === 'brief') return distillPromptForBrief(rawText, options);
  if (tier === 'deep') {
    return distillPromptForUser(rawText, {
      ...options,
      includeClassics: true,
      compactClassics: true,
      preferDeepFormat: true,
    });
  }
  return distillPromptForUser(rawText, {
    ...options,
    includeClassics: false,
  });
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
export function sanitizeSourcePromptBody(body: string): string {
  let out = body;
  out = out
    .replace(/[；;，,]?\s*完整资料见结构化结果。?/g, '')
    .replace(/（(?:V2 聚合|普通月令取格候选)）/g, '')
    .replace(/条件层(有利|不利)/g, '$1')
    .replace(/（\s*）/g, '').replace(/\(\s*\)/g, '')
    .replace(/([。！？])\s*[；;、]+/g, '$1')
    .replace(/([：:])\s*[；;]+/g, '$1')
    .replace(/[；;]{2,}/g, '；')
    .replace(/\n{3,}/g, '\n\n');
  return out.trim();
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
  const { body, questionSection } = splitPromptQuestion(prompt.text);
  const nextText = profile === 'standard'
    ? joinPromptQuestion(sanitizeSourcePromptBody(body), questionSection)
    : renderPromptDocument(profilePromptDocument(parsePromptDocument(prompt.text, PROFILE_PARSE_OPTIONS), profile, {
        ...options, outputLanguage: options?.outputLanguage ?? prompt.renderedOutputLanguage,
      }));
  if (nextText === prompt.text) return prompt;
  return { ...prompt, text: nextText };
}

export function profilePromptDocument(
  doc: PromptDocument,
  profile: PromptProfile,
  options?: { includeClassics?: boolean; outputLanguage?: string },
): PromptDocument {
  if (profile === 'ultra-compact') return distillPromptDocument(doc, { mode: 'brief', outputLanguage: options?.outputLanguage });
  if (profile === 'agent') return distillPromptDocument(doc, { ...options, mode: 'agent' });
  if (profile === 'user') return distillPromptDocument(doc, { ...options, preserveTimeZoneId: options?.outputLanguage === undefined });
  return doc;
}

/** 移除引擎自动填充的兜底【问题】/【所问】分段及首屏单行问事锚点，便于用户直接复制完整盘面与规则而无需附加默认提问。 */
export function stripQuestionSectionFromPrompt(promptText: string): string {
  const body = splitPromptQuestion(promptText).body;
  if (!body) return promptText;
  const cleaned = body
    .replace(/【问事锚点】\n所问：[^\n]*(?:\n{2,}|\n*$)/g, '')
    .replace(/^(【局势要点】\n)所问：[^\n]*\n/gm, '$1')
    .trim();
  return cleaned || body;
}
