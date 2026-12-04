export type FortuneTimingMode = 'auto' | 'natal' | 'years' | 'months' | 'days';

export type FortuneTimingModeProvider = () => FortuneTimingMode | undefined;

export interface FortuneTimingOptions {
  timingMode?: FortuneTimingMode;
}

// Browser settings register a reader once. Worker and Node requests supply their own mode.
let browserTimingModeProvider: FortuneTimingModeProvider | null = null;

export function setDefaultFortuneTimingModeProvider(provider: FortuneTimingModeProvider | null): void {
  if (typeof window !== 'undefined') browserTimingModeProvider = provider;
}

export function getDefaultFortuneTimingModeProvider(): FortuneTimingModeProvider | null {
  return typeof window === 'undefined' ? null : browserTimingModeProvider;
}

export function resolveFortuneTimingMode(mode?: FortuneTimingMode): FortuneTimingMode {
  return mode ?? getDefaultFortuneTimingModeProvider()?.() ?? 'auto';
}
