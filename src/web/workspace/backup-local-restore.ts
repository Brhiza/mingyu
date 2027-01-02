import { decodeHouseProfilesStore, PROFILES_STORAGE_KEY } from './fengshui-store';
import { decodeSingleReadings, MAX_STORED_SINGLE_READINGS, SINGLE_READINGS_STORAGE_KEY } from './single-reading-storage';
import { COMPAT_SYSTEMS_STORAGE_KEY, HECAN_STORAGE_KEY } from './system-preference-keys';
import { ROUTER_METHOD_COUNTS_KEY, ROUTER_SETTINGS_STORAGE_KEY } from '../../router-model/local-preferences';
import { DAILY_HEXAGRAM_STORAGE_KEY, FORTUNE_REPORT_STORAGE_KEY, mergeFortuneReports, sanitizeFortuneReports } from './fortune-storage';
import { applyWorkspaceTheme, applyWuxingColorMode, BACKUP_SETTINGS_RESTORED_EVENT, DISPLAY_THEME_MODE_STORAGE_KEY, DRAWER_PINNED_STORAGE_KEY, initSavedDisplayThemeMode, readWorkspacePreferences, WORKSPACE_PREFERENCES_STORAGE_KEY, } from './workspace-preferences';
import { loadExternalAiQuickJumpSettings } from '../external-ai-share';
import {
  decodeExternalAiQuickJumpSettings, encodeExternalAiQuickJumpSettings, EXTERNAL_AI_JUMP_CHANGED_EVENT, EXTERNAL_AI_JUMP_STORAGE_KEY,
} from '../external-ai-share-codec';
import { AGENT_ACTIVE_SESSION_KEY, AGENT_SESSIONS_STORAGE_KEY } from '../web-agent-session-store';
import { mergeAgentSessions } from '../web-agent-backup';
import { GLOBAL_RULES_STORAGE_KEY, normalizeGlobalRules, notifyGlobalRulesChanged } from '../web-settings';
import { CASES_STORE_EVENT, HISTORY_RECORDS_EVENT, persistCompatibilityRecords, readStoredPersonalCaseRows, writePersonalCaseRows } from './cases-store';
import { ACTIVE_CASE_ID_STORAGE_KEY, COMPATIBILITY_RECORDS_STORAGE_KEY, DIVINATION_RECORDS_STORAGE_KEY, MAX_COMPATIBILITY_RECORDS, MAX_PERSONAL_CASES, caseRowId, decodePersonalCase, mergeArrayById, parseJsonArray, planArchiveMerge } from './case-codec';
import { getHistoryLocalStorage, readLocalValueStrict, writeLocalValue } from './history-tx';
import { warnDev } from '../../lib/dev-log';
import { expectsFloorPlanImage } from './floor-plan-backup';
import { BACKUP_ARRAY_KEYS, BACKUP_OBJECT_KEYS, BACKUP_SCALAR_KEYS, compatibilityArchive, decodeArchiveRows, emptyImportSummary, isSafeRouterMethodCountKey, parseBackupArray, parseBackupObject, personalArchive, readBackupObject, readIncomingArray, validateStructuredSetting, type LocalDataImportSummary } from './backup-validation';

type StructuredSettingMergeContext = {
  key: string;
  parsed: Record<string, unknown>;
  storage: Storage;
  summary: LocalDataImportSummary;
  restoredImages?: ReadonlyMap<string, string | null>;
};
type StructuredSettingMergeResult =
  | { skip: true }
  | { skip?: false; value: string; rules?: ReturnType<typeof normalizeGlobalRules> };

