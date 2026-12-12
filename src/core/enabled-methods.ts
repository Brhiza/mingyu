import { DomainError } from './domain-error';
import { enabledRandomDivinationMethods } from './random-methods';
import { methodIds, type Method } from '../method-meta';
import { inputSchemas } from '../schemas/index';
import { randomDivinationSchema } from '../systems/random-divination';

export function callableMethods(enabled: readonly Method[]): Method[] {
  return enabledRandomDivinationMethods(enabled).length ? [...enabled] : enabled.filter((method) => method !== 'random-divination');
}

export function enabledMethods(value: string | undefined, available: readonly Method[] = methodIds): Method[] {
  const configured = value?.trim() ? value.split(',').map((part) => part.trim()).filter(Boolean) : undefined;
  const methods = [...new Set(configured ?? available)] as Method[];
  const unknown = methods.filter((method) => !methodIds.includes(method));
  if (unknown.length) throw new DomainError('INTERNAL_ERROR', `ENABLED_METHODS 包含未知方法：${unknown.join(', ')}`);
  return callableMethods(methods.filter((method) => available.includes(method)));
}

export function enabledInputSchema(method: Method, enabled: readonly Method[]) {
  return method === 'random-divination' ? randomDivinationSchema(enabled) : inputSchemas[method];
}
