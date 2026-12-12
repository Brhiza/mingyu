import { z } from 'zod';
import { PROMPT_CATALOG as promptCatalog } from '../prompt/prompt-catalog';
import type { Method } from '../method-meta';
import { classicsPromptFields, divinationPrompt, longitude, uniqueSchools } from './shared';

export function optionalCastingPrompt<M extends Method>(method: M) {
  return z.strictObject({ ...divinationPrompt, ...classicsPromptFields(method) }).optional();
}
export const castLongitude = longitude.optional().describe('真太阳时必填，经度东正西负。');
export const sunTimeStandard = z.enum(['beijing', 'true-solar']).optional();
export const solarLongitudeMessage = '真太阳时必须提供经度；北京时间不接受经度';
export const selectedDeckMode = z.enum(['manual', 'interactive', 'random']).optional()
  .describe('记录已提供的牌面来自手工录入、界面逐张抽取或界面随机抽取；不传牌面时省略。');
export const activeDeckMode = z.enum(['random', 'interactive', 'manual']).optional()
  .describe('选牌方式：随机一键抽取、界面逐张选取或手工录入。');
export const scopeNames: Record<string, string> = { hour: 'hourly', day: 'daily', month: 'monthly', year: 'yearly' };
export const threeSpread = ({ spread, threeMode }: { spread?: string; threeMode?: string }) =>
  !threeMode || (spread ?? 'three') === 'three';

export function deckSelection<Key extends string>(key: Key, allowRandom = false) {
  return (value: { selectionMode?: string } & Partial<Record<Key, unknown>>) =>
    !value.selectionMode || (allowRandom && value.selectionMode === 'random') || Boolean(value[key]);
}

type CatalogMethodWithSchools = {
  [K in keyof typeof promptCatalog]: (typeof promptCatalog)[K] extends { schools: Record<string, unknown> } ? K : never;
}[keyof typeof promptCatalog];

export function catalogSchoolIds<M extends CatalogMethodWithSchools>(method: M) {
  const entry = promptCatalog[method] as { schools: Record<string, unknown> };
  return Object.keys(entry.schools) as Array<keyof Extract<(typeof promptCatalog)[M], { schools: Record<string, unknown> }>['schools'] & string>;
}

export function castingPrompt<M extends CatalogMethodWithSchools>(method: M) {
  return z.strictObject({ ...divinationPrompt, ...classicsPromptFields(method), schools: uniqueSchools(catalogSchoolIds(method)).optional() });
}

export const pointOrRange = ({ range, divinationTime }: { range?: unknown; divinationTime?: string }) => !range || !divinationTime;
