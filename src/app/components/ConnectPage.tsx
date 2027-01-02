import * as React from 'react';
import { Check, Copy, Download, ExternalLink, KeyRound, PlugZap } from 'lucide-react';
import { APP_NAME, resolveApiOrigin } from '../../brand-config';
import type { Method } from '../../method-meta';
import { webExamples } from '../../web/web-examples';
import { Badge, Button, Card, Input, PageHeader, SegmentedTabs, toast } from '../../components/ui/index';
import { buttonVariants } from '../../components/ui/button';
import { useCopyFeedback } from '../hooks/useCopyFeedback';
import { cn } from '../../lib/utils';

const INTEGRATIONS = [
  { id: 'mcp', label: '远程 MCP' },
  { id: 'rest', label: 'REST 接口' },
  { id: 'skill', label: 'Agent Skill' },
] as const;
const MCP_CLIENTS = [
  { id: 'claude', label: 'Claude' }, { id: 'cursor', label: 'Cursor' },
  { id: 'windsurf', label: 'Windsurf' }, { id: 'generic', label: '通用' },
] as const;
const EXAMPLES: readonly { id: Method; label: string }[] = [
  { id: 'bazi', label: '八字排盘' }, { id: 'ziwei', label: '紫微斗数' },
  { id: 'liuyao', label: '六爻占卜' }, { id: 'qimen', label: '奇门遁甲' },
  { id: 'zhouyi', label: '周易经典' }, { id: 'tarot', label: '塔罗牌阵' },
];
const ENDPOINTS = [
  ['GET', '/api/methods', '全部术数方法列表'], ['POST', '/api/calculate', '执行排盘与生成提示词'],
  ['POST', '/api/prompt', '基于原盘重新生成追问'], ['GET', '/api/schema', '查询入参 JSON Schema'],
] as const;
const CODE_FORMATS = [{ id: 'curl', label: 'cURL' }, { id: 'json', label: 'JSON' }] as const;
const rowClass = 'flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted px-3 py-2.5';

function mcpConfig(url: string, client: typeof MCP_CLIENTS[number]['id']) {
  const server = (config: object) => ({ mcpServers: { mingyu: config } });
  return JSON.stringify({
    claude: server({ command: 'npx', args: ['-y', 'mcp-remote', url] }),
    cursor: server({ url }),
    windsurf: server({ serverUrl: url, type: 'streamable-http' }),
    generic: { transport: 'streamable-http', url, headers: { Authorization: 'Bearer <可选访问令牌>' } },
  }[client], null, 2);
}

async function probe(url: string, label: string, init: RequestInit, read: (response: Response) => Promise<string | null>) {
  const started = performance.now();
  try {
    const response = await fetch(url, init);
    const info = `HTTP ${response.status} · ${Math.round(performance.now() - started)} ms`;
    if (!response.ok) return { ok: false, line: `✕ ${label}：异常（${info}）` };
    const detail = await read(response);
    return detail === null
      ? { ok: false, line: `△ ${label}：响应未解析（${info}）` }
      : { ok: true, line: `✓ ${label}：${detail}（${info}）` };
  } catch (error) {
    return { ok: false, line: `✕ ${label}：失败（${error instanceof Error ? error.message : '网络错误'}）` };
  }
}

function CodePanel({ title, content, action, prose = false }: {
  title: string; content: string; action: React.ReactNode; prose?: boolean;
}) {
  return (
    <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-muted">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2 text-xs font-bold">
        <span>{title}</span>{action}
      </div>
      <pre className={cn('overflow-x-auto p-3 text-xs text-foreground', prose ? 'whitespace-pre-wrap font-sans' : 'whitespace-pre font-mono')}>{content}</pre>
    </div>
  );
}

export interface ConnectPageProps {
  onNavigateHome?: () => void;
}

