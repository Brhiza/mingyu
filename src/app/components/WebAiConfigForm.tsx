import { listenForPopoverDismiss } from './shared/popover-dismiss';
import * as React from 'react';
import { listModels } from '../../ai';
import {
  activateWebAiProfile, clearWebAiConfig, deleteWebAiProfile, saveWebAiProfile, loadWebAiProfiles, getActiveWebAiProfileId,
  diagnoseWebAiConnection, fetchBuiltinAiStatus, isWebAiConfigured, isWebAiEnabled, isWebAiStorageChange,
  getWebAiMode, setWebAiMode, requireCurrentWebAiMode, readCustomWebAiConfig, changeWebAiDraftBaseUrl, normalizeWebAiDraft,
  readBuiltinAiToken, setBuiltinAiToken, WEB_AI_CHANGED_EVENT, WebAiProfileLimitError, type BuiltinAiStatus, type WebAiMode,
} from '../../web/web-ai';
import { Button } from '../../components/ui/button';
import { Check } from 'lucide-react';
import { renderWebAiConfigFields, formatWebAiConnectionError, type MessageTone, type ModelMenu, type RequestKind } from './settings/WebAiConfigFields';

export interface WebAiConfigFormProps {
  compact?: boolean;
  onNavigateHome?: () => void;
}

const readSavedConfig = () => ({
  ready: isWebAiEnabled() && isWebAiConfigured(),
  mode: getWebAiMode(),
  token: readBuiltinAiToken(),
  profiles: loadWebAiProfiles(),
  profileId: getActiveWebAiProfileId(),
});

