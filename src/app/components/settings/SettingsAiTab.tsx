import * as React from 'react';
import { Check, ChevronDown, ChevronRight, Edit3, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Button, Input, Switch } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import {
  createDefaultExternalAiQuickJumpSettings,
  isSafeExternalAppUrl,
  isSafeExternalWebUrl,
  type ExternalAiClientConfig,
  type ExternalAiQuickJumpSettings,
} from '../../../web/external-ai-share';

const WebAiConfigForm = React.lazy(() => import('../WebAiConfigForm')
  .then(({ WebAiConfigForm }) => ({ default: WebAiConfigForm })));

function splitClientUrls(client: Pick<ExternalAiClientConfig, 'appUrl' | 'webUrl' | 'url'>): {
  appUrl: string;
  webUrl: string;
} {
  const rawApp = typeof client.appUrl === 'string' ? client.appUrl.trim() : '';
  const rawWeb = typeof client.webUrl === 'string' ? client.webUrl.trim() : '';
  const legacyUrl = typeof client.url === 'string' ? client.url.trim() : '';
  return {
    appUrl: rawApp || (isSafeExternalAppUrl(legacyUrl) ? legacyUrl : ''),
    webUrl: rawWeb || (isSafeExternalWebUrl(legacyUrl) ? legacyUrl : ''),
  };
}

type ClientDraft = { label: string; appUrl: string; webUrl: string };

function validateQuickJumpClientInputs(draft: ClientDraft) {
  const label = draft.label.trim();
  const appUrl = draft.appUrl.trim();
  const webUrl = draft.webUrl.trim();
  const error = !label ? '请填写客户端名称'
    : !appUrl && !webUrl ? '请至少填写 APP 链接或网页链接'
    : appUrl && !isSafeExternalAppUrl(appUrl) ? 'APP 链接请使用应用协议（如 doubao://）'
    : webUrl && !isSafeExternalWebUrl(webUrl) ? '网页链接请以 https:// 开头'
    : undefined;
  return { error, label: label.slice(0, 24), appUrl, webUrl, url: appUrl || webUrl };
}

const emptyClient: ClientDraft = { label: '', appUrl: '', webUrl: '' };

function ClientFields({ draft, onChange, onSave, onCancel, editing }: {
  draft: ClientDraft;
  onChange: (value: ClientDraft) => void;
  onSave: () => void;
  onCancel: () => void;
  editing: boolean;
}) {
  const prefix = editing ? '编辑' : '新客户端';
  const input = (field: keyof ClientDraft, label: string, placeholder: string, className?: string) => (
    <Input type="text" value={draft[field]} placeholder={placeholder}
      aria-label={prefix + label} className={className}
      onChange={(event) => onChange({ ...draft, [field]: event.target.value })}
    />
  );
  return (
    <>
      <div className="grid gap-2 sm:grid-cols-[120px_minmax(0,1fr)]">
        {input('label', editing ? '客户端名称' : '名称', editing ? '客户端名称' : '客户端名称（如 智谱清言）')}
        {input('appUrl', ' APP 原生链接', editing
          ? 'APP 原生链接（优先，如 doubao://）' : 'APP 原生链接（优先，如 chatglm://）')}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {input('webUrl', '网页链接', '网页链接（回退，如 https://...）', 'min-w-0 flex-1')}
        <div className="flex items-center justify-end gap-1.5">
          <Button type="button" variant="primary" size="xs" onClick={onSave}>
            {editing ? <><Check className="h-3.5 w-3.5" aria-hidden="true" /><span>确定</span></> : '添加'}
          </Button>
          <Button type="button" variant="ghost" size="xs" onClick={onCancel}>取消</Button>
        </div>
      </div>
    </>
  );
}

export interface SettingsAiTabProps {
  open: boolean;
  quickJumpDraft: ExternalAiQuickJumpSettings;
  setQuickJumpDraft: React.Dispatch<React.SetStateAction<ExternalAiQuickJumpSettings>>;
  onCloseModal: () => void;
  onOpenAiConnect: () => void;
}

