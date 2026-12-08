import { onStorageChange } from '../../web/browser-storage';
import * as React from 'react';
import {
  EXTERNAL_AI_JUMP_CHANGED_EVENT,
  EXTERNAL_AI_JUMP_STORAGE_KEY,
  loadExternalAiQuickJumpSettings,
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
import { warnDev } from '../../lib/dev-log';
import { subscribeDisplayThemeMode, subscribeSavedWorkspacePreferences } from '../hooks/useWorkspacePreferences';
import {
  applyStoredDisplayThemeMode,
  applyWorkspaceTheme,
  BACKUP_SETTINGS_RESTORED_EVENT,
  DISPLAY_THEME_MODE_STORAGE_KEY,
  getDisplayThemeMode,
  readWorkspacePreferences,
  WORKSPACE_PREFERENCES_STORAGE_KEY,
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

function useSettingsDraft<T>(load: () => T) {
  const [edits, setEdits] = React.useState(() => readSettingsDraft(load));
  const update = (next: React.SetStateAction<T>) => {
    setEdits((previous) => ({
      ...previous,
      draft: typeof next === 'function' ? (next as (draft: T) => T)(previous.draft) : next,
    }));
  };
  return [edits, setEdits, update] as const;
}

function SettingsDataSection(props: SettingsDataTabProps) {
  const [DataTab] = React.useState(() => React.lazy(() => import('./settings/SettingsDataTab')
    .then(({ SettingsDataTab }) => ({ default: SettingsDataTab }))));
  return <React.Suspense fallback={<div role="status" aria-label="正在加载应用与数据" className="grid gap-3 py-1"><div className="ws-skeleton-block h-11 w-full" /><div className="ws-skeleton-block h-28 w-full" /></div>}><DataTab {...props} /></React.Suspense>;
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
  const [preferenceEdits, setPreferenceEdits, setDraft] = useSettingsDraft(() => preferences);
  const [ruleEdits, setRuleEdits, setRulesDraft] = useSettingsDraft(loadGlobalRules);
  const { draft } = preferenceEdits;
  const { draft: rulesDraft } = ruleEdits;
  const syncRulesDraft = (latest: GlobalRulesSettings) => setRuleEdits((prev) => refreshSettingsDraft(prev, latest));
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const savingRef = React.useRef(false);
  const [colorScheme, setColorScheme] = React.useState(getDisplayThemeMode);
  const didSaveRef = React.useRef(false);
  const savedThemeRef = React.useRef(preferences.theme);
  const contentScrollRef = React.useRef<HTMLDivElement | null>(null);
  const [remoteSkins, setRemoteSkins] = React.useState(getRemoteSkins);
  const [quickJumpEdits, setQuickJumpEdits, setQuickJumpDraft] = useSettingsDraft(loadExternalAiQuickJumpSettings);
  const { draft: quickJumpDraft } = quickJumpEdits;
  const hasRemoteAssets = Boolean(getAssetOrigin());

  React.useEffect(() => onStorageChange(false, [REMOTE_SKINS_LOADED_EVENT],
    () => setRemoteSkins([...getRemoteSkins()])), []);

  React.useLayoutEffect(() => {
    if (!open) return;
    savedThemeRef.current = preferences.theme;
    setActivePage(initialTab ?? 'general');
    setPreferenceEdits(readSettingsDraft(() => preferences));
    setRuleEdits(readSettingsDraft(loadGlobalRules));
    setQuickJumpEdits(readSettingsDraft(loadExternalAiQuickJumpSettings));
    setSaveError(null);
  }, [open, initialTab]);
  React.useEffect(() => {
    if (!open || !hasRemoteAssets || getRemoteSkins().length) return;
    void loadAssetManifest().catch(error => warnDev('SettingsModal', '加载远程皮肤配置失败', error));
  }, [open, hasRemoteAssets]);

  React.useLayoutEffect(() => {
    if (!open) return;
    const unsubscribePreferences = subscribeSavedWorkspacePreferences((next, _previous, restored) => {
      savedThemeRef.current = next.theme;
      setPreferenceEdits((prev) => restored ? { baseline: next, draft: next } : refreshSettingsDraft(prev, next));
    });
    const unsubscribeThemeMode = subscribeDisplayThemeMode(() => setColorScheme(getDisplayThemeMode()));
    const onSettingsRestored = (event: Event) => {
      const keys = (event as CustomEvent<ReadonlySet<string>>).detail;
      if (keys.has(GLOBAL_RULES_STORAGE_KEY)) syncRulesDraft(loadGlobalRules());
      if (keys.has(EXTERNAL_AI_JUMP_STORAGE_KEY)) {
        const latest = loadExternalAiQuickJumpSettings();
        setQuickJumpEdits((prev) => refreshSettingsDraft(prev, latest));
      }
    };
    window.addEventListener(BACKUP_SETTINGS_RESTORED_EVENT, onSettingsRestored);
    return () => {
      unsubscribePreferences();
      unsubscribeThemeMode();
      window.removeEventListener(BACKUP_SETTINGS_RESTORED_EVENT, onSettingsRestored);
    };
  }, [open]);

  const restoreSavedTheme = React.useCallback(() => {
    const activeTheme = document.documentElement.getAttribute('data-accent-theme') ?? 'blossom';
    if (!didSaveRef.current && activeTheme !== savedThemeRef.current) {
      applyWorkspaceTheme(savedThemeRef.current);
    }
  }, []);

  React.useLayoutEffect(() => {
    if (!open) return;
    didSaveRef.current = false;
    return restoreSavedTheme;
  }, [open, restoreSavedTheme]);

  const handleClose = React.useCallback(() => {
    if (savingRef.current) return;
    restoreSavedTheme();
    onOpenChange(false);
  }, [onOpenChange, restoreSavedTheme]);

  React.useLayoutEffect(() => {
    if (!open || !closeHandlerRef) return;
    closeHandlerRef.current = handleClose;
    return () => { closeHandlerRef.current = null; };
  }, [open, closeHandlerRef, handleClose]);

  const saveSettings = async (write: () => void | Promise<void>) => {
    try {
      await write();
      setSaveError(null);
    } catch (error) {
      setSaveError(settingsSaveError(error));
    }
  };

  const toggleScheme = () => saveSettings(async () => {
    const next = colorScheme === 'dark' ? 'light' : 'dark';
    await withSettingsWriteLock(() => {
      persistSettingsBatch([[DISPLAY_THEME_MODE_STORAGE_KEY, next]]);
      applyStoredDisplayThemeMode(next);
      setColorScheme(next);
    });
  });

  const updateSection = <Group extends keyof GlobalRulesSettings,>(group: Group, patch: Partial<GlobalRulesSettings[Group]>) =>
    setRulesDraft((previous) => ({ ...previous, [group]: { ...previous[group], ...patch } }));

  const updateSectionField = (group: keyof GlobalRulesSettings, key: string, value: unknown) =>
    updateSection(group, { [key]: value });

  const updatePromptField = <K extends keyof GlobalRulesSettings['prompt']>(
    key: K,
    value: GlobalRulesSettings['prompt'][K],
  ) => {
    setRulesDraft((prev) => {
      const nextPrompt = { ...prev.prompt, [key]: value };
      nextPrompt.preset = detectPromptPreset(nextPrompt);
      return { ...prev, prompt: nextPrompt };
    });
  };

  const applyPromptPreset = (preset: Exclude<PromptPresetId, 'custom'>) =>
    setRulesDraft((prev) => ({ ...prev, prompt: applyPromptPresetToSettings(prev.prompt, preset) }));

  const handleSave = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const pending = withSettingsWriteLock(() => {
        const nextRules = normalizeGlobalRules(mergeRulesDraft(ruleEdits.baseline, rulesDraft, loadGlobalRules()));
        const nextPrefs = mergeSettingsFields(preferenceEdits.baseline, draft, readWorkspacePreferences());
        const latestQuickJump = loadExternalAiQuickJumpSettings();
        const nextQuickJump = mergeSettingsFields(quickJumpEdits.baseline, quickJumpDraft, latestQuickJump);
        const quickJumpChanged = (['enabled', 'clients'] as const)
          .some((key) => !sameSetting(nextQuickJump[key], latestQuickJump[key]));
        persistSettingsBatch([
          [WORKSPACE_PREFERENCES_STORAGE_KEY, JSON.stringify(nextPrefs)],
          [GLOBAL_RULES_STORAGE_KEY, JSON.stringify(nextRules)],
          ...(quickJumpChanged ? [[EXTERNAL_AI_JUMP_STORAGE_KEY, JSON.stringify(nextQuickJump)] as const] : []),
        ]);
        onSaveAll(nextPrefs, nextRules);
        if (quickJumpChanged) {
          window.dispatchEvent(new CustomEvent(EXTERNAL_AI_JUMP_CHANGED_EVENT, { detail: loadExternalAiQuickJumpSettings() }));
        }
      });
      if (pending) await pending;
      didSaveRef.current = true;
      onOpenChange(false);
    } catch (error) {
      setSaveError(settingsSaveError(error));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const resetRules = () => setRulesDraft(structuredClone(DEFAULT_GLOBAL_RULES));
  const openPage = (page: SettingsPageId) => {
    setActivePage(page);
    contentScrollRef.current?.scrollTo({ top: 0 });
  };
  const content = {
    general: <SettingsGeneralTab draft={draft} setDraft={setDraft} colorScheme={colorScheme}
      onToggleScheme={toggleScheme} remoteSkins={remoteSkins} />,
    ai: <SettingsAiTab open={open} quickJumpDraft={quickJumpDraft} setQuickJumpDraft={setQuickJumpDraft}
      onCloseModal={handleClose} onOpenAiConnect={onOpenAiConnect} />,
    prompt: <SettingsPromptTab rulesDraft={rulesDraft} onApplyPreset={applyPromptPreset} onUpdatePromptField={updatePromptField} />,
    'time-casting': <SettingsTimeTab rulesDraft={rulesDraft} birthPlaceModal={birthPlaceModal}
      onUpdateTimeRule={(key, value) => updateSectionField('time', key, value)}
      onUpdateCastingRule={(key, value) => updateSectionField('casting', key, value)}
      onApplyCastingPreset={(mode) => updateSection('casting', castingPreset(mode))}
      onUpdateDefaultPlace={({ displayName, longitude, latitude }) => updateSection('time', {
        defaultPlaceDisplayName: displayName, defaultPlaceLongitude: longitude, defaultPlaceLatitude: latitude,
      })} />,
    'calendar-school': <SettingsSchoolTab rulesDraft={rulesDraft} onUpdateSectionField={updateSectionField} />,
    data: <SettingsDataSection open={open} hasRemoteAssets={hasRemoteAssets} onRulesRestored={syncRulesDraft}
      onInstallPwa={onInstallPwa && (() => { handleClose(); onInstallPwa(); })} />,
    about: <SettingsAboutTab />,
  }[activePage];

  return renderSettingsDialog({
    open, saving, activePage, onPageChange: openPage, onClose: handleClose, onSave: handleSave, onReset: resetRules,
    saveError, content, contentScrollRef,
  });
}
