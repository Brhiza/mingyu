import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('完整验收实际拒绝 skip、todo、空清单和缺少跨端交付的全绿子进程', t => {
  const dir = mkdtempSync(join(tmpdir(), 'mingyu-delivery-guard-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'guard.test.mjs');
  const { NODE_TEST_CONTEXT: _context, ...env } = process.env;
  const check = (code: string, batch = 'performance') => {
    writeFileSync(file, 'import test from "node:test";\n' + code);
    return spawnSync(process.execPath, [
      '--test', '--test-reporter=./scripts/delivery-report.mjs', file,
    ], { env: { ...env, MINGYU_DELIVERY_BATCH: batch }, encoding: 'utf8' });
  };
  const positive = 'test("ok", () => {});';
  assert.equal(check(positive).status, 0);
  for (const code of ['test.skip("skipped")', 'test("skip",t=>t.skip())', 'test.todo("todo")']) {
    const res = check(positive + code);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /不可漏跑、跳过、待办或取消/);
  }
  const omitted = check(positive, 'main');
  assert.equal(omitted.status, 1);
  assert.match(omitted.stderr, /全量交付漏验 236 项/);
  const filtered = spawnSync(process.execPath, ['scripts/run-tests.mjs', '--full-delivery', '--test-name-pattern=only'], {
    env, encoding: 'utf8',
  });
  assert.equal(filtered.status, 1);
  assert.match(filtered.stderr, /test:full 不接受筛选参数/);
});

test('本地完整质检、CI、发布在相应产物生成后执行完整交付复验，发布验收先于上传', () => {
  const read = (name: string) => readFileSync(name, 'utf8');
  const manifest = JSON.parse(read('package.json'));
  assert.equal(manifest.scripts['test:full'], 'node scripts/run-tests.mjs --full-delivery');
  assert.equal(manifest.scripts['check:delivery-profile'], 'node scripts/check-delivery-profile.mjs');
  const local = read('scripts/check-all.mjs');
  assert.match(local, /scripts\/run-tests\.mjs', '--full-delivery'/);
  assert.ok(local.indexOf('scripts/check-delivery-profile.mjs') > local.indexOf('scripts/check-mcp-profile.mjs'));
  for (const file of ['ci', 'release']) {
    const flow = read('.github/workflows/' + file + '.yml');
    const full = flow.indexOf('pnpm test:full');
    const smoke = flow.indexOf('node scripts/smoke-release.mjs');
    const delivery = flow.indexOf('node scripts/check-delivery-profile.mjs');
    assert.ok(full > 0 && full < smoke && smoke < delivery);
    if (file === 'release') assert.ok(delivery < flow.indexOf('uses: actions/upload-artifact'));
  }
});
