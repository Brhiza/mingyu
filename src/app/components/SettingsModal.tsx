import * as React from 'react';
import { BookOpen, Bot, ChevronLeft, Clock, Database, FileText, Info, Palette, RotateCcw } from 'lucide-react';
import {
  EXTERNAL_AI_JUMP_CHANGED_EVENT,
  EXTERNAL_AI_JUMP_STORAGE_KEY,
  loadExternalAiQuickJumpSettings,
  type ExternalAiQuickJumpSettings,
} from '../../external-ai-share';
import type { BirthPlaceModalController } from '../../v2-ui/birth-place-modal';
import {
  getAssetOrigin,
  getRemoteSkins,
  loadAssetManifest,
  type RemoteSkinDefinition,
} from '../../remote-assets';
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
} from '../../web-settings';
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui';
import { warnDev } from '../../lib/dev-log';
import { cn } from '../../lib/utils';
import { subscribeDisplayThemeMode, subscribeSavedWorkspacePreferences } from '../hooks/useWorkspacePreferences';
import {
  applyWorkspaceTheme,
  BACKUP_SETTINGS_RESTORED_EVENT,
  getDisplayThemeMode,
  readWorkspacePreferences,
  setDisplayThemeMode,
  type WorkspacePreferences,
} from '../workspace-catalog';
import { SettingsAboutTab } from './settings/SettingsAboutTab';
import { SettingsAiTab } from './settings/SettingsAiTab';
import type { SettingsDataTabProps } from './settings/SettingsDataTab';
import { SettingsGeneralTab } from './settings/SettingsGeneralTab';
import { SettingsPromptTab } from './settings/SettingsPromptTab';
import { SettingsSchoolTab } from './settings/SettingsSchoolTab';
import { SettingsTimeTab } from './settings/SettingsTimeTab';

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

const SETTINGS_PAGES: ReadonlyArray<{
  id: SettingsPageId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'general', label: '外观与常用', icon: Palette },
  { id: 'ai', label: 'AI 模型', icon: Bot },
  { id: 'prompt', label: '提示词', icon: FileText },
  { id: 'time-casting', label: '时间与起卦', icon: Clock },
  { id: 'calendar-school', label: '历法与流派', icon: BookOpen },
  { id: 'data', label: '应用与数据', icon: Database },
  { id: 'about', label: '关于', icon: Info },
];

// Same storage key used by readWorkspacePreferences and saveWorkspacePreferences.
const WORKSPACE_PREFERENCES_STORAGE_KEY = 'mingyu_workspace_preferences_v5';
const PLACE_FIELDS = ['defaultPlaceDisplayName', 'defaultPlaceLongitude', 'defaultPlaceLatitude'] as const;

class SettingsConflictError extends Error {}

function sameSetting(a: unknown, b: unknown): boolean {
  return Object.is(a, b) || (Array.isArray(a) && Array.isArray(b) && JSON.stringify(a) === JSON.stringify(b));
}

function mergeSettingsFields<T extends object>(
  baseline: T,
  draft: T,
  latest: T,
  atomicFields: readonly (keyof T)[] = [],
): T {
  const merged = { ...latest };
  for (const key of Object.keys(baseline) as (keyof T)[]) {
    const fields = atomicFields.includes(key) ? atomicFields : [key];
    if (fields.every((field) => sameSetting(baseline[field], draft[field]))) continue;
    if (fields.some((field) => !sameSetting(baseline[field], latest[field])) &&
        fields.some((field) => !sameSetting(draft[field], latest[field]))) {
      throw new SettingsConflictError();
    }
    merged[key] = draft[key];
  }
  return merged;
}

