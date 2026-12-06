/** 判断静态数据集是否整棵对象树冻结（只读缓存可直接按引用记数）。 */
export function isFrozenDataset(value: unknown): boolean {
  return !value || typeof value !== 'object' ||
    (Object.isFrozen(value) && Object.values(value).every(isFrozenDataset));
}
