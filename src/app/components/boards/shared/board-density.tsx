import * as React from 'react';
import { BoardTabs } from './BoardLayout';

export type BoardDensity = 'simple' | 'detailed';

export const BOARD_DENSITY_STORAGE_KEY = 'mingyu.board.density.v1';

const listeners = new Set<() => void>();
let fallbackDensity: BoardDensity = 'simple';
let storageListenerRegistered = false;

function resolveStorage(explicit?: Storage | null): Storage | undefined {
  if (explicit !== undefined) return explicit ?? undefined;
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function ensureStorageListener(): void {
  if (storageListenerRegistered || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  storageListenerRegistered = true;
  window.addEventListener('storage', (event) => {
    if (event.key && event.key !== BOARD_DENSITY_STORAGE_KEY) return;
    fallbackDensity = readBoardDensity();
    for (const listener of listeners) listener();
  });
}

export function readBoardDensity(explicitStorage?: Storage | null): BoardDensity {
  const storage = resolveStorage(explicitStorage);
  if (!storage) return fallbackDensity;
  try {
    const raw = storage.getItem(BOARD_DENSITY_STORAGE_KEY);
    if (raw === 'detailed' || raw === 'simple') {
      fallbackDensity = raw;
      return raw;
    }
    return 'simple';
  } catch {
    return fallbackDensity;
  }
}

export function writeBoardDensity(next: BoardDensity, explicitStorage?: Storage | null): boolean {
  fallbackDensity = next;
  let persisted = false;
  const storage = resolveStorage(explicitStorage);
  if (storage) {
    try {
      storage.setItem(BOARD_DENSITY_STORAGE_KEY, next);
      persisted = true;
    } catch {
      persisted = false;
    }
  }
  for (const listener of listeners) listener();
  return persisted;
}

function subscribeBoardDensity(listener: () => void): () => void {
  ensureStorageListener();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useBoardDensity(): readonly [BoardDensity, (next: BoardDensity) => void] {
  const density = React.useSyncExternalStore(
    subscribeBoardDensity,
    () => readBoardDensity(),
    () => readBoardDensity(),
  );
  const setDensity = React.useCallback((next: BoardDensity) => {
    writeBoardDensity(next);
  }, []);
  return [density, setDensity] as const;
}

const DENSITY_OPTIONS: ReadonlyArray<{ value: BoardDensity; label: string }> = [
  { value: 'simple', label: '简排' },
  { value: 'detailed', label: '详排' },
];

export function BoardDensityToggle({ className }: { className?: string }) {
  const [density, setDensity] = useBoardDensity();
  return (
    <BoardTabs
      className={className ? `shrink-0 ${className}` : 'shrink-0'}
      label="排盘详略切换"
      active={density}
      onSelect={setDensity}
      options={DENSITY_OPTIONS}
    />
  );
}