function mergeRulesDraft(baseline: GlobalRulesSettings, draft: GlobalRulesSettings): GlobalRulesSettings {
  const latest = loadGlobalRules();
  const mergeGroup = <K extends keyof GlobalRulesSettings>(group: K) => {
    latest[group] = mergeSettingsFields(baseline[group], draft[group], latest[group]);
  };
  for (const group of Object.keys(latest) as (keyof GlobalRulesSettings)[]) {
    if (group !== 'time' && group !== 'prompt') mergeGroup(group);
  }
  latest.time = mergeSettingsFields(baseline.time, draft.time, latest.time, PLACE_FIELDS);
  // The preset is derived from the individual prompt settings.
  latest.prompt = mergeSettingsFields(
    { ...baseline.prompt, preset: latest.prompt.preset },
    { ...draft.prompt, preset: latest.prompt.preset },
    latest.prompt,
  );
  return normalizeGlobalRules(latest);
}

function readSettingsDraft<T>(load: () => T) {
  const baseline = load();
  return { baseline, draft: baseline };
}

function refreshSettingsDraft<T>(edits: { baseline: T; draft: T }, latest: T) {
  return JSON.stringify(edits.baseline) === JSON.stringify(edits.draft)
    ? { baseline: latest, draft: latest }
    : edits;
}

function settingsSaveError(error: unknown): string {
  if (error instanceof SettingsConflictError) {
    return '设置已在其他页面修改，与你的修改有冲突。请重新打开设置，查看最新值后再修改。';
  }
  if (error instanceof AggregateError) {
    return '保存设置失败，部分原设置无法恢复。请检查浏览器存储后重试。';
  }
  return error instanceof Error && error.name === 'QuotaExceededError'
    ? '保存设置失败，浏览器存储空间不足。请释放空间后重试。'
    : '保存设置失败，请检查浏览器存储权限后重试。';
}

