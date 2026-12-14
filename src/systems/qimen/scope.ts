import type { QimenData, QimenScope } from './types';

export const activeLabels = { hour: '时干', day: '日干', month: '月干', year: '年干' } as const;

export function isQimenScope(value: unknown): value is QimenScope {
  return typeof value === 'string' && Object.hasOwn(activeLabels, value);
}

/** 值符值使、旬首与空亡按当前家法取柱。仅时家另以日作主、时作客。 */
export function getActiveGanZhi(data: Pick<QimenData, 'scope' | 'ganzhi'>): string {
  return data.ganzhi[data.scope ?? 'hour'];
}

export function qimenHostScope(scope: QimenScope = 'hour') {
  return scope === 'hour' ? 'day' : scope;
}

/** 终身局按完整民用日扫描，流年区间和模型历段可早于出生瞬时。 */
export function lifetimeScanBoundary(start?: number, birth?: number) {
  return start !== undefined && birth !== undefined && start < birth
    ? '出生前仅作历法参照，阶段编号表示历段重叠，不视为已经行运。' : '';
}
