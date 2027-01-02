import catalog from './data/palace-catalog.json';
import { isKe, type EarthlyBranch } from '../ganzhi-foundation';
import { CLOCKWISE_GONGS as rotatingPath, TRIGRAM_BY_GONG } from '../compass';
import { BRANCH_PALACE, TRIGRAM_DIRECTION } from '../shared/branch-directions';
import { TRIGRAM_ELEMENTS } from '../trigrams';
import type { QimenData, QimenJiuGongGe } from './types';

type TianPanPalace = { tianPan: { star?: string; stem?: string; companionStar?: string; companionStem?: string } };

export const QIMEN_PALACE_ELEMENTS: Record<number, string> = {
  ...Object.fromEntries(rotatingPath.map(gong => [gong, TRIGRAM_ELEMENTS[TRIGRAM_BY_GONG[gong]]])), 5: '土',
};
export const branchPalaces: Record<string, number> = BRANCH_PALACE;
/** 同一宫可含两支。击刑落宫与候冲刑支须据同一支。 */
export const punishmentBranches: Record<string, EarthlyBranch> = { 戊: '卯', 己: '未', 庚: '寅', 辛: '午', 壬: '辰', 癸: '巳' };
export const QIMEN_PUNISHMENTS: Record<string, number> = Object.fromEntries(
  Object.entries(punishmentBranches).map(([stem, branch]) => [stem, branchPalaces[branch]]),
);

export const palaceStars = catalog.palaceStars;
export const palacePositions = palaceStars.map((_, index) => {
  const name = TRIGRAM_BY_GONG[index + 1] ?? '中';
  return [`${name}${'一二三四五六七八九'[index]}宫`, TRIGRAM_DIRECTION[name] ?? '中央'] as const;
});
export const starElements: Record<string, string> = Object.fromEntries(
  palaceStars.map((star, index) => [star, QIMEN_PALACE_ELEMENTS[index + 1]]),
);
export const doorPalaces: Record<string, number> = catalog.doorPalaces;
/** 八门取象按门名判定。全飞时八门可落中五，中门也可落外宫。 */
export const eightDoorElements: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(doorPalaces).map(([door, gong]) => [door, QIMEN_PALACE_ELEMENTS[gong]]),
);
export const doorElements: Record<string, string> = {
  ...eightDoorElements,
  中门: QIMEN_PALACE_ELEMENTS[5],
};
export const HOME_DOOR_BY_GONG: Readonly<Record<number, string>> = Object.fromEntries(
  Object.entries(doorPalaces).map(([door, gong]) => [gong, door]),
);
export const stemTombs: Record<string, { branch: EarthlyBranch; palace: number }> = Object.fromEntries(
  Object.entries(catalog.tombBranches).map(([stem, branch]) => [stem, { branch: branch as EarthlyBranch, palace: branchPalaces[branch] }]),
);
/** 时柱自身长生入墓（阳顺阴逆）：与九宫天盘入墓（乙奇入坤二未）分离维护。 */
export const hourStemTombs: Record<string, { branch: EarthlyBranch; palace: number }> = Object.fromEntries(
  Object.entries(catalog.hourTombBranches).map(([stem, branch]) => [stem, { branch: branch as EarthlyBranch, palace: branchPalaces[branch] }]),
);
export const QIMEN_INNER_GONGS: ReadonlySet<number> = new Set(rotatingPath.slice(0, 4));

/** 阳遁坎艮震巽为内，阴遁反之。中宫独立，不因阴阳遁而归内外。 */
export function qimenSector(isYangDun: boolean, gong: number) {
  if (gong === 5) return '中';
  return isYangDun === QIMEN_INNER_GONGS.has(gong) ? '内' : '外';
}

export function qimenPace(isYangDun: boolean, gong: number) {
  const sector = qimenSector(isYangDun, gong);
  return sector === '中' ? '中宫' : sector === '内' ? '内盘快近' : '外盘慢远';
}

export function hasTianPanStar(palace: TianPanPalace, star: string) {
  return palace.tianPan.star === star || palace.tianPan.companionStar === star;
}
export function hasTianPanStem(palace: TianPanPalace, stem: string) {
  return palace.tianPan.stem === stem || palace.tianPan.companionStem === stem;
}
export const findQimenDoor = (data: QimenData, door: string) => data.jiuGongGe.find((p) => (data.method === 'feipan' || p.gong !== 5) && p.renPan.door === door);
export const findQimenStar = (data: QimenData, star: string) => data.jiuGongGe.find((p) => (data.method === 'feipan' || p.gong !== 5) && hasTianPanStar(p, star));

/** 转盘优先取中宫所寄之宫，飞盘只有中宫命中时保留实落中宫。 */
export function findTianPanByStem(data: QimenData, stem?: string): QimenJiuGongGe | undefined {
  if (!stem) return undefined;
  return data.jiuGongGe.find((p) => p.gong !== 5 && hasTianPanStem(p, stem)) ?? data.jiuGongGe.find((p) => hasTianPanStem(p, stem));
}

export function getTianPanStemForStar(palace: TianPanPalace, star: string) {
  return palace.tianPan.star === star ? palace.tianPan.stem : palace.tianPan.companionStar === star ? palace.tianPan.companionStem : undefined;
}
export function getTianPanStems(palace: TianPanPalace): string[] {
  const { stem, companionStem } = palace.tianPan;
  if (!companionStem) return stem ? [stem] : [];
  return stem ? [stem, companionStem] : [companionStem];
}
export function getTianPanStars(palace: TianPanPalace): string[] {
  const { star, companionStar } = palace.tianPan;
  if (!companionStar) return star ? [star] : [];
  return star ? [star, companionStar] : [companionStar];
}
export function getOppositePalace(palace: number) { return palace === 5 || palace < 1 || palace > 9 ? null : 10 - palace; }
export function getDoorElement(door: string) {
  if (!doorElements[door]) throw new Error(`八门 "${door}" 无法识别。`);
  return doorElements[door];
}
export function formatTianPanStars(palace: TianPanPalace) {
  return getTianPanStars(palace).join('、');
}
export function formatTianPanStems(palace: TianPanPalace) {
  return getTianPanStems(palace).join('、');
}

export type QimenStemHarm = '刑墓' | '击刑' | '入墓' | '';

export function getQimenStemHarm(stem: string, gong: number): QimenStemHarm {
  const xing = QIMEN_PUNISHMENTS[stem] === gong;
  const mu = stemTombs[stem]?.palace === gong;
  return xing && mu ? '刑墓' : xing ? '击刑' : mu ? '入墓' : '';
}

export function isQimenGateHarm(door: string | undefined, gong: number): boolean {
  const doorElement = door ? doorElements[door] : undefined;
  return Boolean(doorElement && isKe(doorElement, QIMEN_PALACE_ELEMENTS[gong]));
}

export function inspectQimenPalaceObstructions(palace: {
  gong: number;
  tianPan: { star?: string; stem?: string; companionStar?: string; companionStem?: string };
  renPan?: { door?: string };
}) {
  const stems = getTianPanStems(palace);
  return {
    doorPressure: isQimenGateHarm(palace.renPan?.door, palace.gong),
    punishments: stems.filter((stem) => QIMEN_PUNISHMENTS[stem] === palace.gong),
    tombs: stems.flatMap((stem) => {
      const tomb = stemTombs[stem];
      return tomb?.palace === palace.gong ? [{ stem, branch: tomb.branch }] : [];
    }),
  };
}
