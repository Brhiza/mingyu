import { useState } from 'react';
import { BoardTabs } from '../shared/BoardLayout';
import { BoardHeader, BoardShell } from '../shared/BoardShell';
import type { MethodData } from '../shared/method-types';
import { asNumber, asRecord, asString, records, strings } from '../shared/types';
import { TarotCardFace } from './card-art';
import { CardBadge, CardDetailButton, CardMetaDetails, CardSpreadGrid, CardSpreadSlot, CardSpreadToolbar,
  formatCardDrawMethodLabel } from './card-spread';
import { getTarotSlotStyle, SPATIAL_TAROT_LAYOUTS, tarotGridClasses } from './tarot-layout';

type TarotData = MethodData<'tarot'>;

const elements = [['大阿卡纳', 'major'], ['火', '火'], ['水', '水'], ['风', '风'], ['土', '土']] as const;
const views = [{ value: 'cards', label: '卡片明细' }, { value: 'spatial', label: '牌桌视图' }] as const;

export function TarotBoard({ data }: { data: TarotData }) {
  const [spatialData, setSpatialData] = useState<TarotData>();
  const spatial = spatialData === data;
  const rawCards = Array.isArray(data?.cards) ? data.cards : [];
  const cards = rawCards.map((card, index) => {
    const name = asString(card?.name) ?? '未知牌';
    const position = asString(card?.position) ?? `第 ${index + 1} 牌位`;
    const element = asString(card?.element);
    const archetype = asString(card?.archetype);
    const reversed = card?.reversed === true;
    const orientation = reversed ? '逆位' : '正位';
    const keywords = strings(card?.keywords);
    return { id: asNumber(card?.id), name, position, reversed, element: element?.split('（')[0].trim(), archetype,
      badge: { text: orientation, tone: reversed ? 'warn' : 'good' } as const,
      detail: { label: name, category: '塔罗', title: `${name}（${orientation}）`,
        subtitle: [position, element, archetype].filter(Boolean).join(' · '),
        meaning: asString(asRecord(card)?.meaning) ?? (keywords.length ? `核心关键词：${keywords.join('、')}` : archetype), keywords },
    };
  });
  if (!cards.length) return null;
  const spread = asString(data.spreadType) ?? 'single';
  const title = asString(data.spreadName) ?? '塔罗牌阵';
  const draw = data.draw;
  const major = asNumber(draw?.deckSize) === 22;
  const reversed = cards.filter((card) => card.reversed).length;
  const courts = cards.filter(({ name }) => /侍者|侍从|骑士|王后|国王/u.test(name)).length;
  const poses = Object.hasOwn(SPATIAL_TAROT_LAYOUTS, spread) ? SPATIAL_TAROT_LAYOUTS[spread] : undefined;
  const density = cards.length <= 3 ? 'w-[24%] max-w-36' : cards.length <= 6 ? 'w-[18%] max-w-24' : 'w-[12%] max-w-16';
  const evidence = data.evidenceAnalysis;
  const height = cards.length <= 3 ? 'h-[310px] sm:h-[min(52dvh,440px)]' : 'h-[min(68dvh,640px)] min-h-80';
  return <BoardShell ariaLabel="牌阵与灵签卡片" className="wb-align-triggers">
    <BoardHeader title={major ? `大阿卡纳 · ${title}` : title}
      subtitle={[major ? '22张大牌组' : '78张完整牌组', `${cards.length}张牌`, formatCardDrawMethodLabel(asString(draw?.method))].filter(Boolean).join(' · ')}
      badges={[
        { text: major ? '22张大阿卡纳' : `大阿卡纳 ${cards.filter(({ id }) => id !== undefined && id <= 22).length}/${cards.length}`, tone: 'accent' },
        { text: courts ? `宫廷牌 ${courts}` : '' }, { text: `正位 ${cards.length - reversed}`, tone: 'good' },
        { text: `逆位 ${reversed}`, tone: reversed ? 'warn' : 'neutral' },
      ]} />
    <CardSpreadToolbar pills={cards.length > 1 ? elements.flatMap(([element, tone]) => {
      const count = cards.filter((card) => card.element === element).length;
      return count ? [{ text: `${element} ×${count}`, tone }] : [];
    }) : []}>
      <BoardTabs options={views} active={spatial ? 'spatial' : 'cards'} label="牌阵视图"
        onSelect={(view) => setSpatialData(view === 'spatial' ? data : undefined)} />
    </CardSpreadToolbar>
    {spatial ? <>
      <div className={`cb-tarot-spatial-board relative overflow-hidden rounded-xl border border-border bg-radial from-ring-soft to-muted ${height}`}
        role="group" aria-label={`${title}空间牌阵`}>
        {cards.map((card, index) => {
          const pose = poses?.[index];
          return <CardDetailButton key={index} detail={card.detail} ariaLabel={`${card.position}，${card.name}，${card.badge.text}`}
            className={`absolute grid [transform:translate(-50%,-50%)] cursor-pointer justify-items-center gap-1 text-xs motion-safe:animate-[cb-tarot-deal_340ms_ease-out_both] ${density}`}
            style={{ left: `${pose?.x ?? 50}%`, top: `${pose?.y ?? 50}%`, zIndex: pose?.layer, animationDelay: `${index * 60}ms` }}>
            <span className="w-full truncate font-bold">{index + 1} · {card.position}</span>
            <span className="w-full" style={{ rotate: `${pose?.rotation ?? 0}deg` }}><TarotCardFace card={card} /></span>
            {cards.length < 7 && <><strong>{card.name}</strong><CardBadge {...card.badge} /></>}
          </CardDetailButton>;
        })}
      </div>
      {cards.length >= 7 && <div className="grid grid-cols-1 gap-1 @[460px]:grid-cols-2 @[640px]:grid-cols-3">{cards.map((card, index) =>
        <CardDetailButton key={index} detail={card.detail} className="board-term-trigger w-full min-w-0 truncate text-left">{card.position} · {card.name} · {card.badge.text}</CardDetailButton>)}</div>}
    </> : <CardSpreadGrid count={cards.length} className={tarotGridClasses.get(spread)}>
      {cards.map((card, index) => {
        const { roleHint, gridArea, chakraColor } = getTarotSlotStyle(spread, index);
        const tag = roleHint ?? card.element;
        return <CardSpreadSlot key={index} indexLabel={index + 1} position={card.position} detail={card.detail} badge={card.badge}
          rightTags={tag ? [{ text: tag }] : undefined} face={<TarotCardFace card={card} size={cards.length === 1 ? 'lg' : 'md'} />}
          gridArea={gridArea} chakraColor={chakraColor} subtitle={[card.element, card.archetype].filter(Boolean).join(' · ')} keywords={card.detail.keywords} />;
      })}
    </CardSpreadGrid>}
    <CardMetaDetails label="牌阵呼应与逆位线索" title="塔罗牌阵元素呼应与逆位要点" items={[
      ['元素尊贵', (Array.isArray(evidence?.elementalDignities) ? evidence.elementalDignities : []).map(({ name, label }) => [asString(name), asString(label)].filter(Boolean).join(' · ')).join('；')],
      ['数字与牌阶群聚', (Array.isArray(evidence?.numerologyClusters) ? evidence.numerologyClusters : []).map(({ kind, rankLabel, count, themeZh }) =>
        `${asString(kind) ?? ''} · ${asString(rankLabel) ?? ''} ×${asNumber(count) ?? 0}${themeZh ? `（${asString(themeZh)}）` : ''}`).join('；')],
      ['牌阵主元素主题', (Array.isArray(evidence?.recurringThemes) ? evidence.recurringThemes : []).map(({ element, count }) => `${asString(element) ?? ''} ${asNumber(count) ?? 0}张`).join(' · ')],
      ['相邻牌位元素呼应', records(asRecord(evidence)?.adjacent).map(({ first, second, relation }) =>
        `${asString(first) ?? ''}→${asString(second) ?? ''}：${asString(relation) ?? ''}`).join('；')],
      ['逆位留意要点', strings(evidence?.reversalConstraints).join(' ')],
    ]} />
  </BoardShell>;
}
