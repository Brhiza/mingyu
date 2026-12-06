import evidenceFocus from './evidence-focus.json';
import type { Method } from '../schemas/index';
import {
  ASTROLOGY_METHODS, BAZI_METHODS, CARD_SIGN_METHODS, HORARY_METHODS, HUMAN_DESIGN_METHODS,
  MAYA_METHODS, RUNES_METHODS, MULTI_NATAL_METHODS, NAMING_METHODS, QIZHENG_METHODS,
  SUYAO_METHODS, TRADITIONAL_DIVINATION_METHODS, VEDIC_METHODS, WESTERN_ASTRO_METHODS, ZIWEI_METHODS,
} from '../method-registry';
import { CLASSICS_HEADERS } from './prompt-body-noise';
import { resolveInstantKind, resolveRandomDivinationKind, type PromptSubjectMeta } from './prompt-topics';
import type { PromptMeta } from './prompt-meta';

export const CLASSICS_EVIDENCE_HEADER = new RegExp(
  CLASSICS_HEADERS.map((header) => header.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
);

const METHOD_EVIDENCE: Partial<Record<Method, string>> = evidenceFocus.methods;
const evidenceGroups = {
  BAZI_METHODS, ZIWEI_METHODS, WESTERN_ASTRO_METHODS, QIZHENG_METHODS, VEDIC_METHODS,
  SUYAO_METHODS, HORARY_METHODS, ASTROLOGY_METHODS, HUMAN_DESIGN_METHODS, MAYA_METHODS,
  RUNES_METHODS, TRADITIONAL_DIVINATION_METHODS, CARD_SIGN_METHODS, NAMING_METHODS,
} satisfies Record<keyof typeof evidenceFocus.groups, ReadonlySet<Method>>;
const GROUP_EVIDENCE = Object.entries(evidenceFocus.groups).map(([group, text]) =>
  [evidenceGroups[group as keyof typeof evidenceGroups], text] as const);

function resolveQimenEvidenceFocus(promptText: string): string {
  const host = promptText.includes('年家奇门')
    ? '年干/值符/值使'
    : promptText.includes('月家奇门')
      ? '月干/值符/值使'
      : promptText.includes('日家奇门')
        ? '日干/值符/值使'
        : '日干/时干';
  return `${host}/事项用神落宫、九宫门星神格局、宫间生克、反证与应期条件`;
}

export function getEvidenceFocus(
  method: Method,
  promptText: string,
  exactCrossBalance = false,
  meta?: PromptSubjectMeta,
): string {
  if (method === 'instant') {
    const kind = resolveInstantKind(promptText, meta);
    if (kind === 'astro') return '即时星体落宫与相位/吊照（区分即时盘与出生盘）';
    if (kind === 'ziwei') return '即时紫微命身宫位与起盘四化（不虚构个人岁限）';
    if (kind === 'bazi') return '即时四柱干支强弱与刑冲合害（不虚构个人大运）';
    return '即时四柱干支与紫微命身宫四化（区分即时盘与个人出生盘）';
  }
  if (method === 'random-divination') {
    if (resolveRandomDivinationKind(promptText, meta) === 'card-sign') {
      return '实际牌序、牌位、正逆位或签诗原文';
    }
    const subMethod = meta?.subMethod;
    if (subMethod === 'qimen' || (!subMethod && /【九宫】|奇门/.test(promptText))) return resolveQimenEvidenceFocus(promptText);
    if (subMethod === 'liuyao' || (!subMethod && /【逐爻与伏神】|六爻/.test(promptText))) return '世应/用神、动变旺衰、空破墓伏、反证与应期条件';
    if (subMethod === 'liuren' || (!subMethod && /【四课取传】|大六壬/.test(promptText))) return '天地盘、四课三传、类神与天将、课体反证与应期条件';
    if (subMethod === 'jinkoujue' || (!subMethod && /【四位】|金口诀/.test(promptText))) return '地分/将神/贵神/人元四位生克、发用与五动三动';
    return '主客生克、关键动变、反证与应期条件';
  }

  if (method === 'qimen') return resolveQimenEvidenceFocus(promptText);

  if (MULTI_NATAL_METHODS.has(method)) {
    return exactCrossBalance
      ? '各已算体系的独立盘面事实、规则命中、适用阶段、待补条件，以及上方已提供的同确切出生时刻八字×紫微结构化互证'
      : '各已算体系的独立盘面事实、本体系规则命中、适用阶段与待补条件';
  }
  return METHOD_EVIDENCE[method] ?? GROUP_EVIDENCE.find(([methods]) => methods.has(method))?.[1]
    ?? '上方引擎返回的精确历法、经文、字库或周期事实';
}

function hasPartialOrPaginatedScope(promptText: string): boolean {
  return /(?:本页为第|本页覆盖|本页另有|本页不能代表完整区间|下一页\s+(?:page\.offset|comparisonPage\.offset|cursor)|其余\d+天未列入|所选局部日期)/.test(promptText);
}

export const PAGINATION_BOUNDARY_RULE = '范围边界：当前仅提供本页或所选局部范围盘面，只就已列条目作答，不推演范围外条目。';

export function getPaginationBoundaryRule(promptText: string, meta?: PromptMeta): string {
  const partialOrPaginated = meta?.isPaginated ?? hasPartialOrPaginatedScope(promptText);
  return partialOrPaginated ? PAGINATION_BOUNDARY_RULE : '';
}

export function getEvidenceGroundingRule(method: Method, promptText: string): string {
  const hasClassicsSection = CLASSICS_EVIDENCE_HEADER.test(promptText);
  if (!hasClassicsSection) return '';

  const hasVerifiedVerbatim =
    promptText.includes('原典节录：「')
    || (promptText.includes('【卦爻辞辅助资料】') && /(?:卦辞|爻辞)[：:]/.test(promptText))
    || (CARD_SIGN_METHODS.has(method) && promptText.includes('【签诗】'));
  if (hasVerifiedVerbatim) {
    const multiHint = MULTI_NATAL_METHODS.has(method)
      ? ' 多体系中仅可对实际附有「原典节录」的对应子体系引用原文，未附原文的子体系仍须遵守“无核验原文不补造”。'
      : '';
    return `证据分层与古籍核验：须严格沿用原盘，分别表达盘面事实、命中规则、「原典节录」与「编者释义（非原文）」，并自然融入行文说明反证条件与不确定性；仅可引用本次返回的已核验「原典节录」，严禁将「编者释义（非原文）」或待核内容伪装成古籍原句，严禁凭记忆补写或编造古籍原文、页码、版本/卷次或流派归属。${multiHint}`;
  }
  return '证据分层与古籍核验：上方典籍区仅含编者释义或未命中已核原典，请仅依据实算盘面与释义稳妥解读，严禁将编者释义当作古籍原句引用或凭记忆补写页码、版本与原典。';
}
