import type { TestContext } from 'node:test';

export function setGlobal(t: TestContext, key: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, key, previous);
    else Reflect.deleteProperty(globalThis, key);
  });
}

export function createMemoryStorage(initial: Record<string, string> = {}, beforeWrite?: (key: string) => void): Storage {
  const entries = new Map(Object.entries(initial));
  return {
    get length() { return entries.size; },
    key: (index) => [...entries.keys()][index] ?? null,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => { beforeWrite?.(key); entries.set(key, String(value)); },
    removeItem: (key) => { entries.delete(key); },
    clear: () => entries.clear(),
  };
}

export function installStorage(t: TestContext, beforeWrite?: (key: string) => void) {
  const storage = createMemoryStorage({}, beforeWrite);
  setGlobal(t, 'localStorage', storage);
  return storage;
}
