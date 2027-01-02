import { z } from 'zod';
import { checkRemoteJsonPrefix, checkRemoteJsonStructure, maxSnapshotArrayLength, RemoteInputStructureError } from './remote-json';

export interface CoerceMcpInputOptions {
  remote?: boolean;
}

export interface CoerceMcpInputResult {
  value: unknown;
  parsedJson: boolean;
}

interface CoerceContext {
  remote: boolean;
  parsedJson: boolean;
}

interface ZodDef {
  type?: string;
  innerType?: z.ZodTypeAny;
  in?: z.ZodTypeAny;
  getter?: () => z.ZodTypeAny;
  values?: readonly unknown[];
  element?: z.ZodTypeAny;
  items?: readonly z.ZodTypeAny[];
  rest?: z.ZodTypeAny;
  shape?: Record<string, z.ZodTypeAny> | (() => Record<string, z.ZodTypeAny>);
  catchall?: z.ZodTypeAny;
  valueType?: z.ZodTypeAny;
  options?: readonly z.ZodTypeAny[];
  discriminator?: string;
  entries?: Record<string, unknown>;
}

const MAX_COERCE_DEPTH = 24;
const MAX_UNWRAP_DEPTH = 16;
const NUMERIC_STRING_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function setOwnProperty(target: Record<string, unknown>, key: string, val: unknown): void {
  if (key === '__proto__') {
    Object.defineProperty(target, key, { value: val, enumerable: true, writable: true, configurable: true });
  } else {
    target[key] = val;
  }
}

function getDef(schema: unknown): ZodDef | undefined {
  if (!schema || typeof schema !== 'object') return undefined;
  return (schema as { _zod?: { def?: ZodDef } })._zod?.def;
}

function unwrapSchema(schema: z.ZodTypeAny): z.ZodTypeAny {
  let current = schema;
  for (let i = 0; i < MAX_UNWRAP_DEPTH; i++) {
    const def = getDef(current);
    if (!def) break;
    if (def.innerType && (
      def.type === 'optional' || def.type === 'nullable' || def.type === 'default'
      || def.type === 'prefault' || def.type === 'readonly' || def.type === 'catch'
    )) {
      current = def.innerType;
      continue;
    }
    if (def.type === 'pipe' && def.in) {
      current = def.in;
      continue;
    }
    if (def.type === 'lazy' && def.getter) {
      current = def.getter();
      continue;
    }
    break;
  }
  return current;
}

function getObjectShape(def: ZodDef): Record<string, z.ZodTypeAny> | undefined {
  if (!def.shape) return undefined;
  return typeof def.shape === 'function' ? def.shape() : def.shape;
}

function parseFiniteNumberString(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!NUMERIC_STRING_RE.test(trimmed)) return undefined;
  const n = Number(trimmed);
  return Number.isFinite(n) ? (n === 0 ? 0 : n) : undefined;
}

function parseBooleanString(raw: string): boolean | undefined {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  return undefined;
}

function tryParseEmbeddedJson(
  raw: string,
  expectedKind: 'object' | 'array',
  ctx: CoerceContext,
): Record<string, unknown> | unknown[] | undefined {
  const trimmed = raw.trim();
  const looksLikeJson = expectedKind === 'object'
    ? trimmed.startsWith('{') && trimmed.endsWith('}')
    : trimmed.startsWith('[') && trimmed.endsWith(']');
  if (!looksLikeJson) return undefined;
  if (ctx.remote) checkRemoteJsonPrefix(trimmed);
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
  const validKind = expectedKind === 'object' ? isPlainRecord(parsed) : Array.isArray(parsed);
  if (!validKind) return undefined;
  if (ctx.remote) {
    if (Array.isArray(parsed) && parsed.length > maxSnapshotArrayLength) {
      throw new RemoteInputStructureError();
    }
    checkRemoteJsonStructure(parsed);
  }
  ctx.parsedJson = true;
  return parsed as Record<string, unknown> | unknown[];
}

function coerceLiteralString(raw: string, values: readonly unknown[]): unknown {
  if (values.some((v) => typeof v === 'number')) {
    const n = parseFiniteNumberString(raw);
    if (n !== undefined && values.includes(n)) return n;
  }
  if (values.some((v) => typeof v === 'boolean')) {
    const b = parseBooleanString(raw);
    if (b !== undefined && values.includes(b)) return b;
  }
  return raw;
}

