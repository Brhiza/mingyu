import evidenceFocus from './evidence-focus.json';
import type { Method } from '../schemas/index';
import { CARD_SIGN_METHODS, METHOD_FAMILY, MULTI_NATAL_METHODS, NAMING_METHODS, QIZHENG_METHODS, RUNES_METHODS, SUYAO_METHODS, SYNASTRY_METHODS, TRADITIONAL_DIVINATION_METHODS, VEDIC_METHODS, WESTERN_ASTRO_METHODS, ZIWEI_METHODS, HORARY_METHODS, ASTROLOGY_METHODS, HUMAN_DESIGN_METHODS, MAYA_METHODS, BAZI_METHODS } from '../method-registry';
import { CLASSICS_HEADERS } from './prompt-body-noise';
import { resolveInstantKind, resolveRandomDivinationKind, type PromptSubjectMeta } from './prompt-topics';
import type { PromptMeta } from './prompt-meta';

export const CLASSICS_EVIDENCE_HEADER = new RegExp(
  CLASSICS_HEADERS.map((header) => header.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
);

const METHOD_EVIDENCE: Partial<Record<Method, string>> = evidenceFocus.methods;
const NATAL_EVIDENCE: Partial<Record<typeof METHOD_FAMILY[Method], string>> = evidenceFocus.natal;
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
  return `${host}/事项用神落宫、门星神生克与反证应期`;
}

export function getEvidenceFocus(
  method: Method,
  promptText: string,
  exactCrossBalance = false,
  meta?: PromptSubjectMeta,
): string {
  if (method === 'instant') {
    const kind = resolveInstantKind(promptText, meta);
    if (kind === 'astro') return '即时星体落宫与相位/吊照（非出生盘）';
    if (kind === 'ziwei') return '即时紫微命身宫位与起盘四化（非个人岁限）';
    if (kind === 'bazi') return '即时四柱强弱与刑冲合害（非个人大运）';
    return '即时四柱与紫微命身四化（非个人出生盘）';
  }
  if (method === 'random-divination') {
    if (resolveRandomDivinationKind(promptText, meta) === 'card-sign') {
      return '牌序、牌位、正逆位或签诗原文';
    }
    const subMethod = meta?.subMethod;
    if (subMethod === 'qimen' || (!subMethod && /【九宫】|奇门/.test(promptText))) return resolveQimenEvidenceFocus(promptText);
    if (subMethod === 'liuyao' || (!subMethod && /【逐爻与伏神】|六爻/.test(promptText))) return '世应用神与动变应期';
    if (subMethod === 'liuren' || (!subMethod && /【四课取传】|大六壬/.test(promptText))) return '四课三传、类神与应期';
    if (subMethod === 'jinkoujue' || (!subMethod && /【四位】|金口诀/.test(promptText))) return '四位生克与发用动象';
    return '主客生克与动变应期';
  }

  if (method === 'qimen') return resolveQimenEvidenceFocus(promptText);

  if (MULTI_NATAL_METHODS.has(method)) {
    return exactCrossBalance
      ? '独立事实与已给互证'
      : '各体系独立事实';
  }
  if (SYNASTRY_METHODS.has(method) && !/(?:【岁运|【双方岁运|【行运|大限：|流年：|参考流月)/.test(promptText)) {
    if (method === 'bazi-synastry') return '双方原局与跨盘关系';
    if (method === 'ziwei-synastry') return '双方命盘与跨盘四化';
    if (method === 'astrolabe-synastry') return '双方落宫、跨盘相位与合盘结构';
  }
  const natalFocus = meta?.hasTiming === false ? NATAL_EVIDENCE[METHOD_FAMILY[method]] : undefined;
  if (natalFocus) return natalFocus;
  if (WESTERN_ASTRO_METHODS.has(method) && !/【(?:行运快照|推运参考)】/.test(promptText)) {
    return '盘主、相位与小限年主';
  }
  if (method === 'suyao' && !promptText.includes('双人星宿关系合参')) {
    return '双口径星宿与本命流运';
  }
  return METHOD_EVIDENCE[method] ?? GROUP_EVIDENCE.find(([methods]) => methods.has(method))?.[1]
    ?? '上方引擎历法、经文、字库或周期事实';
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
      ? '多体系中仅可对实际附有「原典节录」的子体系引用原文。'
      : '';
    const sourceNote = /(?:公开转录本|未逐字校勘)/.test(promptText)
      ? '（注：部分属公开文献转录，未逐字校勘刻本）'
      : '';
    return `证据分层与古籍核验：仅可引用本次已核验「原典节录」${sourceNote}，严禁将「编者释义（非原文）」冒充古籍原句或凭记忆补造原文、页码、版本或出处；分别写清盘面事实、命中规则与反证边界。${multiHint}`;
  }
  return '证据分层与古籍核验：上方典籍区仅含编者释义或未命中已核原典，严禁将编者释义当作古籍原句引用或凭记忆补写页码、版本与原典。';
}
