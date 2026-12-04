import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { generateApiDocsHtml, generateApiDocsMarkdown } from '../../scripts/generate-api-docs';
import { buildSkillZipBuffer, buildStandaloneCli } from '../../scripts/build-skill-package.mjs';
import { bundleLicenseEntries } from '../../scripts/bundle-licenses.mjs';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { methodIds } from '../../src/schemas/index';

const rootDir = fileURLToPath(new URL('../..', import.meta.url));

test('API 文档生成器覆盖全部已注册术数与核心端点', () => {
  const md = generateApiDocsMarkdown('https://mingyu.example');
  const html = generateApiDocsHtml();

  for (const endpoint of ['/api/methods', '/api/schema', '/api/prompts', '/api/calculate', '/api/prompt']) {
    assert.ok(md.includes(endpoint), `Markdown 缺少 ${endpoint}`);
    assert.ok(html.includes(endpoint), `HTML 缺少 ${endpoint}`);
  }
  for (const method of methodIds) {
    assert.ok(md.includes(`\`${method}\``), `Markdown 缺少术数 ${method}`);
    assert.ok(html.includes(`id="method-${method}"`), `HTML 缺少术数锚点 ${method}`);
  }
  assert.ok(html.includes('/api-docs.md'), 'HTML 应包含纯文本版链接');
});

test('本地 CLI 与 Skill 压缩包可独立运行并完成排盘与追问', () => {
  const cliBytes = buildStandaloneCli(rootDir);
  const zip = buildSkillZipBuffer(rootDir, cliBytes);
  assert.ok(zip.length > 1024 * 1024, 'Skill 压缩包应包含完整打包后的单文件 JS');
  assert.equal(zip.readUInt32LE(0), 0x04034b50, '应输出标准 ZIP 文件头');

  const scratch = mkdtempSync(join(tmpdir(), 'mingyu-cli-test-'));
  try {
    const archive = join(scratch, 'mingyu-skill.zip');
    writeFileSync(archive, zip);
    execFileSync('unzip', ['-q', archive, '-d', scratch]);
    const skill = join(scratch, 'mingyu');
    for (const entry of [
      'SKILL.md', '.mcp.json', 'references/FAQ.md', 'references/time-calibration.md',
      'references/scenario-natal.md', 'references/scenario-divination.md',
      'references/scenario-naming.md', 'scripts/mingyu.mjs',
    ]) {
      assert.ok(readFileSync(join(skill, entry), 'utf8').trim(), `解压后的 ${entry} 不应为空`);
    }
    const mcpConfig = JSON.parse(readFileSync(join(skill, '.mcp.json'), 'utf8'));
    assert.equal(mcpConfig.mcpServers?.mingyu?.type, 'http');
    assert.equal(mcpConfig.mcpServers?.mingyu?.url, 'https://your-mingyu-host.example/mcp?mode=router');
    const standalone = join(skill, 'scripts/mingyu.mjs');
    const packagedCli = readFileSync(standalone);
    assert.deepEqual(packagedCli, cliBytes);
    const banner = packagedCli.toString('utf8').split('*/', 1)[0];
    for (const { name, data } of bundleLicenseEntries(rootDir)) {
      assert.deepEqual(readFileSync(join(skill, name)), data, `解压后的 ${name} 应保留完整许可`);
      assert.ok(banner.includes(`${name}\n\n${data.toString('utf8').trimEnd()}`), `CLI 顶部应包含 ${name}`);
    }

    const methodsOut = JSON.parse(execFileSync(process.execPath, [standalone, 'methods'], { cwd: scratch, encoding: 'utf8' }));
    assert.deepEqual(methodsOut.methods, methodIds);

    const calcPath = join(scratch, 'result.json');
    const calcOut = JSON.parse(
      execFileSync(
        process.execPath,
        [
          standalone,
          'calculate',
          'tarot',
          '--input',
          JSON.stringify({ question: '测试运势', tarot: { spread: 'single', manualCards: [{ id: 1, reversed: false }] } }),
          '--output',
          calcPath,
        ],
        { cwd: scratch, encoding: 'utf8' },
      ),
    );
    assert.equal(calcOut.method, 'tarot');
    assert.ok(calcOut.prompt?.text);

    const repromptOut = JSON.parse(
      execFileSync(
        process.execPath,
        [standalone, 'reprompt', '--result-file', calcPath, '--question', '接下来如何行动？'],
        { cwd: scratch, encoding: 'utf8' },
      ),
    );
    assert.ok(repromptOut.prompt?.text.includes('接下来如何行动？'));

    // Exercise the offline ZIP paging commands documented in the Skill.
    const runCli = (...args: string[]) => JSON.parse(execFileSync(process.execPath, [standalone, ...args], {
      cwd: scratch, encoding: 'utf8', timeout: 15_000,
    }));
    const inputPath = join(scratch, 'input.json');
    for (const method of ['qizheng-range', 'astrolabe-range'] as const) {
      const example = methodExamples[method];
      const input = { ...example, range: { ...example.range, pageSize: 1, cursor: 0 } };
      for (let pageNumber = 1; pageNumber <= 2; pageNumber++) {
        writeFileSync(inputPath, JSON.stringify(input));
        const pagePath = join(scratch, `${method}-page-${pageNumber}.json`);
        const page = runCli('calculate', method, '--input-file', inputPath, '--output', pagePath);
        assert.equal(page.data.range.startIndex, input.range.cursor);
        assert.equal(page.data.range.nextCursor, pageNumber === 1 ? 1 : null);
        assert.match(runCli('reprompt', '--result-file', pagePath, '--question', '核对当前页').prompt.text, /核对当前页/);
        input.range.cursor = page.data.range.nextCursor;
      }
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
