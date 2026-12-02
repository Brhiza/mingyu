import { isKe, type EarthlyBranch } from '../ganzhi-foundation';
import type { QimenJiuGongGe } from './types';

type TianPanPalace = { tianPan: { star: string; stem?: string; companionStar?: string; companionStem?: string } };

export const QIMEN_PALACE_ELEMENTS: Record<number, string> = {
  1: '水', 2: '土', 3: '木', 4: '木', 5: '土', 6: '金', 7: '金', 8: '土', 9: '火',
};
export const QIMEN_PUNISHMENTS: Record<string, number> = { 戊: 3, 己: 2, 庚: 8, 辛: 9, 壬: 4, 癸: 4 };

export const palaceStars = ['天蓬', '天芮', '天冲', '天辅', '天禽', '天心', '天柱', '天任', '天英'];
export const doorPalaces: Record<string, number> = { 休门: 1, 生门: 8, 伤门: 3, 杜门: 4, 景门: 9, 死门: 2, 惊门: 7, 开门: 6 };
export const doorElements: Record<string, string> = { 休门: '水', 生门: '土', 伤门: '木', 杜门: '木', 景门: '火', 死门: '土', 惊门: '金', 开门: '金', 中门: '土' };
export const branchPalaces: Record<string, number> = { 子: 1, 丑: 8, 寅: 8, 卯: 3, 辰: 4, 巳: 4, 午: 9, 未: 2, 申: 2, 酉: 7, 戌: 6, 亥: 6 };
export const stemTombs: Record<string, { branch: EarthlyBranch; palace: number }> = {
  乙: { branch: '未', palace: 2 }, 丙: { branch: '戌', palace: 6 }, 丁: { branch: '丑', palace: 8 },
  戊: { branch: '戌', palace: 6 }, 己: { branch: '丑', palace: 8 }, 庚: { branch: '丑', palace: 8 },
  辛: { branch: '丑', palace: 8 }, 壬: { branch: '辰', palace: 4 }, 癸: { branch: '未', palace: 2 },
};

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

export function inspectQimenPalaceObstructions(palace: QimenJiuGongGe) {
  const stems = getTianPanStems(palace);
  return {
    doorPressure: isKe(doorElements[palace.renPan.door] ?? '', QIMEN_PALACE_ELEMENTS[palace.gong]),
    punishments: stems.filter((stem) => QIMEN_PUNISHMENTS[stem] === palace.gong),
    tombs: stems.flatMap((stem) => {
      const tomb = stemTombs[stem];
      return tomb?.palace === palace.gong ? [{ stem, branch: tomb.branch }] : [];
    }),
  };
}
