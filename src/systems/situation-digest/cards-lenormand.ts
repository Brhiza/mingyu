import { isPersonCard } from '../lenormand/neighbors';
import { arrayField, digestFields } from './fields';
import type { DigestRecord } from './types';

type Card = { position?: string; positionName?: string; name?: string };
const position = (card: Card) => card.position ?? card.positionName ?? '';
const display = (card: Card) => [position(card), card.name].filter(Boolean).join('·');

function lenormandSpread(rec: DigestRecord, cards: Card[]): string[] {
  if (rec.spreadType === 'grandTableau') {
    const layout = (rec.evidenceAnalysis as { layout?: Array<{ kind?: string; detail?: string }> } | undefined)?.layout ?? [];
    const details = layout.filter((row) => ['人物牌近身', '四角定调', '宿命行'].includes(row.kind ?? '')).flatMap((row) => row.detail ?? []);
    const people = cards.filter(isPersonCard);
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
  const chains = arrayField<{ startHouseName?: string; occupiedHouseName?: string; isHome?: boolean; cycleLength?: number }>(
    (rec.evidenceAnalysis as { grandTableauGeometry?: { houseChains?: unknown } } | undefined)?.grandTableauGeometry?.houseChains,
  );
  if (chains.length) {
    const home = chains.filter((c) => c.isHome).map((c) => c.startHouseName).filter(Boolean);
    const closed = chains.filter((c) => !c.isHome && (c.cycleLength ?? 0) >= 2).slice(0, 2)
      .map((c) => `${c.startHouseName}→${c.occupiedHouseName}(${c.cycleLength}步环)`);
    const gtNotes = [
      home.length ? `本位归宫：${home.join('、')}` : '',
      closed.length ? `宫位闭环：${closed.join('；')}` : '',
    ].filter(Boolean);
    if (gtNotes.length) lines.push(`大桌宫链：${gtNotes.join('；')}。`);
  }
  return lines;
}
