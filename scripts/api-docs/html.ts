import {
  calendarExamples, LOCAL_API_ORIGIN, pythonClientExample, type ApiDocsModel, type MethodDocEntry,
} from './schema-fields';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const API_DOCS_STYLES = `    :root {
      color-scheme: light dark;
      --bg: #f8f6f2;
      --surface: #ffffff;
      --surface-soft: #f2efe9;
      --border: rgba(28, 25, 23, 0.12);
      --text: #1c1917;
      --muted: #57534e;
      --accent: #b83b2b;
      --accent-soft: rgba(184, 59, 43, 0.1);
      --code-bg: #1e1b18;
      --code-text: #f5f2eb;
      --ok: #15803d;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #141210;
        --surface: #1d1a17;
        --surface-soft: #26221e;
        --border: rgba(245, 242, 235, 0.14);
        --text: #f3efe8;
        --muted: #a8a29e;
        --accent: #e06352;
        --accent-soft: rgba(224, 99, 82, 0.16);
        --code-bg: #110f0d;
        --code-text: #efeae0;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.65;
    }
    a { color: var(--accent); text-decoration: none; }
    a:hover { text-decoration: underline; }
    code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
    .topbar {
      position: sticky;
      top: 0;
      z-index: 20;
      background: color-mix(in srgb, var(--surface) 92%, transparent);
      backdrop-filter: blur(10px);
      border-bottom: 1px solid var(--border);
    }
    .topbar-inner {
      max-width: 1360px;
      margin: 0 auto;
      padding: 12px 20px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .brand { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 16px; color: var(--text); }
    .seal {
      width: 28px; height: 28px; border-radius: 7px; display: inline-grid; place-items: center;
      background: var(--accent); color: #fff; font-size: 14px;
    }
    .top-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .btn {
      display: inline-flex; align-items: center; gap: 6px; padding: 7px 13px; border-radius: 8px;
      border: 1px solid var(--border); background: var(--surface); color: var(--text);
      font-size: 13px; cursor: pointer; font-weight: 500;
    }
    .btn:hover { border-color: var(--accent); text-decoration: none; }
    .btn-primary { background: var(--accent); border-color: var(--accent); color: #fff; }
    .btn-primary:hover { opacity: 0.92; }
    .layout {
      max-width: 1360px;
      margin: 0 auto;
      display: grid;
      grid-template-columns: 270px minmax(0, 1fr);
      gap: 24px;
      padding: 24px 20px 64px;
    }
    .sidebar {
      position: sticky;
      top: 72px;
      max-height: calc(100vh - 92px);
      overflow: auto;
      padding: 14px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
    }
    .search-input {
      width: 100%;
      padding: 8px 11px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--surface-soft);
      color: var(--text);
      font-size: 13px;
      margin-bottom: 12px;
    }
    .doc-nav-group { margin-bottom: 14px; }
    .doc-nav-group-title { font-size: 12px; font-weight: 700; color: var(--muted); margin: 6px 4px; }
    .doc-nav-item {
      display: flex; justify-content: space-between; align-items: center; gap: 8px;
      padding: 5px 8px; border-radius: 7px; font-size: 12.5px; color: var(--text);
    }
    .doc-nav-item:hover { background: var(--surface-soft); text-decoration: none; }
    .doc-nav-item code { color: var(--accent); font-size: 11.5px; }
    .doc-nav-item span { color: var(--muted); font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .content { min-width: 0; display: flex; flex-direction: column; gap: 24px; }
    .hero, .doc-card, .method-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 22px 24px;
    }
    .hero h1 { margin: 0 0 8px; font-size: 24px; }
    .hero p { margin: 0 0 14px; color: var(--muted); }
    .ai-banner {
      background: var(--surface-soft);
      border: 1px dashed var(--accent);
      border-radius: 12px;
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .ai-banner-head { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; }
    .ai-prompt-pre {
      margin: 0; padding: 12px; border-radius: 8px; background: var(--code-bg); color: var(--code-text);
      font-size: 12.5px; white-space: pre-wrap; word-break: break-word;
    }
    .section-heading { font-size: 20px; margin: 8px 0 14px; padding-bottom: 8px; border-bottom: 1px solid var(--border); }
    .doc-table-wrap { overflow-x: auto; margin: 12px 0; }
    .doc-table { width: 100%; border-collapse: collapse; font-size: 13px; }
    .doc-table th, .doc-table td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); vertical-align: top; }
    .doc-table th { background: var(--surface-soft); font-weight: 600; white-space: nowrap; }
    .req-yes { color: var(--accent); font-weight: 700; }
    .req-no { color: var(--muted); }
    .method-card { margin-bottom: 16px; }
    .method-title-row { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 6px; }
    .method-title-row h3 { margin: 0; font-size: 17px; }
    .method-id { background: var(--accent-soft); color: var(--accent); padding: 2px 8px; border-radius: 6px; font-weight: 700; font-size: 13px; }
    .cat-badge { font-size: 12px; color: var(--muted); background: var(--surface-soft); padding: 2px 8px; border-radius: 999px; }
    .method-desc { margin: 4px 0; color: var(--text); font-size: 14px; }
    .method-prompt-note { margin: 6px 0 0; color: var(--muted); font-size: 13px; }
    .code-box { margin-top: 12px; border-radius: 10px; overflow: hidden; border: 1px solid var(--border); }
    .code-head {
      display: flex; justify-content: space-between; align-items: center; padding: 6px 12px;
      background: var(--surface-soft); font-size: 12px; color: var(--muted);
    }
    .copy-btn {
      border: 1px solid var(--border); background: var(--surface); color: var(--text);
      padding: 3px 9px; border-radius: 6px; font-size: 12px; cursor: pointer;
    }
    .copy-btn.is-copied { border-color: var(--ok); color: var(--ok); }
    .code-box pre {
      margin: 0; padding: 12px 14px; background: var(--code-bg); color: var(--code-text);
      font-size: 12.5px; overflow-x: auto;
    }
    .doc-details { margin-top: 10px; }
    .doc-details summary { cursor: pointer; font-size: 13px; color: var(--accent); font-weight: 500; }
    .hidden { display: none !important; }
    @media (max-width: 920px) {
      .layout { grid-template-columns: 1fr; }
      .sidebar { position: static; max-height: none; }
    }`;

