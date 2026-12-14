import type { ZiweiCardsData } from '../ziwei-cards';

export function ziweiCardFlowSummary({ links, counts, mainControls }: ZiweiCardsData['elementFlow'], detail = false) {
  const { 相生: supports, 相克: controls, 比和: matches } = counts;
  if (!links.length) return '单牌没有牌间生克';
  if (matches === links.length) return `牌间五行均为比和（${matches}组）`;
  const tilt = supports > controls ? (detail ? '生克偏顺' : '流转偏顺') : controls > supports ? '克制偏重' : '生克相衡';
  const dominant = controls > supports && mainControls.length ? `，主克${mainControls.join('、')}` : '';
  return detail ? `五行${tilt}（生${supports}克${controls}${dominant}）` : tilt;
}
