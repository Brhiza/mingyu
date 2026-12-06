export function retryableModule<T>(request: () => Promise<T>) {
  let pending: Promise<T> | undefined;
  let loaded: T | undefined;
  return {
    get loaded() { return loaded; },
    get pending() { return pending; },
    load() {
      return pending ??= request().then((value) => loaded = value).catch((error: unknown) => {
        pending = undefined;
        throw error;
      });
    },
  };
}