export function SettingsAiTab({
  open,
  quickJumpDraft,
  setQuickJumpDraft,
  onCloseModal,
  onOpenAiConnect,
}: SettingsAiTabProps) {
  const [addingClient, setAddingClient] = React.useState(false);
  const [newClient, setNewClient] = React.useState(emptyClient);
  const [editing, setEditing] = React.useState<{ id: string; draft: ClientDraft } | null>(null);
  const [quickJumpError, setQuickJumpError] = React.useState<string | null>(null);
  const [manageClientsOpen, setManageClientsOpen] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setAddingClient(false);
    setNewClient(emptyClient);
    setEditing(null);
    setQuickJumpError(null);
    setManageClientsOpen(false);
  }, [open]);

  const finishAdding = () => {
    setAddingClient(false);
    setNewClient(emptyClient);
    setQuickJumpError(null);
  };
  const finishEditing = () => {
    setEditing(null);
    setQuickJumpError(null);
  };
  const saveClient = (draft: ClientDraft, editingId?: string) => {
    const { error, ...values } = validateQuickJumpClientInputs(draft);
    if (error) {
      setQuickJumpError(error);
      return;
    }
    if (editingId !== undefined) {
      updateClient(editingId, (client) => ({ ...client, ...values }));
      finishEditing();
    } else {
      const id = `custom-${Date.now().toString(36)}`;
      setQuickJumpDraft((prev) => ({
        ...prev, clients: [...prev.clients, { id, ...values, enabled: true }],
      }));
      finishAdding();
    }
  };
  function updateClient(id: string, edit: (client: ExternalAiClientConfig) => ExternalAiClientConfig) {
    setQuickJumpDraft((prev) => ({
      ...prev, clients: prev.clients.map((client) => client.id === id ? edit(client) : client),
    }));
  }

  const panelClass = 'rounded-xl border border-border bg-muted p-3.5';
  const setClientEnabled = (id: string, enabled: boolean) => updateClient(id, (client) => ({ ...client, enabled }));
  const addClient = () => {
    setQuickJumpError(null);
    setAddingClient(true);
  };
  const resetClients = () => {
    setQuickJumpError(null);
    setEditing(null);
    setAddingClient(false);
    setQuickJumpDraft(createDefaultExternalAiQuickJumpSettings());
  };
  return <div className="grid gap-4">
    <section className={panelClass}>
      <React.Suspense fallback={<div role="status" aria-label="正在加载 AI 模型设置" className="grid gap-2.5"><div className="ws-skeleton-block h-10 w-full" /><div className="ws-skeleton-block h-24 w-full" /></div>}><WebAiConfigForm compact /></React.Suspense>
    </section>
    <section className={cn(panelClass, 'grid gap-3')}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="m-0 text-[13px] font-extrabold text-foreground">复制后快速跳转</h3>
        <Switch checked={quickJumpDraft.enabled} aria-label="开启复制后快速跳转按钮" onCheckedChange={(enabled) => {
          setQuickJumpError(null);
          setQuickJumpDraft((previous) => ({ ...previous, enabled }));
        }} />
      </div>
      {quickJumpDraft.enabled && <div className="grid gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="快捷跳转平台">
          {quickJumpDraft.clients.map(({ id, label, enabled }) => <Button key={id} type="button" size="xs"
            variant={enabled ? 'pillActive' : 'pill'} aria-pressed={enabled} onClick={() => setClientEnabled(id, !enabled)}>
            {enabled && <Check className="size-3 shrink-0" aria-hidden="true" />}<span>{label}</span>
          </Button>)}
        </div>
        <div className="flex items-center justify-between pt-0.5">
          <Button type="button" variant="ghost" size="xs" aria-expanded={manageClientsOpen}
            onClick={() => setManageClientsOpen((value) => !value)} className="text-muted-foreground hover:text-foreground">
            <span>管理链接与自定义客户端</span>
            <ChevronDown className={cn('size-3.5 transition-transform', manageClientsOpen && 'rotate-180')} aria-hidden="true" />
          </Button>
        </div>
        {manageClientsOpen && <div className="grid gap-2 border-t border-border pt-2.5">
          {quickJumpDraft.clients.map((client) => {
            const { id, label, enabled, builtIn } = client;
            const clientDraft = editing?.id === id ? editing.draft : null;
            const { appUrl, webUrl } = splitClientUrls(client);
            return <div key={id} className="grid gap-2 rounded-lg border border-border bg-card px-3 py-2">
              {clientDraft ? <div className="grid gap-2">
                <ClientFields editing draft={clientDraft} onChange={(draft) => setEditing({ id, draft })}
                  onSave={() => saveClient(clientDraft, id)} onCancel={finishEditing} />
              </div> : <div className="flex items-center justify-between gap-2">
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <div className="truncate text-xs font-bold text-foreground">{label}</div>
                  {([['APP', appUrl], ['网页', webUrl]] as const).map(([type, url]) => url &&
                    <div key={type} className="truncate font-mono text-[10.5px] text-muted-foreground">{type} · {url}</div>)}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button type="button" variant="ghost" size="xs" aria-label={`编辑 ${label}`} onClick={() => {
                    setQuickJumpError(null);
                    setEditing({ id, draft: { label, appUrl, webUrl } });
                  }}><Edit3 className="size-3.5" aria-hidden="true" /></Button>
                  {!builtIn && <Button type="button" variant="ghost" size="xs" aria-label={`删除 ${label}`}
                    onClick={() => setQuickJumpDraft((previous) => ({
                      ...previous, clients: previous.clients.filter((item) => item.id !== id),
                    }))}><Trash2 className="size-3.5 text-destructive" aria-hidden="true" /></Button>}
                  <Switch checked={enabled} aria-label={`显示 ${label}`} onCheckedChange={(next) => setClientEnabled(id, next)} />
                </div>
              </div>}
            </div>;
          })}
          {quickJumpError && <div className="text-[11px] font-semibold text-destructive">{quickJumpError}</div>}
          {addingClient ? <div className="grid gap-2 rounded-lg border border-border bg-card p-2.5">
            <ClientFields editing={false} draft={newClient} onChange={setNewClient} onSave={() => saveClient(newClient)} onCancel={finishAdding} />
          </div> : <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <Button type="button" variant="secondary" size="xs" onClick={addClient}><Plus className="size-3.5" aria-hidden="true" /><span>添加客户端</span></Button>
            <Button type="button" variant="ghost" size="xs" onClick={resetClients}><RotateCcw className="size-3" aria-hidden="true" /><span>恢复默认</span></Button>
          </div>}
        </div>}
      </div>}
    </section>
    <button type="button" onClick={() => { onCloseModal(); onOpenAiConnect(); }}
      className={cn(panelClass, 'flex w-full cursor-pointer items-center justify-between px-4 py-3 text-left hover:border-primary hover:bg-hover')}>
      <strong className="text-xs font-bold text-content-secondary">开发者接入（MCP / REST / Skill）</strong>
      <ChevronRight className="size-4 text-muted-foreground" />
    </button>
  </div>;
}
