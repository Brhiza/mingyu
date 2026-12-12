import { z } from 'zod';
import { enabledInputSchema } from './enabled-methods';
import { METHOD_CATEGORY_GROUPS, type MethodCategoryId } from '../method-registry';
import { methodEnglishLabels, methodIds, methodLabels, type Method } from '../method-meta';
import { createRepromptRequest, inputSchemas } from '../schemas/index';

type JsonSchemaResult = z.core.JSONSchema.JSONSchema;
const methodJsonSchemaCache = new Map<Method, JsonSchemaResult>();

/** 按需生成并缓存单术数输入 JSON Schema（统一 io: 'input' 口径，避免冷启动提前展开）。 */
export function getMethodJsonSchema(method: Method, enabled: readonly Method[] = methodIds): JsonSchemaResult {
  if (method === 'random-divination') {
    return z.toJSONSchema(enabledInputSchema(method, enabled), { io: 'input' });
  }
  const cached = methodJsonSchemaCache.get(method);
  if (cached) return cached;
  const schema = z.toJSONSchema(inputSchemas[method], { io: 'input' });
  methodJsonSchemaCache.set(method, schema);
  return schema;
}

export function getRepromptJsonSchema(
  enabled: readonly Method[] = methodIds,
  options?: { compactSchema?: boolean },
): JsonSchemaResult {
  return z.toJSONSchema(createRepromptRequest(enabled, options), { io: 'input' });
}

export function describeMethod(method: Method) {
  return {
    label: methodLabels[method],
    labelEn: methodEnglishLabels[method],
    description: inputSchemas[method].description ?? methodLabels[method],
  };
}

export function describeMethods(options: {
  enabled?: readonly Method[];
  category?: MethodCategoryId;
} = {}) {
  const enabled = options.enabled ?? methodIds;
  const enabledSet = new Set(enabled);
  const categories = METHOD_CATEGORY_GROUPS
    .filter(({ id }) => !options.category || id === options.category)
    .map(({ id, label, labelEn, methods }) => ({
      id,
      label,
      labelEn,
      methods: methods
        .filter((method) => enabledSet.has(method))
        .map((id) => ({ id, ...describeMethod(id) })),
    }))
    .filter(({ methods }) => methods.length > 0);
  return {
    count: categories.reduce((sum, group) => sum + group.methods.length, 0),
    totalEnabled: enabled.length,
    categories,
  };
}
