import { RANDOM_DIVINATION_METHODS as randomDivinationMethods, methodLabels } from '../method-meta';

export { randomDivinationMethods };

export function enabledRandomDivinationMethods(enabled?: readonly string[]) {
  return randomDivinationMethods.filter((method) => !enabled || enabled.includes(method));
}

export const randomDivinationLabels = Object.fromEntries(
  randomDivinationMethods.map((method) => [method, methodLabels[method]]),
) as Record<(typeof randomDivinationMethods)[number], string>;
