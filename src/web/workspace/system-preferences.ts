import { toast } from '../../components/ui/toast';
import { parseJsonArray } from '../browser-storage';

export function readSystemPreference<System extends string>(
  key: string, defaults: readonly System[], normalize: (systems: readonly string[]) => System[],
): System[] {
  try {
    const raw = globalThis.window?.localStorage.getItem(key);
    const systems = raw ? parseJsonArray(raw) : null;
    if (systems) return normalize(systems.filter((item): item is string => typeof item === 'string'));
  } catch {}
  return [...defaults];
}

export function writeSystemPreference<System extends string>(
  key: string, systems: System[], errorMessage: string,
): System[] {
  try {
    window.localStorage.setItem(key, JSON.stringify(systems));
  } catch {
    toast.error(errorMessage);
  }
  return systems;
}
