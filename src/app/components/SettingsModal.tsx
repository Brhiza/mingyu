import { onStorageChange } from '../../web/browser-storage';
import * as React from 'react';
import { ChunkErrorBoundary } from './WorkspaceSkeleton';
import {
  EXTERNAL_AI_JUMP_CHANGED_EVENT,
  EXTERNAL_AI_JUMP_STORAGE_KEY,
  loadExternalAiQuickJumpSettings,
  type ExternalAiQuickJumpSettings,
} from '../../web/external-ai-share';
import type { BirthPlaceModalController } from '../contexts/WorkspaceModalContext';
import {
  getAssetOrigin,
  getRemoteSkins,
  loadAssetManifest,
  REMOTE_SKINS_LOADED_EVENT,
} from '../../web/remote-assets';
import {
  applyPromptPresetToSettings,
  DEFAULT_GLOBAL_RULES,
  detectPromptPreset,
  GLOBAL_RULES_STORAGE_KEY,
  loadGlobalRules,
  normalizeGlobalRules,
  persistSettingsBatch,
  withSettingsWriteLock,
  type GlobalRulesSettings,
  type PromptPresetId,
} from '../../web/web-settings';
import { isOverseasZone } from '../../web/global-time';
import { warnDev } from '../../lib/dev-log';
import { subscribeDisplayThemeMode, subscribeSavedWorkspacePreferences } from '../hooks/useWorkspacePreferences';
import {
  applyStoredDisplayThemeMode,
  BACKUP_SETTINGS_RESTORED_EVENT,
  DISPLAY_THEME_MODE_STORAGE_KEY,
  getDisplayThemePreference,
  readWorkspacePreferences,
  WORKSPACE_PREFERENCES_STORAGE_KEY,
  type DisplayThemePreference,
  type WorkspacePreferences,
} from '../workspace-catalog';
import { SettingsAiTab } from './settings/SettingsAiTab';
import { SettingsPromptTab } from './settings/SettingsPromptTab';
import { SettingsTimeTab } from './settings/SettingsTimeTab';
import { SettingsSchoolTab } from './settings/SettingsSchoolTab';
import { SettingsAboutTab } from './settings/SettingsAboutTab';
import type { SettingsDataTabProps } from './settings/SettingsDataTab';
import { SettingsGeneralTab } from './settings/SettingsGeneralTab';

import { renderSettingsDialog } from './settings/SettingsDialogLayout';
import { castingPreset, mergeRulesDraft, mergeSettingsFields, readSettingsDraft, refreshSettingsDraft, sameSetting, settingsSaveError } from './settings/settings-drafts';

export type SettingsPageId = 'general' | 'ai' | 'prompt' | 'time-casting' | 'calendar-school' | 'data' | 'about';

export interface SettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  closeHandlerRef?: React.RefObject<(() => void) | null>;
  initialTab?: SettingsPageId;
  preferences: WorkspacePreferences;
  birthPlaceModal: BirthPlaceModalController;
  onSaveAll: (nextPrefs: WorkspacePreferences, nextRules: GlobalRulesSettings) => void;
  onOpenAiConnect: () => void;
  onInstallPwa?: () => void;
}

type SettingsEdits<T> = { baseline: T; draft: T };

const sameSnapshot = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function commitPendingWrite(work: () => void, onError: (error: unknown) => void) {
  try {
    const result = withSettingsWriteLock(work);
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      void Promise.resolve(result).catch(onError);
    }
  } catch (error) {
    onError(error);
  }
}

function useSyncedSettingsDraft<T>(load: () => T) {
  const [edits, setEdits] = React.useState<SettingsEdits<T>>(() => readSettingsDraft(load));
  const ref = React.useRef(edits);
  ref.current = edits;
  const apply = React.useCallback((updater: (prev: SettingsEdits<T>) => SettingsEdits<T>) => {
    const next = updater(ref.current);
    ref.current = next;
    setEdits(next);
    return next;
  }, []);
  return [edits, ref, apply] as const;
}

const createSettingsDataTabLazy = () => React.lazy(() => import('./settings/SettingsDataTab')
  .then(({ SettingsDataTab }) => ({ default: SettingsDataTab })));
let SettingsDataTabLazy: ReturnType<typeof createSettingsDataTabLazy> | undefined;

