import type { ReactNode, Ref } from 'react';
import { Bot, Check, ChevronDown, PlugZap, Plus, RefreshCw, X } from 'lucide-react';
import { BUILTIN_AI_HINT } from '../../../brand-config';
import { Badge, Button, Input } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import { AI_PROVIDER_PRESETS, type BuiltinAiStatus, type WebAiMode, type AiConfigProfile, type readCustomWebAiConfig } from '../../../web/web-ai';

export type RequestKind = 'list' | 'test';
export type MessageTone = 'muted' | 'good' | 'warn';
export type ModelMenu = 'all' | 'filtered' | null;

const fieldClass = 'grid min-w-0 gap-1 text-xs font-semibold text-content-secondary';
const optionsClass = 'flex min-w-0 flex-wrap items-center gap-1.5';
const cardClass = `${optionsClass} rounded-xl border border-border bg-card px-2.5 py-2`;

export function formatWebAiConnectionError(err: unknown): string {
  const raw = err instanceof Error ? err.message : '';
  const lower = raw.toLowerCase();
  if (lower.includes('failed to fetch') || lower.includes('load failed') || lower.includes('networkerror')) {
    return '浏览器无法直连该接口（跨域拦截或网络不可达）。';
  }
  if (raw.includes('401') || raw.includes('403')) {
    return `认证失败（${raw}）：请检查 API 密钥是否正确或余额是否充足。`;
  }
  if (raw.includes('404')) {
    return `接口路径不存在（${raw}）：请检查地址是否需要以 /v1 结尾。`;
  }
  return raw || '获取失败，请检查接口地址、密钥或网络。';
}

