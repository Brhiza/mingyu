import rawTerms from '../data/terms.json';
import lenormandData from './lenormand-data.json';
import tarotData from './tarot-data.json';
import { ELDER_FUTHARK_RUNES } from './runes-meta';
import { YAPAI_TILES } from './yapai-meta';
import { ZIWEI_CARDS } from './ziwei-cards-meta';

export type MetaphysicsTermCategory =
  | '八字'
  | '神煞'
  | '紫微'
  | '六爻'
  | '奇门'
  | '六壬'
  | '易理'
  | '占星'
  | '七政宿曜'
  | '风水'
  | '人类图与玛雅'
  | '塔罗'
  | '雷诺曼'
  | '卢恩'
  | '牙牌'
  | '通论';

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

export const TERM_CATEGORIES: readonly MetaphysicsTermCategory[] = [
  '八字',
  '神煞',
  '紫微',
  '六爻',
  '奇门',
  '六壬',
  '易理',
  '占星',
  '七政宿曜',
  '风水',
  '人类图与玛雅',
  '塔罗',
  '雷诺曼',
  '卢恩',
  '牙牌',
  '通论',
];

function buildDerivedCardTerms(): MetaphysicsTerm[] {
  const derived: MetaphysicsTerm[] = [];

  for (const card of tarotData.cards) {
    const keywords = card.keywords.join('、');
    const suitLabel = 'suit' in card && typeof card.suit === 'string' ? `${card.suit}组 · ` : '';
    derived.push({
      term: card.name,
      category: '塔罗',
      summary: `${card.type}（${suitLabel}${card.element.split('（')[0]}）：核心意象为「${keywords}」。`,
      positive: `正位顺流呈现「${keywords}」的建设性推进，贴合${card.archetype}课题。`,
      negative: `逆位时需防能量受阻、过犹不及或内耗逃避「${keywords}」对应的核心功课。`,
      advice: `围绕「${keywords}」检视当下处境与可控行动，既不过度透支也不逃避应对。`,
      detail: `${card.name}属${card.type}（${card.element}），代表${card.archetype}。`,
      tags: [card.type, ...card.keywords],
    });
  }

  for (const card of lenormandData.cards) {
    const keywords = card.keywords.join('、');
    derived.push({
      term: card.name,
      category: '雷诺曼',
      summary: `第 ${card.id} 号雷诺曼牌「${card.name}」：${card.meaning}`,
      positive: `与吉牌邻近时放大「${keywords}」的务实落地助力，推进清晰可见。`,
      negative: `受挑战牌紧邻或落入不利宫位时，留意「${keywords}」引发的损耗或耽搁。`,
      advice: `结合前后邻牌与所落宫位综合合读，重点看它与指示牌的邻接互动。`,
      detail: `${card.name}（#${card.id}）核心关键词：${keywords}。${card.meaning}`,
      aliases: [`#${card.id}`],
      tags: ['雷诺曼三十六牌', ...card.keywords],
    });
  }

  for (const rune of ELDER_FUTHARK_RUNES) {
    const shortName = rune.nameZh.split('（')[0]?.trim() || rune.nameZh;
    const keywords = rune.keywords.join('、');
    derived.push({
      term: shortName,
      category: '卢恩',
      summary: `古弗萨克第 ${rune.number} 符 ${rune.symbol} ${rune.nameOldNorse}（${rune.aettZh} · ${rune.elementZh}元素）：${keywords}。`,
      positive: rune.uprightMeaning,
      negative: rune.reversible ? rune.reversedMeaning : rune.merkstaveAdvisory,
      advice: rune.merkstaveAdvisory,
      detail: `${rune.nameZh}（${rune.nameOldNorse}，读音 ${rune.phonetic}），归属${rune.aettZh}，五行象${rune.elementZh}，${rune.reversible ? '含正逆位' : '中心对称不可逆'}。`,
      aliases: [rune.nameZh, rune.nameOldNorse, rune.id, rune.symbol],
      tags: ['古弗萨克', rune.aettZh, `${rune.elementZh}元素`, ...rune.keywords],
    });
  }

  for (const star of ZIWEI_CARDS) {
    const keywords = star.keywords.join('、');
    derived.push({
      term: star.nameZh,
      category: '紫微',
      summary: `紫微${star.groupZh}（${star.sectZh} · 五行属${star.element}）：核心特质「${keywords}」。`,
      positive: star.uprightMeaning,
      negative: star.cautionMeaning,
      advice: `善用「${keywords}」所长，同时留意同宫或三方吉辅煞曜及四化引动。`,
      detail: `${star.nameZh}为紫微斗数${star.groupZh}（归属${star.sectZh}），五行主${star.element}。${star.uprightMeaning}`,
      aliases: [`${star.nameZh}星`, star.id],
      tags: ['紫微星曜', star.groupZh, star.sectZh, `五行属${star.element}`, ...star.keywords],
    });
  }

  const seenYapai = new Set<string>();
  for (const tile of YAPAI_TILES) {
    if (seenYapai.has(tile.nameZh)) continue;
    seenYapai.add(tile.nameZh);
    const kindLabel = tile.category === 'wen' ? '文牌' : '武牌';
    const shortName = tile.nameZh.split('/')[0]?.trim() || tile.nameZh;
    const aliases = [
      ...(shortName !== tile.nameZh ? [shortName] : []),
      ...(tile.nameZh.endsWith('A') || tile.nameZh.endsWith('B') ? [tile.nameZh.slice(0, -1)] : []),
      tile.code,
    ];
    derived.push({
      term: tile.nameZh,
      category: '牙牌',
      summary: `牙牌神数${kindLabel}（上 ${tile.topPip} 点 / 下 ${tile.bottomPip} 点 · 共 ${tile.totalPips} 点）：${tile.meaningZh}`,
      positive: tile.meaningZh,
      negative: `若落入散局或周边点数悬殊失衡，需防进退缓急失度、顾此失彼。`,
      advice: `结合所在组别三牌牌型（如不同、五子、合巧等）与红黑点数比例统筹取用。`,
      detail: `${tile.nameZh}属宣和三十二张牙牌中之${kindLabel}，上 ${tile.topPip} 点、下 ${tile.bottomPip} 点，合 ${tile.totalPips} 点（朱 ${tile.redPips} · 墨 ${tile.blackPips}）。`,
      aliases,
      tags: ['牙牌单牌', kindLabel],
    });
  }

  return derived;
}