export function WebAiConfigForm({ compact = false }: WebAiConfigFormProps) {
  const [saved, setSaved] = React.useState(readSavedConfig);
  const [draft, setDraft] = React.useState(readCustomWebAiConfig);
  const [builtinToken, setBuiltinToken] = React.useState(saved.token);
  const [builtinStatus, setBuiltinStatus] = React.useState<BuiltinAiStatus>({ builtinEnabled: false });
  const [modelHint, setModelHint] = React.useState('输入或选择模型名称');
  const [models, setModels] = React.useState<string[]>([]);
  const [menu, setMenu] = React.useState<ModelMenu>(null);
  const [busy, setBusy] = React.useState<RequestKind | null>(null);
  const [message, setMessage] = React.useState<{ text: string; tone: MessageTone }>();
  const [justSaved, setJustSaved] = React.useState(false);
  const modelPickerRef = React.useRef<HTMLDivElement>(null);
  const modelInputId = React.useId();
  const requestRef = React.useRef<AbortController | null>(null);
  const say = (text: string, tone: MessageTone = 'muted') => setMessage({ text, tone });

  const invalidateRequests = React.useCallback(() => {
    const pending = requestRef.current;
    requestRef.current = null;
    pending?.abort();
    setModels([]);
    setMenu(null);
    setBusy(null);
    return Boolean(pending);
  }, []);
  React.useEffect(() => () => requestRef.current?.abort(), []);

  React.useEffect(() => {
    if (saved.mode !== getWebAiMode()) return;
    const controller = new AbortController();
    void fetchBuiltinAiStatus(fetch, saved.mode === 'builtin' ? saved.token : '', controller.signal).then(status => {
      if (!controller.signal.aborted) setBuiltinStatus(status);
    });
    return () => controller.abort();
  }, [saved.mode, saved.token]);

  React.useEffect(() => {
    const sync = () => {
      const cancelled = invalidateRequests();
      setSaved(readSavedConfig());
      return cancelled;
    };
    const onStorage = (event: StorageEvent) => {
      if (!isWebAiStorageChange(event.key)) return;
      if (sync()) say('AI 配置已在其他标签页变更，当前请求已取消。');
      setDraft(readCustomWebAiConfig());
      setBuiltinToken(readBuiltinAiToken());
    };
    window.addEventListener(WEB_AI_CHANGED_EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(WEB_AI_CHANGED_EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, [invalidateRequests]);

  React.useEffect(() => {
    if (!menu) return;
    return listenForPopoverDismiss(document, (target) => Boolean(modelPickerRef.current?.contains(target as Node)),
      () => setMenu(null));
  }, [menu]);

  const validate = () => {
    try {
      return normalizeWebAiDraft(draft);
    } catch (error) {
      setJustSaved(false);
      say((error as Error).message, 'warn');
      return undefined;
    }
  };
  const storageFailure = (error?: unknown) => {
    setJustSaved(false);
    say(error instanceof WebAiProfileLimitError ? error.message : 'AI 配置未保存，请检查浏览器存储空间或权限。', 'warn');
  };
  const updateBaseUrl = (url: string, hint = modelHint) => {
    invalidateRequests();
    setDraft(changeWebAiDraftBaseUrl(draft, url));
    setModelHint(hint);
    setJustSaved(false);
    setMessage(undefined);
  };
  const updateModel = (nextModel: string, nextMenu: typeof menu) => {
    setDraft(previous => ({ ...previous, model: nextModel }));
    setJustSaved(false);
    setMenu(nextMenu);
  };
  const save = (asNewProfile = false) => {
    const normalized = validate();
    if (!normalized) return;
    if (!normalized.model) {
      setJustSaved(false);
      return say('请先填写或选择模型名称', 'warn');
    }
    invalidateRequests();
    setDraft(normalized);
    try {
      const profile = saveWebAiProfile({ ...normalized, id: asNewProfile ? undefined : (saved.profileId ?? undefined) });
      setSaved(readSavedConfig());
      setJustSaved(true);
      say(`${asNewProfile ? '已存为新' : '已保存'}方案「${profile.name}」`, 'good');
    } catch (error) {
      storageFailure(error);
    }
  };
  const clear = () => {
    invalidateRequests();
    if (!clearWebAiConfig()) return storageFailure();
    setSaved(readSavedConfig());
    setDraft(readCustomWebAiConfig());
    setBuiltinToken('');
    setJustSaved(false);
    say('已清空当前配置');
  };
  const selectProfile = (id: string) => {
    try {
      const profile = activateWebAiProfile(id);
      if (!profile) return;
      invalidateRequests();
      setSaved(readSavedConfig());
      setDraft({ baseUrl: profile.baseUrl, apiKey: profile.apiKey, model: profile.model });
      setJustSaved(true);
      say(`已切换「${profile.name}」`, 'good');
    } catch (error) {
      storageFailure(error);
    }
  };
  const removeProfile = (id: string) => {
    try {
      const profiles = deleteWebAiProfile(id);
      setSaved(previous => ({ ...previous, profiles, profileId: getActiveWebAiProfileId() }));
      if (id === saved.profileId) {
        invalidateRequests();
        setDraft(readCustomWebAiConfig());
        setJustSaved(false);
      }
    } catch (error) {
      storageFailure(error);
    }
  };
  const switchMode = (mode: WebAiMode) => {
    if (!setWebAiMode(mode, mode === 'builtin' ? true : undefined)) return storageFailure();
    setSaved(readSavedConfig());
    if (mode === 'builtin') {
      const name = builtinStatus.model ? `（${builtinStatus.model}）` : '';
      say(`已切换站内内置 AI${name}`, 'good');
    }
  };
  const saveToken = () => {
    try {
      if (!setBuiltinAiToken(builtinToken)) return storageFailure();
      setBuiltinToken(readBuiltinAiToken());
      say('已保存站点访问令牌设置', 'good');
    } catch (error) {
      say((error as Error).message, 'warn');
    }
  };

  const runRequest = async (kind: RequestKind) => {
    const config = validate();
    if (!config) return;
    invalidateRequests();
    const controller = new AbortController();
    const { signal } = controller;
    requestRef.current = controller;
    setBusy(kind);
    if (kind === 'list') setJustSaved(false);
    say(kind === 'list' ? '获取中…' : '检测中…');
    try {
      requireCurrentWebAiMode('custom');
      if (kind === 'list') {
        const available = await listModels(config, fetch, signal);
        if (signal.aborted) return;
        setModels(available);
        if (available.length) setDraft(previous => previous.model.trim() ? previous : { ...previous, model: available[0] });
        if (available.length > 1) setMenu('all');
        say(available.length ? `已获取 ${available.length} 个模型` : '已连通，请手动填写模型名', available.length ? 'good' : 'muted');
      } else {
        const { message, hint, ok } = await diagnoseWebAiConnection(config, fetch, signal);
        if (!signal.aborted) say(hint ? `${message} ${hint}` : message, ok ? 'good' : 'warn');
      }
    } catch (error) {
      if (!signal.aborted) say(formatWebAiConnectionError(error), 'warn');
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setBusy(null);
      }
    }
  };

  return renderWebAiConfigFields({
    compact, saved, draft, builtinToken, builtinStatus, modelHint, models, menu, busy, message,
    modelPickerRef, modelInputId, clear, switchMode, saveToken, selectProfile, removeProfile, save, updateBaseUrl,
    setMenu, updateModel, runRequest, saveAction: <Button variant="primary" size="sm" onClick={() => save()}>
      {justSaved ? <><Check className="size-3.5" aria-hidden="true" />已保存</> : '保存模型'}
    </Button>,
    updateToken: (token) => { setBuiltinToken(token); setMessage(undefined); },
    updateApiKey: (apiKey) => { invalidateRequests(); setDraft({ ...draft, apiKey }); setJustSaved(false); },
  });
}