function matchesDiscriminatorValue(fieldSchema: z.ZodTypeAny, candidateValue: unknown): boolean {
  const def = getDef(unwrapSchema(fieldSchema));
  if (!def) return false;
  if (def.type === 'literal' && Array.isArray(def.values)) {
    if (def.values.includes(candidateValue)) return true;
    if (typeof candidateValue === 'string') {
      const coerced = coerceLiteralString(candidateValue, def.values);
      return coerced !== candidateValue && def.values.includes(coerced);
    }
    return false;
  }
  if (def.type === 'enum' && def.entries) {
    return Object.values(def.entries).includes(candidateValue);
  }
  return false;
}

function scoreObjectUnionOption(candidate: Record<string, unknown>, option: z.ZodTypeAny): number {
  const optDef = getDef(unwrapSchema(option));
  if (optDef?.type !== 'object') return -1;
  const shape = getObjectShape(optDef);
  if (!shape) return -1;
  let score = 0;
  for (const key of Object.keys(candidate)) {
    if (!Object.hasOwn(shape, key)) continue;
    score += 1;
    const fieldDef = getDef(unwrapSchema(shape[key]));
    if (fieldDef?.type === 'literal' && Array.isArray(fieldDef.values)) {
      if (matchesDiscriminatorValue(shape[key], candidate[key])) {
        score += 100;
      } else {
        score -= 100;
      }
    }
  }
  return score;
}

function coerceArray(
  value: unknown,
  itemSchemaAt: (index: number) => z.ZodTypeAny | undefined,
  ctx: CoerceContext,
  depth: number,
): unknown {
  const candidate = typeof value === 'string'
    ? (tryParseEmbeddedJson(value, 'array', ctx) ?? value)
    : value;
  if (!Array.isArray(candidate)) return candidate;
  let changed = candidate !== value;
  const next = new Array<unknown>(candidate.length);
  for (let i = 0; i < candidate.length; i++) {
    const itemSchema = itemSchemaAt(i);
    const orig = candidate[i];
    const coerced = itemSchema ? coerceNode(orig, itemSchema, ctx, depth + 1) : orig;
    if (coerced !== orig) changed = true;
    next[i] = coerced;
  }
  return changed ? next : value;
}

function coerceObject(
  value: unknown,
  def: ZodDef,
  ctx: CoerceContext,
  depth: number,
): unknown {
  const candidate = typeof value === 'string'
    ? (tryParseEmbeddedJson(value, 'object', ctx) ?? value)
    : value;
  if (!isPlainRecord(candidate)) return candidate;
  const shape = getObjectShape(def) ?? {};
  const catchall = def.catchall && getDef(def.catchall)?.type !== 'never' ? def.catchall : undefined;
  let changed = candidate !== value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(candidate)) {
    const orig = candidate[key];
    const fieldSchema = Object.hasOwn(shape, key) ? shape[key] : catchall;
    const coerced = fieldSchema ? coerceNode(orig, fieldSchema, ctx, depth + 1) : orig;
    if (coerced !== orig) changed = true;
    setOwnProperty(out, key, coerced);
  }
  return changed ? out : value;
}

function coerceRecord(
  value: unknown,
  def: ZodDef,
  ctx: CoerceContext,
  depth: number,
): unknown {
  const candidate = typeof value === 'string'
    ? (tryParseEmbeddedJson(value, 'object', ctx) ?? value)
    : value;
  if (!isPlainRecord(candidate)) return candidate;
  const valueType = def.valueType;
  const valueDefType = valueType ? getDef(valueType)?.type : undefined;
  if (!valueType || valueDefType === 'unknown' || valueDefType === 'any') {
    return candidate;
  }
  let changed = candidate !== value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(candidate)) {
    const orig = candidate[key];
    const coerced = coerceNode(orig, valueType, ctx, depth + 1);
    if (coerced !== orig) changed = true;
    setOwnProperty(out, key, coerced);
  }
  return changed ? out : value;
}

