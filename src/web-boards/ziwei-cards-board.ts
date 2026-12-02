import {
  getSkinZiweiCardBackUrl,
  getSkinZiweiCardUrl,
  getSkinZiweiCombinationUrl,
  getSkinZiweiSihuaUrl,
  type ZiweiSihuaSlug,
} from '../remote-assets';
import { registerDeckArtwork, resolveDeckArtworkUrl, retryDeckImage, updateDeckImageSource } from './card-art-core';
import {
  ZIWEI_CARDS,
  ZIWEI_CARD_DECK_LABELS,
  ZIWEI_CARD_GROUP_LABELS,
  type ZiweiCardDefinition,
  type ZiweiCardSihua,
} from '../systems/ziwei-cards';
import { MUTAGEN_LABELS } from '../systems/ziwei/constants';
import {
  asArray,
  asNumber,
  asRecord,
  asString,
  createBoardDetailBar,
  createBoardHeader,
  createBoardModalTrigger,
  el,
} from './dom';
import { unwrapBoardData } from './shared';
import {
  createZiweiCardFace as createZiweiFace,
  ziweiInkByElement,
  type DeckFaceOptions,
  type ZiweiCardFaceData,
} from './deck-faces';
import {
  createCardComboList,
  createCardDetailTrigger,
  createCardSpreadGrid,
  createCardSpreadSlotCard,
  createCardSpreadToolbar,
  formatCardDrawMethodLabel,
  type CardComboEntry,
  type CardSpreadStripPill,
} from './card-spread-shared';

const sihuaLabels = MUTAGEN_LABELS.map((mutagen): ZiweiCardSihua => `化${mutagen}`);

const ZIWEI_CARD_BY_ID = new Map<string, ZiweiCardDefinition>(
  ZIWEI_CARDS.map((card) => [card.id, card]),
);

const ZIWEI_CARD_BY_NAME = new Map<string, ZiweiCardDefinition>(
  ZIWEI_CARDS.map((card) => [card.nameZh, card]),
);

export interface ZiweiCardFaceImageInput {
  number?: number;
  id?: string;
  name?: string;
  nameZh?: string;
}

export function getLocalZiweiCardFiles(): ReadonlySet<string> {
  if (typeof __MINGYU_LOCAL_ZIWEI_CARDS__ !== 'undefined' && Array.isArray(__MINGYU_LOCAL_ZIWEI_CARDS__)) {
    return new Set(__MINGYU_LOCAL_ZIWEI_CARDS__.filter((name): name is string => typeof name === 'string'));
  }
  return new Set();
}

function resolveZiweiCardDefinition(card: ZiweiCardFaceImageInput): ZiweiCardDefinition | undefined {
  if (typeof card.id === 'string' && card.id.trim()) {
    const byId = ZIWEI_CARD_BY_ID.get(card.id.trim().toLowerCase());
    if (byId) return byId;
  }
  if (typeof card.number === 'number' && Number.isInteger(card.number) && card.number >= 1 && card.number <= ZIWEI_CARDS.length) {
    return ZIWEI_CARDS[card.number - 1];
  }
  const byName = (card.nameZh || card.name || '').trim();
  if (byName) {
    return ZIWEI_CARD_BY_NAME.get(byName);
  }
  return undefined;
}

export function buildLocalZiweiCardUrl(
  number: number,
  cardId?: string,
  localFiles: ReadonlySet<string> = getLocalZiweiCardFiles(),
): string | null {
  if (!Number.isInteger(number) || number < 1 || number > ZIWEI_CARDS.length) return null;
  const candidates = [
    `${String(number).padStart(3, '0')}.webp`,
    `${String(number).padStart(2, '0')}.webp`,
  ];
  const cleanSlug = typeof cardId === 'string' ? cardId.trim().toLowerCase() : '';
  if (cleanSlug && /^[a-z0-9-]+$/.test(cleanSlug)) {
    candidates.push(`${cleanSlug}.webp`);
  }
  for (const file of candidates) {
    if (localFiles.has(file)) return `/cards/ziwei-cards/${file}`;
  }
  return null;
}

export function buildLocalZiweiCardBackUrl(
  localFiles: ReadonlySet<string> = getLocalZiweiCardFiles(),
): string | null {
  return localFiles.has('back.webp') ? '/cards/ziwei-cards/back.webp' : null;
}