export const METAPHYSICS_TERMS: readonly MetaphysicsTerm[] = (() => {
  const baseTerms = rawTerms as MetaphysicsTerm[];
  const merged = [...baseTerms];
  const existingKeys = new Set(baseTerms.map((item) => `${item.category}::${item.term}`));
  for (const item of buildDerivedCardTerms()) {
    const key = `${item.category}::${item.term}`;
    if (existingKeys.has(key)) continue;
    existingKeys.add(key);
    merged.push(item);
  }
  return merged;
})();

const STEM_MAP: Record<string, string> = {
  甲: '甲木',
  乙: '乙木',
  丙: '丙火',
  丁: '丁火',
  戊: '戊土',
  己: '己土',
  庚: '庚金',
  辛: '辛金',
  壬: '壬水',
  癸: '癸水',
};

const BRANCH_MAP: Record<string, string> = {
  子: '子水',
  丑: '丑土',
  寅: '寅木',
  卯: '卯木',
  辰: '辰土',
  巳: '巳火',
  午: '午火',
  未: '未土',
  申: '申金',
  酉: '酉金',
  戌: '戌土',
  亥: '亥水',
};

const SUFFIX_PATTERN = /(星|宫|神|将|门|运|限|卦|爻|座|牌)$/;
const PREFIX_PATTERN = /^(生年|大限|流年|流月|流日|大运)/;

const CATEGORY_HINT_RULES: Array<[RegExp, MetaphysicsTermCategory]> = [
  [/塔罗/iu, '塔罗'],
  [/雷诺曼/iu, '雷诺曼'],
  [/卢恩|古弗萨克/iu, '卢恩'],
  [/牙牌/iu, '牙牌'],
  [/紫微/iu, '紫微'],
  [/奇门/iu, '奇门'],
  [/六壬|金口诀/iu, '六壬'],
  [/六爻/iu, '六爻'],
  [/七政|宿曜|四余/iu, '七政宿曜'],
  [/八宅|玄空|风水|阳宅/iu, '风水'],
  [/人类图|玛雅/iu, '人类图与玛雅'],
  [/占星|星盘|印占|卜卦/iu, '占星'],
  [/周易|梅花|易理/iu, '易理'],
  [/神煞/iu, '神煞'],
  [/八字/iu, '八字'],
  [/通论|小六壬|太乙|五运六气/iu, '通论'],
];

export function normalizeTermCategoryHint(raw?: string): MetaphysicsTermCategory | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  for (const cat of TERM_CATEGORIES) {
    if (cat === trimmed) return cat;
  }
  for (const [pattern, cat] of CATEGORY_HINT_RULES) {
    if (pattern.test(trimmed)) return cat;
  }
  return undefined;
}

function findExactMatch(
  pool: readonly MetaphysicsTerm[],
  cleaned: string,
  lower: string,
): MetaphysicsTerm | undefined {
  return pool.find(
    (t) =>
      t.term === cleaned ||
      t.aliases?.some((alias) => alias === cleaned || alias.toLowerCase() === lower),
  );
}

function findAffixStrippedExactMatch(
  pool: readonly MetaphysicsTerm[],
  simplified: string,
): MetaphysicsTerm | undefined {
  if (simplified.length < 2) return undefined;
  return pool.find((t) => {
    if (t.term === simplified) return true;
    const termCore = t.term.replace(SUFFIX_PATTERN, '');
    if (termCore.length >= 2 && termCore === simplified) return true;
    return t.aliases?.some((alias) => alias === simplified);
  });
}