export function renderWebAiConfigFields({
  compact, saved, draft, builtinToken, builtinStatus, modelHint, models, menu, busy, message, saveAction,
  modelPickerRef, modelInputId, clear, switchMode, updateToken, saveToken, selectProfile, removeProfile,
  save, updateBaseUrl, updateApiKey, setMenu, updateModel, runRequest,
}: {
  compact: boolean; saved: { ready: boolean; mode: WebAiMode; token: string; profiles: AiConfigProfile[]; profileId: string | null };
  draft: ReturnType<typeof readCustomWebAiConfig>; builtinToken: string; builtinStatus: BuiltinAiStatus;
  modelHint: string; models: string[]; menu: ModelMenu; busy: RequestKind | null;
  message?: { text: string; tone: MessageTone }; saveAction: ReactNode;
  modelPickerRef: Ref<HTMLDivElement>; modelInputId: string; clear: () => void; switchMode: (mode: WebAiMode) => void;
  updateToken: (token: string) => void; saveToken: () => void; selectProfile: (id: string) => void; removeProfile: (id: string) => void;
  save: (asNewProfile?: boolean) => void; updateBaseUrl: (url: string, hint?: string) => void; updateApiKey: (key: string) => void;
  setMenu: (menu: ModelMenu) => void; updateModel: (model: string, menu: ModelMenu) => void; runRequest: (kind: RequestKind) => Promise<void>;
}) {
  const { baseUrl, apiKey = '', model } = draft;
  const query = model.trim().toLowerCase();
  const visibleModels = menu === 'filtered' ? models.filter(name => name.toLowerCase().includes(query)) : models;
  const builtin = saved.mode === 'builtin';
  const canClear = saved.ready || baseUrl.trim() || apiKey.trim() || model.trim() || saved.token;
  const ready = saved.ready && (!builtin || builtinStatus.builtinEnabled);
  const showModes = BUILTIN_AI_HINT || builtin || builtinStatus.builtinEnabled || builtinStatus.tokenRequired;

  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {!compact && <Bot className="size-5 text-primary-strong" aria-hidden="true" />}
          <h3 className={cn('font-extrabold text-foreground', compact ? 'text-sm' : 'text-base')}>网页内 AI 对话</h3>
          <Badge variant={ready ? 'good' : 'outline'}>{ready ? '已就绪' : '未配置'}</Badge>
        </div>
        {canClear && <Button variant="ghost" size="xs" onClick={clear}>清空</Button>}
      </div>
      <div className="grid min-w-0 gap-3 border-t border-border pt-3">
        {showModes && <div className={cardClass}>
          {(['builtin', 'custom'] as const).map((mode) => <Button key={mode}
            variant={saved.mode === mode ? 'pillActive' : 'pill'} size="xs" onClick={() => switchMode(mode)}>
            {mode === 'builtin' ? '站内内置 AI' : '自定义模型接口'}
          </Button>)}
        </div>}
        {builtin ? (
          <>
            <p className="text-xs text-content-secondary">
              {builtinStatus.builtinEnabled
                ? `当前使用站内内置模型${builtinStatus.model ? `（${builtinStatus.model}）` : ''}，用于盘面与运势解读。`
                : builtinStatus.reason ?? (builtinStatus.tokenRequired ? '请输入有效的站点访问令牌。' : '站内内置 AI 暂不可用。')}
            </p>
            <label className={fieldClass}>站点访问令牌{builtinStatus.tokenRequired ? '' : '（可选）'}
              <Input type="password" autoComplete="off" value={builtinToken} placeholder="仅存本地浏览器"
                onChange={(event) => updateToken(event.target.value)} />
            </label>
            <Button size="xs" onClick={saveToken} disabled={builtinToken === saved.token}>保存令牌</Button>
          </>
        ) : (
          <>
            {saved.profiles.length > 0 && <div className={cardClass}>
              <span className="text-xs font-bold text-muted-foreground">方案：</span>
              {saved.profiles.map(profile => (
                <span key={profile.id} className="inline-flex items-center gap-0.5">
                  <Button variant={profile.id === saved.profileId ? 'pillActive' : 'pill'} size="xs" onClick={() => selectProfile(profile.id)}>{profile.name}</Button>
                  <Button variant="ghost" size="icon" className="size-5 hover:text-destructive"
                    aria-label={`删除方案 ${profile.name}`} title="删除此方案" onClick={() => removeProfile(profile.id)}>
                    <X className="size-3" aria-hidden="true" />
                  </Button>
                </span>
              ))}
              <Button variant="ghost" size="xs" onClick={() => save(true)}><Plus className="size-3" aria-hidden="true" />新方案</Button>
            </div>}
            <div className={optionsClass}>
              {AI_PROVIDER_PRESETS.map(({ id, label, baseUrl: url, modelHint: hint }) => (
                <Button key={id} variant={baseUrl.trim().replace(/\/+$/, '') === url ? 'pillActive' : 'pill'} size="xs"
                  onClick={() => updateBaseUrl(url, hint)}>{label}</Button>
              ))}
            </div>
            <div className={cn('grid min-w-0 gap-3', compact ? 'sm:grid-cols-2' : 'md:grid-cols-3')}>
              <label className={cn(fieldClass, compact && 'sm:col-span-2')}>接口地址（HTTPS 或本地 HTTP）
                <Input type="url" value={baseUrl} placeholder="https://api.deepseek.com/v1" onChange={event => updateBaseUrl(event.target.value)} />
              </label>
              <label className={fieldClass}>API 密钥
                <Input type="password" autoComplete="off" value={apiKey} placeholder="仅存本地浏览器" onChange={(event) => updateApiKey(event.target.value)} />
              </label>
              <div className={cn(fieldClass, 'relative')} ref={modelPickerRef}>
                <label htmlFor={modelInputId}>模型名称</label>
                <div className="relative min-w-0">
                  <Input id={modelInputId} value={model} autoComplete="off" placeholder={modelHint} className={models.length ? 'pr-9' : undefined}
                    onFocus={() => models.length && setMenu('all')} onClick={() => models.length && setMenu('all')}
                    onChange={event => updateModel(event.target.value, models.length ? 'filtered' : null)} />
                  {models.length > 0 && <Button size="icon" variant="ghost" className="absolute right-1 top-1/2 size-7 -translate-y-1/2"
                    aria-label={menu ? '收起模型列表' : '展开模型列表'} aria-expanded={Boolean(menu)} onClick={() => setMenu(menu ? null : 'all')}>
                    <ChevronDown className={cn('size-4', menu && 'rotate-180')} aria-hidden="true" />
                  </Button>}
                </div>
                {menu && models.length > 0 && (
                  <div role="listbox" aria-label="可选模型列表" className="ws-popover-in ws-glass-chrome ws-scroll-fade-y ws-scroll-fade-sm ws-scrollbar-subtle absolute inset-x-0 top-full z-50 mt-1 max-h-56 overflow-y-auto rounded-xl border border-border p-1 [box-shadow:var(--surface-highlight-inset),var(--shadow-lg)]">
                    {visibleModels.map(name => (
                      <Button key={name} role="option" aria-selected={model === name} variant={model === name ? 'pillActive' : 'ghost'}
                        size="sm" className="w-full justify-between rounded-lg font-mono" onClick={() => updateModel(name, null)}>
                        <span className="truncate">{name}</span>{model === name && <Check className="size-3.5" aria-hidden="true" />}
                      </Button>
                    ))}
                    {visibleModels.length === 0 && <Button variant="ghost" className="w-full justify-start" onClick={() => setMenu(null)}>使用：{model}</Button>}
                  </div>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className={optionsClass}>
                {([
                  { kind: 'list', Icon: RefreshCw, label: '获取模型' },
                  { kind: 'test', Icon: PlugZap, label: busy === 'test' ? '测试中…' : '测试连通' },
                ] as const).map(({ kind, Icon, label }) => <Button key={kind} size="sm" disabled={busy === kind} onClick={() => runRequest(kind)}>
                  <Icon className={cn('size-3.5', kind === 'list' && busy === kind && 'animate-spin')} /><span>{label}</span>
                </Button>)}
              </div>
              {saveAction}
            </div>
          </>
        )}
        {message && <p role="status" className={cn('text-xs font-medium', message.tone === 'warn' ? 'text-[var(--danger-text)]' : message.tone === 'good' ? 'text-accent-foreground' : 'text-muted-foreground')}>{message.text}</p>}
      </div>
    </div>
  );
}
