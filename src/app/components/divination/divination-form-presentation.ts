import type { DivinationFormMethod } from '../../../web/workspace/chart-tabs';

export const LIVE_CHART_METHODS = new Set<DivinationFormMethod>(['qimen', 'liuren', 'taiyi', 'huangji-jingshi', 'wuyun-liuqi', 'horary']);
export const CARD_TABLE_METHODS = new Set<DivinationFormMethod>(['tarot', 'lenormand', 'runes', 'ziwei-cards', 'yapai']);
export const OPEN_STUDIO_METHODS = new Set<DivinationFormMethod>([
  ...LIVE_CHART_METHODS, ...CARD_TABLE_METHODS, 'ssgw', 'sanshan-shengbei',
]);
export const RITUAL_SELF_SUBMIT_METHODS = new Set<DivinationFormMethod>([
  ...OPEN_STUDIO_METHODS, 'liuyao', 'meihua', 'xiaoliuren', 'jinkoujue', 'zhuge',
]);

export { toBeijingPartsFromDate, toBeijingIsoFromDate } from './divination-catalog';
