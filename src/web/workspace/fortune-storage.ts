import { isReadingMessageList, type ReadingMessage } from '../../lib/reading-messages';
import type { FortuneScope } from '../../systems/fortune/types';
import { withSettingsWriteLock } from '../web-settings';

export const WEEKDAY_HEADERS = ['一', '二', '三', '四', '五', '六', '日'] as const;

export const FORTUNE_REPORT_STORAGE_KEY = 'mingyu.v2.fortune.reports';
export const DAILY_HEXAGRAM_STORAGE_KEY = 'mingyu.v2.daily-hexagram.v1';
const MAX_SAVED_FORTUNE_REPORTS = 15;

export interface SavedDailyHexagramRecord {
  date: string;
  name: string;
  changedName?: string;
  interName?: string;
  palaceName?: string;
  yaoArray?: number[];
  promptText: string;
  drawnAt: number;
}

export function readTodayDailyHexagram(todayStr: string): SavedDailyHexagramRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DAILY_HEXAGRAM_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedDailyHexagramRecord> | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.date !== todayStr ||
      typeof parsed.name !== 'string' ||
      !parsed.name.trim()
    ) {
      return null;
    }
    return {
      date: parsed.date,
      name: parsed.name,
      changedName: typeof parsed.changedName === 'string' ? parsed.changedName : undefined,
      interName: typeof parsed.interName === 'string' ? parsed.interName : undefined,
      palaceName: typeof parsed.palaceName === 'string' ? parsed.palaceName : undefined,
      yaoArray: Array.isArray(parsed.yaoArray) ? parsed.yaoArray.filter((n): n is number => typeof n === 'number') : undefined,
      promptText: typeof parsed.promptText === 'string' ? parsed.promptText : '',
      drawnAt: typeof parsed.drawnAt === 'number' ? parsed.drawnAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function writeTodayDailyHexagram(record: SavedDailyHexagramRecord): boolean {
  try {
    window.localStorage.setItem(DAILY_HEXAGRAM_STORAGE_KEY, JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}

export interface SavedFortuneReportEntry {
  messages: ReadingMessage[];
  status: string;
  updatedAt: number;
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatTargetDateKey(scope: FortuneScope, year: number, month: number, day: number): string {
  if (scope === 'daily') return `${year}-${pad2(month)}-${pad2(day)}`;
  if (scope === 'monthly') return `${year}-${pad2(month)}`;
  return String(year);
}

export function getTodayYmd(): { year: number; month: number; day: number } {
  const now = new Date();
  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  };
}

export function buildFortuneReportKey(
  scope: FortuneScope,
  year: number,
  month: number,
  day: number,
  caseId: string | null,
  fingerprint?: string,
): string {
  const target = formatTargetDateKey(scope, year, month, day);
  const key = `${scope}:${target}:${caseId ?? 'general'}`;
  return fingerprint ? `${key}:v2:${fingerprint}` : key;
}

export function sanitizeFortuneReports(value: Record<string, unknown>): Record<string, SavedFortuneReportEntry> {
  return Object.fromEntries(Object.entries(value).filter(
    (entry): entry is [string, SavedFortuneReportEntry] => {
      const report = entry[1] as Partial<SavedFortuneReportEntry> | null;
      return Boolean(report && typeof report === 'object' &&
        typeof report.status === 'string' && Number.isFinite(report.updatedAt) &&
        isReadingMessageList(report.messages));
    },
  ));
}

export function mergeFortuneReports(
  local: Record<string, SavedFortuneReportEntry>,
  incoming: Record<string, SavedFortuneReportEntry>,
): { reports: Record<string, SavedFortuneReportEntry>; changed: boolean } {
  const newer = Object.entries(incoming).filter(([key, report]) =>
    !Object.hasOwn(local, key) || report.updatedAt > local[key]!.updatedAt);
  return { reports: { ...local, ...Object.fromEntries(newer) }, changed: newer.length > 0 };
}

export function readSavedFortuneReports(storage?: Storage): Record<string, SavedFortuneReportEntry> {
  try {
    const target = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
    const raw = target?.getItem(FORTUNE_REPORT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? sanitizeFortuneReports(parsed) : {};
  } catch {
    return {};
  }
}

function updateStoredFortuneReports(
  update: (store: Record<string, SavedFortuneReportEntry>) => void,
): boolean | Promise<boolean> {
  const write = () => {
    try {
      const storage = window.localStorage;
      const raw = storage.getItem(FORTUNE_REPORT_STORAGE_KEY);
      const parsed = raw === null ? {} : JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
      // Keep other raw entries while applying this report's patch.
      update(parsed);
      storage.setItem(FORTUNE_REPORT_STORAGE_KEY, JSON.stringify(parsed));
      return true;
    } catch {
      return false;
    }
  };
  try {
    const pending = withSettingsWriteLock(write);
    return typeof pending === 'boolean' ? pending : pending.catch(() => false);
  } catch {
    return false;
  }
}

export function writeSavedFortuneReport(
  key: string,
  messages: ReadingMessage[],
  status: string,
): boolean | Promise<boolean> {
  if (!messages.length) return false;
  const updatedAt = Date.now();
  return updateStoredFortuneReports((store) => {
    if (store[key]?.updatedAt > updatedAt) return;
    store[key] = { messages, status, updatedAt };
    const recent = Object.entries(sanitizeFortuneReports(store))
      .filter(([reportKey]) => /:v2:[0-9a-z]+$/.test(reportKey))
      .sort((a, b) => b[1].updatedAt - a[1].updatedAt);
    for (const [oldKey] of recent.slice(MAX_SAVED_FORTUNE_REPORTS)) delete store[oldKey];
  });
}

export function removeSavedFortuneReport(key: string): boolean | Promise<boolean> {
  return updateStoredFortuneReports((store) => {
    delete store[key];
  });
}

export function trendBadgeCls(trend: '旺' | '平' | '谨' | '吉' | '慎' | '优选' | '平稳' | '慎用'): string {
  if (trend === '旺' || trend === '吉' || trend === '优选') {
    return 'border-[color-mix(in_srgb,var(--success-text)_26%,transparent)] bg-[color-mix(in_srgb,var(--success-text)_10%,var(--surface-base))] text-[var(--success-text)]';
  }
  if (trend === '谨' || trend === '慎' || trend === '慎用') {
    return 'border-[color-mix(in_srgb,var(--secondary)_34%,transparent)] bg-[color-mix(in_srgb,var(--secondary)_12%,var(--surface-base))] text-[var(--secondary-strong)]';
  }
  return 'border-[var(--border-soft)] bg-[var(--surface-soft)] text-[var(--text-secondary)]';
}

export function trendBadgeVariant(
  trend: '旺' | '平' | '谨' | '吉' | '慎' | '优选' | '平稳' | '慎用',
): 'good' | 'outline' | 'default' {
  if (trend === '旺' || trend === '吉' || trend === '优选') return 'good';
  if (trend === '谨' || trend === '慎' || trend === '慎用') return 'outline';
  return 'default';
}