export function getZiweiCardImageUrl(
  card: ZiweiCardFaceImageInput,
  localFiles?: ReadonlySet<string>,
): string | null {
  const def = resolveZiweiCardDefinition(card);
  const number = def?.number ?? card.number;
  if (typeof number !== 'number' || !Number.isInteger(number) || number < 1 || number > ZIWEI_CARDS.length) {
    return null;
  }
  const cardId = def?.id ?? card.id;
  return resolveDeckArtworkUrl(
    (skin) => getSkinZiweiCardUrl(skin, number, cardId),
    () => buildLocalZiweiCardUrl(number, cardId, localFiles),
  );
}

export function getZiweiCardBackUrl(localFiles?: ReadonlySet<string>): string | null {
  return resolveDeckArtworkUrl(getSkinZiweiCardBackUrl, () => buildLocalZiweiCardBackUrl(localFiles));
}

export const ZIWEI_SIHUA_SLUG_MAP: Record<string, ZiweiSihuaSlug> = {
  化禄: 'lu',
  化权: 'quan',
  化科: 'ke',
  化忌: 'ji',
};

export function getZiweiSihuaImageUrl(
  siHua: string,
  localFiles?: ReadonlySet<string>,
): string | null {
  const normalized = siHua.trim().toLowerCase();
  const slug =
    ZIWEI_SIHUA_SLUG_MAP[siHua.trim()] ??
    (normalized === 'lu' || normalized === 'quan' || normalized === 'ke' || normalized === 'ji'
      ? (normalized as ZiweiSihuaSlug)
      : undefined);
  if (!slug) return null;
  const path = `sihua/${slug}.webp`;
  return resolveDeckArtworkUrl(
    (skin) => getSkinZiweiSihuaUrl(skin, slug),
    () => (localFiles ?? getLocalZiweiCardFiles()).has(path) ? `/cards/ziwei-cards/${path}` : null,
  );
}

export function getZiweiCombinationImageUrl(
  comboId: string,
  localFiles?: ReadonlySet<string>,
): string | null {
  const cleanId = comboId.trim().toLowerCase();
  if (!cleanId || !/^[a-z0-9-]+$/.test(cleanId)) return null;
  const path = `combinations/${cleanId}.webp`;
  return resolveDeckArtworkUrl(
    (skin) => getSkinZiweiCombinationUrl(skin, cleanId),
    () => (localFiles ?? getLocalZiweiCardFiles()).has(path) ? `/cards/ziwei-cards/${path}` : null,
  );
}

export function syncZiweiCardFaceImage(face: HTMLElement): void {
  const rawNumber = Number(face.dataset?.ziweiNumber ?? '');
  const cardInput: ZiweiCardFaceImageInput = {
    number: Number.isInteger(rawNumber) ? rawNumber : undefined,
    id: face.dataset?.ziweiId,
    nameZh: face.dataset?.ziweiName,
  };
  const def = resolveZiweiCardDefinition(cardInput);
  const resolvedNumber = def?.number ?? cardInput.number;
  const resolvedId = def?.id ?? cardInput.id;
  const url = getZiweiCardImageUrl({ number: resolvedNumber, id: resolvedId, nameZh: cardInput.nameZh });
  const existing = face.querySelector<HTMLImageElement>('img.ziwei-card-deck-img');
  if (!url) {
    existing?.remove();
    face.classList.remove('has-artwork');
    return;
  }
  if (existing && existing.dataset?.deckArtworkUrl === url) return;

  const img = existing ?? document.createElement('img');
  img.className = 'ziwei-card-deck-img';
  if (img.dataset) img.dataset.deckArtworkUrl = url;
  if (img.dataset) delete img.dataset.fallbackApplied;
  img.alt = face.dataset?.ziweiName ? `${face.dataset?.ziweiName}牌面` : '紫微牌面';
  img.loading = 'lazy';
  img.draggable = false;
  if (img.style) img.style.cssText = [
    'position: absolute',
    'inset: 0',
    'width: 100%',
    'height: 100%',
    'object-fit: cover',
    'display: block',
    'z-index: 1',
    'opacity: 0',
    'transition: opacity 0.2s ease',
  ].join('; ');
  if (!existing) {
    img.addEventListener('load', () => {
      if (img.style) img.style.opacity = '1';
      face.classList.add('has-artwork');
    });
    img.addEventListener('error', () => {
      const currentNum = Number(face.dataset?.ziweiNumber ?? '');
      const localFallback = Number.isInteger(currentNum)
        ? buildLocalZiweiCardUrl(currentNum, face.dataset?.ziweiId)
        : null;
      if (localFallback && retryDeckImage(img, localFallback)) {
        if (img.dataset) img.dataset.deckArtworkUrl = localFallback;
        return;
      }
      img.remove();
      face.classList.remove('has-artwork');
    });
    face.appendChild(img);
  }
  if (img.getAttribute('src') !== url) {
    img.src = url;
  }
  if (img.complete && img.naturalWidth > 0) {
    if (img.style) img.style.opacity = '1';
    face.classList.add('has-artwork');
  }
}

