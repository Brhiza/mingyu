export interface AsyncGenerationToken {
  readonly signal?: AbortSignal;
}

export function createAsyncGeneration() {
  let current: AsyncGenerationToken | undefined;
  let controller: AbortController | undefined;

  return {
    begin(nextController?: AbortController): AsyncGenerationToken {
      const previous = controller;
      const token = { signal: nextController?.signal };
      current = token;
      controller = nextController;
      if (previous !== nextController) previous?.abort();
      return token;
    },
    isCurrent(token: AsyncGenerationToken): boolean {
      return current === token && !token.signal?.aborted;
    },
    invalidate(token?: AsyncGenerationToken): void {
      if (token && current !== token) return;
      const previous = controller;
      current = undefined;
      controller = undefined;
      previous?.abort();
    },
  };
}
