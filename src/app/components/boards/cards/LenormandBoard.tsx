import { linearFiveGrid } from './spread-geometry';
import { useState } from 'react';
import { cn } from '../../../../lib/utils';
import { LENORMAND_SPREAD_MAP } from '../../../../systems/lenormand-spreads-meta';
import { isPersonCard, neighboringCells } from '../../../../systems/lenormand/neighbors';
import { BoardTabs, DetailSection, PalaceGrid } from '../shared/BoardLayout';
import { BoardModalTrigger } from '../shared/BoardPrimitives';
import { BoardHeader, BoardMetaGrid, BoardShell } from '../shared/BoardShell';
import type { MethodData } from '../shared/method-types';
import { asArray, asNumber, asRecord, asString, records, strings } from '../shared/types';
import { LenormandCardFace } from './card-art';
import { CardComboList, CardSpreadGrid, CardSpreadSlot, formatCardDrawMethodLabel } from './card-spread';

type LenormandData = MethodData<'lenormand'>;
type LenormandRawCard = LenormandData['cards'][number];

const linearFive = { areas: '', classes: linearFiveGrid + ' @[560px]:grid-cols-5' };
const layouts = new Map([
  ['element', { areas: '', classes: '@[560px]:grid-cols-2 @[560px]:max-w-xl' }],
  ['five', linearFive],
  ['relationship', linearFive],
  ['nine', { areas: '', classes: 'grid-cols-3' }],
  ['decision', { areas: 'base a1 a2 b1 b2 advice', classes: '@[560px]:[grid-template-areas:"._advice_."_"a2_._b2"_"a1_base_b1"]' }],
]);
const readCard = (raw: LenormandRawCard) => ({
  name: asString(raw?.name) || '未知牌', id: asNumber(raw?.id), house: asString(raw?.house), position: asString(raw?.position),
  row: asNumber(raw?.row), column: asNumber(raw?.column), isHomeHouse: Boolean(raw?.house && raw?.name === raw?.house),
  isPerson: isPersonCard({ name: asString(raw?.name) }), meaning: asString(raw?.meaning), keywords: strings(raw?.keywords),
});
type Card = ReturnType<typeof readCard>;

