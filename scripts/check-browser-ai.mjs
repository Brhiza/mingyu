import { createCdpConnection } from './browser-cdp.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const candidates = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

let executable;
for (const path of candidates) {
  try {
    await access(path);
    executable = path;
    break;
  } catch {}
}
if (!executable) {
  throw new Error('未找到 Chrome 或 Chromium；请通过 CHROME_PATH 指定。');
}

const pageUrl = process.env.MINGYU_BROWSER_TEST_URL ?? 'http://127.0.0.1:4173/';
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const withoutSentTime = (content) =>
  content.replace(/\n\n【本次发送时间（UTC）】\n\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/, '');

const calls = [];
const listCalls = [];
let simplePreflights = 0;

const provider = createServer(async (request, response) => {
  response.setHeader('access-control-allow-origin', '*');
  response.setHeader('access-control-allow-headers', 'authorization, content-type');
  response.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');

  if (request.method === 'OPTIONS') {
    if (request.url?.startsWith('/simple/')) {
      simplePreflights++;
      response.writeHead(403).end();
      return;
    }
    response.writeHead(204).end();
    return;
  }

  if (request.method === 'GET' && request.url?.endsWith('/models')) {
    listCalls.push(request.url);
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ data: [{ id: 'mock-model' }] }));
    return;
  }

  if (request.method !== 'POST' || !request.url?.endsWith('/chat/completions')) {
    response.writeHead(404).end();
    return;
  }

  let body = '';
  for await (const chunk of request) body += chunk;
  const parsed = JSON.parse(body);
  calls.push({ url: request.url, auth: request.headers.authorization, body: parsed });

  response.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
  });
  const user = withoutSentTime(String(parsed.messages?.at(-1)?.content ?? ''));
  const event = (content, finish) =>
    `data: ${JSON.stringify({
      choices: [{ delta: content ? { content } : {}, ...(finish ? { finish_reason: finish } : {}) }],
    })}\n\n`;

  if (user === '停止测试') {
    response.write(event('已收到部分'));
    return;
  }

  const text = user === '追问测试' ? '追问回复完成' : '首次回复完成';
  response.write(event(text.slice(0, 2)));
  setTimeout(() => {
    if (!response.destroyed) {
      response.end(event(text.slice(2), 'stop') + 'data: [DONE]\n\n');
    }
  }, 20);
});

await new Promise((resolve, reject) => {
  provider.once('error', reject);
  provider.listen(0, '127.0.0.1', resolve);
});

