import { onStorageChange } from '../../web/browser-storage';
import { GLOBAL_RULES_CHANGED_EVENT, GLOBAL_RULES_STORAGE_KEY } from '../../web/web-settings';
import * as React from 'react';
import {
  buildFortuneCacheKey, ensureFortunePrompt, getCachedFortuneResult, type FortuneCacheResult,
} from '../hooks/fortune-cache';

export function useFortuneCalculation(computeParams: Parameters<typeof buildFortuneCacheKey>[0]) {
  const [, setRulesRevision] = React.useState(0);
  React.useEffect(() => {
    const refresh = () => setRulesRevision((revision) => revision + 1);
    return onStorageChange([GLOBAL_RULES_STORAGE_KEY], [GLOBAL_RULES_CHANGED_EVENT], refresh);
  }, []);
  const cacheKey = buildFortuneCacheKey(computeParams);
  const [computing, setComputing] = React.useState(false);
  const [calcError, setCalcError] = React.useState<string | null>(null);
  const [calculation, setCalculation] = React.useState<{ key: string; result: FortuneCacheResult | null }>(() => ({
    key: cacheKey, result: getCachedFortuneResult(cacheKey),
  }));
  const currentResult = calculation.key === cacheKey ? calculation.result : null;
  const fortuneData = currentResult?.data ?? null;
  const promptText = currentResult?.promptText ?? '';
  const calcTokenRef = React.useRef(0);

  const runCompute = React.useCallback(async () => {
    const token = ++calcTokenRef.current;
    const cached = getCachedFortuneResult(cacheKey);
    if (cached) {
      setCalcError(null);
      setComputing(false);
      setCalculation({ key: cacheKey, result: cached });
      return;
    }

    setComputing(true);
    setCalcError(null);
    setCalculation({ key: cacheKey, result: null });
    try {
      const entry = await ensureFortunePrompt(computeParams);
      if (token !== calcTokenRef.current) return;
      setCalculation({ key: cacheKey, result: entry });
    } catch (err) {
      if (token !== calcTokenRef.current) return;
      setCalcError(err instanceof Error && /[\u3400-\u9fff]/.test(err.message)
        ? err.message : '运势计算失败，请检查日期或档案信息后重试。');
    } finally {
      if (token === calcTokenRef.current) {
        setComputing(false);
      }
    }
  }, [cacheKey, computeParams]);

  React.useEffect(() => {
    void runCompute();
    return () => { calcTokenRef.current++; };
  }, [runCompute]);

  return { cacheKey, computing, calcError, fortuneData, promptText };
}
