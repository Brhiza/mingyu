import { dignityElement, ELEMENT_LABELS } from '../tarot/dignities';
import { isPersonCard } from '../lenormand/neighbors';
import { decisionCombinationScope } from '../ziwei-card-combinations';
import { arrayField, digestFields, textField } from './fields';
import type { DigestRecord } from './types';

type Card = { position?: string; positionName?: string; name?: string };
const position = (card: Card) => card.position ?? card.positionName ?? '';
const display = (card: Card) => [position(card), card.name].filter(Boolean).join('·');

export function digestTarot(rec: DigestRecord): string[] {
  const cards = arrayField<Card & { reversed?: boolean; element?: string; id?: number; position?: string; name?: string }>(rec.cards);
  if (!cards.length) return [];
  const major = cards.filter((card) => typeof card.id === 'number' && card.id <= 22).length;
  const reversed = cards.filter((card) => card.reversed === true).length;
  const counts = new Map<string, number>();
  for (const card of cards) {
    let key = '';
    if (typeof card.id === 'number' && card.name && card.element) {
      try {
        key = ELEMENT_LABELS[dignityElement({ id: card.id, name: card.name, position: position(card), element: card.element, reversed: Boolean(card.reversed) })];
      } catch {
        key = '';
      }
    }
    if (!key && card.element) {
      key = card.element.replace(/（[^）]*）/gu, '').trim() || card.element;
    }
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const elements = [...counts].sort((a, b) => b[1] - a[1]).map(([element, count]) => element + count).join('/');
  const fmtSimple = (card: (typeof cards)[number]) =>
    `${position(card) ? position(card) + '·' : ''}${card.name ?? ''}${card.reversed === true ? '(逆)' : ''}`;
  const spread = cards.length <= 6
    ? cards.map(fmtSimple).join('，')
    : `${cards.slice(0, 4).map(fmtSimple).join('，')}…末位：${fmtSimple(cards.at(-1)!)}（共${cards.length}张）`;
  const isDecision = rec.spreadType === 'decision' || cards.some((card) => position(card) === '选择A');
  const fmt = (c: (typeof cards)[number]) => `${position(c)}·${c.name ?? ''}${c.reversed ? '(逆)' : ''}`;
  const missingElems = ['火', '水', '风', '土'].filter((el) => !counts.has(el));
  const traits = [
    major > cards.length / 2 ? '大阿卡纳占优（深层定调）' : '',
    reversed > cards.length / 2 ? '逆位过半（内化阻力）' : '',
    cards.length >= 3 && missingElems.length ? `缺${missingElems.join('、')}` : '',
  ].filter(Boolean);
  return digestFields([
    ['牌阵落象', spread + '。'],
    ...(isDecision && cards.length === 6
      ? [['选择对照', `${fmt(cards[0]!)}｜A线[${fmt(cards[1]!)}→${fmt(cards[2]!)}] vs B线[${fmt(cards[3]!)}→${fmt(cards[4]!)}]｜${fmt(cards[5]!)}。`] as [string, string]]
      : []),
    ['能量结构', `大阿卡纳 ${major}/${cards.length}、逆位 ${reversed}/${cards.length}${elements ? '；四元素分布 ' + elements : ''}${traits.length ? `（${traits.join('；')}）` : ''}。`],
  ]);
}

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

function digestDraw<T>(label: string, spread: string, source: unknown, render: (item: T) => string): string[] {
  const items = arrayField<T>(source);
  return items.length ? [`${label}：${spread} — ${items.map(render).join(' · ')}。`] : [];
}
export function digestRunes(rec: DigestRecord): string[] {
  type DrawnRune = { rune?: { symbol?: string; nameOldNorse?: string; aettZh?: string; elementZh?: string }; reversed?: boolean; orientation?: string; orientationLabel?: string };
  const drawn = arrayField<DrawnRune>(rec.drawn);
  if (!drawn.length) return [];
  const base = digestDraw('卢恩主线', textField(rec.spreadNameZh, '卢恩阵'), drawn,
    ({ rune, orientationLabel }: DrawnRune) => `${rune?.symbol ?? ''}${rune?.nameOldNorse ?? ''}(${orientationLabel ?? ''})`);
  const rev = drawn.filter((d) => (typeof d.reversed === 'boolean' ? d.reversed : d.orientation === 'reversed')).length;
  const elems = new Set(drawn.map((d) => d.rune?.elementZh).filter(Boolean));
  const direction = rec.allowReversed === false ? '仅正位' : `逆位 ${rev}/${drawn.length}`;
  const hasLightFire = elems.has('光/火') || elems.has('火');
  const hasIceWater = elems.has('冰/水') || elems.has('冰') || elems.has('水');
  const tension = hasLightFire && hasIceWater ? '；光火与冰水交锋' : '';
  return [
    ...base,
    ...digestFields([
      ['符阵结构', `元素[${[...elems].join('、') || '—'}]，${direction}${tension}。`],
    ]),
  ];
}
export function digestZiweiCards(rec: DigestRecord): string[] {
  type DrawnCard = { card?: { id?: string; nameZh?: string }; siHua?: string | null };
  const drawn = arrayField<DrawnCard>(rec.drawn);
  if (!drawn.length) return [];
  const base = digestDraw('紫微牌主线', textField(rec.spreadNameZh, '紫微牌'), drawn,
    ({ card, siHua }: DrawnCard) => `${card?.nameZh ?? ''}${siHua ? `[${siHua}]` : ''}`);
  const hits = arrayField<{ name?: string; kind?: string; cards?: string[] }>(rec.combinations);
  const ids = drawn.map(({ card }) => card?.id ?? '');
  const combos = hits.slice(0, 2).map((c) => {
    const scope = rec.spread === 'decision' && c.cards ? `·${decisionCombinationScope(ids, c.cards)}` : '';
    return `${c.name}(${c.kind === 'auspicious' ? '助' : c.kind === 'caution' ? '警' : '衡'}${scope})`;
  }).join('、');
  const stem = textField(rec.siHuaStem);
  return [
    ...base,
    ...digestFields([
      ['四化与组合', (stem || combos) && `${stem ? `${stem}干四化` : ''}${stem && combos ? '；' : ''}${combos ? `牌组${hits.length > 2 ? `（共${hits.length}组，列前2）` : ''}：${combos}` : ''}。`],
    ]),
  ];
}
export function digestYapai(rec: DigestRecord): string[] {
  const base = digestDraw('牙牌主线', textField(rec.spreadNameZh, '牙牌神数'), rec.groups,
    ({ nameZh, result }: { nameZh?: string; result?: { nameZh?: string; grade?: string; openings?: number } }) =>
      `${nameZh ?? ''}·${result?.nameZh ?? ''}${result?.openings === 0 ? '(零开，另行处理)' : result?.grade ? `(${result.grade})` : ''}`);
  if (!base.length) return [];
  const totalPips = typeof rec.totalPips === 'number' ? rec.totalPips : undefined;
  const classical = rec.classical as { totalOpenings?: number; rounds?: Array<{ openings?: number; grade?: string }> } | undefined;
  const roundsSummary = classical?.rounds?.length
    ? `；三轮共${classical.totalOpenings ?? classical.rounds.reduce((s, r) => s + (r.openings ?? 0), 0)}开（${classical.rounds.map((r) => r.openings === 0 ? '零开' : r.grade ?? '').filter(Boolean).join('/')}）`
    : '';
  return [
    ...base,
    ...digestFields([
      ['点数结构', (totalPips !== undefined || Boolean(roundsSummary)) && `${totalPips !== undefined ? `总${totalPips}点（红${rec.redPips ?? 0}/黑${rec.blackPips ?? 0}）` : ''}${roundsSummary}。`],
    ]),
  ];
}
