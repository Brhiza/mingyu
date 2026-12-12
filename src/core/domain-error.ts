import { z, ZodError } from 'zod';
import { collectInputIssues, formatCollectedInputIssues, formatInputError } from './input-error';
import { AssetLoadError } from '../data/loaders/json-asset';
import { RemoteBudgetError, RemoteInputStructureError } from './worker-budget';
import {
  DomainError, domainErrorStatuses, inputError, serviceUnavailableError, unsupportedMethod,
  type DomainErrorCode, type DomainIssue,
} from './domain-error-base';

export {
  DomainError, domainErrorStatuses, inputError, serviceUnavailableError, unsupportedMethod,
  type DomainErrorCode, type DomainIssue,
};

const issueSchema = z.object({
  path: z.string(),
  message: z.string(),
  code: z.string().optional(),
});

export const domainErrorBodySchema = z.object({
  error: z.string(),
  message: z.string(),
  code: z.enum(Object.keys(domainErrorStatuses) as DomainErrorCode[]),
  status: z.number().int(),
  path: z.string().optional(),
  issues: z.array(issueSchema).optional(),
});

const internalMessage = '计算服务暂时不可用。';

export function toDomainError(error: unknown, options: { internalMessage?: string } = {}): DomainError {
  if (error instanceof DomainError) return error;
  if (error instanceof ZodError) return fromZodError(error);
  if (error instanceof AssetLoadError) return new DomainError('SERVICE_UNAVAILABLE', error.message, { cause: error });
  if (error instanceof RemoteInputStructureError) return new DomainError('INPUT_VALIDATION_ERROR', error.message, { cause: error });
  if (error instanceof RemoteBudgetError) return new DomainError('REMOTE_BUDGET_EXCEEDED', error.message, { cause: error });
  if (error instanceof SyntaxError) return new DomainError('INVALID_JSON', formatInputError(error), { cause: error, path: '' });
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

export function formatDomainErrorBody(
  error: unknown,
  options: Parameters<typeof toDomainError>[1] = {},
): z.infer<typeof domainErrorBodySchema> {
  const { code, status, message, path, issues } = toDomainError(error, options);
  return { error: message, code, status, message, ...(path !== undefined ? { path } : {}), ...(issues ? { issues } : {}) };
}

/** Domain details remain the same inside JSON-RPC's protocol error envelope. */
export function formatDomainRpcError(error: unknown, rpcMessage?: string) {
  const data = formatDomainErrorBody(error);
  const code = data.code === 'INVALID_JSON' ? -32700
    : data.code === 'INTERNAL_ERROR' ? -32603
    : data.status === 400 ? -32602 : -32000;
  const message = rpcMessage ?? (
    code === -32700 ? 'Parse error' : code === -32603 ? 'Internal server error' : data.message
  );
  return { code, message, data };
}
