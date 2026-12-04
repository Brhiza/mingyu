import { BRANCH_WUXING, STEM_WUXING, type Wuxing } from '../../../../systems/ganzhi-foundation';

export type { Wuxing } from '../../../../systems/ganzhi-foundation';

const WUXING_MAP: Partial<Record<string, Wuxing>> = {
  ...STEM_WUXING,
  ...BRANCH_WUXING,
  木: '木', 火: '火', 土: '土', 金: '金', 水: '水',
};

export function getWuxing(value: string | undefined): Wuxing | undefined {
  const key = value?.trim();
  return key && Object.hasOwn(WUXING_MAP, key) ? WUXING_MAP[key] : undefined;
}
