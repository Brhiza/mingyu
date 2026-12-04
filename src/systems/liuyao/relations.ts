import referenceData from './data/relations-data.json';
export {
  EARTHLY_BRANCHES as BRANCH_ORDER, CHANGSHENG_ORDER, SANHE_GROUPS,
  getBranchWuxing, getSeasonState, getSanxingType, isKe, isSheng,
  isLiuhe, isLiuchong, isLiuhai, isLiupo, isSanxing,
} from '../ganzhi-foundation';

export function getSixAnimals(dayStem: string) {
  const order = referenceData.order;
  const starts: Record<string, number> = referenceData.starts;
  if (starts[dayStem] === undefined) throw new Error(`日干无效：${dayStem}`);
  return order.map((_, index) => order[(starts[dayStem] + index) % 6]);
}
