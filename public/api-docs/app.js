(function () {
  function normalizeHttpOrigin(value) {
    if (typeof value !== 'string') return '';
    const trimmed = value.trim().replace(/\/+$/, '');
    return /^https?:\/\/[^\s"'<>\\]+$/i.test(trimmed) ? trimmed : '';
  }

  function escapeSingleQuotedShell(value) {
    return String(value).replace(/'/g, "'\\''");
  }

  const originLabel = document.getElementById('live-origin-label');
  const configuredOrigin = originLabel && originLabel.dataset ? originLabel.dataset.configuredOrigin : '';
  const origin = normalizeHttpOrigin(configuredOrigin) ||
    normalizeHttpOrigin(window.location && window.location.origin !== 'null' ? window.location.origin : '');
  const localExampleOrigin = 'http://127.0.0.1:8787';
  const mdUrl = origin + '/api-docs.md';
  const openApiUrl = origin + '/openapi.json';
  const mcpRouterUrl = origin + '/mcp?mode=router';
  if (originLabel) originLabel.textContent = origin || '/';

  const aiPrompt = [
    '请先完整阅读这份命语 V2 API 接口文档（纯 Markdown 版）：',
    mdUrl,
    '',
    '补充可用资源：',
    '- OpenAPI 3.1 规范：' + openApiUrl,
    '- 极简远程 MCP（仅 4 个核心工具，最省 Token）：' + mcpRouterUrl,
    '',
    '阅读后请优先采用 responseMode: "compact" 与 repromptToken（或 /mcp?mode=router）完成接入与调用，避免大体积 JSON 占满上下文。',
  ].join('\n');
  const aiPromptNode = document.getElementById('ai-prompt-text');
  if (aiPromptNode) aiPromptNode.textContent = aiPrompt;

  document.querySelectorAll('.curl-snippet').forEach(function (node) {
    const raw = node.getAttribute('data-curl-json');
    if (!raw) return;
    node.textContent = "curl -X POST '" + escapeSingleQuotedShell(origin) + "/api/calculate' \\\n  -H 'content-type: application/json' \\\n  -d '" + escapeSingleQuotedShell(raw) + "'";
  });

  document.querySelectorAll('.origin-replace-pre').forEach(function (node) {
    if (!configuredOrigin && origin && node.textContent) node.textContent = node.textContent.replaceAll(localExampleOrigin, origin);
  });

  const copyStates = new WeakMap();

  function setCopyFeedback(btn, copied) {
    let state = copyStates.get(btn);
    if (!state) {
      state = { label: btn.textContent, request: 0, timer: undefined };
      copyStates.set(btn, state);
    }
    const request = ++state.request;
    clearTimeout(state.timer);
    btn.textContent = copied ? '✓ 已复制' : '复制失败';
    btn.classList.toggle('is-copied', copied);
    state.timer = setTimeout(function () {
      btn.textContent = state.label;
      btn.classList.remove('is-copied');
      state.timer = undefined;
    }, 1600);
    return request;
  }

  async function copyWithFeedback(btn, text) {
    let state = copyStates.get(btn);
    if (!state) {
      state = { label: btn.textContent, request: 0, timer: undefined };
      copyStates.set(btn, state);
    }
    const request = ++state.request;
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      // Clipboard access may require a secure context or browser permission.
    }
    if (request !== state.request) return;
    clearTimeout(state.timer);
    btn.textContent = copied ? '✓ 已复制' : '复制失败';
    btn.classList.toggle('is-copied', copied);
    state.timer = setTimeout(function () {
      btn.textContent = state.label;
      btn.classList.remove('is-copied');
      state.timer = undefined;
    }, 1600);
  }

  const copyMdUrlBtn = document.getElementById('copy-md-url-btn');
  if (copyMdUrlBtn) {
    copyMdUrlBtn.addEventListener('click', function () {
      copyWithFeedback(this, mdUrl);
    });
  }
  const copyAiPromptBtn = document.getElementById('copy-ai-prompt-btn');
  if (copyAiPromptBtn) {
    copyAiPromptBtn.addEventListener('click', function () {
      copyWithFeedback(this, aiPrompt);
    });
  }
  const copyFullMdBtn = document.getElementById('copy-full-md-btn');
  if (copyFullMdBtn) {
    copyFullMdBtn.addEventListener('click', function () {
      const dataNode = document.getElementById('raw-markdown-data');
      let rawMd = null;
      try {
        const parsed = JSON.parse((dataNode && dataNode.textContent) || '""');
        if (typeof parsed === 'string') rawMd = parsed;
      } catch {
        rawMd = null;
      }
      if (rawMd === null) {
        setCopyFeedback(this, false);
        return;
      }
      copyWithFeedback(this, rawMd);
    });
  }
  document.querySelectorAll('.copy-btn[data-copy-target="next"]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const box = btn.closest('.code-box');
      const pre = box && box.querySelector('pre');
      if (pre) copyWithFeedback(btn, pre.textContent || '');
    });
  });

  const searchInput = document.getElementById('doc-search');
  if (searchInput) {
    const cards = Array.from(document.querySelectorAll('[data-method-card]'));
    const navItems = Array.from(document.querySelectorAll('.doc-nav-item[data-search-target]'));
    searchInput.addEventListener('input', function () {
      const kw = searchInput.value.trim().toLowerCase();
      cards.forEach(function (card) {
        const matched = !kw || (card.getAttribute('data-search') || '').toLowerCase().includes(kw);
        card.classList.toggle('hidden', !matched);
      });
      navItems.forEach(function (item) {
        const matched = !kw || (item.getAttribute('data-search-target') || '').toLowerCase().includes(kw);
        item.classList.toggle('hidden', !matched);
      });
      document.querySelectorAll('.category-section').forEach(function (sec) {
        const hasVisible = sec.querySelector('[data-method-card]:not(.hidden)');
        sec.classList.toggle('hidden', Boolean(kw) && !hasVisible);
      });
    });
  }
})();
