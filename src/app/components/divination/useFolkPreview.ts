import type { Method } from '../../../method-meta';
import { useLiveDivinationCalc } from './useLiveDivinationCalc';

export function useFolkPreview<T>(method: Method, payload: Record<string, unknown> | null): T | null {
  const { result } = useLiveDivinationCalc({ method, enabled: payload !== null, payload: payload ?? {}, preview: 'folk' });
  return (result as { data?: T } | null)?.data ?? null;
}