const base = `http://127.0.0.1:${provider.address().port}`;
const dir = await mkdtemp(join(tmpdir(), 'mingyu-browser-ai-'));
const chrome = spawn(
  executable,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=0',
    `--user-data-dir=${dir}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
);

let cdp;
try {
  let port;
  for (let i = 0; i < 100; i++) {
    try {
      port = Number((await readFile(join(dir, 'DevToolsActivePort'), 'utf8')).split('\n')[0]);
      if (port) break;
    } catch {}
    await pause(100);
  }
  assert.ok(port, 'Chrome 未启动');

  const target = await (
    await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, {
      method: 'PUT',
    })
  ).json();

  cdp = createCdpConnection(new WebSocket(target.webSocketDebuggerUrl));
  const { send, runtimeErrors } = cdp;
  await cdp.ready;
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  const navigation = await send('Page.navigate', { url: pageUrl });
  assert.ok(!navigation.errorText, navigation.errorText);

  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw Error(
        `${result.exceptionDetails.text} ${result.exceptionDetails.exception?.description ?? ''}`,
      );
    }
    return result.result.value;
  };

  const waitFor = async (expression, message) => {
    for (let i = 0; i < 120; i++) {
      try {
        if (await evaluate(expression)) return;
      } catch (error) {
        if (!/context.*(?:destroyed|not found)|Cannot find context/i.test(String(error))) throw error;
      }
      await pause(100);
    }
    throw new Error(message);
  };

  const clickByText = (selector, text) =>
    evaluate(`(() => {
      const el = [...document.querySelectorAll(${JSON.stringify(selector)})]
        .find((node) => node.textContent?.trim().includes(${JSON.stringify(text)}));
      if (!el) return false;
      el.click();
      return true;
    })()`);

  await waitFor(
    "Boolean(document.querySelector('#v2-workspace-root .workspace-shell'))",
    'React 工作台未挂载',
  );

  const click = (selector) => evaluate(`(() => {
    const button = document.querySelector(${JSON.stringify(selector)});
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`);
  const setField = (selector, value) => evaluate(`(() => {
    const field = document.querySelector(${JSON.stringify(selector)});
    if (!field) throw new Error('配置输入框未找到');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ${JSON.stringify(value)});
    field.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);

  // 通过设置中的 AI 模型表单配置连接并拉取模型。
  assert.equal(await click('.workspace-topbar-action-btn[aria-label="设置"]'), true);
  await waitFor("Boolean(document.querySelector('[role=dialog]'))", '设置未打开');
  assert.equal(await clickByText('.workspace-settings-modal [aria-label="设置分页"] button', 'AI 模型'), true);
  const baseField = '[role="dialog"] input[type="url"]';
  await waitFor(`Boolean(document.querySelector(${JSON.stringify(baseField)}))`, 'AI 模型表单未展开');
  await setField(baseField, `${base}/simple`);
  assert.equal(await clickByText('[role="dialog"] button', '获取模型'), true);
  await waitFor(
    "document.querySelector('[role=dialog] [role=status]')?.textContent?.includes('已获取')",
    '无密钥模型列表拉取未成功',
  );
  assert.ok(listCalls.includes('/simple/models'));
  assert.equal(simplePreflights, 0, '无密钥模型列表不应触发跨域预检');

  await setField(baseField, `${base}/v1`);
  await setField('[role="dialog"] input[type="password"]', 'test-key');
  assert.equal(await clickByText('[role="dialog"] button', '获取模型'), true);
  await waitFor(
    "document.querySelector('[role=dialog] [role=status]')?.textContent?.includes('已获取')",
    '带密钥模型列表拉取未成功',
  );
  assert.ok(listCalls.includes('/v1/models'));
  assert.equal(await click('[role="dialog"] [aria-label="展开模型列表"]'), true);
  assert.equal(await clickByText('[role="listbox"][aria-label="可选模型列表"] [role="option"]', 'mock-model'), true);
  assert.equal(await clickByText('[role="dialog"] button', '保存模型'), true);
  await waitFor(
    "document.querySelector('[role=dialog] [role=status]')?.textContent?.includes('已保存方案')",
    'AI 模型未保存',
  );
  assert.equal(await clickByText('.workspace-settings-head button', '关闭'), true);

  assert.equal(await clickByText('.workspace-topbar-tab', '命盘排盘'), true);
  await waitFor(
    "Boolean([...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === '开始排盘'))",
    '命盘输入表单未就绪',
  );
  assert.equal(await clickByText('button', '开始排盘'), true);
  await waitFor("[...document.querySelectorAll('button')].some((b) => b.textContent === '打开 AI 解读')", '结果页 AI 解读入口未显示');
  assert.equal(await evaluate("Boolean(document.querySelector('#ai-start'))"), false);
  assert.equal(await clickByText('button', '打开 AI 解读'), true);
  await waitFor("Boolean(document.querySelector('#ai-start') && !document.querySelector('#ai-start').disabled)", '结果页 AI 面板未就绪');

  await evaluate("document.querySelector('#ai-start').click()");
  await waitFor(
    "(document.querySelector('#ai-output')?.textContent ?? '').includes('首次回复完成')",
    '首次 AI 解读未流式完成',
  );

  // 测试继续追问
  await evaluate(`(() => {
    const q = document.querySelector('#ai-question');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(q, '追问测试');
    q.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await waitFor("Boolean(document.querySelector('#ai-ask:not(:disabled)'))", '追问按钮未就绪');
  assert.equal(await click('#ai-ask'), true);
  await waitFor(
    "(document.querySelector('#ai-output')?.textContent ?? '').includes('追问回复完成')",
    'AI 追问流式回复未完成',
  );

  // 测试流式中止
  await evaluate(`(() => {
    const q = document.querySelector('#ai-question');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(q, '停止测试');
    q.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await waitFor("Boolean(document.querySelector('#ai-ask:not(:disabled)'))", '追问按钮未就绪');
  assert.equal(await click('#ai-ask'), true);
  await waitFor(
    "(document.querySelector('#ai-output')?.textContent ?? '').includes('已收到部分') && !document.querySelector('#ai-stop').disabled",
    '中止测试未收到流式片段',
  );
  await evaluate("document.querySelector('#ai-stop').click()");
  await waitFor(
    "(document.querySelector('#ai-status')?.textContent ?? '').includes('已停止')",
    '中止后状态未更新为已停止',
  );

  assert.equal(calls.length, 3);
  assert.equal(calls[0].auth, 'Bearer test-key');
  assert.ok(calls.every((call) => call.body.model === 'mock-model' && call.body.stream === true));
  assert.ok(calls[1].body.messages.some((message) => message.role === 'assistant' && message.content === '首次回复完成'));
  assert.ok(calls[2].body.messages.some((message) => message.role === 'assistant' && message.content === '追问回复完成'));
  assert.deepEqual(runtimeErrors, [], `页面产生控制台错误或未捕获异常：${runtimeErrors.join(' | ')}`);
  console.log('真实 React 工作台 AI 接入与流式解读检查通过。');
} finally {
  cdp?.close();
  chrome.kill('SIGKILL');
  provider.closeAllConnections?.();
  provider.close();
  await rm(dir, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
}
