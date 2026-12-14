import '../shared/boards-common.css';
import { cn } from '../../../../lib/utils';
import { decisionCombinationScope, decisionCombinations } from '../../../../systems/ziwei-card-combinations';
import { getSkinZiweiCardUrl, getSkinZiweiCombinationUrl, getSkinZiweiSihuaUrl } from '../../../../web/remote-assets';
import {
  ZIWEI_CARDS, ZIWEI_CARD_DECK_LABELS, ZIWEI_CARD_GROUP_LABELS,
  type ZiweiCardDefinition, type ZiweiCardSihua,
} from '../../../../systems/ziwei-cards-meta';
import { BoardModalTrigger } from '../shared/BoardPrimitives';
import { BoardHeader, BoardShell } from '../shared/BoardShell';
import { readTypedBoardData } from '../shared/method-types';
import { asArray, asNumber, asRecord, asString, strings, type BoardComponentProps } from '../shared/types';
import { cardWidths, DeckArtwork, getLocalZiweiArtworkUrl, useSkinArtwork, type CardFaceSize } from './card-art';
import {
  CardComboList, CardSpreadGrid, CardSpreadSlot, CardSpreadToolbar, formatCardDrawMethodLabel,
  type CardComboEntry,
} from './card-spread';

const ziweiInkByElement = {
  木: '#2b6252', 火: '#c82828', 土: '#754629', 金: '#b87e00', 水: '#1d5fd6',
};

const ziweiById = new Map(ZIWEI_CARDS.map((card) => [card.id, card]));
const ziweiByName = new Map(ZIWEI_CARDS.map((card) => [card.nameZh, card]));
const sihuaSlugs = { 化禄: 'lu', 化权: 'quan', 化科: 'ke', 化忌: 'ji' } as const;
const sihuaMeanings: Record<ZiweiCardSihua, string> = {
  化禄: '资源丰沛与顺势增益，主助力兑现。',
  化权: '掌控力强化与主导推进，宜把握尺度。',
  化科: '声名清誉与条理贵助，利文书梳理。',
  化忌: '执着牵挂与需防卡点，宜优先排查。',
};

type ZiweiFaceData = Pick<ZiweiCardDefinition, 'nameZh' | 'groupZh' | 'element'>
  & Partial<Pick<ZiweiCardDefinition, 'id' | 'number' | 'keywords' | 'uprightMeaning' | 'cautionMeaning'>>;

function ZiweiCardFrame() {
  const corners = ['', 'translate(120 0) scale(-1 1)', 'translate(0 180) scale(1 -1)', 'translate(120 180) scale(-1)'];
  return (
    <svg className="absolute inset-0 size-full opacity-55" viewBox="0 0 120 180" fill="none" stroke="currentColor" aria-hidden="true">
      <rect x="5" y="5" width="110" height="170" rx="4" strokeWidth="0.8" />
      <circle cx="60" cy="88" r="38" strokeWidth="0.35" />
      <circle cx="60" cy="88" r="32" strokeWidth="0.4" strokeDasharray="1 3" />
      <path d="M60 41l2 3-2 3-2-3z M60 129l2 3-2 3-2-3z M14 88l3-2 3 2-3 2z M100 88l3-2 3 2-3 2z" fill="currentColor" stroke="none" />
      {corners.map((transform) => <path key={transform} d="M5 20H9V9H20V5 M12 15V12H15" transform={transform || undefined} strokeWidth="0.9" />)}
    </svg>
  );
}

function groupLabel(star: ZiweiFaceData) {
  return star.groupZh === '煞曜' ? '煞星' : star.groupZh;
}

