import * as React from 'react';
import { BookOpen, Bot, ChevronLeft, Clock, Database, FileText, Info, Palette, RotateCcw } from 'lucide-react';
import {
  loadExternalAiQuickJumpSettings,
  saveExternalAiQuickJumpSettings,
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
  loadGlobalRules,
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
import {
  applyWorkspaceTheme,
  getDisplayThemeMode,
  setDisplayThemeMode,
  type WorkspacePreferences,
} from '../workspace-catalog';
import { SettingsAboutTab } from './settings/SettingsAboutTab';
import { SettingsAiTab } from './settings/SettingsAiTab';
import { SettingsDataTab } from './settings/SettingsDataTab';
import { SettingsGeneralTab } from './settings/SettingsGeneralTab';
import { SettingsPromptTab } from './settings/SettingsPromptTab';
import { SettingsSchoolTab } from './settings/SettingsSchoolTab';
import { SettingsTimeTab } from './settings/SettingsTimeTab';

export type SettingsPageId = 'general' | 'ai' | 'prompt' | 'time-casting' | 'calendar-school' | 'data' | 'about';

export interface SettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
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

export function SettingsModal({
  open,
  onOpenChange,
  initialTab,
  preferences,
  birthPlaceModal,
  onSaveAll,
  onOpenAiConnect,
  onInstallPwa,
}: SettingsModalProps) {
  const [activePage, setActivePage] = React.useState<SettingsPageId>(initialTab ?? 'general');
  const [draft, setDraft] = React.useState<WorkspacePreferences>(() => ({ ...preferences }));
  const [rulesDraft, setRulesDraft] = React.useState<GlobalRulesSettings>(() => loadGlobalRules());
  const [colorScheme, setColorScheme] = React.useState<'light' | 'dark'>(() =>
    getDisplayThemeMode(),
  );
  const didSaveRef = React.useRef(false);
  const contentScrollRef = React.useRef<HTMLDivElement | null>(null);
  const [remoteSkins, setRemoteSkins] = React.useState<readonly RemoteSkinDefinition[]>(() =>
    getRemoteSkins(),
  );
  const [quickJumpDraft, setQuickJumpDraft] = React.useState<ExternalAiQuickJumpSettings>(() =>
    loadExternalAiQuickJumpSettings(),
  );
  const hasRemoteAssets = Boolean(getAssetOrigin());

  React.useEffect(() => {
    const onSkinsLoaded = () => setRemoteSkins([...getRemoteSkins()]);
    window.addEventListener('mingyu:remote-skins-loaded', onSkinsLoaded);
    return () => window.removeEventListener('mingyu:remote-skins-loaded', onSkinsLoaded);
  }, []);

  React.useEffect(() => {
    if (!open) return;
    didSaveRef.current = false;
    setActivePage(initialTab ?? 'general');
    setDraft({ ...preferences });
    setRulesDraft(loadGlobalRules());
    setColorScheme(getDisplayThemeMode());
    setRemoteSkins([...getRemoteSkins()]);
    setQuickJumpDraft(loadExternalAiQuickJumpSettings());
    if (getAssetOrigin() && getRemoteSkins().length === 0) {
      void loadAssetManifest().catch((err) => {
        warnDev('SettingsModal', '加载远程皮肤配置失败', err);
      });
    }
  }, [open, initialTab, preferences]);

  const handleClose = () => {
    if (!didSaveRef.current) {
      applyWorkspaceTheme(preferences.theme);
    }
    onOpenChange(false);
  };

  const toggleScheme = () => {
    const next = colorScheme === 'dark' ? 'light' : 'dark';
    setColorScheme(next);
    setDisplayThemeMode(next);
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

  const handleSave = () => {
    didSaveRef.current = true;
    saveExternalAiQuickJumpSettings(quickJumpDraft);
    onSaveAll(draft, rulesDraft);
    onOpenChange(false);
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
                onClick={() => setRulesDraft(structuredClone(DEFAULT_GLOBAL_RULES))}
                className="inline-flex size-9 items-center justify-center rounded-xl border-0 bg-[var(--surface-soft)] text-[var(--text-muted)] cursor-pointer active:scale-[0.96]"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </button>
              <Button variant="primary" size="xs" className="h-9 rounded-xl px-3.5" onClick={handleSave}>
                保存
              </Button>
            </div>
          </div>

          <div className="hidden items-center justify-between gap-3 min-[680px]:flex">
            <DialogTitle className="text-base font-extrabold">设置</DialogTitle>
            <Button variant="ghost" size="sm" onClick={handleClose}>
              关闭
            </Button>
          </div>
        </DialogHeader>

        {/* 手机端：横向分组药丸；折叠屏与桌面端 (>=680px)：Master-Detail 左侧分类栏 + 右侧设置区 */}
        <div className="flex min-h-0 flex-1 flex-col min-[680px]:flex-row">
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
                hasRemoteAssets={hasRemoteAssets}
                rulesDraft={rulesDraft}
                onUpdateCastingRule={updateCastingRule}
              />
            ) : activePage === 'ai' ? (
              <SettingsAiTab
                open={open}
                quickJumpDraft={quickJumpDraft}
                setQuickJumpDraft={setQuickJumpDraft}
                onCloseModal={() => onOpenChange(false)}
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
              <SettingsDataTab
                open={open}
                hasRemoteAssets={hasRemoteAssets}
                onRulesRestored={setRulesDraft}
                onInstallPwa={onInstallPwa}
              />
            ) : (
              <SettingsAboutTab
                onCloseModal={() => onOpenChange(false)}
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
            onClick={() => setRulesDraft(structuredClone(DEFAULT_GLOBAL_RULES))}
          >
            恢复默认
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="md" onClick={handleClose}>
              取消
            </Button>
            <Button variant="primary" size="md" onClick={handleSave}>
              保存设置
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
