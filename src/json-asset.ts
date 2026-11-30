export class AssetLoadError extends Error {}
export class JsonAssetError extends AssetLoadError {}

export async function parseJsonAsset(response: Response, missingMessage: string, invalidFormatMessage: string): Promise<unknown> {
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    throw new AssetLoadError(missingMessage);
  }
  try {
    return await response.json();
  } catch (cause) {
    throw new JsonAssetError(invalidFormatMessage, { cause });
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
