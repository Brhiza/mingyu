export {
  EARTHLY_BRANCHES as BRANCH_ORDER, CHANGSHENG_ORDER, SANHE_GROUPS,
  getBranchWuxing, getSeasonState, getSanxingType, isKe, isSheng,
  isLiuhe, isLiuchong, isLiuhai, isLiupo, isSanxing,
} from '../ganzhi-foundation';

export function getSixAnimals(dayStem: string) {
  const order = ['青龙', '朱雀', '勾陈', '螣蛇', '白虎', '玄武'];
  const starts: Record<string, number> = { 甲: 0, 乙: 0, 丙: 1, 丁: 1, 戊: 2, 己: 3, 庚: 4, 辛: 4, 壬: 5, 癸: 5 };
  if (starts[dayStem] === undefined) throw new Error(`日干无效：${dayStem}`);
  return order.map((_, index) => order[(starts[dayStem] + index) % 6]);
}