/**
 * 按术语名或别名精确/分类优先查询术数术语百科条目（杜绝跨分类短字子串误匹配）。
 */
export function lookupMetaphysicsTerm(
  query: string,
  options?: { category?: string },
): MetaphysicsTerm | undefined {
  if (!query || typeof query !== 'string') return undefined;

  const raw = query.trim();
  if (!raw) return undefined;

  const preferredCategory = normalizeTermCategoryHint(options?.category);
  const scopedPool = preferredCategory
    ? METAPHYSICS_TERMS.filter((item) => item.category === preferredCategory)
    : METAPHYSICS_TERMS;

  // 0. 先对原始输入执行精确标题/别名匹配（保留如「太阳（行星）」的括号区分）
  const rawExact = findExactMatch(scopedPool, raw, raw.toLowerCase());
  if (rawExact) return rawExact;

  const cleaned = raw
    .replace(/[[\]【】()（）:：\s]/g, '')
    .replace(/^(伏|身|主|副|见|缺)/, '');

  if (!cleaned) return undefined;

  // 1. 精确干支单字优先映射（避免在八字外误触发）
  const stemOrBranch = STEM_MAP[cleaned] ?? BRANCH_MAP[cleaned];
  if (
    stemOrBranch &&
    (!preferredCategory || preferredCategory === '八字' || preferredCategory === '通论' || preferredCategory === '神煞')
  ) {
    const found = METAPHYSICS_TERMS.find((t) => t.term === stemOrBranch || t.term === cleaned);
    if (found) return found;
  }

  // 2. 同分类优先彻底查找（精确 -> 去前后缀精确 -> 同分类长串前向包含）
  const lower = cleaned.toLowerCase();
  const scopedExact = findExactMatch(scopedPool, cleaned, lower);
  if (scopedExact) return scopedExact;

  const simplified = cleaned.replace(SUFFIX_PATTERN, '').replace(PREFIX_PATTERN, '');
  if (simplified.length >= 2) {
    const scopedStripped = findAffixStrippedExactMatch(scopedPool, simplified);
    if (scopedStripped) return scopedStripped;
  }

  if (preferredCategory && cleaned.length >= 2) {
    const scopedPrefix = scopedPool.find(
      (t) =>
        t.term.includes(cleaned) ||
        t.aliases?.some((alias) => alias.length >= 2 && alias.includes(cleaned)),
    );
    if (scopedPrefix) return scopedPrefix;
  }

  // 3. 若指定分类仍未命中，允许在全库精确或去前后缀精确回退（不跨分类模糊包含）
  if (preferredCategory) {
    const rawGlobalExact = findExactMatch(METAPHYSICS_TERMS, raw, raw.toLowerCase());
    if (rawGlobalExact) return rawGlobalExact;
    const globalExact = findExactMatch(METAPHYSICS_TERMS, cleaned, lower);
    if (globalExact) return globalExact;
    if (simplified.length >= 2) {
      const globalStripped = findAffixStrippedExactMatch(METAPHYSICS_TERMS, simplified);
      if (globalStripped) return globalStripped;
    }
    return undefined;
  }

  // 4. 未指定分类时的保守前向包含兜底（禁止用短词反向吞长词）
  if (cleaned.length >= 2) {
    return METAPHYSICS_TERMS.find(
      (t) =>
        t.term.includes(cleaned) ||
        t.aliases?.some((alias) => alias.length >= 2 && alias.includes(cleaned)),
    );
  }

  return undefined;
}

/**
 * 按分类列出术语百科条目。
 */
export function listTermsByCategory(category: MetaphysicsTermCategory): MetaphysicsTerm[] {
  return METAPHYSICS_TERMS.filter((item) => item.category === category);
}

/**
 * 按关键词（匹配术语、别名、标签、摘要与详述）检索术语百科。
 */
export function searchMetaphysicsTerms(
  keyword: string,
  options: { category?: MetaphysicsTermCategory; limit?: number } = {},
): MetaphysicsTerm[] {
  const q = keyword.trim().toLowerCase();
  if (!q) {
    const base = options.category ? listTermsByCategory(options.category) : [...METAPHYSICS_TERMS];
    return options.limit !== undefined ? base.slice(0, Math.max(0, options.limit)) : base;
  }

  const matched = METAPHYSICS_TERMS.filter((item) => {
    if (options.category && item.category !== options.category) return false;
    return (
      item.term.toLowerCase().includes(q) ||
      item.summary.toLowerCase().includes(q) ||
      item.detail.toLowerCase().includes(q) ||
      item.classicRef?.toLowerCase().includes(q) ||
      item.aliases?.some((alias) => alias.toLowerCase().includes(q)) ||
      item.tags?.some((tag) => tag.toLowerCase().includes(q))
    );
  });

  return options.limit !== undefined ? matched.slice(0, Math.max(0, options.limit)) : matched;
}
