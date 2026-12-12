import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, describe } from 'node:test';
import { fileURLToPath } from 'node:url';
import { generateApiDocsHtml, generateApiDocsMarkdown } from '../../scripts/generate-api-docs';
import { buildSkillZipBuffer, buildStandaloneCli } from '../../scripts/build-skill-package.mjs';
import { bundleLicenseEntries } from '../../scripts/bundle-licenses.mjs';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { methodIds } from '../../src/schemas/index';
import { calculate } from '../../src/core';
import { formatCaseLifeEventsForPrompt, normalizeCaseLifeEvents } from '../../src/web/workspace/cases-store';

describe("connect artifacts", () => {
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
});

describe("standalone variant and school contracts", () => {
  test('八字多流派（盲派/新派/调候/古法格局/子平）均输出流派算法口径核验', async () => {
    const res = (await calculate('bazi', {
      question: '看看事业和做功',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male',
      prompt: { schools: ['ziping', 'mangpai', 'xinpai', 'tiaohou', 'geju'] },
    })) as { prompt: { text: string } };

    const text = res.prompt.text;
    assert.match(text, /【流派算法口径核验】/);
    assert.match(text, /子平派口径/);
    assert.match(text, /盲派做功口径.*宾位\[年月\].*主位\[日时\].*体用归属/);
    assert.match(text, /新派口径.*紧贴作用链.*旬空落支/);
    assert.match(text, /《穷通》调候派口径/);
    assert.match(text, /《子平真诠》格局派口径/);
  });

  test('紫微多流派（含新增中州派与钦天四化来因宫）均输出流派算法口径核验', async () => {
    const res = (await calculate('ziwei', {
      question: '看看命局格局与四化',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male',
      prompt: { schools: ['sanhe', 'feixing', 'sihua', 'zhongzhou'] },
    })) as { prompt: { text: string } };

    const text = res.prompt.text;
    assert.match(text, /【流派算法口径核验】/);
    assert.match(text, /三合派口径.*三方四正主星/);
    assert.match(text, /飞星派口径/);
    assert.match(text, /钦天四化派口径.*来因宫/);
    assert.match(text, /中州派口径/);
  });

  test('八宅、玄空飞星与西洋星盘（含希腊古典）输出流派算法口径核验', async () => {
    const bazhaiRes = (await calculate('bazhai', {
      question: '看看宅命相配',
      person: { kind: 'gua', mingGua: '坎' },
      house: { kind: 'mountain', sitMountain: '壬' },
      prompt: { schools: ['bazhaimingjing', 'yangzhaisanyao'] },
    })) as { prompt: { text: string } };
    assert.match(bazhaiRes.prompt.text, /《八宅明镜》口径/);
    assert.match(bazhaiRes.prompt.text, /《阳宅三要》口径/);

    const xuankongRes = (await calculate('xuankong', {
      question: '看看九运飞星',
      construction: { year: 2024 },
      orientation: { kind: 'mountain', sitMountain: '子' },
      prompt: { schools: ['shenshi', 'wuchang'] },
    })) as { prompt: { text: string } };
    assert.match(xuankongRes.prompt.text, /沈氏玄空派口径/);
    assert.match(xuankongRes.prompt.text, /无常派玄空口径/);

    const astroRes = (await calculate('astrolabe', {
      question: '看看本命星盘',
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8, latitude: 39.9, longitude: 116.4 },
      prompt: { schools: ['modern', 'traditional', 'hellenistic'] },
    })) as { prompt: { text: string } };
    assert.match(astroRes.prompt.text, /现代心理占星口径/);
    assert.match(astroRes.prompt.text, /传统古典占星口径/);
    assert.match(astroRes.prompt.text, /希腊古典占星口径.*昼夜阵营/);
  });

  test('单科精简包可独立构建并运行八字相关方法，且拒绝未包含的术数', () => {
    const scratch = mkdtempSync(join(tmpdir(), 'mingyu-cli-variant-'));
    const buildScript = fileURLToPath(new URL('../../scripts/build-cli-variant.mjs', import.meta.url));
    const bundlePath = join(scratch, 'mingyu-bazi.mjs');
    const options = { cwd: scratch, encoding: 'utf8' as const };
    try {
      execFileSync(process.execPath, [buildScript, '--preset=bazi', '--out-dir', scratch], options);
      const banner = readFileSync(bundlePath, 'utf8').split('*/', 1)[0];
      for (const { name, data } of bundleLicenseEntries(fileURLToPath(new URL('../..', import.meta.url)))) {
        assert.ok(banner.includes(`${name}\n\n${data.toString('utf8').trimEnd()}`), `精简 CLI 顶部应包含 ${name}`);
      }
      const smokeScript = fileURLToPath(new URL('../../scripts/smoke-bazi-cli.mjs', import.meta.url));
      execFileSync(process.execPath, [smokeScript, bundlePath], options);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test('占卜、择日、七政与五运六气多流派（含新增流派）输出流派算法口径核验', async () => {
    const tarotRes = (await calculate('tarot', {
      question: '看看这件事发展',
      tarot: { spread: 'three', manualCards: [{ id: 1, reversed: false }, { id: 2, reversed: true }, { id: 3, reversed: false }] },
      prompt: { schools: ['rws', 'yuansu', 'narrative', 'marseille'] },
    })) as { prompt: { text: string } };
    assert.match(tarotRes.prompt.text, /【流派算法口径核验】/);
    assert.match(tarotRes.prompt.text, /马赛（Marseille）传统口径/);

    const xlrRes = (await calculate('xiaoliuren', {
      question: '今日出行如何',
      divinationTime: '2026-11-19T12:00:00+08:00',
      prompt: { schools: ['shunshu', 'gongjue', 'daoliu'] },
    })) as { prompt: { text: string } };
    assert.match(xlrRes.prompt.text, /顺数三宫传口径/);
    assert.match(xlrRes.prompt.text, /道家小六壬口径/);

    const taiyiRes = (await calculate('taiyi', {
      question: '年度趋势',
      taiyi: { scope: 'year', year: 2026 },
      prompt: { schools: ['zhuke', 'gongwei', 'jisuan'] },
    })) as { prompt: { text: string } };
    assert.match(taiyiRes.prompt.text, /主客定算派口径/);
    assert.match(taiyiRes.prompt.text, /积算十六神口径/);

    const jkjRes = (await calculate('jinkoujue', {
      question: '合作成否',
      divinationTime: '2026-11-19T12:00:00+08:00',
      jinkoujue: { method: 'branch', branch: '子' },
      prompt: { schools: ['siwei', 'fayong', 'wudong'] },
    })) as { prompt: { text: string } };
    assert.match(jkjRes.prompt.text, /四位生克派口径/);
    assert.match(jkjRes.prompt.text, /五动三动派口径/);

    const wuyunRes = (await calculate('wuyun-liuqi', {
      question: '今年运气特征',
      wuyun: { year: 2026 },
      prompt: { schools: ['yunqi', 'sitian', 'kezhu'] },
    })) as { prompt: { text: string } };
    assert.match(wuyunRes.prompt.text, /岁运太过不及口径/);
    assert.match(wuyunRes.prompt.text, /司天在泉口径/);

    const almanacRes = (await calculate('almanac', {
      question: '哪天适合搬家',
      topic: 'move',
      startDate: '2026-11-20',
      endDate: '2026-11-22',
      prompt: { schools: ['xiejibianfang', 'tongshu'] },
    })) as { prompt: { text: string } };
    assert.match(almanacRes.prompt.text, /《协纪辨方书》正统口径/);
    assert.match(almanacRes.prompt.text, /民间通书民俗口径/);
  });

  test('案例人生大事记过滤无效年份并格式化', () => {
    const events = normalizeCaseLifeEvents([
      { year: 2019, summary: '换城市工作' },
      { year: 1800, summary: '无效年份' },
      { year: 2022, summary: '结婚' },
    ]);
    assert.equal(events.length, 2);
    assert.equal(formatCaseLifeEventsForPrompt(events), '【已验证人生大事】\n2019年：换城市工作；2022年：结婚');
  });
});
