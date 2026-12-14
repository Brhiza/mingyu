import { inputError } from '../../core/domain-error-base';

/** 已校准的民用小时。当天顺序分早子 0、丑至亥 1–11、晚子 12。 */
export function civilShichenIndex(hour: number) {
  return Math.floor((hour + 1) / 2);
}

/** 地支只分十二支，早子和晚子都取 0。 */
export function hourBranchIndex(hour: number) {
  return civilShichenIndex(hour) % 12;
}

export function civilShichenName(index: number, branch: string) {
  return index === 0 ? '早子时' : index === 12 ? '晚子时' : `${branch}时`;
}

/** 指定民用时辰在当天所占的半开区间，晚子时截于午夜。 */
export function civilShichenHours(index?: number) {
  if (index !== undefined && (!Number.isInteger(index) || index < 0 || index > 12)) throw inputError('出生时辰索引须在 0 至 12 之间。');
  const startHour = index === undefined || index === 0 ? 0 : 2 * index - 1;
  const endHour = index === undefined || index === 12 ? 24 : index === 0 ? 1 : startHour + 2;
  return { startHour, endHour };
}
