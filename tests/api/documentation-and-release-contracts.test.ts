import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { generateApiDocsHtml, generateApiDocsMarkdown } from '../../scripts/generate-api-docs';
import { validateRemoteAssetManifest } from '../../src/web/remote-assets';
import { methodIds } from '../../src/schemas/index';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('远程皮肤文档中的 JSON 清单保留所有资源包和文件', () => {
  const guide = read('../../docs/CUSTOMIZATION.md');
  const sample = /```json\n([\s\S]+?)\n```/.exec(guide)?.[1];
  assert.ok(sample);
  const parsed = JSON.parse(sample);
  const manifest = validateRemoteAssetManifest(parsed);
  assert.ok(manifest);
  assert.deepEqual(manifest.skins, parsed.skins);
  assert.deepEqual({ ...manifest.packages }, parsed.packages, '解析器不得静默丢弃示例中的包或文件');
  for (const pack of Object.values(manifest.packages)) {
    assert.match(pack.fingerprint, /^[a-f0-9]{20}$/);
    for (const file of pack.files) assert.match(file.hash, /^[a-f0-9]{64}$/);
  }
});

test('API 文档与独立 HTTP 示例使用默认 Worker 端口且与当前协议契约同步', () => {
  const md = generateApiDocsMarkdown('');
  const html = generateApiDocsHtml('');
  for (const content of [
    md, html, read('../../public/api-docs/app.js'),
    read('../../examples/http-client.mjs'), read('../../examples/http_client.py'),
  ]) {
    assert.match(content, /http:\/\/127\.0\.0\.1:8787\b/);
    assert.doesNotMatch(content, /127\.0\.0\.1:18788\b/);
  }
  assert.doesNotMatch(md, /仍可能是问题数组/);
  assert.match(md, /nextCursor/);
  for (const status of ['415', '422', '503']) {
    assert.ok(html.includes(`<code>${status}</code>`), `API HTML 文档缺少状态码 ${status}`);
  }
});

test('简介与方法注册表一致，README 和 Skill 区分源码与离线运行版本', () => {
  const llms = read('../../public/llms.txt');
  assert.ok(llms.includes(`${methodIds.length} Eastern and Western`));
  assert.ok(llms.includes(`${methodIds.length} 项东方与西洋术数`));
  const { engines } = JSON.parse(read('../../package.json'));
  for (const file of [
    '../../README.md', ...['en', 'ja', 'ko', 'vi', 'zh-TW'].map((lang) => `../../docs/README.${lang}.md`),
    '../../skills/mingyu/references/FAQ.md',
  ]) {
    const requirements = read(file).replace(/>=\s+/g, '>=');
    assert.ok(requirements.includes(engines.node), `${file} 缺少源码 Node.js 版本要求`);
    assert.ok(requirements.includes('>=22.0.0') || requirements.includes('Node.js 22'), `${file} 缺少离线 CLI Node.js 版本要求`);
  }
});

test('CI 与 Release 使用固定版本的官方 Actions 并执行产物冒烟', () => {
  const buildActions = [
    'actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4',
    'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4',
    'pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6',
  ];
  for (const workflow of ['ci', 'release']) {
    const content = read(`../../.github/workflows/${workflow}.yml`);
    const actions = workflow === 'ci' ? buildActions : [...buildActions,
      'actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02 # v4',
      'actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093 # v4',
    ];
    assert.deepEqual([...content.matchAll(/^\s*uses: (.+)$/gm)].map((match) => match[1]), actions);
    assert.match(content, /pnpm build:cli-variant -- --preset=bazi\s+node scripts\/smoke-bazi-cli\.mjs/);
    assert.match(content, /unzip -q .*mingyu-skill\.zip/);
    assert.match(content, /node scripts\/smoke-release\.mjs/);
  }
});