export function ConnectPage(_props: ConnectPageProps = {}) {
  const apiOrigin = resolveApiOrigin(typeof window === 'undefined' ? undefined : window.location.origin);
  const origin = apiOrigin === '/' ? '' : apiOrigin;
  const mcpUrl = `${origin}/mcp?mode=router`;
  const skillPath = '/downloads/mingyu-skill.zip';
  const skillUrl = `${origin}${skillPath}`;
  const [tab, setTab] = React.useState<typeof INTEGRATIONS[number]['id']>('mcp');
  const [client, setClient] = React.useState<typeof MCP_CLIENTS[number]['id']>('claude');
  const [method, setMethod] = React.useState<Method>('bazi');
  const [format, setFormat] = React.useState<typeof CODE_FORMATS[number]['id']>('curl');
  const [showProbe, setShowProbe] = React.useState(false);
  const [token, setToken] = React.useState('');
  const [probeState, setProbeState] = React.useState<{ label: string; tone: 'outline' | 'good' | 'warn'; log: string; busy?: boolean }>();
  const { copiedId: copied, copy: copyWithFeedback } = useCopyFeedback();
  const probeAbortRef = React.useRef<AbortController | null>(null);
  const cancelActiveProbe = React.useCallback(() => {
    const active = probeAbortRef.current;
    probeAbortRef.current = null;
    active?.abort();
  }, []);
  React.useEffect(() => cancelActiveProbe, [cancelActiveProbe]);

  const runProbe = async () => {
    cancelActiveProbe();
    const controller = new AbortController();
    probeAbortRef.current = controller;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 15_000);
    setShowProbe(true);
    setProbeState({ label: '检测中…', busy: true, tone: 'outline', log: `正在测试 ${origin}/api/methods 与 ${mcpUrl} …` });
    try {
      const apiHeaders = new Headers(token.trim() ? { Authorization: `Bearer ${token.trim()}` } : {});
      const api = await probe(`${origin}/api/methods`, 'REST API', { headers: apiHeaders, signal: controller.signal }, async response => {
        const { methods } = await response.json() as { methods?: unknown };
        return `连通 · ${Array.isArray(methods) ? methods.length : 0} 项`;
      });
      if (probeAbortRef.current !== controller) return;
      if (controller.signal.aborted) {
        if (timedOut) {
          setProbeState({ label: '检测超时', tone: 'warn', log: '✕ REST API：请求超时（15 秒）\n✕ 远程 MCP：未继续检测（已超时）' });
        }
        return;
      }
      const mcpHeaders = new Headers(apiHeaders);
      mcpHeaders.set('content-type', 'application/json');
      mcpHeaders.set('accept', 'application/json, text/event-stream');
      const mcp = await probe(mcpUrl, '远程 MCP', {
        method: 'POST', headers: mcpHeaders, signal: controller.signal, body: JSON.stringify({
          jsonrpc: '2.0', id: 1, method: 'initialize', params: {
            protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'mingyu-web-connect', version: '2.0.0' },
          },
        }),
      }, async response => {
        const raw = await response.text();
        const eventStream = response.headers.get('content-type')?.includes('text/event-stream');
        const lastEvent = eventStream ? raw.split(/\r?\n/).filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).trim()).filter(line => line && line !== '[DONE]').at(-1) : raw;
        const parsed = lastEvent ? JSON.parse(lastEvent) as { result?: unknown } : null;
        return parsed?.result ? '握手成功' : null;
      });
      if (probeAbortRef.current !== controller) return;
      if (controller.signal.aborted) {
        if (timedOut) {
          setProbeState({ label: api.ok ? '部分可用' : '检测超时', tone: api.ok ? 'outline' : 'warn',
            log: `${api.line}\n✕ 远程 MCP：请求超时（15 秒）` });
        }
        return;
      }
      const available = Number(api.ok) + Number(mcp.ok);
      setProbeState({ label: ['未就绪', '部分可用', '全部在线'][available],
        tone: available === 2 ? 'good' : available === 1 ? 'outline' : 'warn', log: `${api.line}\n${mcp.line}` });
    } finally {
      window.clearTimeout(timeoutId);
      if (probeAbortRef.current === controller) probeAbortRef.current = null;
    }
  };

  const copy = (id: string, label: string, action: string, content: string, primary = false) => (
    <Button size="xs" variant={primary ? 'primary' : 'secondary'} onClick={async () => {
      if (await copyWithFeedback(id, content)) {
        toast.success(`已复制：${label}`);
      } else {
        toast.error(`无法自动复制「${label}」，请手动复制。`);
      }
    }}>
      {copied === id ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      {copied === id ? '已复制' : action}
    </Button>
  );
  const responseExample = { method, input: webExamples[method] };
  const payload = JSON.stringify(responseExample).replace(/'/g, `'\\''`);
  const requestExample = format === 'json' ? JSON.stringify(responseExample, null, 2)
    : `curl -X POST '${origin}/api/calculate' \\\n  -H 'content-type: application/json' \\\n  -d '${payload}'`;
  const config = mcpConfig(mcpUrl, client);
  const agentDocs = `阅读以下${APP_NAME} REST API 文档并帮我完成接口接入：\n${origin}/api-docs.md`;
  const skillInstructions = `从 ${skillUrl} 下载并解压到 Agent 技能目录，按其中 SKILL.md 使用 node scripts/mingyu.mjs 本地执行排盘与占卜。`;
  const integrationLinks = {
    mcp: { url: mcpUrl, actions: copy('mcp-url', 'MCP 地址', '复制地址', mcpUrl) },
    rest: { url: `${origin}/api-docs`, actions: [
      { path: '/api-docs', label: '网页文档', primary: true },
      { path: '/api-docs.md', label: 'Markdown (.md)' },
    ].map(({ path, label, primary }) => <a key={path} href={path} target="_blank" rel="noopener noreferrer"
      className={buttonVariants({ variant: primary ? 'primary' : undefined, size: 'xs' })}>
      {primary && <ExternalLink className="size-3" />}{label}
    </a>) },
    skill: { url: skillUrl, actions: <>
      <a href={skillPath} download="mingyu-skill.zip" className={buttonVariants({ variant: 'primary', size: 'xs' })}>
        <Download className="size-3" />下载压缩包
      </a>
      {copy('skill-url', '下载直链', '复制链接', skillUrl)}
    </> },
  };
  const link = integrationLinks[tab];

  return (
    <div className="mx-auto grid w-full min-w-0 max-w-[var(--workspace-canvas-form,760px)] gap-3 pb-10">
      <PageHeader title="开发者接入" rightSlot={<div className="flex flex-wrap items-center gap-2">
        {probeState && <Badge variant={probeState.tone}>{probeState.label}</Badge>}
        <Button variant={showProbe ? 'pillActive' : 'secondary'} size="sm" onClick={() => setShowProbe(previous => !previous)}>
          <KeyRound className="size-3.5" />访问令牌
        </Button>
        <Button variant="primary" size="sm" disabled={probeState?.busy} onClick={() => void runProbe()}>
          <PlugZap className="size-3.5" />{probeState?.busy ? '测试中…' : '测试连通'}
        </Button>
      </div>} />
      {showProbe && <Card className="grid min-w-0 gap-3 bg-muted p-4">
        <label className="grid gap-1.5 text-xs font-bold text-content-secondary">访问令牌（可选）
          <Input type="password" autoComplete="off" value={token} onChange={event => setToken(event.target.value)}
            placeholder="未配置 ACCESS_TOKEN 时留空即可" />
        </label>
        {probeState && <pre className="overflow-x-auto rounded-lg border border-border bg-popover p-3 text-xs">{probeState.log}</pre>}
      </Card>}
      <Card className="grid min-w-0 gap-4 p-3 sm:p-5">
        <div className="border-b border-border pb-3.5">
          <SegmentedTabs options={INTEGRATIONS} value={tab} onValueChange={setTab} ariaLabel="外部 AI 接入方式" fullWidthOnMobile />
        </div>
        <div className={rowClass}>
          <code className="min-w-0 flex-1 basis-45 truncate font-mono text-xs font-bold text-foreground">{link.url}</code>
          <div className="flex flex-wrap items-center gap-2">{link.actions}</div>
        </div>
        {tab === 'mcp' && <>
          <SegmentedTabs options={MCP_CLIENTS} value={client} onValueChange={setClient} ariaLabel="选择 MCP 客户端" fullWidthOnMobile />
          <CodePanel title="JSON 配置" content={config} action={copy('mcp-cfg', 'MCP 配置', '复制配置', config)} />
        </>}
        {tab === 'rest' && <>
          <div className="grid gap-2 sm:grid-cols-2">
            {ENDPOINTS.map(([verb, path, summary]) => <div key={path} className={cn(rowClass, 'py-2 text-xs')}>
              <span className="flex items-center gap-1.5 font-mono"><Badge variant={verb === 'POST' ? 'accent' : 'outline'}>{verb}</Badge>{path}</span>
              <span className="text-muted-foreground">{summary}</span>
            </div>)}
          </div>
          <div className={cn(rowClass, 'text-xs font-bold')}>AI Agent 接入指令{copy('api-agent', 'Agent 接入指令', '复制指令', agentDocs, true)}</div>
          <details className="min-w-0 rounded-xl border border-border bg-muted p-3">
            <summary className="cursor-pointer text-xs font-bold">请求示例（cURL / JSON）</summary>
            <div className="mt-3 grid min-w-0 gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {EXAMPLES.map(({ id, label }) => <Button key={id} variant={method === id ? 'pillActive' : 'pill'} size="xs" onClick={() => setMethod(id)}>{label}</Button>)}
                <SegmentedTabs options={CODE_FORMATS} value={format} onValueChange={setFormat} ariaLabel="请求示例格式" />
              </div>
              <CodePanel title={format === 'curl' ? 'POST /api/calculate' : '请求体'} content={requestExample}
                action={copy('api-sample', '请求示例', '复制', requestExample)} />
            </div>
          </details>
        </>}
        {tab === 'skill' && <CodePanel prose title="AI Agent 安装指令" content={skillInstructions}
          action={copy('skill-agent', 'Skill 安装指令', '复制指令', skillInstructions, true)} />}
      </Card>
    </div>
  );
}