function ZiweiFace({ star, siHua, size = 'md', className }: {
  star: ZiweiFaceData;
  siHua?: ZiweiCardSihua;
  size?: CardFaceSize;
  className?: string;
}) {
  const { theme, version } = useSkinArtwork();
  const number = star.number;
  const validNumber = number !== undefined && Number.isInteger(number) && number >= 1 && number <= ZIWEI_CARDS.length;
  const definition = ziweiById.get(star.id?.trim().toLowerCase() ?? '')
    ?? (validNumber ? ZIWEI_CARDS[number - 1] : undefined)
    ?? ziweiByName.get(star.nameZh.trim());
  const artworkNumber = definition?.number ?? (validNumber ? number : undefined);
  const id = definition?.id ?? star.id?.trim().toLowerCase();
  const files = artworkNumber === undefined ? [] : [
    `${String(artworkNumber).padStart(3, '0')}.webp`,
    `${String(artworkNumber).padStart(2, '0')}.webp`,
    ...(id && /^[a-z0-9-]+$/.test(id) ? [`${id}.webp`] : []),
  ];
  return (
    <span className={cn('ziwei-star-face ziwei-react-face relative mx-auto grid aspect-[2/3] w-full place-items-center overflow-hidden rounded-xl border border-[#b9a682] bg-linear-to-br from-[#fff8e7] to-[#eee1c6] font-serif drop-shadow-md has-[img[data-loaded]]:border-transparent', cardWidths[size], className)} style={{ color: ziweiInkByElement[star.element] }}>
      <DeckArtwork
        src={theme && artworkNumber !== undefined ? getSkinZiweiCardUrl(theme, artworkNumber, id) : null}
        localSrc={getLocalZiweiArtworkUrl(...files)}
        version={version}
        className="ziwei-card-deck-img absolute inset-0 size-full object-cover transition-opacity"
        alt={`${star.nameZh}牌面`}
        revealOnLoad
        fallback={(
          <>
            <ZiweiCardFrame />
            <span className="absolute top-[10%] left-[10%] text-[clamp(0.5rem,2vw,0.7rem)]">{groupLabel(star)}</span>
            <strong className="relative text-[clamp(0.875rem,4vw,1.85rem)] tracking-widest">{star.nameZh}</strong>
            <span className="absolute top-[9%] right-[10%] rounded-sm border px-0.5 text-[clamp(0.5rem,2vw,0.75rem)]" aria-label={`五行属${star.element}`}>{star.element}</span>
          </>
        )}
      />
      {siHua && <span className="absolute bottom-[10%] z-2 -rotate-5 rounded-sm border-3 border-double bg-[#fff8e7] px-1 text-xs font-bold text-[#9b2e22]">{siHua}</span>}
    </span>
  );
}

export function ZiweiCardFace({ star, size, className }: { star: ZiweiCardDefinition; size?: CardFaceSize; className?: string }) {
  return <ZiweiFace star={star} size={size} className={className} />;
}

const badges = {
  auspicious: { text: '助力', tone: 'good' }, caution: { text: '警示', tone: 'warn' }, balance: { text: '制衡', tone: 'neutral' },
} as const;

function readDraw(value: unknown) {
  const draw = asRecord(value);
  const card = asRecord(draw?.card);
  const position = asString(draw?.positionName);
  const nameZh = asString(card?.nameZh);
  const id = asString(card?.id);
  const group = card?.group;
  const element = card?.element;
  if (!card || !position || !id || !nameZh || (group !== 'major' && group !== 'auspicious' && group !== 'malefic')
    || (element !== '木' && element !== '火' && element !== '土' && element !== '金' && element !== '水')) return undefined;
  const sihua = asString(draw?.siHua);
  const siHua: ZiweiCardSihua | undefined = sihua === '化禄' || sihua === '化权' || sihua === '化科' || sihua === '化忌' ? sihua : undefined;
  const star = { id, nameZh, element, number: asNumber(card.number), groupZh: ZIWEI_CARD_GROUP_LABELS[group],
    keywords: strings(card.keywords), uprightMeaning: asString(card.uprightMeaning), cautionMeaning: asString(card.cautionMeaning) } satisfies ZiweiFaceData;
  return { position, star, siHua };
}

