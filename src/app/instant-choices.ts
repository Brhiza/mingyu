import type { InstantChartType } from '../systems/shared/instant-schools';

export const instantChoices = [
  { type: 'bazi', label: '即时八字' },
  { type: 'ziwei', label: '即时紫微' },
  { type: 'bazi-ziwei', label: '即时八字紫微' },
  { type: 'astrolabe', label: '即时西洋星盘' },
  { type: 'qizheng', label: '即时七政四余' },
] as const satisfies readonly { type: InstantChartType; label: string }[];

export const instantTileId = (type: InstantChartType) => `instant-${type}`;

/** 仅在用户已选择「即时起盘」后选子盘，不覆盖其他术数。 */
export function instantChoiceForQuestion(question: string): InstantChartType {
  const q = question.replace(/(?:不要|不用|不想|别用|不排|不看|非)(?:即时)?(?:紫微|八字|四柱|七政四余|七政|西洋星盘|星盘)/gu, '');
  if (/七政|果老|琴堂/u.test(q)) return 'qizheng';
  if (/西洋|西占|星盘|占星/u.test(q)) return 'astrolabe';
  if (/紫微|紫薇/u.test(q)) return /八字|四柱/u.test(q) ? 'bazi-ziwei' : 'ziwei';
  return 'bazi';
}