function syncComboRowArtwork(
  row: HTMLElement,
  nextUrl: string | null,
): void {
  const existing = row.querySelector<HTMLImageElement>('img.cb-combo-thumb');
  if (!nextUrl) {
    existing?.remove();
    row.classList.remove('has-artwork');
    return;
  }
  const thumb = existing ?? document.createElement('img');
  if (!existing) {
    thumb.className = row.dataset?.artworkClassName
      ? `cb-combo-thumb ${row.dataset.artworkClassName}`
      : 'cb-combo-thumb';
    if (thumb.dataset) {
      if (row.dataset?.ziweiComboId) thumb.dataset.ziweiComboId = row.dataset.ziweiComboId;
      if (row.dataset?.ziweiSihua) thumb.dataset.ziweiSihua = row.dataset.ziweiSihua;
    }
    thumb.alt = row.dataset?.artworkAlt ?? '';
    thumb.loading = 'lazy';
    thumb.draggable = false;
    thumb.addEventListener('error', () => {
      thumb.remove();
      row.classList.remove('has-artwork');
    });
    row.insertBefore(thumb, row.firstChild ?? null);
  }
  row.classList.add('has-artwork');
  updateDeckImageSource(thumb, nextUrl);
}

export function registerZiweiDeckArtwork(): void {
  registerDeckArtwork('.ziwei-star-face[data-ziwei-number]', syncZiweiCardFaceImage);
  registerDeckArtwork('.cb-combo-item[data-ziwei-combo-id]', (row) => {
    const id = row.dataset?.ziweiComboId;
    syncComboRowArtwork(row, id ? getZiweiCombinationImageUrl(id) : null);
  });
  registerDeckArtwork('.cb-combo-item[data-ziwei-sihua]', (row) => {
    const siHua = row.dataset?.ziweiSihua;
    syncComboRowArtwork(row, siHua ? getZiweiSihuaImageUrl(siHua) : null);
  });
  registerDeckArtwork<HTMLImageElement>('img.tarot-back-deck-img[data-deck-theme="ziwei-cards"]', (img) => {
    const url = getZiweiCardBackUrl();
    if (url) updateDeckImageSource(img, url);
  });
}

export function createZiweiCardFace(cardData: ZiweiCardFaceData, options?: DeckFaceOptions): HTMLElement {
  const def =
    (cardData.id ? ZIWEI_CARD_BY_ID.get(cardData.id) : undefined)
    ?? (typeof cardData.number === 'number' && Number.isInteger(cardData.number) ? ZIWEI_CARDS[cardData.number - 1] : undefined)
    ?? ZIWEI_CARD_BY_NAME.get(cardData.nameZh);
  const face = createZiweiFace({
    ...cardData,
    number: cardData.number ?? def?.number,
    id: cardData.id ?? def?.id,
  }, options);
  registerZiweiDeckArtwork();
  syncZiweiCardFaceImage(face);
  return face;
}

