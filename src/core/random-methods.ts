import { methodLabels } from '../method-meta';

export const randomDivinationMethods = ['liuyao', 'meihua', 'xiaoliuren', 'jinkoujue', 'qimen', 'liuren', 'taiyi', 'tarot', 'ssgw', 'sanshan-shengbei', 'lenormand'] as const;

export function enabledRandomDivinationMethods(enabled?: readonly string[]) {
  return randomDivinationMethods.filter((method) => !enabled || enabled.includes(method));
}

export const randomDivinationLabels = Object.fromEntries(
  randomDivinationMethods.map((method) => [method, methodLabels[method]]),
) as Record<(typeof randomDivinationMethods)[number], string>;
