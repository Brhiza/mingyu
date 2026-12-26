import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function createCdpConnection(socket, timeoutMs = 15_000) {
  const pending = new Map();
  const runtimeErrors = [];
  let id = 0;
  let failure;
  let opened;
  let failedToOpen;
  const ready = new Promise((resolve, reject) => {
    opened = resolve;
    failedToOpen = reject;
  });
  const openingTimer = setTimeout(() => fail(new Error('CDP 连接超时')), timeoutMs);

  function fail(error) {
    if (failure) return;
    failure = error;
    clearTimeout(openingTimer);
    failedToOpen(error);
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    pending.clear();
  }

  socket.addEventListener('open', () => {
    clearTimeout(openingTimer);
    opened();
  }, { once: true });
  socket.addEventListener('close', () => fail(new Error('CDP 连接已关闭')));
  socket.addEventListener('error', () => fail(new Error('CDP 连接失败')));
  socket.addEventListener('message', ({ data }) => {
    let msg;
    try {
      msg = JSON.parse(data);
    } catch (error) {
      fail(error);
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const details = msg.params?.exceptionDetails;
      runtimeErrors.push(details?.exception?.description ?? details?.text ?? 'Unknown exception');
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
      runtimeErrors.push(msg.params.args?.map((arg) => arg.value ?? arg.description).join(' ') || 'console.error');
    }
    const call = pending.get(msg.id);
    if (!call) return;
    pending.delete(msg.id);
    clearTimeout(call.timer);
    if (msg.error) call.reject(new Error(msg.error.message));
    else call.resolve(msg.result);
  });

  function send(method, params = {}) {
    if (failure) return Promise.reject(failure);
    return new Promise((resolve, reject) => {
      const commandId = ++id;
      const timer = setTimeout(() => fail(new Error(`CDP 命令超时（${method}）`)), timeoutMs);
      pending.set(commandId, { resolve, reject, timer });
      try {
        socket.send(JSON.stringify({ id: commandId, method, params }));
      } catch (error) {
        fail(error);
      }
    });
  }

  return {
    ready, send, runtimeErrors,
    close() {
      fail(new Error('CDP 连接已关闭'));
      try {
        socket.close?.();
      } catch {}
    },
  };
}

const CHROME_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

const STDERR_TAIL_LIMIT = 4096;
const DEVTOOLS_WS_PORT_RE = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//;

