import { VALID_REMOTE_SKIN_ID } from './workspace/workspace-preferences';
import { isRemoteSkinId, SKIN_CARD_NUMBERS } from './remote-asset-manifest';
import { getAssetOrigin, resolveRemoteAssetUrl } from './remote-asset-state';

function skinAssetUrl(themeId: string, path: string, originOverride?: string): string | null {
  if (!isRemoteSkinId(themeId) || !getAssetOrigin(originOverride)) return null;
  return resolveRemoteAssetUrl(`/divination-themes/${themeId}/${path}.webp`, originOverride);
}

const skinImage = (path: string) => (themeId: string, originOverride?: string) => skinAssetUrl(themeId, path, originOverride);

export const getSkinLogoUrl = skinImage('logo');

export const getSkinBannerUrl = skinImage('banner');

export const getSkinCardBackUrl = skinImage('cards/tarot/back');

function skinCardSlug(value?: string): string {
  const slug = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return VALID_REMOTE_SKIN_ID.test(slug) ? slug : '';
}

function numberedSkinCardUrl(
  deck: keyof typeof SKIN_CARD_NUMBERS, themeId: string, number: number, originOverride?: string, cardId?: string,
): string | null {
  const { min, max, digits } = SKIN_CARD_NUMBERS[deck];
  if (!Number.isInteger(number) || number < min || number > max) return null;
  for (const width of digits) {
    const url = skinAssetUrl(themeId, `cards/${deck}/${String(number).padStart(width, '0')}`, originOverride);
    if (url) return url;
  }
  const slug = skinCardSlug(cardId);
  return slug ? skinAssetUrl(themeId, `cards/${deck}/${slug}`, originOverride) : null;
}

const numberedSkinImage = (deck: keyof typeof SKIN_CARD_NUMBERS) =>
  (themeId: string, number: number, originOverride?: string) => numberedSkinCardUrl(deck, themeId, number, originOverride);

export const getSkinTarotCardUrl = numberedSkinImage('tarot');

export const getSkinLenormandCardUrl = numberedSkinImage('lenormand');

export const getSkinOracleCardUrl = numberedSkinImage('oracle');

export function getSkinRuneCardBackUrl(themeId: string, originOverride?: string): string | null {
  return skinAssetUrl(themeId, 'cards/runes/back', originOverride) ?? getSkinCardBackUrl(themeId, originOverride);
}

export function getSkinRuneCardUrl(
  themeId: string, number: number, runeId?: string, originOverride?: string,
): string | null {
  return numberedSkinCardUrl('runes', themeId, number, originOverride, runeId);
}

export function getSkinZiweiCardBackUrl(themeId: string, originOverride?: string): string | null {
  return skinAssetUrl(themeId, 'cards/ziwei-cards/back', originOverride) ?? getSkinCardBackUrl(themeId, originOverride);
}

export function getSkinZiweiCardUrl(
  themeId: string, number: number, cardId?: string, originOverride?: string,
): string | null {
  return numberedSkinCardUrl('ziwei-cards', themeId, number, originOverride, cardId);
}

export type ZiweiSihuaSlug = 'lu' | 'quan' | 'ke' | 'ji';

export function getSkinZiweiSihuaUrl(themeId: string, slug: ZiweiSihuaSlug, originOverride?: string): string | null {
  return skinAssetUrl(themeId, `cards/ziwei-cards/sihua/${slug}`, originOverride);
}

export function getSkinZiweiCombinationUrl(themeId: string, comboId: string, originOverride?: string): string | null {
  const slug = skinCardSlug(comboId);
  return slug ? skinAssetUrl(themeId, `cards/ziwei-cards/combinations/${slug}`, originOverride) : null;
}
