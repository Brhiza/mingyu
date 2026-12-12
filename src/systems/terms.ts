import data from './situation-digest/term-lookups.json';
import rawTerms from '../data/terms.json';
import lenormandData from './lenormand-data.json';
import tarotData from './tarot-data.json';
import { ELDER_FUTHARK_RUNES } from './runes-meta';
import { YAPAI_TILES } from './yapai-meta';
import { ZIWEI_CARDS } from './ziwei-cards-meta';

export interface MetaphysicsTerm {
  term: string;
  category: MetaphysicsTermCategory;
  pinyin?: string;
  summary: string;
  positive?: string;
  negative?: string;
  advice?: string;
  detail: string;
  classicRef?: string;
  aliases?: string[];
  tags?: string[];
}

export const TERM_CATEGORIES = [
  '八字', '神煞', '紫微', '六爻', '奇门', '六壬', '易理', '占星',
  '七政宿曜', '风水', '人类图与玛雅', '塔罗', '雷诺曼', '卢恩', '牙牌', '通论',
] as const;
export type MetaphysicsTermCategory = (typeof TERM_CATEGORIES)[number];

function cardTerm(
  key: keyof typeof data.cards, term: string, facts: Record<string, unknown>, tags: string[], aliases?: string[],
): MetaphysicsTerm {
  const { category, ...fields } = data.cards[key];
  const text = (field: keyof typeof fields) => fields[field].replace(/\{(\w+)\}/g, (_, name) => String(facts[name]));
  return {
    term, category: category as MetaphysicsTermCategory, summary: text('summary'), detail: text('detail'),
    positive: text('positive'), negative: text('negative'), advice: text('advice'), ...(aliases ? { aliases } : {}), tags,
  };
}

function buildDerivedCardTerms(): MetaphysicsTerm[] {
  return [
    ...tarotData.cards.map((card) => cardTerm('tarot', card.name, {
      ...card, keywords: card.keywords.join('、'), elementName: card.element.split('（')[0],
      suitLabel: 'suit' in card && typeof card.suit === 'string' ? card.suit + '组 · ' : '',
    }, [card.type, ...card.keywords])),
    ...lenormandData.cards.map((card) => cardTerm('lenormand', card.name,
      { ...card, keywords: card.keywords.join('、') }, ['雷诺曼三十六牌', ...card.keywords], [`#${card.id}`])),
    ...ELDER_FUTHARK_RUNES.map((rune) => cardTerm('runes', rune.nameZh.split('（')[0]?.trim() || rune.nameZh, {
      ...rune, keywords: rune.keywords.join('、'), caution: rune.reversible ? rune.reversedMeaning : rune.merkstaveAdvisory,
      orientation: rune.reversible ? '含正逆位' : '中心对称不可逆',
    }, ['古弗萨克', rune.aettZh, `${rune.elementZh}元素`, ...rune.keywords], [rune.nameZh, rune.nameOldNorse, rune.id, rune.symbol])),
    ...ZIWEI_CARDS.map((star) => cardTerm('ziwei', star.nameZh, { ...star, keywords: star.keywords.join('、') },
      ['紫微星曜', star.groupZh, star.sectZh, `五行属${star.element}`, ...star.keywords], [star.nameZh + '星', star.id])),
    ...YAPAI_TILES.map((tile) => {
      const kind = tile.category === 'wen' ? '文牌' : '武牌';
      const short = tile.nameZh.split('/')[0]?.trim() || tile.nameZh;
      const aliases = [...(short !== tile.nameZh ? [short] : []), ...(/[AB]$/.test(tile.nameZh) ? [tile.nameZh.slice(0, -1)] : []), tile.code];
      return cardTerm('yapai', tile.nameZh, { ...tile, kind }, ['牙牌单牌', kind], aliases);
    }),
  ];
}

const baseTerms = rawTerms as MetaphysicsTerm[];
const termKeys = new Set(baseTerms.map((item) => `${item.category}::${item.term}`));
export const METAPHYSICS_TERMS: readonly MetaphysicsTerm[] = baseTerms.concat(buildDerivedCardTerms().filter((item) => {
  const key = `${item.category}::${item.term}`;
  if (termKeys.has(key)) return false;
  termKeys.add(key);
  return true;
}));