const STRUCTURED_SETTING_MERGERS: Readonly<Record<string, (ctx: StructuredSettingMergeContext) => StructuredSettingMergeResult>> = {
  [GLOBAL_RULES_STORAGE_KEY]: ({ parsed }) => {
    const rules = normalizeGlobalRules(parsed);
    return { value: JSON.stringify(rules), rules };
  },
  [EXTERNAL_AI_JUMP_STORAGE_KEY]: ({ parsed }) => {
    const settings = decodeExternalAiQuickJumpSettings(parsed, true);
    if (!settings) throw new Error();
    return { value: JSON.stringify(encodeExternalAiQuickJumpSettings(settings)) };
  },
  [FORTUNE_REPORT_STORAGE_KEY]: ({ key, parsed, storage, summary }) => {
    const reports = sanitizeFortuneReports(parsed);
    if (Object.keys(reports).length < Object.keys(parsed).length) summary.failedItems.push(key);
    const current = readBackupObject(key, storage);
    const local = current ? sanitizeFortuneReports(current) : {};
    const merged = mergeFortuneReports(local, reports);
    return merged.changed ? { value: JSON.stringify(merged.reports) } : { skip: true };
  },
  [PROFILES_STORAGE_KEY]: ({ key, parsed, storage, summary, restoredImages }) => {
    const incoming = decodeHouseProfilesStore(parsed)!;
    const current = readBackupObject(key, storage);
    const local = current && decodeHouseProfilesStore(current);
    if (current && (!local || local.readFailed)) throw new Error();
    const byId = new Map(local?.profiles.map((profile) => [profile.id, profile]));
    for (const profile of incoming.profiles) {
      const existing = byId.get(profile.id);
      const imageId = restoredImages?.get(profile.id);
      if (imageId === null || (!restoredImages && !existing && expectsFloorPlanImage(profile))) {
        summary.floorPlanImagesMissing++;
      }
      if (imageId || !existing) {
        const owner = existing ?? profile;
        byId.set(profile.id, { ...owner, floorPlan: { ...owner.floorPlan, imageId: imageId ?? '' } });
      }
    }
    return { value: JSON.stringify({ ...incoming, activeId: local?.activeId ?? incoming.activeId, profiles: [...byId.values()] }) };
  },
  [DAILY_HEXAGRAM_STORAGE_KEY]: ({ key, parsed, storage }) => {
    const local = readBackupObject(key, storage);
    const clean = {
      date: String(parsed.date),
      name: String(parsed.name).trim(),
      promptText: String(parsed.promptText),
      drawnAt: Number(parsed.drawnAt),
    };
    return local && validateStructuredSetting(key, local) && String(local.date) >= clean.date
      ? { skip: true }
      : { value: JSON.stringify(clean) };
  },
  [WORKSPACE_PREFERENCES_STORAGE_KEY]: ({ parsed }) => {
    const allowed = [
      'theme', 'defaultChartFeature', 'defaultDivinationFeature',
      'shenshaSortMode', 'shenshaLabelMode', 'wuxingColorMode',
      'tenGodDisplayMode', 'baziDefaultColumns',
    ] as const;
    const clean: Record<string, unknown> = {};
    for (const field of allowed) {
      if (Object.hasOwn(parsed, field) && parsed[field] !== undefined) clean[field] = parsed[field];
    }
    return { value: JSON.stringify(clean) };
  },
  [ROUTER_SETTINGS_STORAGE_KEY]: ({ parsed }) => {
    const allowed = [
      'preferredChart', 'preferredDivination', 'disabledMethods',
      'traditionPref', 'preferenceWeight', 'learnFromHistory',
    ] as const;
    const clean: Record<string, unknown> = {};
    for (const field of allowed) {
      if (Object.hasOwn(parsed, field) && parsed[field] !== undefined) {
        clean[field] = field === 'disabledMethods' && Array.isArray(parsed[field])
          ? parsed[field].slice(0, 120)
          : parsed[field];
      }
    }
    return { value: JSON.stringify(clean) };
  },
  [ROUTER_METHOD_COUNTS_KEY]: ({ key, parsed, storage }) => {
    const current = readBackupObject(key, storage) ?? { counts: {}, updatedAt: '' };
    if (!validateStructuredSetting(key, current)) throw new Error();
    const counts: Record<string, number> = Object.create(null) as Record<string, number>;
    for (const [method, count] of Object.entries(current.counts as Record<string, number>)) {
      if (isSafeRouterMethodCountKey(method)) counts[method] = count;
    }
    for (const [method, count] of Object.entries(parsed.counts as Record<string, number>)) {
      if (!isSafeRouterMethodCountKey(method)) continue;
      counts[method] = Math.max(Object.hasOwn(counts, method) ? counts[method]! : 0, count);
    }
    const mergedCounts: Record<string, number> = {};
    for (const [method, count] of Object.entries(counts)) {
      Object.defineProperty(mergedCounts, method, { value: count, enumerable: true, configurable: true });
    }
    return { value: JSON.stringify({ counts: mergedCounts, updatedAt: [current.updatedAt, parsed.updatedAt].sort().at(-1) }) };
  },
};

