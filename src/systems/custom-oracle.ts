import tables from './data/custom-oracle.json';
import { randomContext } from './random';
import { shuffleDeck } from './shared/deck-shuffle';
const CUSTOM_ORACLE_ART_PATH = '/cards/oracle';

export const CUSTOM_ORACLE_BACK_IMAGE_URL = `${CUSTOM_ORACLE_ART_PATH}/back.webp`;

export interface CustomOracleCardDefinition {
  id: number;
  ganzhi: string;
  title: string;
  nayin: string;
  meaning: string;
  guidance: string;
}

export type CustomOracleSpreadId =
  | 'single'
  | 'three'
  | 'five'
  | 'choice'
  | 'breakthrough'
  | 'harmony'
  | 'interpersonal'
  | 'career'
  | 'wealth'
  | 'mindset'
  | 'lunarCycle'
  | 'sevenStars';

export type CustomOracleSpreadCategoryId =
  | 'general'
  | 'decision'
  | 'relationship'
  | 'career'
  | 'cycle';

export type CustomOracleElement = '金' | '木' | '水' | '火' | '土';

export interface CustomOracleSpreadFramework {
  mainLine: string;
  connections: string;
  conclusion: string;
}

export interface CustomOracleSpreadSpec {
  id: CustomOracleSpreadId;
  name: string;
  category: CustomOracleSpreadCategoryId;
  focus: string;
  positions: readonly string[];
  framework: CustomOracleSpreadFramework;
}

export interface CustomOracleSpreadCategory {
  id: CustomOracleSpreadCategoryId;
  label: string;
  spreadIds: readonly CustomOracleSpreadId[];
}

export interface CustomOracleElementSummary {
  counts: Record<CustomOracleElement, number>;
  dominant: readonly CustomOracleElement[];
  missing: readonly CustomOracleElement[];
  repeatedNayin: ReadonlyArray<{ nayin: string; count: number }>;
  summaryLine: string;
}

export interface DrawnCustomOracleCard extends CustomOracleCardDefinition {
  position: string;
}

export const CUSTOM_ORACLE_SPREADS: Record<CustomOracleSpreadId, CustomOracleSpreadSpec> = tables.CUSTOM_ORACLE_SPREADS as typeof CUSTOM_ORACLE_SPREADS;

export const CUSTOM_ORACLE_SPREAD_CATEGORIES: readonly CustomOracleSpreadCategory[] = tables.CUSTOM_ORACLE_SPREAD_CATEGORIES as typeof CUSTOM_ORACLE_SPREAD_CATEGORIES;

export const CUSTOM_ORACLE_SPREAD_LIST: readonly CustomOracleSpreadSpec[] =
  CUSTOM_ORACLE_SPREAD_CATEGORIES.flatMap((category) =>
    category.spreadIds.map((spreadId) => CUSTOM_ORACLE_SPREADS[spreadId]),
  );

const RAW_CARDS: ReadonlyArray<Omit<CustomOracleCardDefinition, 'id'>> = tables.RAW_CARDS;

export const CUSTOM_ORACLE_CARDS: readonly CustomOracleCardDefinition[] = RAW_CARDS.map((card, idx) => ({
  id: idx + 1,
  ...card,
}));

export function drawCustomOracleCards(
  spreadId: CustomOracleSpreadSpec['id'],
  selectedIds?: readonly number[],
  randomSource?: () => number,
): DrawnCustomOracleCard[] {
  if (!Object.hasOwn(CUSTOM_ORACLE_SPREADS, spreadId)) return [];
  const spread = CUSTOM_ORACLE_SPREADS[spreadId];
  const count = spread.positions.length;

  if (selectedIds !== undefined) {
    if (!Array.isArray(selectedIds) || selectedIds.length > count || new Set(selectedIds).size !== selectedIds.length) return [];
    const cards = [...selectedIds].map((id) => Number.isInteger(id) && id >= 1 ? CUSTOM_ORACLE_CARDS[id - 1] : undefined);
    if (cards.some((card) => !card)) return [];
    return cards.map((card, index) => ({ ...card!, position: spread.positions[index] }));
  }

  const pool = shuffleDeck([...CUSTOM_ORACLE_CARDS], randomContext(randomSource).integer);
  return spread.positions.map((position, idx) => ({
    ...pool[idx]!,
    position,
  }));
}

export function getCustomOracleImageUrl(cardId: number): string {
  const id = Number.isInteger(cardId) && cardId >= 1 && cardId <= CUSTOM_ORACLE_CARDS.length
    ? cardId
    : 1;
  return `${CUSTOM_ORACLE_ART_PATH}/${String(id).padStart(3, '0')}.webp`;
}

export const CUSTOM_ORACLE_ELEMENTS: readonly CustomOracleElement[] = ['木', '火', '土', '金', '水'];

