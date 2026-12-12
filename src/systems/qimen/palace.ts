import catalog from './data/palace-catalog.json';
import { isKe, type EarthlyBranch } from '../ganzhi-foundation';
import type { QimenJiuGongGe } from './types';

type TianPanPalace = { tianPan: { star?: string; stem?: string; companionStar?: string; companionStem?: string } };

export const QIMEN_PALACE_ELEMENTS: Record<number, string> = catalog.QIMEN_PALACE_ELEMENTS;
export const branchPalaces: Record<string, number> = catalog.branchPalaces;
export const QIMEN_PUNISHMENTS: Record<string, number> = catalog.QIMEN_PUNISHMENTS;

export const palaceStars = catalog.palaceStars;
export const doorPalaces: Record<string, number> = catalog.doorPalaces;
export const doorElements: Record<string, string> = catalog.doorElements;
export const QIMEN_INNER_GONGS: ReadonlySet<number> = new Set([1, 8, 3, 4]);
export const HOME_DOOR_BY_GONG: Readonly<Record<number, string>> = {
  1: '休门', 2: '死门', 3: '伤门', 4: '杜门', 6: '开门', 7: '惊门', 8: '生门', 9: '景门',
};
export const stemTombs: Record<string, { branch: EarthlyBranch; palace: number }> = catalog.stemTombs as Record<string, { branch: EarthlyBranch; palace: number }>;

export function hasTianPanStar(palace: TianPanPalace, star: string) {
  return palace.tianPan.star === star || palace.tianPan.companionStar === star;
}
export function hasTianPanStem(palace: TianPanPalace, stem: string) {
  return palace.tianPan.stem === stem || palace.tianPan.companionStem === stem;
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
  return [palace.tianPan.star, palace.tianPan.companionStar].filter(Boolean).join('、');
}
export function formatTianPanStems(palace: TianPanPalace) {
  return [palace.tianPan.stem, palace.tianPan.companionStem].filter(Boolean).join('、');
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