export function restoreLocalItems(
  incomingItems: Record<string, unknown>, storage: Storage, preflight = false,
  restoredImages?: ReadonlyMap<string, string | null>,
): LocalDataImportSummary {
  const restoresCurrentStorage = storage === getHistoryLocalStorage();
  const restoredSettings = new Set<string>();
  const summary = emptyImportSummary();

  for (const key of BACKUP_ARRAY_KEYS) {
    if (key === DIVINATION_RECORDS_STORAGE_KEY || !Object.hasOwn(incomingItems, key)) continue;
    const incomingList = readIncomingArray(incomingItems[key]);
    if (!incomingList) {
      summary.failedItems.push(key);
      continue;
    }
    if (!incomingList.length) continue;
    try {
      const existingRaw = readLocalValueStrict(key, storage);
      const existingList = parseBackupArray(key, existingRaw);
      if (key === SINGLE_READINGS_STORAGE_KEY) {
        const readings = decodeSingleReadings(incomingList);
        const live = decodeSingleReadings(existingList);
        const byKey = new Map(live.map((item) => [item.key, item]));
        const skipped = new Set<string>();
        for (const reading of readings) {
          const previous = byKey.get(reading.key);
          if (!previous && byKey.size >= MAX_STORED_SINGLE_READINGS) {
            skipped.add(reading.key);
            continue;
          }
          if (!previous || (Date.parse(reading.updatedAt) || 0) > (Date.parse(previous.updatedAt) || 0)) {
            byKey.set(reading.key, reading);
          }
        }
        summary.singleReadingsSkippedCapacity = skipped.size;
        const merged = [...existingList.filter((item) => decodeSingleReadings([item]).length === 0), ...byKey.values()];
        if (readings.length !== incomingList.length || !writeLocalValue(key, JSON.stringify(merged), storage)) {
          summary.failedItems.push(key);
        }
        continue;
      }
      if (key === AGENT_SESSIONS_STORAGE_KEY) {
        const result = mergeAgentSessions(incomingList, storage);
        summary.chatSessionsAdded = result.added;
        if (result.failed) summary.failedItems.push(key);
        continue;
      }
      if (key === COMPATIBILITY_RECORDS_STORAGE_KEY) {
        const incoming = decodeArchiveRows(compatibilityArchive, incomingList, summary);
        const initialIds = new Set(existingList.map(caseRowId).filter(Boolean));
        const { added, invalid } = persistCompatibilityRecords((live, _before, retained) => {
          // IDs present when the import started (including undecodable rows) were already duplicates, even if since deleted.
          const retainedIds = new Set(retained.map(caseRowId).filter(Boolean));
          const additions = incoming.filter(({ id }) => !initialIds.has(id) && !retainedIds.has(id));
          const { merged, added, invalid } = mergeArrayById([...live, ...retained], additions, MAX_COMPATIBILITY_RECORDS);
          const records = added ? [...merged.slice(0, live.length), ...merged.slice(live.length + retained.length)] : undefined;
          return { records, value: { added, invalid } };
        }, storage, existingRaw);
        if (invalid || incoming.length < incomingList.length) summary.failedItems.push(key);
        summary.compatibilityAdded = added;
      } else {
        const incoming = decodeArchiveRows(personalArchive, incomingList, summary);
        const existing = readStoredPersonalCaseRows(storage, {});
        const { merged, invalidRows, skippedCapacity } = planArchiveMerge(existing, incoming, MAX_PERSONAL_CASES);
        const added = merged.slice(existing.length).flatMap((row) => decodePersonalCase(row) ?? []);
        summary.personalCasesSkippedCapacity = skippedCapacity;
        const saved = !added.length || writePersonalCaseRows([...existing, ...added], storage, existingRaw, {
          disallowImplicitEviction: true,
        });
        if (invalidRows || skippedCapacity || incoming.length < incomingList.length || !saved) summary.failedItems.push(key);
        if (saved) summary.personalCasesAdded = added.length;
      }
    } catch (error) {
      warnDev('data-backup', `恢复本地备份记录失败（${key}）`, error);
      summary.failedItems.push(key);
    }
  }

  for (const key of BACKUP_SCALAR_KEYS) {
    if (!Object.hasOwn(incomingItems, key)) continue;
    try {
      const rawValue = incomingItems[key];
      if (typeof rawValue !== 'string') throw new Error();
      if (key === ACTIVE_CASE_ID_STORAGE_KEY && rawValue !== 'temporary' &&
        !readStoredPersonalCaseRows(storage, {}).some((row) => decodePersonalCase(row)?.id === rawValue)) {
        throw new Error();
      }
      if ((key === DISPLAY_THEME_MODE_STORAGE_KEY && rawValue !== 'auto' && rawValue !== 'light' && rawValue !== 'dark') ||
          (key === DRAWER_PINNED_STORAGE_KEY && rawValue !== '0' && rawValue !== '1') ||
          (key === AGENT_ACTIVE_SESSION_KEY && (!rawValue.trim() || !(() => {
            const rawSessions = readLocalValueStrict(AGENT_SESSIONS_STORAGE_KEY, storage);
            const sessions = rawSessions ? parseJsonArray(rawSessions) : null;
            return Boolean(sessions?.some((row) => row && typeof row === 'object' && (row as { id?: unknown }).id === rawValue));
          })()))) throw new Error();

      let value = rawValue;
      let rules: ReturnType<typeof normalizeGlobalRules> | undefined;
      if ((key === COMPAT_SYSTEMS_STORAGE_KEY || key === HECAN_STORAGE_KEY) &&
          !parseJsonArray(rawValue)?.every((system) => typeof system === 'string')) throw new Error();
      if (BACKUP_OBJECT_KEYS.has(key)) {
        const parsed = parseBackupObject(key, rawValue);
        if (!validateStructuredSetting(key, parsed)) throw new Error();
        const merger = STRUCTURED_SETTING_MERGERS[key];
        if (merger) {
          const outcome = merger({ key, parsed, storage, summary, restoredImages });
          if (outcome.skip) continue;
          value = outcome.value;
          rules = outcome.rules;
        }
      }
      if (!writeLocalValue(key, value, storage)) throw new Error();
      restoredSettings.add(key);
      summary.settingsRestored++;
      if (rules && restoresCurrentStorage) notifyGlobalRulesChanged(rules);
    } catch (error) {
      warnDev('data-backup', `恢复工作台设置失败（${key}）`, error);
      if (!summary.failedItems.includes(key)) summary.failedItems.push(key);
    }
  }

  if (!preflight && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    if (restoresCurrentStorage && restoredSettings.size) {
      if (typeof document !== 'undefined') {
        if (restoredSettings.has(DISPLAY_THEME_MODE_STORAGE_KEY)) initSavedDisplayThemeMode();
        if (restoredSettings.has(WORKSPACE_PREFERENCES_STORAGE_KEY)) {
          const prefs = readWorkspacePreferences();
          applyWuxingColorMode(prefs.wuxingColorMode);
          applyWorkspaceTheme(prefs.theme);
        }
      }
      if (restoredSettings.has(EXTERNAL_AI_JUMP_STORAGE_KEY)) {
        window.dispatchEvent(new CustomEvent(EXTERNAL_AI_JUMP_CHANGED_EVENT, {
          detail: loadExternalAiQuickJumpSettings(storage),
        }));
      }
      window.dispatchEvent(new CustomEvent(BACKUP_SETTINGS_RESTORED_EVENT, { detail: restoredSettings }));
    }
    window.dispatchEvent(new Event(CASES_STORE_EVENT));
    window.dispatchEvent(new Event(HISTORY_RECORDS_EVENT));
  }

  return summary;
}
