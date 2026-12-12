import * as React from 'react';
import type { ThreeSpreadMode } from '../../../systems/runes';
import { TAROT_SPREAD_CATEGORIES } from '../../../systems/tarot-spreads-meta';
import type { DrawnCardItem } from './divination-shared';
import { drawNext } from '../../../interactive';
import type { replaceManualCard } from './ManualCardSelector';
import type { ExtraSchoolField } from '../../../web/method-school-rules';

export type CardStudioMethod = 'tarot' | 'lenormand' | 'runes' | 'ziwei-cards' | 'yapai';
export type CardDeckTheme = CardStudioMethod | 'oracle';

export type DrawMode = 'interactive' | 'random' | 'manual';
export type DrawOptions = NonNullable<Parameters<typeof drawNext>[4]>;
export type ShuffledDeck = NonNullable<DrawOptions['preShuffledDeck']>;
export type ManualCard = Pick<DrawnCardItem, 'id' | 'name' | 'cardId' | 'runeId' | 'symbol' | 'reversible'> & {
  rawName?: string; major?: boolean;
};
export type Spread = { id: string; name: string; cardCount: number; positions: readonly string[] };
export type CardDeck = {
  cards: readonly ManualCard[];
  spreads: (mode?: ThreeSpreadMode) => readonly Spread[];
  renderFace: (card: DrawnCardItem) => React.ReactNode;
};
export type DeckSettings = {
  spreadId: string; mode: DrawMode; drawn: DrawnCardItem[];
  updateDrawnCards: (cards: DrawnCardItem[]) => void;
  changeMode: (mode: DrawMode) => void;
  changeSpread: (id: string) => void;
  drawOptions?: DrawOptions; majorOnly?: boolean; threeMode?: ThreeSpreadMode;
};
export type DeckStrategy = {
  name: string;
  load: () => Promise<CardDeck>;
  shuffle: (options: DrawOptions) => Promise<ShuffledDeck>;
  unit?: string; previewLimit?: number; manualPreviewLimit?: number; supportsReversal?: boolean;
  canReverse?: (card: DrawnCardItem) => boolean;
  manualPick?: typeof replaceManualCard; uniqueManualCards?: boolean; tracksRandomPicks?: boolean;
  indexedRandomDraw?: boolean;
  roundSize?: (spreadId: string) => number | undefined;
  hideBanner?: boolean;
  spreadCountLabel?: (spread: Spread) => string;
  categories?: typeof TAROT_SPREAD_CATEGORIES;
};

export interface CardDrawStudioProps {
  method: CardStudioMethod; settings: DeckSettings;
  buildExtraFields?: (reset: () => void) => readonly ExtraSchoolField[];
  showSubmitButton?: boolean;
  buildPayload: () => Record<string, unknown>;
  question?: string;
  onChangeQuestion?: (next: string) => void;
  onOpenConnect?: () => void;
}