async function isExecutable(filePath) {
  try {
    await access(filePath, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export async function resolveChromeCandidates(env = process.env) {
  const configured = env.CHROME_PATH?.trim();
  if (configured) {
    if (await isExecutable(configured)) return [configured];
    throw new Error(`环境变量 CHROME_PATH 指向的 Chrome 或 Chromium 不存在或不可执行：${configured}`);
  }
  const uniqueCandidates = [...new Set([env.CHROME_BIN?.trim(), ...CHROME_CANDIDATES].filter(Boolean))];
  const executables = [];
  for (const candidate of uniqueCandidates) {
    if (await isExecutable(candidate)) executables.push(candidate);
  }
  if (executables.length === 0) {
    throw new Error('未找到 Chrome 或 Chromium；请通过 CHROME_PATH 指定。');
  }
  return executables;
}

export async function findChromeExecutable() {
  return (await resolveChromeCandidates())[0];
}

function isRunning(child) {
  return Boolean(child) && child.exitCode === null && child.signalCode === null;
}

export async function terminateChildProcess(child, graceMs = 1500) {
  if (!isRunning(child) || !child.pid) return;
  const closed = new Promise((resolve) => child.once('exit', resolve));
  const killTree = (signal) => {
    try {
      if (process.platform !== 'win32') process.kill(-child.pid, signal);
      else child.kill(signal);
    } catch {}
  };
  const waitExit = async () => {
    let timer;
    try {
      await Promise.race([
        closed,
        new Promise((resolve) => { timer = setTimeout(resolve, graceMs); }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };
  killTree('SIGTERM');
  await waitExit();
  if (isRunning(child)) {
    killTree('SIGKILL');
    await waitExit();
  }
}

const SIGNAL_CODES = { SIGINT: 130, SIGTERM: 143 };

function formatStderrSuffix(stderrTail) {
  const trimmed = stderrTail.trim();
  return trimmed ? `\nChrome stderr：\n${trimmed}` : '';
}

function buildChromeArgs(dir) {
  const isLinux = process.platform === 'linux';
  const isCi = Boolean(process.env.CI || process.env.GITHUB_ACTIONS);
  return [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-sync',
    '--disable-default-apps',
    '--mute-audio',
    '--remote-debugging-port=0',
    `--user-data-dir=${dir}`,
    ...(isLinux
      ? [
          '--disable-dev-shm-usage',
          '--disable-breakpad',
          '--disable-crash-reporter',
          '--password-store=basic',
          '--use-mock-keychain',
        ]
      : []),
    ...(isLinux && isCi ? ['--no-sandbox', '--disable-setuid-sandbox'] : []),
    'about:blank',
  ];
}

async function launchChromeCandidate(executable, userDataDirPrefix) {
  const dir = await mkdtemp(join(tmpdir(), userDataDirPrefix));
  let chrome;
  let cdp;
  let spawnError;
  let stderrTail = '';
  let stderrPort;
  let stderrEnded = Promise.resolve();
  let cleanupPromise;

  const signalHandlers = [];
  const detachSignalHandlers = () => {
    for (const [signal, handler] of signalHandlers) process.off(signal, handler);
    signalHandlers.length = 0;
  };

  const cleanup = () => {
    if (cleanupPromise) return cleanupPromise;
    cleanupPromise = (async () => {
      detachSignalHandlers();
      cdp?.close();
      await terminateChildProcess(chrome);
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch((error) => {
        console.warn(`清理 Chrome 临时目录失败（${dir}）：${error instanceof Error ? error.message : String(error)}`);
      });
    })();
    return cleanupPromise;
  };

  for (const [signal, exitCode] of Object.entries(SIGNAL_CODES)) {
    const handler = () => {
      void cleanup().finally(() => process.exit(exitCode));
    };
    signalHandlers.push([signal, handler]);
    process.once(signal, handler);
  }

  try {
    const env = process.platform === 'linux'
      ? {
          ...process.env,
          DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS || '/dev/null',
        }
      : undefined;

    chrome = spawn(executable, buildChromeArgs(dir), {
      stdio: ['ignore', 'ignore', 'pipe'],
      detached: process.platform !== 'win32',
      ...(env ? { env } : {}),
    });
    chrome.once('error', (error) => {
      spawnError = error;
    });
    if (chrome.stderr) {
      chrome.stderr.setEncoding('utf8');
      stderrEnded = new Promise((resolve) => {
        chrome.stderr.once('end', resolve);
        chrome.stderr.once('close', resolve);
      });
      chrome.stderr.on('data', (chunk) => {
        stderrTail = (stderrTail + chunk).slice(-STDERR_TAIL_LIMIT);
        if (!stderrPort) {
          const match = DEVTOOLS_WS_PORT_RE.exec(stderrTail);
          if (match) stderrPort = Number(match[1]);
        }
      });
    }

    const flushStderr = () => {
      let timer;
      return Promise.race([
        stderrEnded,
        new Promise((resolve) => { timer = setTimeout(resolve, 150); }),
      ]).finally(() => clearTimeout(timer));
    };

    let port;
    for (let i = 0; i < 300; i++) {
      if (spawnError) {
        await flushStderr();
        throw new Error(`Chrome 启动失败（${executable}）：${spawnError.message}${formatStderrSuffix(stderrTail)}`);
      }
      if (!isRunning(chrome)) {
        await flushStderr();
        throw new Error(`Chrome 意外提前退出（${executable}，code=${chrome.exitCode ?? chrome.signalCode}）${formatStderrSuffix(stderrTail)}`);
      }
      if (stderrPort) {
        port = stderrPort;
        break;
      }
      try {
        port = Number((await readFile(join(dir, 'DevToolsActivePort'), 'utf8')).split('\n')[0]);
        if (port) break;
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!port) {
      throw new Error(`Chrome 未启动（${executable}）${formatStderrSuffix(stderrTail)}`);
    }

    const response = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, {
      method: 'PUT',
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new Error(`Chrome 调试页创建失败（${executable}）：HTTP ${response.status}${formatStderrSuffix(stderrTail)}`);
    }
    const target = await response.json();
    if (!target?.webSocketDebuggerUrl) {
      throw new Error(`Chrome 未返回有效的调试 WebSocket 地址（${executable}）${formatStderrSuffix(stderrTail)}`);
    }

    cdp = createCdpConnection(new WebSocket(target.webSocketDebuggerUrl));
    await cdp.ready;
    return { cdp, cleanup, dir, chrome };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

export async function launchHeadlessChrome({ userDataDirPrefix = 'mingyu-browser-' } = {}) {
  const candidates = await resolveChromeCandidates();
  const failures = [];
  for (const executable of candidates) {
    try {
      return await launchChromeCandidate(executable, userDataDirPrefix);
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length === 1) throw failures[0];
  throw new Error(
    `全部 Chrome 候选启动失败：\n${failures.map((error) => `- ${error instanceof Error ? error.message : String(error)}`).join('\n')}`,
  );
}
