import { NON_CLASSICS_METHODS } from '../method-registry';
import type { Method } from '../schemas/index';

export type PromptTier = 'brief' | 'standard' | 'deep';

export interface PromptTierOption {
  id: PromptTier;
  label: string;
  hint: string;
}

export const PROMPT_TIER_OPTIONS: readonly PromptTierOption[] = [
  { id: 'brief', label: '精简', hint: '核心骨架与精简护栏，快问快答更省字数' },
  { id: 'standard', label: '标准', hint: '平衡完整盘面、解读契约与字数' },
  { id: 'deep', label: '典籍', hint: '附精选已核验古籍依据并按专业详尽结构解读' },
];

const METHODS_WITHOUT_UI_CLASSICS_TIER = new Set<Method>([
  'tarot',
  'lenormand',
  'ssgw',
  'sanshan-shengbei',
  'zhuge',
  'runes',
  'ziwei-cards',
  'yapai',
]);

/** 判断某术数在引擎侧是否支持附带古籍/经典依据。 */
export function supportsClassicalReferences(method: Method): boolean {
  return !NON_CLASSICS_METHODS.has(method);
}

/** 判断某术数在前端三档提示词切换中是否应开放「典籍」档位。 */
export function supportsPromptClassicsTier(method: Method): boolean {
  return supportsClassicalReferences(method) && !METHODS_WITHOUT_UI_CLASSICS_TIER.has(method);
}

/** 根据当前方法是否支持典籍档，返回可见的三档（或两档）选项列表。 */
export function resolveVisiblePromptTiers(supportsClassics: boolean): readonly PromptTierOption[] {
  return supportsClassics
    ? PROMPT_TIER_OPTIONS
    : PROMPT_TIER_OPTIONS.filter((option) => option.id !== 'deep');
}

/** 当方法不支持「典籍」档时，将深研档回退为「标准」档。 */
export function normalizePromptTier(tier: PromptTier, supportsClassics: boolean): PromptTier {
  return tier === 'deep' && !supportsClassics ? 'standard' : tier;
}

/** 根据提示词全局预设与是否处于内置 AI 模式，解析默认初始提示词档位。 */
export function resolveInitialPromptTier(
  promptRules: { preset?: string; defaultTier: PromptTier },
  supportsClassics: boolean,
  preferBriefForBuiltin = false,
): PromptTier {
  if (preferBriefForBuiltin && promptRules.preset === 'standard' && promptRules.defaultTier === 'standard') {
    return 'brief';
  }
  return normalizePromptTier(promptRules.defaultTier, supportsClassics);
}
