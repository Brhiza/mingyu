import { ELDER_FUTHARK_RUNES, RUNE_MAP, type RuneDefinition } from '../systems/runes';
import { getSkinRuneCardUrl } from '../remote-assets';
import {
  appendCardFaceImage,
  createCardFaceRoot,
  createDeckImage,
  registerDeckArtwork,
  resolveDeckArtworkUrl,
  updateDeckImageSource,
  type TarotCardFaceOptions,
} from './card-art-core';
import {
  asArray,
  asNumber,
  asRecord,
  asString,
  createBoardHeader,
  type UnknownRecord,
} from './dom';
import { el, unwrapBoardData } from './shared';
import {
  createCardDetailTrigger,
  createCardSpreadGrid,
  createCardSpreadSlotCard,
  createCardSpreadToolbar,
  formatCardDrawMethodLabel,
  type CardSpreadStripPill,
  type CardSpreadStripTone,
} from './card-spread-shared';

const asBoolean = (value: unknown): boolean | undefined =>
  typeof value === 'boolean' ? value : undefined;

const RUNE_ELEMENT_TONES: Record<string, CardSpreadStripTone> = {
  火: '火',
  水: '水',
  风: '风',
  土: '土',
  冰: '水',
};

export function renderRunesBoard(host: HTMLElement, raw: unknown): boolean {
  const data = unwrapBoardData(raw);
  const drawn = asArray(data?.drawn).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  if (!data || drawn.length === 0) return false;

  const spreadNameZh = asString(data.spreadNameZh) ?? '卢恩符阵';
  const allowReversed = asBoolean(data.allowReversed);
  const reversedCount = drawn.filter((item) => asBoolean(item.reversed) === true).length;
  const uprightCount = drawn.length - reversedCount;

  const badges: Array<{ text: string; tone?: 'accent' | 'neutral' | 'good' | 'warn' }> =
    allowReversed === false
      ? [{ text: '仅正位', tone: 'neutral' }]
      : [
          { text: `正位 ${uprightCount}`, tone: 'good' },
          { text: `逆位 ${reversedCount}`, tone: reversedCount > 0 ? 'warn' : 'neutral' },
        ];

  const shell = el('section', { className: 'wb-shell', ariaLabel: '古弗萨克卢恩符文盘' });
  shell.append(
    createBoardHeader(
      `卢恩 · ${spreadNameZh}`,
      [`${drawn.length} 枚`, formatCardDrawMethodLabel(asString(data.drawMethod))].filter(Boolean).join(' · '),
      badges,
    ),
  );

  const aettCounter: Record<string, number> = {};
  const elemCounter: Record<string, number> = {};
  for (const item of drawn) {
    const rune = asRecord(item.rune);
    const aettZh = asString(rune?.aettZh)?.split('（')[0] ?? '';
    const elemZh = asString(rune?.elementZh) ?? '';
    if (aettZh) aettCounter[aettZh] = (aettCounter[aettZh] ?? 0) + 1;
    if (elemZh) elemCounter[elemZh] = (elemCounter[elemZh] ?? 0) + 1;
  }

  const pills: CardSpreadStripPill[] = [
    ...Object.entries(elemCounter).map(([k, v]) => ({
      text: `${k} ×${v}`,
      toneKey: RUNE_ELEMENT_TONES[k] ?? 'neutral',
    })),
    ...Object.entries(aettCounter).map(([k, v]) => ({
      text: `${k} ×${v}`,
      toneKey: 'neutral' as const,
    })),
  ];
  const toolbar = createCardSpreadToolbar(pills);
  if (toolbar) shell.append(toolbar);

  const grid = createCardSpreadGrid(`cb-runes-spread cb-count-${drawn.length}`, drawn.length);
  const cardSize = drawn.length === 1 ? 'lg' : drawn.length >= 6 ? 'sm' : 'md';

  for (const [idx, item] of drawn.entries()) {
    const rune = asRecord(item.rune);
    const reversed = asBoolean(item.reversed) === true;
    const reversible = asBoolean(rune?.reversible) !== false;
    const symText = asString(rune?.symbol) ?? '᛭';
    const posIndex = asNumber(item.positionIndex) ?? idx + 1;
    const posName = asString(item.positionName) ?? `第 ${posIndex} 位`;
    const nameZh = asString(rune?.nameZh) ?? '未知符文';
    const norseName = asString(rune?.nameOldNorse);
    const aettZh = asString(rune?.aettZh);
    const elemZh = asString(rune?.elementZh);
    const positionRole = asString(item.positionRole);
    const orientationLabel = asString(item.orientationLabel) ?? (reversed ? '逆位' : '正位');
    const activeMeaning = asString(item.activeMeaning) ?? '';
    const orientationNote = asString(item.orientationNote);
    const titleText = norseName ? `${nameZh} · ${norseName}` : nameZh;

    const cardFace = createRuneCardFace(
      {
        number: asNumber(rune?.number),
        id: asString(rune?.id),
        name: nameZh,
        nameOldNorse: norseName,
        symbol: symText,
        reversible,
        reversed,
        elementZh: elemZh,
      },
      { size: cardSize },
    );

    const shortName = nameZh.split('（')[0]?.trim() || nameZh;
    const titleTrigger = createCardDetailTrigger({
      label: shortName,
      query: shortName,
      category: '卢恩',
      modalTitle: `${titleText}（${orientationLabel}）`,
      subtitle: [posName, aettZh, elemZh ? `${elemZh}元素` : ''].filter(Boolean).join(' · ') || undefined,
      meaning: activeMeaning || undefined,
      detailLines: [positionRole ? `牌位指向：${positionRole}` : '', orientationNote ?? ''].filter(Boolean),
    });

    grid.append(
      createCardSpreadSlotCard({
        indexLabel: String(posIndex),
        position: posName,
        rightTags: elemZh ? [{ text: `${elemZh}元素`, className: 'cb-slot-el' }] : undefined,
        face: cardFace,
        titleTrigger,
        badge: {
          text: orientationLabel,
          tone: reversed ? 'warn' : reversible ? 'good' : 'neutral',
        },
        subtitle: positionRole || undefined,
        meaning: activeMeaning || undefined,
        note: orientationNote || undefined,
        extraClassName: reversed ? 'is-reversed' : undefined,
      }),
    );
  }

  shell.append(grid);
  host.append(shell);
  return true;
}