function renderMethodCard(entry: MethodDocEntry, groupLabel: string, htmlOrigin: string): string {
  const examplePretty = JSON.stringify(entry.examplePayload, null, 2);
  const exampleCompact = JSON.stringify(entry.examplePayload);
  const rowsHtml = entry.fields.length
    ? `<div class="doc-table-wrap"><table class="doc-table"><thead><tr><th>参数路径</th><th>类型</th><th>必填</th><th>说明</th></tr></thead><tbody>${entry.fields
        .map(
          (f) =>
            `<tr><td><code>${escapeHtml(f.path)}</code></td><td><code>${escapeHtml(f.type)}</code></td><td>${
              f.required ? '<span class="req-yes">是</span>' : '<span class="req-no">否</span>'
            }</td><td>${escapeHtml(f.description)}</td></tr>`,
        )
        .join('')}</tbody></table></div>`
    : '';
  const calendarExtra =
    entry.method === 'calendar'
      ? `<details class="doc-details"><summary>查看全部 6 种 calendar.kind 请求示例</summary><div class="code-box"><div class="code-head"><span>JSON · calendar 示例集</span><button type="button" class="copy-btn" data-copy-target="next">复制 JSON</button></div><pre>${escapeHtml(
          JSON.stringify(calendarExamples, null, 2),
        )}</pre></div></details>`
      : '';

  return `
<article class="method-card" id="method-${entry.method}" data-method-card data-search="${escapeHtml(`${entry.method} ${entry.label} ${entry.enLabel} ${entry.description}`.toLowerCase())}">
  <div class="method-head">
    <div class="method-title-row">
      <code class="method-id">${entry.method}</code>
      <h3>${escapeHtml(entry.label)} / ${escapeHtml(entry.enLabel)}</h3>
      <span class="cat-badge">${escapeHtml(groupLabel)}</span>
    </div>
    <p class="method-desc">${escapeHtml(entry.description)}</p>
    <p class="method-prompt-note"><strong>提示词选项 (prompt)：</strong>${escapeHtml(entry.promptSummary)}</p>
  </div>
  ${rowsHtml}
  <div class="code-box">
    <div class="code-head"><span>POST /api/calculate · 示例请求体</span><button type="button" class="copy-btn" data-copy-target="next">复制 JSON</button></div>
    <pre>${escapeHtml(examplePretty)}</pre>
  </div>
  <div class="code-box">
    <div class="code-head"><span>cURL · 直接调用</span><button type="button" class="copy-btn" data-copy-target="next">复制 cURL</button></div>
    <pre class="curl-snippet" data-curl-json="${escapeHtml(exampleCompact)}">curl -X POST '${htmlOrigin}/api/calculate' -H 'content-type: application/json' -d '${escapeHtml(
      exampleCompact.replace(/'/g, `'\\''`),
    )}'</pre>
  </div>
  ${calendarExtra}
