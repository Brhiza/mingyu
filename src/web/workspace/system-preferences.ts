import { toast } from '../../components/ui/toast';
import { parseJsonArray, readLocalValue, writeBrowserValue } from '../browser-storage';

export function readSystemPreference<System extends string>(
  key: string, defaults: readonly System[], normalize: (systems: readonly string[]) => System[],
): System[] {
  try {
    const raw = readLocalValue(key);
    const systems = raw ? parseJsonArray(raw) : null;
    if (systems) return normalize(systems.filter((item): item is string => typeof item === 'string'));
  } catch {}
  return [...defaults];
}

export function writeSystemPreference<System extends string>(
  key: string, systems: System[], errorMessage: string,
): System[] {
  if (!writeBrowserValue(key, JSON.stringify(systems))) {
    toast.error(errorMessage);
  }
  return systems;
}
