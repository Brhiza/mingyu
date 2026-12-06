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

export interface DomainIssue {
  path: string;
  message: string;
  code?: string;
}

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

export function unsupportedMethod(message = '术数不存在或未启用') {
  return new DomainError('UNSUPPORTED_METHOD', message, { path: 'method' });
}

export function inputError(message: string, path = 'input'): DomainError {
  return new DomainError('INPUT_VALIDATION_ERROR', message, { path });
}

export function serviceUnavailableError(message: string): DomainError {
  return new DomainError('SERVICE_UNAVAILABLE', message);
}