</article>`;
}

export function renderApiDocsHtml(model: ApiDocsModel, markdownContent: string, baseUrl: string): string {
  const configuredOrigin = baseUrl.replace(/\/+$/, '');
  const htmlOrigin = escapeHtml(configuredOrigin);
  const exampleOrigin = configuredOrigin || LOCAL_API_ORIGIN;

  const navGroupsHtml = model.groups.map(({ group, entries }) => {
    const links = entries
      .map(
        (entry) =>
          `<a class="doc-nav-item" href="#method-${entry.method}" data-search-target="${escapeHtml(`${entry.method} ${entry.label} ${entry.enLabel}`)}"><code>${entry.method}</code><span>${escapeHtml(entry.label)}</span></a>`,
      )
      .join('');
    return `<div class="doc-nav-group"><div class="doc-nav-group-title">${escapeHtml(group.label)} · ${escapeHtml(group.labelEn)}</div>${links}</div>`;
  }).join('');

  const methodsHtml = model.groups.map(({ group, entries }) => {
    const cards = entries.map((entry) => renderMethodCard(entry, group.label, htmlOrigin)).join('');
    return `<section class="category-section" id="cat-${group.id}"><h2 class="section-heading">${escapeHtml(group.label)} · ${escapeHtml(group.labelEn)}</h2>${cards}</section>`;
  }).join('');

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>命语 V2 · HTTP REST API 完整接入文档</title>
  <style>
${API_DOCS_STYLES}
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <div class="brand">
        <span class="seal">语</span>
        <span>命语 V2 · HTTP REST API 完整接入文档</span>
      </div>
      <div class="top-actions">
        <a class="btn" href="/">← 返回工作台</a>
        <a class="btn" href="/openapi.json" target="_blank" rel="noopener">OpenAPI 3.1 (.json)</a>
        <a class="btn" href="/api-docs.md" target="_blank" rel="noopener">查看纯文本版 (.md)</a>
        <button type="button" class="btn" id="copy-md-url-btn">复制 AI 文档直链</button>
        <button type="button" class="btn btn-primary" id="copy-full-md-btn">复制完整 Markdown</button>
      </div>
    </div>
  </header>

  <div class="layout">
    <aside class="sidebar" aria-label="文档目录">
      <input type="search" id="doc-search" class="search-input" placeholder="搜索术数（如 bazi / 紫微 / 塔罗）">
      <div class="doc-nav-group">
        <div class="doc-nav-group-title">接入指南</div>
        <a class="doc-nav-item" href="#overview"><span>接口总览与三步流程</span></a>
        <a class="doc-nav-item" href="#rules"><span>分页、时区与错误码</span></a>
        <a class="doc-nav-item" href="#sdk-examples"><span>Node.js / Python 示例</span></a>
      </div>
      ${navGroupsHtml}
    </aside>

    <main class="content">
      <section class="hero" id="overview">
        <h1>命语 V2 HTTP REST API 接口文档 / Mingyu V2 API Guide</h1>
        <p>无状态 JSON 协议，覆盖全部 ${model.methodCount} 种传统术数与历法典籍工具（支持 <code>outputLanguage</code> 输出任意语言解读）。人类开发者可直接查阅下方字段与示例；使用 AI Agent 接入时，直接把下方提示词复制发给 AI 即可。</p>
        <div class="ai-banner">
          <div class="ai-banner-head">
            <strong>给 AI Agent 的一键接入指令（含 Markdown 文档直链）</strong>
            <button type="button" class="btn btn-primary copy-btn" id="copy-ai-prompt-btn">复制指令给 AI</button>
          </div>
          <pre class="ai-prompt-pre" id="ai-prompt-text"></pre>
        </div>
      </section>

      <section class="doc-card" id="endpoints">
        <h2 class="section-heading">一、核心 HTTP 端点</h2>
        <p>当前检测到的服务地址：<code id="live-origin-label" data-configured-origin="${htmlOrigin}">${htmlOrigin || '/'}</code>（若部署了 <code>ACCESS_TOKEN</code>，所有请求须加 <code>Authorization: Bearer &lt;令牌&gt;</code> 请求头）。</p>
        <div class="doc-table-wrap">
          <table class="doc-table">
            <thead><tr><th>方法</th><th>路径</th><th>用途</th><th>参数 / 请求体</th></tr></thead>
            <tbody>
              <tr><td><code>GET</code></td><td><code>/api/health</code></td><td>健康检查，返回运行状态与开放方法数量</td><td>无</td></tr>
              <tr><td><code>GET</code></td><td><code>/api/methods</code></td><td>获取当前开放的所有术数方法 ID</td><td>无</td></tr>
              <tr><td><code>GET</code></td><td><code>/api/schema</code></td><td>获取输入参数 JSON Schema 与追问 Schema</td><td>可选 <code>?method=bazi</code></td></tr>
              <tr><td><code>GET</code></td><td><code>/api/prompts</code></td><td>获取提示词主题、流派与范围选项</td><td>可选 <code>?method=bazi</code></td></tr>
              <tr><td><code>POST</code></td><td><code>/api/calculate</code></td><td>执行排盘；支持 <code>responseMode: "compact"</code> 与可选 <code>outputLanguage</code></td><td><code>{ "method": "bazi", "input": { ... }, "responseMode": "compact", "outputLanguage"?: "en" }</code></td></tr>
              <tr><td><code>POST</code></td><td><code>/api/prompt</code></td><td>基于 <code>repromptToken</code> 或完整 <code>result</code> 追问，不重排（支持 <code>outputLanguage</code>）</td><td><code>{ "repromptToken": "...", "question": "新问题", "outputLanguage"?: "en" }</code></td></tr>
              <tr><td><code>GET</code></td><td><code>/openapi.json</code></td><td>标准 OpenAPI 3.1 规范（支持 Dify/Coze/FastGPT 直接导入）</td><td>无</td></tr>
              <tr><td><code>POST</code></td><td><code>/mcp?mode=router</code></td><td>极简 4 工具远程 MCP 模式（节省约 97% 工具定义上下文）</td><td>Streamable HTTP</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="doc-card" id="rules">
        <h2 class="section-heading">二、接入规范与注意事项</h2>
        <ul>
          <li><strong>首次算盘与追问分离</strong>：调用 <code>POST /api/calculate</code> 后完整保存返回的 JSON；用户追问时调用 <code>POST /api/prompt</code> 传回完整 <code>result</code> 与新 <code>question</code>，随机类术数（六爻、塔罗、灵签等）严禁追问时重新算盘。</li>
          <li><strong>提示词读取</strong>：直接把返回对象中的 <code>prompt.text</code> 交给大模型，里面已包含完整盘面事实与理法约束。</li>
          <li><strong>分页续取</strong>：黄历（<code>almanac</code>）、周易检索（<code>zhouyi</code>）、汉字筛选（<code>character-query</code>）和合盘变化比较通过 <code>nextOffset</code> 续页；七政与星盘出生范围（<code>qizheng-range</code> / <code>astrolabe-range</code>）按 <code>nextCursor</code> 逐秒分页（<code>qimen-lifetime</code> / <code>bazi-synastry</code> 候选索引按 <code>nextIndex</code>）。</li>
          <li><strong>错误码</strong>：<code>400</code> 参数或方法无效；<code>401</code> 缺少或错误 Bearer Token；<code>404</code> 路由不存在；<code>413</code> 请求体超出 1 MiB；<code>415</code> 须使用 <code>application/json</code>；<code>422</code> 超出远端计算预算；<code>500</code> 服务内部错误；<code>503</code> 计算所需静态资源暂不可用。</li>
        </ul>
      </section>

      ${methodsHtml}

      <section class="doc-card" id="sdk-examples">
        <p>追问请求字段 ${model.protocol.reprompt.map((key) => `<code>${escapeHtml(key)}</code>`).join('、')}。令牌与完整原盘任选一种。</p>
        <p>结构化错误字段 ${model.protocol.errors.map((key) => `<code>${escapeHtml(key)}</code>`).join('、')}。错误码与状态 ${model.protocol.codes.map(escapeHtml).join('、')}。</p>
        <h2 class="section-heading">三、零依赖客户端代码范例（compact + repromptToken）</h2>
        <div class="code-box">
          <div class="code-head"><span>Node.js (22.15.0+) · compact + repromptToken</span><button type="button" class="copy-btn" data-copy-target="next">复制 JS 代码</button></div>
          <pre class="origin-replace-pre">const BASE_URL = '${escapeHtml(exampleOrigin)}';
const res = await fetch(\`\${BASE_URL}/api/calculate\`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    method: 'tarot',
    input: { question: '近期工作应注意什么？', tarot: { spread: 'three' } },
    responseMode: 'compact',
  }),
});
const first = await res.json();
console.log(first.prompt.text);

const followRes = await fetch(\`\${BASE_URL}/api/prompt\`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ repromptToken: first.repromptToken, question: '接下来可以如何行动？' }),
});
const followup = await followRes.json();
console.log(followup.prompt.text);</pre>
        </div>
        <div class="code-box">
          <div class="code-head"><span>Python (3.9+) · 标准库 urllib</span><button type="button" class="copy-btn" data-copy-target="next">复制 Python 代码</button></div>
          <pre class="origin-replace-pre">${escapeHtml(pythonClientExample(exampleOrigin))}</pre>
        </div>
      </section>
    </main>
  </div>

  <script id="raw-markdown-data" type="application/json">${JSON.stringify(markdownContent).replace(/</g, '\\u003c')}</script>
  <script defer src="/api-docs/app.js"></script>
</body>
</html>
`;
}
