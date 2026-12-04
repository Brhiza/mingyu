import data from './data/fengshui.json';
import { createClassicMatcher, findNamedClassic, splitSourceBook, uniqueClassics } from './selectors';
import type { ClassicExcerpt } from './types';

export type BazhaiStarClassic = (typeof data.bazhaiStarClassics)[keyof typeof data.bazhaiStarClassics];
export type XuankongStarClassic = (typeof data.xuankongStarClassics)[keyof typeof data.xuankongStarClassics];
const bazhai = Object.entries(data.bazhaiStarClassics);
const xuankong: Record<number, XuankongStarClassic> = data.xuankongStarClassics;
export const BAZHAI_STAR_CLASSICS: Record<string, BazhaiStarClassic> = structuredClone(data.bazhaiStarClassics);
export const XUANKONG_STAR_CLASSICS = structuredClone(xuankong);
const classic = createClassicMatcher('fengshui');

export function getBazhaiStarClassic(star: string): BazhaiStarClassic | undefined {
  return structuredClone(findNamedClassic(star, bazhai));
}

export function getXuankongStarClassic(starNumber: number | string): XuankongStarClassic | undefined {
  const num = Number(starNumber);
  return Number.isInteger(num) && num >= 1 && num <= 9 ? structuredClone(xuankong[num]) : undefined;
}

export interface BazhaiClassicsContext {
  schools?: readonly string[];
  scopeNote?: string;
  includeVerifiedAnchors?: boolean;
}
export interface XuankongClassicsContext extends BazhaiClassicsContext {
  yun?: number;
  isSubstitutePlate?: boolean;
}

export function selectBazhaiClassics(stars: readonly string[], context?: BazhaiClassicsContext): ClassicExcerpt[] {
  const { schools, scopeNote, includeVerifiedAnchors } = context ?? {};
  const schoolText = schools?.length ? `八宅派（当前口径：${schools.join('、')}）` : '八宅派（传统游年体系）';
  const anchors = includeVerifiedAnchors !== false;
  return [
    ...classic.match([
      [anchors, 'exteriorForm', { condition: scopeNote ? `${scopeNote}（形峦理气先后总纲）` : '八宅/阳宅形峦理气权衡' }],
      [anchors, 'starPlacement', { condition: scopeNote ? `${scopeNote}（游年吉星得地校验）` : '八宅游年星位排布对照' }],
    ], { schoolText }),
    ...uniqueClassics(stars, getBazhaiStarClassic, (entry) => entry.star).map((entry) =>
      classic('bazhaiStar', { ...splitSourceBook(entry.sourceBook), entry, schoolText, scope: scopeNote || '八宅焦点游年星' })),
  ];
}

export function selectXuankongClassics(stars: readonly number[], context?: XuankongClassicsContext): ClassicExcerpt[] {
  const { schools, scopeNote, includeVerifiedAnchors, yun, isSubstitutePlate } = context ?? {};
  const schoolText = schools?.length ? `玄空飞星（当前口径：${schools.join('、')}）` : '玄空飞星（传统九星体系）';
  const anchors = includeVerifiedAnchors !== false;
  return [
    ...classic.match([
      [anchors, 'flightDirection', { condition: scopeNote ? `${scopeNote}（阴阳顺逆飞布总纲）` : '玄空飞星排盘' }],
      [anchors, 'mountainAndWater', { condition: scopeNote ? `${scopeNote}（山星静守与向星纳气分工）` : '玄空山向双星与人宅动静分工' }],
      [anchors, 'threeHexagrams', { condition: scopeNote ? `${scopeNote}（三般卦/打劫救应参验）` : '玄空组合格局核验' }],
      [anchors && isSubstitutePlate, 'substituteStars', { condition: scopeNote ? `${scopeNote}（替卦起星模式）` : '玄空兼向替卦排盘' }],
    ], { schoolText }),
    ...uniqueClassics(stars, getXuankongStarClassic, (entry) => entry.starNumber).map((entry) =>
      classic('xuankongStar', {
        ...splitSourceBook(entry.sourceBook), entry, schoolText,
        scope: scopeNote || '玄空', yunNote: yun === undefined ? '' : `（当前${yun}运）`,
      })),
  ];
}
