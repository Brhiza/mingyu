import { z, ZodError } from 'zod';
import { collectInputIssues, formatCollectedInputIssues, formatInputError, serializeZodIssues } from './input-error';
import { AssetLoadError } from './json-asset';
import { RemoteBudgetError, RemoteInputStructureError } from './worker-budget';

export const domainErrorStatuses = {
  INPUT_VALIDATION_ERROR: 400,
  INVALID_JSON: 400,
  UNSUPPORTED_METHOD: 400,
  REPROMPT_METHOD_MISMATCH: 400,
  REPROMPT_TOKEN_INVALID: 400,
  REPROMPT_SNAPSHOT_TAMPERED: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  PAYLOAD_TOO_LARGE: 413,
  REMOTE_BUDGET_EXCEEDED: 422,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  NOT_IMPLEMENTED: 501,
  UPSTREAM_ERROR: 502,
  SERVICE_UNAVAILABLE: 503,
  UPSTREAM_TIMEOUT: 504,
} as const;

export type DomainErrorCode = keyof typeof domainErrorStatuses;

const issueSchema = z.object({
  path: z.string(),
  message: z.string(),
  code: z.string().optional(),
});

export type DomainIssue = z.infer<typeof issueSchema>;

export const domainErrorBodySchema = z.object({
  // The Worker historically puts Zod issues in error. CLI and MCP use text.
  error: z.union([z.string(), z.array(z.looseObject({
    path: z.array(z.union([z.string(), z.number()])),
    message: z.string(),
    code: z.string(),
  }))]),
  message: z.string(),
  code: z.enum(Object.keys(domainErrorStatuses) as DomainErrorCode[]),
  status: z.number().int(),
  path: z.string().optional(),
  issues: z.array(issueSchema).optional(),
});

interface DomainErrorOptions extends ErrorOptions {
  status?: number;
  path?: string;
  issues?: DomainIssue[];
}

export class DomainError extends Error {
  readonly status: number;
  readonly path?: string;
  readonly issues?: DomainIssue[];

  constructor(readonly code: DomainErrorCode, message: string, options: DomainErrorOptions = {}) {
    super(message, options);
    this.name = 'DomainError';
    this.status = options.status ?? domainErrorStatuses[code];
    this.path = options.path;
    this.issues = options.issues ?? (options.path !== undefined ? [{ path: options.path, message, code }] : undefined);
  }
}

const internalMessage = '计算服务暂时不可用。';

export function toDomainError(error: unknown, options: { legacyInputPath?: string; internalMessage?: string } = {}): DomainError {
  if (error instanceof DomainError) return error;
  if (error instanceof ZodError) return fromZodError(error);
  if (error instanceof AssetLoadError) return new DomainError('SERVICE_UNAVAILABLE', error.message, { cause: error });
  if (error instanceof RemoteInputStructureError) return new DomainError('INPUT_VALIDATION_ERROR', error.message, { cause: error });
  if (error instanceof RemoteBudgetError) return new DomainError('REMOTE_BUDGET_EXCEEDED', error.message, { cause: error });
  if (error instanceof SyntaxError) return new DomainError('INVALID_JSON', formatInputError(error), { cause: error, path: '' });
  if (options.legacyInputPath !== undefined && error instanceof Error && error.constructor === Error) {
    return new DomainError('INPUT_VALIDATION_ERROR', error.message, { cause: error, path: options.legacyInputPath });
  }
  return new DomainError('INTERNAL_ERROR', options.internalMessage ?? internalMessage, { cause: error });
}

export function fromZodError(error: ZodError, prefix: readonly PropertyKey[] = []): DomainError {
  const bounded = collectInputIssues(error.issues, prefix);
  const issues = bounded.map((issue) => ({ ...issue, path: issue.path.join('.') }));
  const first = error.issues[0];
  const customCode = first?.code === 'custom' ? first.params?.domainCode : undefined;
  const code = (customCode === 'REPROMPT_METHOD_MISMATCH' || customCode === 'REPROMPT_SNAPSHOT_TAMPERED')
    ? customCode
    : issues[0]?.path === 'repromptToken' ? 'REPROMPT_TOKEN_INVALID'
    : first?.code === 'invalid_value' && issues[0]?.path === 'method'
      ? 'UNSUPPORTED_METHOD'
      : 'INPUT_VALIDATION_ERROR';
  if (code === 'UNSUPPORTED_METHOD' && issues[0]) issues[0].code = code;
  const message = first && error.issues.length === 1 && (first.code === 'custom' || /^[\u4e00-\u9fff]/.test(first.message))
    ? bounded[0].message
    : formatCollectedInputIssues(bounded);
  return new DomainError(code, message, { path: issues[0]?.path, issues, cause: error });
}

export function unsupportedMethod(message = '术数不存在或未启用') {
  return new DomainError('UNSUPPORTED_METHOD', message, { path: 'method' });
}

export function formatDomainErrorBody(
  error: unknown,
  options: Parameters<typeof toDomainError>[1] & { legacy?: 'http' | 'cli' } = {},
): z.infer<typeof domainErrorBodySchema> {
  const { code, status, message, path, issues, cause } = toDomainError(error, options);
  const zod = error instanceof ZodError ? error : cause instanceof ZodError ? cause : undefined;
  const legacyError = zod && (code === 'INPUT_VALIDATION_ERROR' || code === 'UNSUPPORTED_METHOD' || code === 'REPROMPT_TOKEN_INVALID')
    ? options.legacy === 'http'
      ? serializeZodIssues(zod.issues)
      : options.legacy === 'cli' ? '参数校验失败' : message
    : message;
  return { error: legacyError, code, status, message, ...(path !== undefined ? { path } : {}), ...(issues ? { issues } : {}) };
}