function coerceUnion(
  value: unknown,
  schema: z.ZodTypeAny,
  def: ZodDef,
  ctx: CoerceContext,
  depth: number,
): unknown {
  const options = def.options ?? [];
  if (typeof def.discriminator === 'string') {
    const candidate = typeof value === 'string'
      ? (tryParseEmbeddedJson(value, 'object', ctx) ?? value)
      : value;
    if (!isPlainRecord(candidate)) return candidate;
    const discValue = candidate[def.discriminator];
    const matched = options.find((opt) => {
      const optDef = getDef(unwrapSchema(opt));
      const shape = optDef?.type === 'object' ? getObjectShape(optDef) : undefined;
      return Boolean(shape && Object.hasOwn(shape, def.discriminator!) && matchesDiscriminatorValue(shape[def.discriminator!], discValue));
    });
    return matched ? coerceNode(candidate, matched, ctx, depth) : candidate;
  }

  if (schema.safeParse(value).success) return value;

  let candidate: unknown = value;
  if (typeof value === 'string') {
    const unwrappedTypes = options.map((opt) => getDef(unwrapSchema(opt))?.type);
    if (unwrappedTypes.some((t) => t === 'object' || t === 'record')) {
      candidate = tryParseEmbeddedJson(value, 'object', ctx) ?? value;
    }
    if (candidate === value && unwrappedTypes.some((t) => t === 'array' || t === 'tuple')) {
      candidate = tryParseEmbeddedJson(value, 'array', ctx) ?? value;
    }
  }

  for (const opt of options) {
    const coerced = coerceNode(candidate, opt, ctx, depth);
    if (opt.safeParse(coerced).success) return coerced;
  }

  if (isPlainRecord(candidate)) {
    let bestOption: z.ZodTypeAny | undefined;
    let bestScore = 0;
    for (const opt of options) {
      const score = scoreObjectUnionOption(candidate, opt);
      if (score > bestScore) {
        bestScore = score;
        bestOption = opt;
      }
    }
    if (bestOption) return coerceNode(candidate, bestOption, ctx, depth);
  }

  return candidate;
}

function coerceNode(
  value: unknown,
  schema: z.ZodTypeAny,
  ctx: CoerceContext,
  depth: number,
): unknown {
  if (depth > MAX_COERCE_DEPTH || value === undefined || value === null) return value;
  const def = getDef(schema);
  if (!def) return value;

  switch (def.type) {
    case 'optional':
    case 'nullable':
    case 'default':
    case 'prefault':
    case 'readonly':
    case 'catch':
      return def.innerType ? coerceNode(value, def.innerType, ctx, depth) : value;
    case 'pipe':
      return def.in ? coerceNode(value, def.in, ctx, depth) : value;
    case 'lazy':
      return def.getter ? coerceNode(value, def.getter(), ctx, depth + 1) : value;
    case 'number':
      return typeof value === 'string' ? (parseFiniteNumberString(value) ?? value) : value;
    case 'boolean':
      return typeof value === 'string' ? (parseBooleanString(value) ?? value) : value;
    case 'literal':
      return typeof value === 'string' && Array.isArray(def.values)
        ? coerceLiteralString(value, def.values)
        : value;
    case 'array':
      return coerceArray(value, () => def.element, ctx, depth);
    case 'tuple': {
      const items = def.items ?? [];
      return coerceArray(value, (index) => items[index] ?? def.rest, ctx, depth);
    }
    case 'object':
      return coerceObject(value, def, ctx, depth);
    case 'record':
      return coerceRecord(value, def, ctx, depth);
    case 'union':
      return coerceUnion(value, schema, def, ctx, depth);
    default:
      return value;
  }
}

/**
 * 按目标 Zod Schema 安全纠偏 MCP 客户端序列化成字符串的数值、布尔与内嵌 JSON 参数。
 */
export function coerceMcpInput(
  value: unknown,
  schema: z.ZodTypeAny,
  options?: CoerceMcpInputOptions,
): CoerceMcpInputResult {
  const ctx: CoerceContext = {
    remote: options?.remote === true,
    parsedJson: false,
  };
  return {
    value: coerceNode(value, schema, ctx, 0),
    parsedJson: ctx.parsedJson,
  };
}
