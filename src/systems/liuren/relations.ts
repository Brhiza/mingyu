import { SANHE_SHENSHA } from '../shared/shensha-tables';
import { BRANCH_WUXING, HEAVENLY_STEMS, LIUCHONG_MAP, SANXING_MAP, STEM_WUXING, TIAN_GAN_HE } from '../ganzhi-foundation';

const stemElements = HEAVENLY_STEMS.map((stem): string => STEM_WUXING[stem]);
const tables = { BRANCH_WUXING, LIUCHONG_MAP, SANXING_MAP, TIAN_GAN_HE, STEM_WUXING: stemElements };
export const GANZHI_RELATION_TABLES: { BRANCH_WUXING: Record<string, string>; LIUCHONG_MAP: Record<string, string>; SANXING_MAP: Record<string, string>; TIAN_GAN_HE: Record<string, { partner: string; wuxing: string }> } = tables;
export const BAZI_RELATION_MAPPINGS = { BASIC_MAPPINGS: { STEM_WUXING: stemElements } };
export { getXunHead } from '../ganzhi-foundation';
export function getYiMa(branch: string) {
  const horse = SANHE_SHENSHA[branch]?.yima;
  if (!horse) throw new Error('地支无效：' + branch);
  return horse;
}