function SettingsDataSection(props: SettingsDataTabProps) {
  const [DataTab] = React.useState(() => React.lazy(() =>
    import('./settings/SettingsDataTab').then(({ SettingsDataTab }) => ({ default: SettingsDataTab })),
  ));
  return (
    <React.Suspense fallback={<p role="status">正在加载应用与数据…</p>}>
      <DataTab {...props} />
    </React.Suspense>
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
  const [draft, setDraft] = React.useState<WorkspacePreferences>(() => ({ ...preferences }));
  const preferencesBaseline = React.useRef(preferences);
  const [ruleEdits, setRuleEdits] = React.useState(() => readSettingsDraft(loadGlobalRules));
  const rulesDraft = ruleEdits.draft;
  const setRulesDraft = (update: React.SetStateAction<GlobalRulesSettings>) => {
    setRuleEdits((prev) => ({ ...prev, draft: typeof update === 'function' ? update(prev.draft) : update }));
  };
  const syncRulesDraft = (latest: GlobalRulesSettings) => {
    setRuleEdits((prev) => refreshSettingsDraft(prev, latest));
  };
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const savingRef = React.useRef(false);
  const [colorScheme, setColorScheme] = React.useState<'light' | 'dark'>(() =>
    getDisplayThemeMode(),
  );
  const didSaveRef = React.useRef(false);
  const savedThemeRef = React.useRef(preferences.theme);
  const contentScrollRef = React.useRef<HTMLDivElement | null>(null);
  const [remoteSkins, setRemoteSkins] = React.useState<readonly RemoteSkinDefinition[]>(() =>
    getRemoteSkins(),
  );
  const [quickJumpEdits, setQuickJumpEdits] = React.useState(() => readSettingsDraft(loadExternalAiQuickJumpSettings));
  const quickJumpDraft = quickJumpEdits.draft;
  const setQuickJumpDraft = (update: React.SetStateAction<ExternalAiQuickJumpSettings>) => {
    setQuickJumpEdits((prev) => ({ ...prev, draft: typeof update === 'function' ? update(prev.draft) : update }));
  };
  const hasRemoteAssets = Boolean(getAssetOrigin());

  React.useEffect(() => {
    const onSkinsLoaded = () => setRemoteSkins([...getRemoteSkins()]);
    window.addEventListener('mingyu:remote-skins-loaded', onSkinsLoaded);
    return () => window.removeEventListener('mingyu:remote-skins-loaded', onSkinsLoaded);
  }, []);

  React.useEffect(() => {
    if (open) setActivePage(initialTab ?? 'general');
  }, [open, initialTab]);

  React.useEffect(() => {
    if (!open) return;
    setRuleEdits(readSettingsDraft(loadGlobalRules));
    setSaveError(null);
    setRemoteSkins([...getRemoteSkins()]);
    setQuickJumpEdits(readSettingsDraft(loadExternalAiQuickJumpSettings));
    if (getAssetOrigin() && getRemoteSkins().length === 0) {
      void loadAssetManifest().catch((err) => {
        warnDev('SettingsModal', '加载远程皮肤配置失败', err);
      });
    }
  }, [open, initialTab]);

  React.useLayoutEffect(() => {
    savedThemeRef.current = preferences.theme;
    preferencesBaseline.current = preferences;
    if (open) setDraft({ ...preferences });
  }, [open, initialTab, preferences]);

  React.useLayoutEffect(() => {
    if (!open) return;
    const unsubscribePreferences = subscribeSavedWorkspacePreferences((next) => {
      savedThemeRef.current = next.theme;
      preferencesBaseline.current = next;
      setDraft(next);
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

  const toggleScheme = async () => {
    const next = colorScheme === 'dark' ? 'light' : 'dark';
    try {
      await withSettingsWriteLock(() => {
        persistSettingsBatch([['mingyu-theme-mode', next]]);
        setColorScheme(next);
        setDisplayThemeMode(next);
        setSaveError(null);
      });
    } catch (error) {
      setSaveError(settingsSaveError(error));
    }
  };

  const updateTimeRule = <K extends keyof GlobalRulesSettings['time']>(
    key: K,
    value: GlobalRulesSettings['time'][K],
  ) => {
    setRulesDraft((prev) => ({
      ...prev,
      time: { ...prev.time, [key]: value },
    }));
  };

  const updateCastingRule = <K extends keyof GlobalRulesSettings['casting']>(
    key: K,
    value: GlobalRulesSettings['casting'][K],
  ) => {
    setRulesDraft((prev) => ({
      ...prev,
      casting: { ...prev.casting, [key]: value },
    }));
  };

  const applyCastingPreset = (mode: 'manual' | 'auto') => {
    setRulesDraft((prev) => ({
      ...prev,
      casting: {
        ...prev.casting,
        preferManualMode: mode,
        liuyaoDefaultMethod: mode === 'manual' ? 'coins' : 'time',
        meihuaDefaultMethod: mode === 'manual' ? 'number' : 'time',
        jinkoujueDefaultMethod: mode === 'manual' ? 'branch' : 'time',
        tarotDefaultDrawMode: mode === 'manual' ? 'interactive' : 'random',
        lenormandDefaultDrawMode: mode === 'manual' ? 'interactive' : 'random',
        ssgwDefaultMode: mode === 'manual' ? 'interactive' : 'random',
        kongmingDefaultMode: mode === 'manual' ? 'manual' : 'random',
      },
    }));
  };

  const updateSectionField = (
    group: keyof GlobalRulesSettings,
    key: string,
    value: unknown,
  ) => {
    setRulesDraft((prev) => ({
      ...prev,
      [group]: {
        ...(prev[group] as Record<string, unknown>),
        [key]: value,
      },
    }));
  };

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

  const applyPromptPreset = (presetId: Exclude<PromptPresetId, 'custom'>) => {
    setRulesDraft((prev) => ({
      ...prev,
      prompt: applyPromptPresetToSettings(prev.prompt, presetId),
    }));
  };

  const handleSave = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    const prefsBaseline = preferencesBaseline.current;
    try {
      const pending = withSettingsWriteLock(() => {
        const nextRules = mergeRulesDraft(ruleEdits.baseline, rulesDraft);
        const nextPrefs = mergeSettingsFields(prefsBaseline, draft, readWorkspacePreferences());
        const latestQuickJump = loadExternalAiQuickJumpSettings();
        const nextQuickJump = mergeSettingsFields(quickJumpEdits.baseline, quickJumpDraft, latestQuickJump);
        const quickJumpChanged = !sameSetting(nextQuickJump.enabled, latestQuickJump.enabled) ||
          !sameSetting(nextQuickJump.clients, latestQuickJump.clients);
        const writes: Array<[string, string]> = [
          [WORKSPACE_PREFERENCES_STORAGE_KEY, JSON.stringify(nextPrefs)],
          [GLOBAL_RULES_STORAGE_KEY, JSON.stringify(nextRules)],
        ];
        if (quickJumpChanged) writes.push([EXTERNAL_AI_JUMP_STORAGE_KEY, JSON.stringify(nextQuickJump)]);
        // The workspace callback applies the already-persisted preferences and rules.
        persistSettingsBatch(writes);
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

  return (
    <Dialog open={open} onOpenChange={(next) => !next && handleClose()}>
      <DialogContent
        className="workspace-settings-modal fixed inset-0 max-[679px]:!h-[100dvh] max-[679px]:!max-h-[100dvh] max-[679px]:!rounded-none w-screen max-w-none rounded-none border-0 sm:relative sm:inset-auto sm:h-[min(680px,86dvh)] sm:max-h-[86dvh] sm:w-[min(820px,calc(100vw-1.5rem))] sm:max-w-[820px] sm:rounded-2xl sm:border"
        showClose={false}
        aria-labelledby="workspace-settings-title"
      >
        {/* 顶部栏：手机端呈现原生子页头（左返回 · 中标题 · 右保存）；大屏呈现弹窗标题栏 */}
        <DialogHeader className="workspace-settings-head px-3.5 py-2.5 pr-3.5 max-[679px]:pt-[calc(10px+env(safe-area-inset-top,0px))] min-[680px]:px-5 min-[680px]:py-3.5 min-[680px]:pr-5">
          <div className="flex items-center justify-between gap-2 min-[680px]:hidden">
            <button
              type="button"
              aria-label="返回"
              disabled={saving}
              onClick={handleClose}
              className="inline-flex size-9 items-center justify-center rounded-xl border-0 bg-[var(--surface-soft)] text-[var(--text-strong)] cursor-pointer active:scale-[0.96]"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <DialogTitle id="workspace-settings-title" className="text-[15.5px] font-extrabold">
              设置
            </DialogTitle>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="恢复默认设置"
                title="恢复默认"
                disabled={saving}
                onClick={() => setRulesDraft(structuredClone(DEFAULT_GLOBAL_RULES))}
                className="inline-flex size-9 items-center justify-center rounded-xl border-0 bg-[var(--surface-soft)] text-[var(--text-muted)] cursor-pointer active:scale-[0.96]"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </button>
              <Button variant="primary" size="xs" className="h-9 rounded-xl px-3.5" onClick={handleSave} disabled={saving}>
                保存
              </Button>
            </div>
          </div>

          <div className="hidden items-center justify-between gap-3 min-[680px]:flex">
            <DialogTitle className="text-base font-extrabold">设置</DialogTitle>
            <Button variant="ghost" size="sm" onClick={handleClose} disabled={saving}>
              关闭
            </Button>
          </div>
        </DialogHeader>
        {saveError ? (
          <p role="alert" className="m-0 px-4 pb-2 text-sm text-[var(--text-strong)]">
            {saveError}
          </p>
        ) : null}

        {/* 手机端：横向分组药丸；折叠屏与桌面端 (>=680px)：Master-Detail 左侧分类栏 + 右侧设置区 */}
        <div className="flex min-h-0 flex-1 flex-col min-[680px]:flex-row" inert={saving}>
          <nav
            aria-label="设置分页"
            className="flex shrink-0 flex-row items-center gap-1 overflow-x-auto border-b border-[var(--border-soft)] bg-[var(--surface-soft)] px-2.5 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden min-[680px]:w-[172px] min-[680px]:flex-col min-[680px]:items-stretch min-[680px]:border-r min-[680px]:border-b-0 min-[680px]:p-3"
          >
            {SETTINGS_PAGES.map((page) => {
              const Icon = page.icon;
              const active = activePage === page.id;
              return (
                <button
                  key={page.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    setActivePage(page.id);
                    contentScrollRef.current?.scrollTo({ top: 0 });
                  }}
                  className={cn(
                    'flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border-0 px-3 py-2 text-[12px] font-bold transition-colors cursor-pointer min-[680px]:min-h-[40px] min-[680px]:text-[13px]',
                    active
                      ? 'bg-[var(--state-selected-surface-strong)] text-[var(--state-selected-text)]'
                      : 'bg-transparent text-[var(--text-secondary)] hover:bg-[var(--state-hover-surface)] hover:text-[var(--text-strong)]',
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0 hidden min-[680px]:inline-block" aria-hidden="true" />
                  <span>{page.label}</span>
                </button>
              );
            })}
          </nav>

          <div
            ref={contentScrollRef}
            className="min-h-0 min-w-0 flex-1 overflow-y-auto px-4 pt-4 pb-[calc(28px+env(safe-area-inset-bottom,0px))] min-[680px]:px-6 min-[680px]:pb-6"
          >
            {activePage === 'general' ? (
              <SettingsGeneralTab
                draft={draft}
                setDraft={setDraft}
                colorScheme={colorScheme}
                onToggleScheme={toggleScheme}
                remoteSkins={remoteSkins}
              />
            ) : activePage === 'ai' ? (
              <SettingsAiTab
                open={open}
                quickJumpDraft={quickJumpDraft}
                setQuickJumpDraft={setQuickJumpDraft}
                onCloseModal={handleClose}
                onOpenAiConnect={onOpenAiConnect}
              />
            ) : activePage === 'prompt' ? (
              <SettingsPromptTab
                rulesDraft={rulesDraft}
                onApplyPreset={applyPromptPreset}
                onUpdatePromptField={updatePromptField}
              />
            ) : activePage === 'time-casting' ? (
              <SettingsTimeTab
                rulesDraft={rulesDraft}
                birthPlaceModal={birthPlaceModal}
                onUpdateTimeRule={updateTimeRule}
                onUpdateCastingRule={updateCastingRule}
                onApplyCastingPreset={applyCastingPreset}
                onUpdateDefaultPlace={(sel) => {
                  setRulesDraft((prev) => ({
                    ...prev,
                    time: {
                      ...prev.time,
                      defaultPlaceDisplayName: sel.displayName,
                      defaultPlaceLongitude: sel.longitude,
                      defaultPlaceLatitude: sel.latitude,
                    },
                  }));
                }}
              />
            ) : activePage === 'calendar-school' ? (
              <SettingsSchoolTab
                rulesDraft={rulesDraft}
                onUpdateSectionField={updateSectionField}
              />
            ) : activePage === 'data' ? (
              <SettingsDataSection
                open={open}
                hasRemoteAssets={hasRemoteAssets}
                onRulesRestored={syncRulesDraft}
                onInstallPwa={onInstallPwa && (() => {
                  handleClose();
                  onInstallPwa();
                })}
              />
            ) : (
              <SettingsAboutTab
                onCloseModal={handleClose}
                onOpenAiConnect={onOpenAiConnect}
                onOpenDataTab={() => setActivePage('data')}
              />
            )}
          </div>
        </div>

        <DialogFooter className="hidden justify-between min-[680px]:flex">
          <Button
            variant="ghost"
            size="md"
            disabled={saving}
            onClick={() => setRulesDraft(structuredClone(DEFAULT_GLOBAL_RULES))}
          >
            恢复默认
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="md" onClick={handleClose} disabled={saving}>
              取消
            </Button>
            <Button variant="primary" size="md" onClick={handleSave} disabled={saving}>
              保存设置
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
