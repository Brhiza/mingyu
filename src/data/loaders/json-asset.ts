export class AssetLoadError extends Error {}
export class JsonAssetError extends AssetLoadError {}

const JSON_ASSET_TIMEOUT_MS = 15_000;

export async function parseJsonAsset(response: Response, missingMessage: string, invalidFormatMessage: string): Promise<unknown> {
  if (!response.ok || !response.headers.get('content-type')?.toLowerCase().includes('application/json')) {
    // Cancellation need not finish before the caller can retry.
    void response.body?.cancel().catch(() => undefined);
    if (!response.ok) throw new AssetLoadError(missingMessage);
    throw new JsonAssetError(missingMessage);
  }
  try {
    return await response.json();
  } catch (cause) {
    throw new JsonAssetError(invalidFormatMessage, { cause });
  }
}

export async function fetchJsonAssetWithReload<T>(url: string, parse: (response: Response) => Promise<T>): Promise<T> {
  try {
    return await fetchParsedJsonAsset(url, parse);
  } catch (error) {
    if (!(error instanceof JsonAssetError)) throw error;
    return fetchParsedJsonAsset(url, parse, 'reload');
  }
}

export async function fetchParsedJsonAsset<T>(url: string, parse: (response: Response) => Promise<T>, cache?: RequestCache): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new AssetLoadError('静态计算资源加载超时，请重试。');
      reject(error);
      controller.abort(error);
    }, JSON_ASSET_TIMEOUT_MS);
  });
  try {
    return await Promise.race([deadline, fetch(url, { signal: controller.signal, cache }).then(parse)]);
  } catch (error) {
    controller.abort(error);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function parseJsonObjectAsset(
  response: Response,
  missingMessage: string,
  invalidFormatMessage: string,
): Promise<Record<string, unknown>> {
  const value = await parseJsonAsset(response, missingMessage, invalidFormatMessage);
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new JsonAssetError(invalidFormatMessage);
  }
  return value as Record<string, unknown>;
}

export async function sha256Hex(data: BufferSource): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function createSingleFlightCache<K, V>(options?: { maxEntries?: number }) {
  const values = new Map<K, V>();
  const pending = new Map<K, Promise<V>>();
  const maxEntries = options?.maxEntries;

  return {
    load(key: K, loader: () => Promise<V>): Promise<V> {
      const cached = values.get(key);
      if (cached !== undefined) {
        if (maxEntries !== undefined) {
          values.delete(key);
          values.set(key, cached);
        }
        return Promise.resolve(cached);
      }
      const existing = pending.get(key);
      if (existing) return existing;
      const promise = loader().then((value) => {
        values.set(key, value);
        if (maxEntries !== undefined && values.size > maxEntries) {
          values.delete(values.keys().next().value!);
        }
        return value;
      }).finally(() => {
        if (pending.get(key) === promise) pending.delete(key);
      });
      pending.set(key, promise);
      return promise;
    },
  };
}
