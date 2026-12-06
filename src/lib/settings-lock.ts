export type SettingsLockToken = symbol & { readonly __settingsLockToken: unique symbol };

export interface SettingsWriteLockOptions {
  token?: SettingsLockToken;
}

export interface SettingsWriteLock {
  <T>(write: (token: SettingsLockToken) => T, options?: SettingsWriteLockOptions): T | Promise<T>;
}

let settingsWriteTail: Promise<void> | undefined;
let syncOwnerDepth = 0;
let activeToken: SettingsLockToken | undefined;

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return value !== null
    && (typeof value === 'object' || typeof value === 'function')
    && typeof (value as { then?: unknown }).then === 'function';
}

function invokeLocked<T>(write: (token: SettingsLockToken) => T, token: SettingsLockToken): T {
  const previousToken = activeToken;
  activeToken = token;
  syncOwnerDepth += 1;
  let result: T;
  try {
    result = write(token);
  } catch (error) {
    syncOwnerDepth -= 1;
    activeToken = previousToken;
    throw error;
  }
  syncOwnerDepth -= 1;
  if (isThenable(result)) {
    return Promise.resolve(result).finally(() => {
      if (activeToken === token) activeToken = previousToken;
    }) as unknown as T;
  }
  if (activeToken === token) activeToken = previousToken;
  return result;
}

function invokeReentrant<T>(write: (token: SettingsLockToken) => T, token: SettingsLockToken): T {
  syncOwnerDepth += 1;
  try {
    return write(token);
  } finally {
    syncOwnerDepth -= 1;
  }
}

/**
 * 全局共享的设置写入串行锁：
 * - 支持同一同步调用栈内的安全重入（`syncOwnerDepth > 0`），以及跨 `await` 持锁方通过不透明 `SettingsLockToken` 显式透传重入；
 * - 未持锁的并发调用仍严格 FIFO 串行：有 Web Locks 且无遗留进程内队列时交由 Web Locks 跨标签+进程内串行，否则使用进程内单一队列并在空闲时支持同步完成。
 */
export function withSettingsWriteLock<T>(
  write: (token: SettingsLockToken) => T,
  options?: SettingsWriteLockOptions,
): T | Promise<T> {
  if (syncOwnerDepth > 0 && activeToken !== undefined) {
    return invokeReentrant(write, activeToken);
  }
  if (options?.token !== undefined && options.token === activeToken) {
    return invokeReentrant(write, activeToken);
  }

  const locks = typeof window === 'undefined' ? undefined : window.navigator?.locks;
  const hasWebLock = typeof locks?.request === 'function';
  const previous = settingsWriteTail;
  const token = Symbol('mingyu_settings_lock') as SettingsLockToken;

  if (hasWebLock && !previous) {
    return locks.request('mingyu_settings_write', () => invokeLocked(write, token));
  }

  let resolveTurn!: () => void;
  const turn = new Promise<void>((resolve) => { resolveTurn = resolve; });
  settingsWriteTail = turn;
  const release = () => {
    if (settingsWriteTail === turn) settingsWriteTail = undefined;
    resolveTurn();
  };
  const run = () => hasWebLock
    ? locks.request('mingyu_settings_write', () => invokeLocked(write, token))
    : invokeLocked(write, token);
  try {
    const result = previous ? previous.then(run) : run();
    if (isThenable(result)) {
      return Promise.resolve(result).finally(release) as Promise<T>;
    }
    release();
    return result;
  } catch (error) {
    release();
    throw error;
  }
}

/** 返回全局共享的设置写入锁单例，避免多处调用各自维护独立队列。 */
export function createSettingsWriteLock(): SettingsWriteLock {
  return withSettingsWriteLock;
}
