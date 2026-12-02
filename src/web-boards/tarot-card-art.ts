// 兼容旧牌面入口。盘面从各自的模块取用牌组适配器。
import {
  registerSharedCardBackArtwork,
  syncRenderedDeckArtwork as refreshArtwork,
} from './card-art-core';
import { registerTarotAndLenormandArtwork } from './cards-board';
import { registerRuneArtwork } from './runes-board';
import { registerZiweiDeckArtwork } from './ziwei-cards-board';

export {
  createTarotCardBack,
  DEFAULT_RUNE_CARD_BACK_URL,
  getRuneCardBackUrl,
  getSharedCardBackUrl,
  SHARED_CARD_BACK_URL,
  type TarotCardBackOptions,
  type TarotCardFaceOptions,
} from './card-art-core';
export {
  createLenormandCardFace,
  createTarotCardFace,
  getLenormandCardImageUrl,
  getTarotCardImageUrl,
  type LenormandCardFaceInput,
  type TarotCardFaceInput,
} from './cards-board';
export { createRuneCardFace, getRuneCardImageUrl, type RuneCardFaceInput } from './runes-board';
export {
  buildLocalZiweiCardBackUrl,
  buildLocalZiweiCardUrl,
  getLocalZiweiCardFiles,
  getZiweiCardBackUrl,
  getZiweiCardImageUrl,
  getZiweiCombinationImageUrl,
  getZiweiSihuaImageUrl,
  syncZiweiCardFaceImage,
  ZIWEI_SIHUA_SLUG_MAP,
  type ZiweiCardFaceImageInput,
} from './ziwei-cards-board';

function registerLegacyArtwork(): void {
  registerSharedCardBackArtwork();
  registerTarotAndLenormandArtwork();
  registerRuneArtwork();
  registerZiweiDeckArtwork();
}

export function ensureDeckChangeListener(): void {
  registerLegacyArtwork();
}

export function syncRenderedDeckArtwork(): void {
  registerLegacyArtwork();
  refreshArtwork();
}
