import { arrayField, digestFields, textField } from './fields';
import type { DigestRecord } from './types';

type Card = { position?: string; positionName?: string; name?: string };
const position = (card: Card) => card.position ?? card.positionName ?? '';
const display = (card: Card) => [position(card), card.name].filter(Boolean).join('·');

export function digestTarot(rec: DigestRecord): string[] {
  const cards = arrayField<Card & { reversed?: boolean; element?: string; id?: number }>(rec.cards);
  if (!cards.length) return [];
  const major = cards.filter((card) => typeof card.id === 'number' && card.id <= 22).length;
  const reversed = cards.filter((card) => card.reversed === true).length;
  const counts = new Map<string, number>();
  for (const { element } of cards) {
    if (!element) continue;
    const key = element.replace(/（[^）]*）/gu, '').trim() || element;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const elements = [...counts].sort((a, b) => b[1] - a[1]).map(([element, count]) => element + count).join('/');
  const spread = cards.slice(0, 4).map((card) =>
    `${position(card) ? position(card) + '·' : ''}${card.name ?? ''}${card.reversed === true ? '(逆)' : ''}`).join('，');
  return digestFields([
    ['牌阵落象', spread + '。'],
    ['能量结构', `大阿卡纳 ${major}/${cards.length}、逆位 ${reversed}/${cards.length}${elements ? '；元素分布 ' + elements : ''}。`],
  ]);
}

function lenormandSpread(rec: DigestRecord, cards: Card[]): string[] {
  if (rec.spreadType === 'grandTableau') {
    const layout = (rec.evidenceAnalysis as { layout?: Array<{ kind?: string; detail?: string }> } | undefined)?.layout ?? [];
    const details = layout.filter((row) => ['人物牌近身', '四角定调', '宿命行'].includes(row.kind ?? '')).flatMap((row) => row.detail ?? []);
    const people = cards.filter((card) => card.name === '男士' || card.name === '女士');
    return [
      `大桌牌阵：${cards.length} 张${rec.grandTableauLayout ? `（${rec.grandTableauLayout}）` : ''}。`,
      ...(details.length ? details : people.map((card) => display(card) + '。')),
    ];
  }
  if (rec.spreadType === 'decision' || cards.some((card) => position(card) === '选择A')) {
    const endpoints = cards.filter((card) => ['当前处境', '关键建议'].includes(position(card)));
    return digestFields([
      ['选择牌阵', endpoints.map(display).join('；') + '。'],
      ...['A', 'B'].map((choice) => {
        const branch = cards.filter((card) => position(card).startsWith('选择' + choice));
        return ['分支 ' + choice, branch.length > 0 && branch.map(display).join(' → ') + '。'] as const;
      }),
    ]);
  }
  const focus = ['核心', '关系纽带', '隐藏因素', '现状'].map((key) => cards.find((card) => position(card) === key)).find(Boolean);
  return [`牌位：${cards.map(display).join('、')}${focus?.name ? `（中心焦点：${display(focus)}）` : ''}。`];
}

export function digestLenormand(rec: DigestRecord): string[] {
  const cards = arrayField<Card>(rec.cards);
  if (!cards.length) return [];
  const fixed = arrayField<{ source?: string; card1?: string; card2?: string; conditioned?: string }>(rec.combinations)
    .filter((combo) => combo.source === '固定组合').slice(0, 2);
  const lines = lenormandSpread(rec, cards);
  if (fixed.length) lines.push(`固定组合：${fixed.map((f) => `${f.card1}+${f.card2}（${f.conditioned ?? ''}）`).join('；')}。`);
  return lines;
}

function digestDraw<T>(label: string, spread: string, source: unknown, render: (item: T) => string): string[] {
  const items = arrayField<T>(source);
  return items.length ? [`${label}：${spread} — ${items.map(render).join(' · ')}。`] : [];
}
export const digestRunes = (rec: DigestRecord): string[] =>
  digestDraw('卢恩主线', textField(rec.spreadNameZh, '卢恩阵'), rec.drawn,
    ({ rune, orientationLabel }: { rune?: { symbol?: string; nameOldNorse?: string }; orientationLabel?: string }) =>
      `${rune?.symbol ?? ''}${rune?.nameOldNorse ?? ''}(${orientationLabel ?? ''})`);
export const digestZiweiCards = (rec: DigestRecord): string[] =>
  digestDraw('紫微牌主线', textField(rec.spreadNameZh, '紫微牌'), rec.drawn,
    ({ card, siHua }: { card?: { nameZh?: string }; siHua?: string | null }) => `${card?.nameZh ?? ''}${siHua ? `[${siHua}]` : ''}`);
export const digestYapai = (rec: DigestRecord): string[] =>
  digestDraw('牙牌主线', textField(rec.spreadNameZh, '牙牌神数'), rec.groups,
    ({ nameZh, result }: { nameZh?: string; result?: { nameZh?: string; grade?: string; openings?: number } }) =>
      `${nameZh ?? ''}·${result?.nameZh ?? ''}(${result?.openings === 0 ? '零开，另行处理' : result?.grade ?? ''})`);
