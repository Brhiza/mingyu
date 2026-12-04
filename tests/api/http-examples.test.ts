import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test, { type TestContext } from 'node:test';
import { generateApiDocsHtml, generateApiDocsMarkdown } from '../../scripts/generate-api-docs';
import worker from '../../src/worker';

const hasPython = spawnSync('python3', ['-c', 'import sys; sys.exit(sys.version_info < (3, 9))']).status === 0;
const nodeSource = `
import { calculate, reprompt } from './examples/http-client.mjs';
const result = await calculate('liuyao', { question: '原问题', currentTime: '2025-01-01T00:00:00Z', liuyao: { method: 'manual', yaos: [6,7,8,9,7,8] } });
const followup = await reprompt('liuyao', result, '继续追问', { currentTime: '2030-01-01T00:00:00Z', prompt: { liuyaoTemplate: 'shiye' } });
console.log(JSON.stringify({ result, followup }));`;
const pythonSource = `
import sys, json
sys.path.insert(0, 'examples')
from http_client import calculate, reprompt
result = calculate('liuyao', {'question': '原问题', 'currentTime': '2025-01-01T00:00:00Z', 'liuyao': {'method': 'manual', 'yaos': [6,7,8,9,7,8]}})
followup = reprompt('liuyao', result, '继续追问', current_time='2030-01-01T00:00:00Z', prompt={'liuyaoTemplate': 'shiye'})
print(json.dumps({'result': result, 'followup': followup}))`;

function run(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: { ...process.env, ...env, PYTHONDONTWRITEBYTECODE: '1', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' } });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => code === 0 ? resolve(stdout) : reject(new Error(`${command} exited ${code}: ${stderr}`)));
  });
}

async function exercise(t: TestContext, language: 'node' | 'python') {
  const requests: { url: string; authorization?: string; body: any }[] = [];
  const server = createServer(async (request, response) => {
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const body = Buffer.concat(chunks).toString();
      requests.push({ url: request.url!, authorization: request.headers.authorization, body: JSON.parse(body) });
      const result = await worker.fetch(new Request(`http://localhost${request.url!.replace(/^\/prefix/, '')}`, {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: request.headers.authorization ?? '' }, body,
      }), { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'tarot,liuyao', ACCESS_TOKEN: 'test-token' });
      response.writeHead(result.status, Object.fromEntries(result.headers));
      response.end(Buffer.from(await result.arrayBuffer()));
    } catch (error) { response.writeHead(500); response.end(String(error)); }
  });
  try {
    await once(server.listen(0, '127.0.0.1'), 'listening');
  } catch (error) {
    if (!process.env.CI && (error as NodeJS.ErrnoException).code === 'EPERM') {
      t.skip('当前环境禁止绑定本地回环端口');
      return;
    }
    throw error;
  }
  const env = { MINGYU_BASE_URL: `http://127.0.0.1:${(server.address() as { port: number }).port}/prefix/`, MINGYU_ACCESS_TOKEN: 'test-token' };
  try {
    const command = language === 'node' ? process.execPath : 'python3';
    const importArgs = language === 'node'
      ? ['--input-type=module', '-e', "import { calculate, reprompt } from './examples/http-client.mjs'; if (!calculate || !reprompt) throw Error('missing exports');"]
      : ['-c', "import sys; sys.path.insert(0, 'examples'); from http_client import calculate, reprompt"];
    await run(command, importArgs, env);
    assert.equal(requests.length, 0, '导入模块不应发起请求');
    const args = language === 'node' ? ['--input-type=module', '-e', nodeSource] : ['-c', pythonSource];
    const { result, followup } = JSON.parse(await run(command, args, env));
    assert.deepEqual(result.data.yaoArray, [6, 7, 8, 9, 7, 8]);
    assert.match(followup.prompt.text, /继续追问/);
    assert.ok(followup.prompt.text.includes(result.data.originalName));
    assert.deepEqual(requests.map((item) => item.url), ['/prefix/api/calculate', '/prefix/api/prompt']);
    assert.ok(requests.every((item) => item.authorization === 'Bearer test-token'));
    assert.deepEqual(requests[1].body.result, result);
    assert.deepEqual(requests[1].body.prompt, { liuyaoTemplate: 'shiye' });
    assert.equal(requests[1].body.currentTime, '2030-01-01T00:00:00Z');
    const script = language === 'node' ? 'examples/http-client.mjs' : 'examples/http_client.py';
    const cli = JSON.parse(await run(command, [script, '初次问题', '后续问题'], env));
    assert.equal(cli.result.data.cards.length, 3);
    assert.match(cli.followup.prompt.text, /后续问题/);
    for (const card of cli.result.data.cards) assert.ok(cli.followup.prompt.text.includes(card.name));
    assert.deepEqual(requests.slice(2).map((item) => item.url), ['/prefix/api/calculate', '/prefix/api/prompt']);
  } finally { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); }
}

test('JavaScript 示例可导入、调用和追问', (t) => exercise(t, 'node'));
test('Python 示例可导入、调用和追问', { skip: hasPython ? false : '需要 Python 3.9+' }, (t) => exercise(t, 'python'));

test('生成的 Markdown 与 HTML Python 示例拒绝携带 Bearer 令牌的跨源重定向', { skip: hasPython ? false : '需要 Python 3.9+' }, async () => {
  const markdownExample = /```python\n([\s\S]+?)\n```/.exec(generateApiDocsMarkdown(''))?.[1];
  const htmlExample = /复制 Python 代码<\/button><\/div>\s*<pre class="origin-replace-pre">([\s\S]+?)<\/pre>/.exec(generateApiDocsHtml(''))?.[1]
    .replaceAll('&#39;', "'").replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
  assert.ok(markdownExample);
  assert.equal(htmlExample, markdownExample, 'HTML 复制按钮与 Markdown 应使用同一可运行示例');
  // Stub only the HTTP connection. The standard urllib redirect machinery still processes the response.
  const harness = `
from email.message import Message
from io import BytesIO
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import HTTPHandler
from urllib.response import addinfourl

source = ${JSON.stringify(markdownExample)}
for status in (301, 302, 303, 307, 308):
    requests = []
    class FixtureHandler(HTTPHandler):
        def http_open(self, request):
            requests.append((request.full_url, request.get_header('Authorization')))
            headers = Message()
            headers['Location'] = 'http://redirect.example/collect'
            response = addinfourl(BytesIO(b''), headers, request.full_url, status)
            response.msg = 'Redirect'
            return response

    # Keep default handlers, including HTTPErrorProcessor and HTTPRedirectHandler.
    with patch('urllib.request.HTTPHandler', FixtureHandler):
        try:
            exec(source, {})
        except HTTPError as error:
            assert error.code == status, error
        else:
            raise AssertionError('redirect must raise an HTTP error')
    assert requests == [('http://127.0.0.1:8787/api/calculate', 'Bearer test-token')], requests
`;
  await run('python3', ['-c', harness], { MINGYU_BASE_URL: '', MINGYU_ACCESS_TOKEN: 'test-token' });
});