export function ZiweiCardsBoard({ data, result }: BoardComponentProps) {
  const { theme, version } = useSkinArtwork();
  const board = readTypedBoardData<'ziwei-cards'>({ data, result });
  const deck = board?.deckScope;
  const spread = asString(board?.spreadNameZh);
  const elements = board?.elementCounts;
  const raw = asArray(board?.drawn);
  const drawn = raw.map(readDraw).filter((draw) => draw !== undefined);
  if (!board || !spread || !elements || (deck !== 'major' && deck !== 'full') || !drawn.length || drawn.length !== raw.length) return null;
  const names = new Map(drawn.map(({ star }) => [star.id, star.nameZh]));
  const combos = (Array.isArray(board.combinations) ? board.combinations : []).flatMap((combo): CardComboEntry[] => {
    const kind = combo?.kind;
    const name = asString(combo?.name);
    const description = asString(combo?.note);
    if (!name || !description || (kind !== 'auspicious' && kind !== 'caution' && kind !== 'balance')) return [];
    const id = asString(combo?.id)?.trim().toLowerCase();
    const members = strings(combo?.cards).flatMap((key) => names.get(key) ?? []);
    const extraText = board.spread === 'decision' ? decisionCombinationScope([...names.keys()], strings(combo?.cards)) : undefined;
    return [{ badge: badges[kind], title: members.length ? `${name}（${members.join(' · ')}）` : name, description, extraText,
      artwork: id && /^[a-z0-9-]+$/.test(id) ? { src: theme && getSkinZiweiCombinationUrl(theme, id),
        localSrc: getLocalZiweiArtworkUrl(`combinations/${id}.webp`), alt: `${name}格局牌面`, version } : undefined }];
  });
  const sihua = drawn.flatMap(({ star, position, siHua }): CardComboEntry[] => {
    if (!siHua) return [];
    const slug = sihuaSlugs[siHua];
    return [{ badge: { text: siHua, tone: siHua === '化忌' ? 'warn' : 'accent' }, title: `${star.nameZh} · ${siHua}`,
      description: sihuaMeanings[siHua], extraText: position, artwork: { src: theme && getSkinZiweiSihuaUrl(theme, slug),
        localSrc: getLocalZiweiArtworkUrl(`sihua/${slug}.webp`), alt: `${siHua}牌面`, version } }];
  });
  const source = board.siHuaStemSource === 'manual' ? '指定' : board.siHuaStemSource === 'divination-day' ? '占日' : '';
  const label = combos.length ? (sihua.length ? '星曜组合与四化牌象' : '星曜组合与制衡') : `${source ? source + '干' : ''}四化牌象`;
  const stem = asString(board.siHuaStem);
  return <BoardShell ariaLabel="紫微牌看板" className="wb-align-triggers">
    <BoardHeader title={`紫微牌 · ${spread}`}
      subtitle={[ZIWEI_CARD_DECK_LABELS[deck], `${drawn.length}张牌`, formatCardDrawMethodLabel(asString(board.drawMethod))].filter(Boolean).join(' · ')}
      badges={[{ text: stem ? `四化 ${stem}${source ? `（${source}）` : ''}` : '四化关闭', tone: stem ? 'accent' : 'neutral' },
        { text: combos.length ? `星曜组合 ${combos.length} 组` : '', tone: 'good' }]} />
    <CardSpreadToolbar pills={(['木', '火', '土', '金', '水'] as const).flatMap((tone) =>
      asNumber(elements[tone]) ? [{ text: `${tone} ×${asNumber(elements[tone])}`, tone }] : [])} />
    <CardSpreadGrid count={drawn.length}>
      {drawn.map(({ star, position, siHua }, index) => {
        const group = groupLabel(star);
        return <CardSpreadSlot key={index} indexLabel={index + 1} position={position} meaning={star.uprightMeaning} keywords={star.keywords}
          face={<ZiweiFace star={star} siHua={siHua} size={drawn.length === 1 ? 'lg' : 'md'} />}
          badge={siHua ? { text: siHua, tone: siHua === '化忌' ? 'warn' : 'accent' } : { text: group }}
          detail={{ label: star.nameZh, category: '紫微', title: siHua ? `${star.nameZh}（${siHua}）` : star.nameZh,
            subtitle: [position, group, `五行属${star.element}`, siHua].filter(Boolean).join(' · '),
            meaning: star.uprightMeaning, keywords: star.keywords,
            detailLines: star.cautionMeaning ? [`警示 · ${star.cautionMeaning}`] : undefined }} />;
      })}
    </CardSpreadGrid>
    {board.spread === 'decision' && drawn.length === 5 && <p className="text-sm leading-relaxed">
      分案取共同核心，跨案不并格。{decisionCombinations(board.drawn)}
    </p>}
    {!!(combos.length || sihua.length) && <BoardModalTrigger label={label} title={`紫微牌${label}详析`}
      badge={`${combos.length + sihua.length}项`} renderContent={() => <CardComboList entries={[...combos, ...sihua]} />} />}
  </BoardShell>;
}