const ganzhi: Record<string, string> = data.ganzhi;
const SUFFIX_PATTERN = /(星|宫|神|将|门|运|限|卦|爻|座|牌)$/;
const PREFIX_PATTERN = /^(生年|大限|流年|流月|流日|大运)/;
const categoryRules = data.categoryHints.map(([pattern, category]) => ({
  pattern: new RegExp(pattern, 'iu'), category: category as MetaphysicsTermCategory,
}));

export function normalizeTermCategoryHint(raw?: string): MetaphysicsTermCategory | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  return TERM_CATEGORIES.find((cat) => cat === value)
    ?? categoryRules.find(({ pattern }) => pattern.test(value))?.category;
}

function exact(pool: readonly MetaphysicsTerm[], value: string): MetaphysicsTerm | undefined {
  const lower = value.toLowerCase();
  return pool.find((term) => term.term === value
    || term.aliases?.some((alias) => alias === value || alias.toLowerCase() === lower));
}

function stripped(pool: readonly MetaphysicsTerm[], value: string): MetaphysicsTerm | undefined {
  if (value.length < 2) return undefined;
  return pool.find((term) => term.term === value || term.term.replace(SUFFIX_PATTERN, '') === value
    || term.aliases?.includes(value));
}

function contains(pool: readonly MetaphysicsTerm[], value: string): MetaphysicsTerm | undefined {
  if (value.length < 2) return undefined;
  return pool.find((term) => term.term.includes(value) || term.aliases?.some((alias) => alias.includes(value)));
}

export function lookupMetaphysicsTerm(
  query: string, options?: { category?: string },
): MetaphysicsTerm | undefined {
  const raw = typeof query === 'string' ? query.trim() : '';
  if (!raw) return undefined;
  const category = normalizeTermCategoryHint(options?.category);
  const pool = category ? listTermsByCategory(category) : METAPHYSICS_TERMS;
  const rawMatch = exact(pool, raw);
  if (rawMatch) return rawMatch;
  const cleaned = raw.replace(/[[\]【】()（）:：\s]/g, '').replace(/^(伏|身|主|副|见|缺)/, '');
  if (!cleaned) return undefined;

  const stemOrBranch = Object.hasOwn(ganzhi, cleaned) ? ganzhi[cleaned] : undefined;
  if (stemOrBranch && (!category || ['八字', '通论', '神煞'].includes(category))) {
    const found = METAPHYSICS_TERMS.find((term) => term.term === stemOrBranch || term.term === cleaned);
    if (found) return found;
  }
  const simplified = cleaned.replace(SUFFIX_PATTERN, '').replace(PREFIX_PATTERN, '');
  return exact(pool, cleaned) ?? stripped(pool, simplified) ?? contains(pool, cleaned)
    ?? (category ? exact(METAPHYSICS_TERMS, raw) ?? exact(METAPHYSICS_TERMS, cleaned)
      ?? stripped(METAPHYSICS_TERMS, simplified) : undefined);
}

export function listTermsByCategory(category: MetaphysicsTermCategory): MetaphysicsTerm[] {
  return METAPHYSICS_TERMS.filter((item) => item.category === category);
}

export function searchMetaphysicsTerms(
  keyword: string, options: { category?: MetaphysicsTermCategory; limit?: number } = {},
): MetaphysicsTerm[] {
  const query = keyword.trim().toLowerCase();
  const pool = options.category ? listTermsByCategory(options.category) : [...METAPHYSICS_TERMS];
  const results = query ? pool.filter((item) => [
    item.term, item.summary, item.detail, item.classicRef, ...(item.aliases ?? []), ...(item.tags ?? []),
  ].some((text) => text?.toLowerCase().includes(query))) : pool;
  return options.limit !== undefined && Number.isFinite(options.limit)
    ? results.slice(0, Math.max(0, Math.trunc(options.limit)))
    : results;
}