function cardFromDraw(raw: unknown) {
  const draw = asRecord(raw);
  const card = asRecord(draw?.card);
  const nameZh = asString(card?.nameZh);
  const id = asString(card?.id);
  const element = asString(card?.element);
  const positionName = asString(draw?.positionName);
  const group = card?.group;
  if (!nameZh || !id || !element || !Object.hasOwn(ziweiInkByElement, element) || !positionName
    || (group !== 'major' && group !== 'auspicious' && group !== 'malefic')) return;
  const rawNumber = asNumber(card?.number);
  const resolvedNumber = typeof rawNumber === 'number' && Number.isInteger(rawNumber)
    ? rawNumber
    : ZIWEI_CARD_BY_ID.get(id)?.number;
  const face: ZiweiCardFaceData = {
    id, number: resolvedNumber, nameZh, element: element as ZiweiCardDefinition['element'],
    groupZh: ZIWEI_CARD_GROUP_LABELS[group],
    siHua: sihuaLabels.find((label) => label === draw?.siHua),
    keywords: asArray(card?.keywords).flatMap((keyword) => asString(keyword) ?? []),
    uprightMeaning: asString(card?.uprightMeaning),
    cautionMeaning: asString(card?.cautionMeaning),
  };
  return { id, positionName, face };
}

