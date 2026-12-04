import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Script } from 'node:vm';
import { z } from 'zod/v4';
import { generateApiDocsHtml, generateApiDocsMarkdown } from '../../scripts/generate-api-docs';
import * as bundledLocales from '../../scripts/stubs/zod-locales';

test('static app routes enforce CSP with the PWA, asset, and AI sources', () => {
  const headers = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8');
  assert.doesNotMatch(headers, /Content-Security-Policy-Report-Only:/i);
  assert.match(headers, /^\/theme-init\.js\r?\n[ \t]+Cache-Control: no-cache\s*$/m);

  const appHeaders = headers.match(/^\/\*\r?\n((?:[ \t]+[^\r\n]+\r?\n?)+)/m)?.[1];
  const policy = appHeaders?.match(/^[ \t]+Content-Security-Policy:[ \t]+([^\r\n]+)$/mi)?.[1];
  assert.ok(policy, 'the /* rule must enforce the app policy');
  const sources = Object.fromEntries(policy.split(';').map((directive) => {
    const [name, ...values] = directive.trim().split(/\s+/);
    return [name, values];
  }));
  assert.deepEqual(sources, {
    'default-src': ["'self'"],
    'script-src': ["'self'"],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', 'https:'],
    'font-src': ["'self'", 'data:'],
    'connect-src': ["'self'", 'https:', 'http://localhost:*', 'http://127.0.0.1:*'],
    'worker-src': ["'self'", 'blob:'],
    'frame-ancestors': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
  });
});

test('generated API docs load a same-origin script and embed Markdown as data', () => {
  const origin = 'https://brand.example';
  const html = generateApiDocsHtml(origin);
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.equal(scripts.length, 2);
  const [, jsonAttributes, markdown] = scripts[0];
  assert.match(jsonAttributes, /\btype="application\/json"/);
  assert.equal(JSON.parse(markdown), generateApiDocsMarkdown(origin));
  assert.deepEqual(scripts[1].slice(1), [' defer src="/api-docs/app.js"', '']);
  assert.doesNotMatch(html, /<[a-z][^>]*\son[a-z]+\s*=/i);
  assert.match(html, /data-configured-origin="https:\/\/brand\.example"/);
  const script = readFileSync(new URL('../../public/api-docs/app.js', import.meta.url), 'utf8');
  new Script(script, { filename: '/api-docs/app.js' });
});

test('Zod safeParse preserves default English and both Chinese locale formats', () => {
  const schema = z.object({ name: z.string().min(3), age: z.number() });
  const english = [
    'Too small: expected string to have >=3 characters',
    'Invalid input: expected number, received string',
  ];
  const expected = {
    en: english,
    zhCN: ['数值过小：期望 string >=3 字符', '无效输入：期望 数字，实际接收 string'],
    zhTW: ['數值過小：預期 string 應為 >=3 字元', '無效的輸入值：預期為 number，但收到 string'],
  };
  const messages = () => {
    const result = schema.safeParse({ name: 'a', age: '3' });
    assert.equal(result.success, false);
    return result.error.issues.map(({ message }) => message);
  };

  assert.deepEqual(messages(), english);
  const { localeError } = z.config();
  try {
    for (const locale of ['en', 'zhCN', 'zhTW'] as const) {
      assert.equal(bundledLocales[locale], z.locales[locale]);
      z.config(bundledLocales[locale]());
      assert.deepEqual(messages(), expected[locale]);
    }
  } finally {
    z.config({ localeError });
  }
});
