import { z } from 'zod';
import { PROMPT_CATALOG as promptCatalog, catalogSubtopic } from '../prompt/prompt-catalog';
import { classicsPromptFields, longitude, uniqueSchools } from './shared';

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
  return (value: { selectionMode?: string } & Partial<Record<Key, unknown>>) => {
    if (!value.selectionMode || (allowRandom && value.selectionMode === 'random')) return true;
    const selected = value[key];
    return Array.isArray(selected) ? selected.length > 0 : Boolean(selected);
  };
}

type CatalogMethodWithSchools = {
  [K in keyof typeof promptCatalog]: (typeof promptCatalog)[K] extends { schools: Record<string, unknown> } ? K : never;
}[keyof typeof promptCatalog];

export function catalogSchoolIds<M extends CatalogMethodWithSchools>(method: M) {
  const entry = promptCatalog[method] as { schools: Record<string, unknown> };
  return Object.keys(entry.schools) as Array<keyof Extract<(typeof promptCatalog)[M], { schools: Record<string, unknown> }>['schools'] & string>;
}

export function castingPrompt<M extends CatalogMethodWithSchools>(method: M) {
  const { topicIds, subtopics, scopeIds } = promptCatalog[method];
  const subtopicIds = Object.values(subtopics).flatMap(items => items.map(item => item.id));
  return z.strictObject({
    topicId: z.enum(topicIds).optional().describe('解读主题，省略时按本次问题取题。'),
    subtopicId: z.enum(subtopicIds).optional().describe('子主题 ID，需属于所选主题。'),
    scope: z.enum(scopeIds).optional().describe('解读范围，不改变实际排盘时间与起法。'),
    ...classicsPromptFields(method),
    schools: uniqueSchools(catalogSchoolIds(method)).optional(),
  }).refine(value => {
    const { topicId, subtopicId } = value as { topicId?: string; subtopicId?: string };
    return subtopicId === undefined || !!catalogSubtopic(method, topicId, subtopicId);
  }, { path: ['subtopicId'], message: '所选子主题不属于当前主题。' });
}

export const pointOrRange = ({ range, divinationTime }: { range?: unknown; divinationTime?: string }) => !range || !divinationTime;