export function renderZiweiCardsBoard(host: HTMLElement, raw: unknown): boolean {
  const data = unwrapBoardData(raw);
  const spread = asString(data?.spreadNameZh);
  const deckScope = data?.deckScope;
  const drawn = asArray(data?.drawn).map(cardFromDraw);
  const elements = asRecord(data?.elementCounts);
  if (!data || !spread || (deckScope !== 'full' && deckScope !== 'major')
    || !drawn.length || drawn.some((card) => !card) || !elements) return false;

  const validDrawn = drawn.filter((item): item is NonNullable<typeof item> => Boolean(item));
  const names = new Map(validDrawn.map((item) => [item.id, item.face.nameZh]));

  interface ComboMeta {
    comboId?: string;
    name: string;
    note: string;
    tone: 'good' | 'warn' | 'neutral';
    label: string;
    pairTitle: string;
  }
  const comboMetaList: ComboMeta[] = [];
  for (const value of asArray(data.combinations)) {
    const combination = asRecord(value);
    const comboId = asString(combination?.id);
    const name = asString(combination?.name);
    const note = asString(combination?.note);
    const kind = combination?.kind;
    if (!name || !note || (kind !== 'auspicious' && kind !== 'caution' && kind !== 'balance')) continue;
    const tone = ({ auspicious: 'good', caution: 'warn', balance: 'neutral' } as const)[kind];
    const label = ({ auspicious: '助力', caution: '警示', balance: '制衡' } as const)[kind];
    const members = asArray(combination?.cards).flatMap((id) => typeof id === 'string' ? names.get(id) ?? [] : []);
    comboMetaList.push({
      comboId,
      name,
      note,
      tone,
      label,
      pairTitle: members.length ? `${name}（${members.join(' · ')}）` : name,
    });
  }

  const sihuaMeanings: Record<ZiweiCardSihua, string> = {
    化禄: '资源丰沛与顺势增益，主助力兑现。',
    化权: '掌控力强化与主导推进，宜把握尺度。',
    化科: '声名清誉与条理贵助，利文书梳理。',
    化忌: '执着牵挂与需防卡点，宜优先排查。',
  };
  const sihuaMetaList = validDrawn.flatMap((item) =>
    item.face.siHua ? [{ item, siHua: item.face.siHua }] : [],
  );

  const buildDetailEntries = (): CardComboEntry[] => [
    ...comboMetaList.map(({ comboId, name, note, tone, label, pairTitle }): CardComboEntry => {
      const artworkUrl = comboId ? (getZiweiCombinationImageUrl(comboId) ?? undefined) : undefined;
      return {
        badgeText: label,
        badgeTone: tone,
        pairTitle,
        description: note,
        ...(artworkUrl ? { artworkUrl } : {}),
        artworkAlt: `${name}格局牌面`,
        artworkClassName: 'ziwei-combo-thumb',
        ...(comboId ? { artworkDataset: { ziweiComboId: comboId } } : {}),
      };
    }),
    ...sihuaMetaList.map(({ item, siHua }): CardComboEntry => {
      const artworkUrl = getZiweiSihuaImageUrl(siHua) ?? undefined;
      return {
        badgeText: siHua,
        badgeTone: siHua === '化忌' ? 'warn' : 'accent',
        pairTitle: `${item.face.nameZh} · ${siHua}`,
        description: sihuaMeanings[siHua],
        extraText: item.positionName,
        ...(artworkUrl ? { artworkUrl } : {}),
        artworkAlt: `${siHua}牌面`,
        artworkClassName: 'ziwei-sihua-thumb',
        artworkDataset: { ziweiSihua: siHua },
      };
    }),
  ];

  const stem = asString(data.siHuaStem);
  const sihuaBadgeText = stem ? `四化 ${stem}（${data.siHuaStemSource === 'manual' ? '指定' : '占日'}）` : '四化关闭';
  const headerBadges: Array<{ text: string; tone?: 'accent' | 'neutral' | 'good' | 'warn' }> = [
    { text: sihuaBadgeText, tone: stem ? 'accent' : 'neutral' },
    ...(comboMetaList.length > 0 ? [{ text: `星曜组合 ${comboMetaList.length} 组`, tone: 'good' as const }] : []),
  ];

  const shell = el('section', 'wb-shell');
  shell.setAttribute('aria-label', '紫微牌看板');
  shell.append(
    createBoardHeader(
      `紫微牌 · ${spread}`,
      [
        ZIWEI_CARD_DECK_LABELS[deckScope],
        `${validDrawn.length}张牌`,
        formatCardDrawMethodLabel(asString(data.drawMethod)),
      ]
        .filter(Boolean)
        .join(' · '),
      headerBadges,
    ),
  );

  const wuxingOrder: readonly ZiweiCardDefinition['element'][] = ['木', '火', '土', '金', '水'];
  const pills: CardSpreadStripPill[] = wuxingOrder.flatMap((key) => {
    const count = asNumber(elements[key]) ?? 0;
    return count > 0 ? [{ text: `${key} ×${count}`, toneKey: key }] : [];
  });
  const toolbar = createCardSpreadToolbar(pills);
  if (toolbar) shell.append(toolbar);

  const grid = createCardSpreadGrid(`cb-ziwei-spread cb-count-${validDrawn.length}`, validDrawn.length);
  const cardSize = validDrawn.length === 1 ? 'lg' : validDrawn.length >= 5 ? 'sm' : 'md';

  for (const [idx, item] of validDrawn.entries()) {
    const groupLabel = item.face.groupZh === '煞曜' ? '煞星' : item.face.groupZh;
    const titleTrigger = createCardDetailTrigger({
      label: item.face.nameZh,
      query: item.face.nameZh,
      category: '紫微',
      modalTitle: item.face.siHua ? `${item.face.nameZh}（${item.face.siHua}）` : item.face.nameZh,
      subtitle: [item.positionName, groupLabel, `五行属${item.face.element}`, item.face.siHua]
        .filter(Boolean)
        .join(' · '),
      meaning: item.face.uprightMeaning,
      detailLines: item.face.cautionMeaning ? [`警示 · ${item.face.cautionMeaning}`] : undefined,
      keywords: item.face.keywords,
    });

    const badge = item.face.siHua
      ? { text: item.face.siHua, tone: (item.face.siHua === '化忌' ? 'warn' : 'accent') as 'warn' | 'accent' }
      : { text: groupLabel, tone: 'neutral' as const };

    grid.append(
      createCardSpreadSlotCard({
        indexLabel: String(idx + 1),
        position: item.positionName,
        rightTags: [{ text: `${groupLabel} · ${item.face.element}`, className: 'cb-slot-el' }],
        face: createZiweiCardFace(item.face, { size: cardSize, interactive: true }),
        titleTrigger,
        badge,
        meaning: item.face.uprightMeaning,
        keywords: item.face.keywords,
      }),
    );
  }
  shell.append(grid);

  const detailCount = comboMetaList.length + sihuaMetaList.length;
  if (detailCount > 0) {
    const triggerLabel =
      comboMetaList.length > 0 && sihuaMetaList.length > 0
        ? '星曜组合与四化牌象'
        : comboMetaList.length > 0
          ? '星曜组合与制衡'
          : '当日四化牌象';
    const modalHeading =
      comboMetaList.length > 0 && sihuaMetaList.length > 0
        ? '紫微牌星曜组合与四化牌象详析'
        : comboMetaList.length > 0
          ? '紫微牌星曜组合与制衡详析'
          : '紫微牌当日四化牌象详析';
    const detailBar = createBoardDetailBar([
      createBoardModalTrigger(
        triggerLabel,
        modalHeading,
        () => createCardComboList(buildDetailEntries()),
        `${detailCount}项`,
      ),
    ]);
    if (detailBar) shell.append(detailBar);
  }

  host.append(shell);
  return true;
}