function GrandTableau({ data, cards, title, drawMethod }: { data: LenormandData; cards: Card[]; title: string; drawMethod?: string }) {
  const [selection, setSelection] = useState<{ data: LenormandData; index: number }>();
  const active = selection?.data === data ? selection.index : Math.max(cards.findIndex(({ isPerson }) => isPerson), 0);
  const select = (index: number) => setSelection({ data, index });
  const eight = data.grandTableauLayout === '8x4+4';
  const geometry = data.evidenceAnalysis?.grandTableauGeometry;
  const indicators = records(geometry?.indicators);
  const focus = indicators.flatMap(({ idx }) => typeof idx === 'number' && cards[idx] ? [{ value: idx, label: cards[idx].name }] : []);
  const indicator = indicators.find(({ idx }) => idx === active);
  const card = cards[active];
  const neighbors = (entry: Card) => cards.filter((other) => neighboringCells(entry, other));
  const corners = asArray(geometry?.cornerIndices).map(asNumber);
  const count = cards.filter(({ isHomeHouse }) => isHomeHouse).length;
  const tile = 'grid min-w-0 cursor-pointer justify-items-center gap-1 rounded border border-border bg-muted px-0.5 py-1 text-xs hover:bg-hover aria-pressed:border-primary aria-pressed:bg-ring-soft';
  return <>
    <BoardHeader title={title} subtitle={[eight ? '8列 × 4排 · 宿命行' : '9列 × 4排', drawMethod].filter(Boolean).join(' · ')}
      badges={count ? [{ text: `归宫 ${count} 张`, tone: 'good' }] : []} />
    {!!corners.length && <DetailSection title="四角定调"><div className="grid grid-cols-4 gap-1">
      {corners.map((index, corner) => index !== undefined && cards[index] && <button key={corner} type="button"
        className={tile} aria-pressed={index === active} onClick={() => select(index)}>
        {['左上', '右上', '左下', '右下'][corner]}<LenormandCardFace card={cards[index]} size="sm" />{cards[index].name}
      </button>)}
    </div></DetailSection>}
    <div className="ws-scroll-fade-x ws-scroll-fade-sm overflow-x-auto overscroll-x-contain">
      <PalaceGrid className={cn('cb-lenormand-gt-grid grid min-w-[480px] gap-0.5', eight ? 'grid-cols-8 cb-lenormand-eight' : 'grid-cols-9')}
        aria-label="雷诺曼三十六宫大桌" slots={cards.map((_, index) => index)} slotKey={(index) => index} active={active} onSelect={select}
        describe={(index) => {
          const item = cards[index];
          return { className: cn(tile, item.isPerson && 'border-primary', item.isHomeHouse && 'text-(--success-text)',
            neighbors(item).some(({ isPerson }) => isPerson) && 'bg-ring-soft'),
            content: <><small className="wrap-anywhere">{index + 1}·{item.house || '宫'}</small><strong>{item.name}</strong><small>#{item.id ?? '?'}</small></> };
        }} />
    </div>
    {!!focus.length && <BoardTabs options={focus} active={active} onSelect={select} label="核心指示牌" />}
    <DetailSection title={`#${card.id ?? '?'} ${card.name}${card.house ? ` · 落${card.house}宫` : ''}${card.isHomeHouse ? '（归宫）' : ''}`}>
      <LenormandCardFace card={card} />
      <BoardMetaGrid items={[
        ['坐标', card.row && card.column ? `第${card.row}排 · 第${card.column}列` : undefined],
        ['所在宫位', card.position], ['核心牌义', card.meaning], ['关键词', card.keywords.join(' · ')],
        ['近身牌', neighbors(card).map(({ name, id }) => `${name}(#${id ?? ''})`).join('、')],
        ...([['跳马', asArray(indicator?.knightIndices)], ['十字', Object.values(asRecord(indicator?.cross) ?? {}).flatMap(asArray)],
          ['斜线', Object.values(asRecord(indicator?.diagonals) ?? {}).flatMap(asArray)], ['镜像', Object.values(asRecord(indicator?.mirrors) ?? {})]] as const)
          .map(([label, indices]): [string, string] => [label, [...new Set(indices.map(asNumber))]
            .flatMap((index) => index !== undefined && cards[index] ? [cards[index].name] : []).join('、')]),
      ]} />
    </DetailSection>
  </>;
}

export function LenormandBoard({ data }: { data: LenormandData }) {
  const rawCards = Array.isArray(data?.cards) ? data.cards : [];
  const cards = rawCards.map(readCard);
  if (!cards.length) return null;
  const spread = asString(data.spreadType) ?? 'single';
  const grand = spread === 'grandTableau' && cards.length === 36;
  const title = spread === 'five' ? LENORMAND_SPREAD_MAP.five.name : asString(data.spreadName) ?? (grand ? '大桌牌阵' : '雷诺曼牌阵');
  const drawMethod = formatCardDrawMethodLabel(asString(data.draw?.method));
  const combos = Array.isArray(data.combinations) ? data.combinations : [];
  const total = asNumber(data.evidenceAnalysis?.adjacentCount);
  const comboCount = grand ? `选列${combos.length}${total ? '/' + total : ''}组` : `${combos.length}组`;
  const fixed = combos.filter((item) => item?.source === '固定组合');
  const layoutEvidence = strings(data.layoutEvidence);
  const layout = layouts.get(spread);
  const center = ({ three: 1, five: 2, relationship: 2, nine: 4 } as Record<string, number>)[spread];
  const mirror = (spread === 'three' && cards.length === 3) || (['five', 'relationship'].includes(spread) && cards.length === 5);
  return <BoardShell ariaLabel="牌阵与灵签卡片" className="wb-align-triggers">
    {grand ? <GrandTableau data={data} cards={cards} title={title} drawMethod={drawMethod} /> : <>
      <BoardHeader title={title} subtitle={[`${cards.length}张牌`, drawMethod].filter(Boolean).join(' · ')}
        badges={[{ text: fixed.length ? `固定组合 ${fixed.length} 组` : '', tone: 'accent' }, { text: spread === 'nine' ? '3×3 九宫格' : '', tone: 'good' }]} />
      <CardSpreadGrid count={cards.length} className={layout?.classes}>
        {cards.map((card, index) => {
          const position = card.position ?? `第 ${index + 1} 牌位`;
          return <CardSpreadSlot key={index} indexLabel={index + 1} position={position}
            face={<LenormandCardFace card={card} size={cards.length === 1 ? 'lg' : 'md'} />}
            detail={{ label: card.name, category: '雷诺曼', title: card.id ? `#${card.id} ${card.name}` : card.name,
              subtitle: [position, card.house && `落${card.house}宫`].filter(Boolean).join(' · '), meaning: card.meaning, keywords: card.keywords }}
            badge={index === center ? { text: '中心焦点', tone: 'accent' } : card.isHomeHouse ? { text: '归宫', tone: 'good' } : undefined}
            rightTags={[{ text: [card.row && card.column && `${card.row}-${card.column}`, card.id && `#${card.id}`].filter(Boolean).join(' · ') }]}
            meaning={card.meaning} keywords={card.keywords} gridArea={layout?.areas.split(' ')[index]} />;
        })}
      </CardSpreadGrid>
    </>}
    {mirror && <p className="wb-note-box">中心焦点「{cards[Math.floor(cards.length / 2)].name}」 · 镜像「{cards[0].name} ↔ {cards.at(-1)?.name}」
      {cards.length === 5 && ` · 内层「${cards[1].name} ↔ ${cards[3].name}」`}</p>}
    {!!(layoutEvidence.length || combos.length) && <BoardModalTrigger label="布局线索与组合详析" title="雷诺曼牌阵布局路径与牌面组合详析"
      badge={combos.length ? comboCount : undefined} renderContent={() => <>
        <BoardMetaGrid items={[[ '牌阵布局路径与宫位线索', layoutEvidence.join('；') ]]} />
        <CardComboList entries={[...fixed, ...combos.filter(({ source }) => source !== '固定组合')].map((combo) => {
          const highlight = combo.source === '固定组合';
          return { title: `${asString(combo.card1) ?? ''} + ${asString(combo.card2) ?? ''}`, description: asString(combo.meaning) ?? '',
            extraText: asString(combo.conditioned), highlight,
            badge: { text: highlight ? '固定组合' : asString(combo.relation) ?? '相邻合读', tone: highlight ? 'accent' : 'neutral' } };
        })} />
      </>} />}
  </BoardShell>;
}