function resolveRuneDefinition(rune: RuneCardFaceInput): RuneDefinition | undefined {
  if (typeof rune.id === 'string' && rune.id.trim()) {
    const found = RUNE_MAP.get(rune.id.trim().toLowerCase());
    if (found) return found;
  }
  if (typeof rune.number === 'number' && Number.isInteger(rune.number) && rune.number >= 1 && rune.number <= 24) {
    return ELDER_FUTHARK_RUNES[rune.number - 1];
  }
  const byName = (rune.nameOldNorse || rune.name || '').trim().toLowerCase();
  if (byName) {
    return ELDER_FUTHARK_RUNES.find(
      (item) =>
        item.nameOldNorse.toLowerCase() === byName ||
        item.nameZh.toLowerCase() === byName ||
        item.id === byName,
    );
  }
  return undefined;
}

function buildDefaultRuneImageUrl(number: number): string {
  return `/cards/runes/${String(number).padStart(3, '0')}.webp`;
}

function buildRuneImageUrl(number: number, runeId?: string): string {
  return resolveDeckArtworkUrl((skin) => getSkinRuneCardUrl(skin, number, runeId), () => buildDefaultRuneImageUrl(number));
}

export function getRuneCardImageUrl(rune: RuneCardFaceInput): string {
  const def = resolveRuneDefinition(rune);
  return buildRuneImageUrl(def?.number ?? rune.number ?? 1, def?.id ?? rune.id);
}

export interface RuneCardFaceInput {
  number?: number;
  id?: string;
  name?: string;
  nameOldNorse?: string;
  symbol?: string;
  reversible?: boolean;
  reversed?: boolean;
  elementZh?: string;
}

export function registerRuneArtwork(): void {
  registerDeckArtwork<HTMLImageElement>('img.rune-art-deck-img[data-rune-number]', (img) => {
    const number = Number(img.dataset?.runeNumber ?? '1');
    updateDeckImageSource(img, buildRuneImageUrl(Number.isInteger(number) ? number : 1, img.dataset?.runeId));
  });
}

export function createRuneCardFace(rune: RuneCardFaceInput, options?: TarotCardFaceOptions): HTMLElement {
  const def = resolveRuneDefinition(rune);
  const number = def?.number ?? rune.number ?? 1;
  const runeId = def?.id ?? rune.id ?? '';
  const reversed = Boolean(rune.reversed && (rune.reversible ?? def?.reversible ?? true));
  const symbol = rune.symbol ?? def?.symbol ?? '᛭';
  const norseName = rune.nameOldNorse ?? def?.nameOldNorse ?? rune.name ?? '';
  const zhShort = (def?.nameZh ?? rune.name ?? '').split('（')[0] ?? '';
  const size = options?.size ?? 'md';

  registerRuneArtwork();
  const root = createCardFaceRoot(`rune-art-card is-size-${size}${reversed ? ' is-reversed' : ''}`);
  root.appendChild(el('div', 'rune-card-stone-fallback',
    el('span', 'rune-stone-fallback-glyph', symbol),
    el('strong', 'rune-stone-fallback-norse', norseName),
    zhShort && el('span', 'rune-stone-fallback-zh', zhShort),
  ));

  const img = createDeckImage('rune-art-deck-img', buildRuneImageUrl(number, runeId),
    [norseName, zhShort].filter(Boolean).join(' · ') || '卢恩符文牌面',
    { runeNumber: String(number), runeId: runeId || undefined });
  img.addEventListener('load', () => { img.style.opacity = '1'; });
  appendCardFaceImage(root, img, buildDefaultRuneImageUrl(number));
  return root;
}