export function getCustomOracleElement(nayin: string): CustomOracleElement {
  const lastChar = nayin.trim().slice(-1);
  if (
    lastChar === '金' ||
    lastChar === '木' ||
    lastChar === '水' ||
    lastChar === '火' ||
    lastChar === '土'
  ) {
    return lastChar;
  }
  return '土';
}

export function analyzeCustomOracleElements(
  cards: readonly Pick<CustomOracleCardDefinition, 'nayin'>[],
): CustomOracleElementSummary {
  const counts: Record<CustomOracleElement, number> = {
    木: 0,
    火: 0,
    土: 0,
    金: 0,
    水: 0,
  };
  const nayinCounts = new Map<string, number>();

  for (const card of cards) {
    const element = getCustomOracleElement(card.nayin);
    counts[element] += 1;
    const cleanNayin = card.nayin.trim();
    if (cleanNayin) {
      nayinCounts.set(cleanNayin, (nayinCounts.get(cleanNayin) ?? 0) + 1);
    }
  }

  const maxCount = Math.max(...CUSTOM_ORACLE_ELEMENTS.map((el) => counts[el]));
  const dominant =
    maxCount > 0
      ? CUSTOM_ORACLE_ELEMENTS.filter((el) => counts[el] === maxCount)
      : [];
  const missing = CUSTOM_ORACLE_ELEMENTS.filter((el) => counts[el] === 0);
  const repeatedNayin = [...nayinCounts.entries()]
    .filter(([, count]) => count >= 2)
    .map(([nayin, count]) => ({ nayin, count }));

  const countPart = CUSTOM_ORACLE_ELEMENTS.map((el) => `${el} ${counts[el]}`).join('、');
  const parts = [countPart];
  if (dominant.length > 0 && dominant.length < CUSTOM_ORACLE_ELEMENTS.length) {
    parts.push(`偏重：${dominant.join('/')}`);
  } else if (cards.length > 0 && dominant.length === CUSTOM_ORACLE_ELEMENTS.length) {
    parts.push('五行均衡');
  }
  if (cards.length >= 3 && missing.length > 0 && missing.length < CUSTOM_ORACLE_ELEMENTS.length) {
    parts.push(`缺：${missing.join('、')}`);
  }
  if (repeatedNayin.length > 0) {
    parts.push(
      `同纳音呼应：${repeatedNayin.map((item) => `${item.nayin}（${item.count} 张）`).join('、')}`,
    );
  }

  return {
    counts,
    dominant,
    missing,
    repeatedNayin,
    summaryLine: parts.join('；'),
  };
}

export function buildCustomOraclePrompt(
  question: string,
  spreadOrName: string | CustomOracleSpreadSpec,
  cards: readonly DrawnCustomOracleCard[],
): string {
  const cleanQuestion = question.trim() || '请解读当前局势与行动指引。';
  const spec =
    typeof spreadOrName === 'string'
      ? CUSTOM_ORACLE_SPREAD_LIST.find(
          (item) => item.name === spreadOrName || item.id === spreadOrName,
        )
      : spreadOrName;
  const spreadName = spec?.name ?? (typeof spreadOrName === 'string' ? spreadOrName : '');

  const lines: string[] = [
    '你正在解读「时月神谕」牌阵。时月神谕是六十甲子纳音意象牌组，以下资料是本次解读的唯一牌义标准。',
    '',
    '【固定规则】',
    '1. 每张牌只有正向牌面，不使用逆位。',
    '2. 必须以提供的「核心牌义」和「行动指引」为准，不得仅凭干支或纳音另行猜测牌义。',
    '3. 不得虚构签诗、典故、固定吉凶等级或必然应期。',
    '4. 先用一段话直接回应用户问题，再逐一解释各牌位并说明牌意发展关系，最后给出 2–4 条具体可行建议。',
    '',
    `【用户问题】${cleanQuestion}`,
    `【牌阵】${spreadName}（${cards.length} 张${spec ? ` · ${spec.focus}` : ''}）`,
  ];

  if (spec) {
    lines.push(
      '',
      '【牌阵解读框架】',
      `- 主线读法：${spec.framework.mainLine}`,
      `- 牌位联动：${spec.framework.connections}`,
      `- 收束重点：${spec.framework.conclusion}`,
    );
  }

  if (cards.length >= 2) {
    const elementSummary = analyzeCustomOracleElements(cards);
    lines.push(
      '',
      '【牌面纳音结构】',
      elementSummary.summaryLine,
      '注：纳音五行分布仅作整体气场结构参考，单牌解读仍须严格以「核心牌义」和「行动指引」为准。',
    );
  }

  lines.push(
    '',
    '【本次牌面标准资料】',
    ...cards.map((card, index) =>
      [
        `${index + 1}. ${card.position}｜第 ${card.id} 张｜牌名：${card.title}｜干支：${card.ganzhi}｜纳音：${card.nayin}`,
        `核心牌义：${card.meaning}`,
        `行动指引：${card.guidance}`,
      ].join('\n'),
    ),
  );

  return lines.join('\n');
}