function SettingsDataSection(props: SettingsDataTabProps) {
  const DataTab = (SettingsDataTabLazy ??= createSettingsDataTabLazy());
  return (
    <ChunkErrorBoundary resetKey="settings-data">
      <React.Suspense fallback={<div role="status" aria-label="正在加载应用与数据" className="grid gap-3 py-1"><div className="ws-skeleton-block h-11 w-full" /><div className="ws-skeleton-block h-28 w-full" /></div>}>
        <DataTab {...props} />
      </React.Suspense>
    </ChunkErrorBoundary>
  );
}

export function SettingsModal({
  open,
  onOpenChange,
  closeHandlerRef,
  initialTab,
  preferences,
  birthPlaceModal,
  onSaveAll,
  onOpenAiConnect,
  onInstallPwa,
}: SettingsModalProps) {
  const [activePage, setActivePage] = React.useState<SettingsPageId>(initialTab ?? 'general');
  const [preferenceEdits, preferenceEditsRef, applyPreferenceEdits] = useSyncedSettingsDraft(() => preferences);
  const [ruleEdits, ruleEditsRef, applyRuleEdits] = useSyncedSettingsDraft(loadGlobalRules);
  const { draft } = preferenceEdits;
  const { draft: rulesDraft } = ruleEdits;
  const syncRulesDraft = React.useCallback((latest: GlobalRulesSettings) => {
    applyRuleEdits((prev) => refreshSettingsDraft(prev, latest));
  }, [applyRuleEdits]);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [colorScheme, setColorScheme] = React.useState(getDisplayThemePreference);
  const contentScrollRef = React.useRef<HTMLDivElement | null>(null);
  const [remoteSkins, setRemoteSkins] = React.useState(getRemoteSkins);
  const [quickJumpEdits, quickJumpEditsRef, applyQuickJumpEdits] = useSyncedSettingsDraft(loadExternalAiQuickJumpSettings);
  const { draft: quickJumpDraft } = quickJumpEdits;
  const hasRemoteAssets = Boolean(getAssetOrigin());

  React.useEffect(() => onStorageChange(false, [REMOTE_SKINS_LOADED_EVENT],
    () => setRemoteSkins([...getRemoteSkins()])), []);

  React.useLayoutEffect(() => {
    if (!open) return;
    setActivePage(initialTab ?? 'general');
    applyPreferenceEdits(() => readSettingsDraft(() => preferences));
    applyRuleEdits(() => readSettingsDraft(loadGlobalRules));
    applyQuickJumpEdits(() => readSettingsDraft(loadExternalAiQuickJumpSettings));
    setSaveError(null);
  }, [open, initialTab]);
  React.useEffect(() => {
    if (!open || !hasRemoteAssets || getRemoteSkins().length) return;
    void loadAssetManifest().catch(error => warnDev('SettingsModal', '加载远程皮肤配置失败', error));
  }, [open, hasRemoteAssets]);

  React.useLayoutEffect(() => {
    if (!open) return;
    const unsubscribePreferences = subscribeSavedWorkspacePreferences((next, _previous, restored) => {
      applyPreferenceEdits((prev) => restored ? { baseline: next, draft: next } : refreshSettingsDraft(prev, next));
    });
    const unsubscribeThemeMode = subscribeDisplayThemeMode(() => setColorScheme(getDisplayThemePreference()));
    const onSettingsRestored = (event: Event) => {
      const keys = (event as CustomEvent<ReadonlySet<string>>).detail;
      if (keys.has(GLOBAL_RULES_STORAGE_KEY)) syncRulesDraft(loadGlobalRules());
      if (keys.has(EXTERNAL_AI_JUMP_STORAGE_KEY)) {
        const latest = loadExternalAiQuickJumpSettings();
        applyQuickJumpEdits((prev) => refreshSettingsDraft(prev, latest));
      }
    };
    window.addEventListener(BACKUP_SETTINGS_RESTORED_EVENT, onSettingsRestored);
    return () => {
      unsubscribePreferences();
      unsubscribeThemeMode();
      window.removeEventListener(BACKUP_SETTINGS_RESTORED_EVENT, onSettingsRestored);
    };
  }, [open]);

  const handleClose = React.useCallback(() => {
    onOpenChange(false);
  }, [onOpenChange]);

  React.useLayoutEffect(() => {
    if (!open || !closeHandlerRef) return;
    closeHandlerRef.current = handleClose;
    return () => { closeHandlerRef.current = null; };
  }, [open, closeHandlerRef, handleClose]);

  const changeScheme = (next: DisplayThemePreference) => {
    commitPendingWrite(() => {
      persistSettingsBatch([[DISPLAY_THEME_MODE_STORAGE_KEY, next]]);
      applyStoredDisplayThemeMode(next);
      setColorScheme(next);
      setSaveError(null);
    }, (error) => setSaveError(settingsSaveError(error)));
  };

  const commitAllDrafts = React.useCallback(() => {
    commitPendingWrite(() => {
      const latestPrefs = readWorkspacePreferences();
      const latestRules = loadGlobalRules();
      const previousRulesJson = JSON.stringify(latestRules);
      const latestQuickJump = loadExternalAiQuickJumpSettings();
      const prefsSnapshot = preferenceEditsRef.current.draft;
      const rulesSnapshot = ruleEditsRef.current.draft;
      const quickJumpSnapshot = quickJumpEditsRef.current.draft;

      const mergedPrefs = mergeSettingsFields(preferenceEditsRef.current.baseline, prefsSnapshot, latestPrefs);
      // mergeRulesDraft mutates latestRules in place, so compare against previousRulesJson captured beforehand.
      const mergedRules = normalizeGlobalRules(mergeRulesDraft(ruleEditsRef.current.baseline, rulesSnapshot, latestRules));
      const mergedQuickJump = mergeSettingsFields(quickJumpEditsRef.current.baseline, quickJumpSnapshot, latestQuickJump);

      const prefsChanged = (Object.keys(mergedPrefs) as (keyof WorkspacePreferences)[])
        .some((key) => !sameSetting(mergedPrefs[key], latestPrefs[key]));
      const rulesChanged = JSON.stringify(mergedRules) !== previousRulesJson;
      const quickJumpChanged = (['enabled', 'clients'] as const)
        .some((key) => !sameSetting(mergedQuickJump[key], latestQuickJump[key]));

      const writes: Array<readonly [string, string]> = [];
      if (prefsChanged) writes.push([WORKSPACE_PREFERENCES_STORAGE_KEY, JSON.stringify(mergedPrefs)]);
      if (rulesChanged) writes.push([GLOBAL_RULES_STORAGE_KEY, JSON.stringify(mergedRules)]);
      if (quickJumpChanged) writes.push([EXTERNAL_AI_JUMP_STORAGE_KEY, JSON.stringify(mergedQuickJump)]);
      if (writes.length > 0) persistSettingsBatch(writes);

      applyPreferenceEdits((prev) => ({
        baseline: mergedPrefs,
        draft: sameSnapshot(prev.draft, prefsSnapshot) ? mergedPrefs : prev.draft,
      }));
      applyRuleEdits((prev) => ({
        baseline: mergedRules,
        draft: sameSnapshot(prev.draft, rulesSnapshot) ? mergedRules : prev.draft,
      }));
      applyQuickJumpEdits((prev) => ({
        baseline: mergedQuickJump,
        draft: sameSnapshot(prev.draft, quickJumpSnapshot) ? mergedQuickJump : prev.draft,
      }));

      if (prefsChanged || rulesChanged) {
        onSaveAll(mergedPrefs, mergedRules);
      }
      if (quickJumpChanged) {
        window.dispatchEvent(new CustomEvent(EXTERNAL_AI_JUMP_CHANGED_EVENT, { detail: loadExternalAiQuickJumpSettings() }));
      }
      setSaveError(null);
    }, (error) => setSaveError(settingsSaveError(error)));
  }, [applyPreferenceEdits, applyQuickJumpEdits, applyRuleEdits, onSaveAll, preferenceEditsRef, quickJumpEditsRef, ruleEditsRef]);

  const setDraft: React.Dispatch<React.SetStateAction<WorkspacePreferences>> = (next) => {
    applyPreferenceEdits((previous) => ({
      ...previous,
      draft: typeof next === 'function' ? next(previous.draft) : next,
    }));
    commitAllDrafts();
  };

  const setQuickJumpDraft: React.Dispatch<React.SetStateAction<ExternalAiQuickJumpSettings>> = (next) => {
    applyQuickJumpEdits((previous) => ({
      ...previous,
      draft: typeof next === 'function' ? next(previous.draft) : next,
    }));
    commitAllDrafts();
  };

  const updateRulesAndCommit = (updater: (previous: GlobalRulesSettings) => GlobalRulesSettings) => {
    applyRuleEdits((previous) => ({ ...previous, draft: updater(previous.draft) }));
    commitAllDrafts();
  };

  const updateSection = <Group extends keyof GlobalRulesSettings,>(group: Group, patch: Partial<GlobalRulesSettings[Group]>) =>
    updateRulesAndCommit((previous) => ({ ...previous, [group]: { ...previous[group], ...patch } }));

  const updateSectionField = (group: keyof GlobalRulesSettings, key: string, value: unknown) =>
    updateSection(group, { [key]: value });

  const updatePromptField = <K extends keyof GlobalRulesSettings['prompt']>(
    key: K,
    value: GlobalRulesSettings['prompt'][K],
  ) => {
    updateRulesAndCommit((prev) => {
      const nextPrompt = { ...prev.prompt, [key]: value };
      nextPrompt.preset = detectPromptPreset(nextPrompt);
      return { ...prev, prompt: nextPrompt };
    });
  };

  const applyPromptPreset = (preset: Exclude<PromptPresetId, 'custom'>) =>
    updateRulesAndCommit((prev) => ({ ...prev, prompt: applyPromptPresetToSettings(prev.prompt, preset) }));

  const resetRules = () => updateRulesAndCommit(() => structuredClone(DEFAULT_GLOBAL_RULES));
  const openPage = (page: SettingsPageId) => {
    setActivePage(page);
    contentScrollRef.current?.scrollTo({ top: 0 });
  };
  const content = {
    general: <SettingsGeneralTab draft={draft} setDraft={setDraft} colorScheme={colorScheme}
      onChangeScheme={changeScheme} remoteSkins={remoteSkins} />,
    ai: <SettingsAiTab open={open} quickJumpDraft={quickJumpDraft} setQuickJumpDraft={setQuickJumpDraft}
      onCloseModal={handleClose} onOpenAiConnect={onOpenAiConnect} />,
    prompt: <SettingsPromptTab rulesDraft={rulesDraft} onApplyPreset={applyPromptPreset} onUpdatePromptField={updatePromptField} />,
    'time-casting': <SettingsTimeTab rulesDraft={rulesDraft} birthPlaceModal={birthPlaceModal}
      onUpdateTimeRule={(key, value) => updateSectionField('time', key, value)}
      onUpdateCastingRule={(key, value) => updateSectionField('casting', key, value)}
      onApplyCastingPreset={(mode) => updateSection('casting', castingPreset(mode))}
      onUpdateDefaultPlace={({ displayName, longitude, latitude, timezone, timeZoneId, isOverseas }) => {
        const nextOverseas = Boolean(isOverseas || isOverseasZone({ timezone, timeZoneId }));
        updateSection('time', {
          defaultTimeRegion: nextOverseas ? 'overseas' : 'domestic',
          defaultPlaceDisplayName: displayName,
          defaultPlaceLongitude: longitude,
          defaultPlaceLatitude: latitude,
          defaultPlaceTimezone: timezone ?? 8,
          defaultPlaceTimeZoneId: timeZoneId ?? '',
          defaultTimeStandard: 'true-solar',
          defaultBirthUseTrueSolar: true,
        });
      }} />,
    'calendar-school': <SettingsSchoolTab rulesDraft={rulesDraft} onUpdateSectionField={updateSectionField} />,
    data: <SettingsDataSection open={open} hasRemoteAssets={hasRemoteAssets} onRulesRestored={syncRulesDraft}
      onInstallPwa={onInstallPwa && (() => { handleClose(); onInstallPwa(); })} />,
    about: <SettingsAboutTab />,
  }[activePage];

  return renderSettingsDialog({
    open, activePage, onPageChange: openPage, onClose: handleClose, onReset: resetRules,
    saveError, content, contentScrollRef,
  });
}
