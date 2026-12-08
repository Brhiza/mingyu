import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { staticDataAssets, staticDataSpecs } from '../../scripts/static-data-version.mjs';
import { getPromptCatalog } from '../../src/catalog';
import { toCompactResult, unpackRepromptToken } from '../../src/core/compact';
import { calculate, reprompt } from '../../src/core';
import { DomainError } from '../../src/core/domain-error';
import { executeCalculate } from '../../src/core/service';
import { astrolabeIndependentInput, qimenLifetimeInput, type Method } from '../../src/schemas/index';
import { parseSnapshotTime } from '../../src/prompt/reprompt/snapshot-verifier';
import { browserStaticDataset, parseStaticDataset, validateStaticDataset, type StaticDatasetLoader } from '../../src/data/loaders/static-data';
import { birthTimezoneMinutes } from '../../src/systems/birth-time';
import { measureSitDirection } from '../../src/systems/compass';
import { buildDailyHoursTimeline } from '../../src/systems/fortune/timeline';
import { shichenFacts } from '../../src/systems/shichen-facts';
import { normalizeFixedOffsetMinutes as timezoneOffsetMinutes } from '../../src/systems/shared/resolved-instant';

const question = '如何核对这些资料？';
const currentTime = '2026-06-15T04:00:00.125Z';
const later = '2026-06-16T04:00:00.125Z';

test('整分钟时差按同一容差归整，即时盘保留 245 分钟及秒数', async () => {
  const timezone = 245 / 60;
  assert.equal(timezoneOffsetMinutes(timezone), 245);
  assert.equal(birthTimezoneMinutes(-timezone), -245);
  assert.equal(timezoneOffsetMinutes((245 + 5e-7) / 60), 245);
  assert.throws(() => timezoneOffsetMinutes((245 + 2e-6) / 60), /整分钟/);
  assert.throws(() => timezoneOffsetMinutes(Infinity), /UTC-12/);
  const result = await calculate('instant', { question, type: 'astrolabe', at: '2025-01-01T00:00:01Z',
    observer: { timezone, longitude: 60, latitude: 35 } });
  assert.equal(result.data.basis.timezone, timezone);
  assert.equal(result.data.basis.localDateTime, '2025-01-01T04:05:01');
  assert.match((await reprompt({ method: 'instant', result, question })).prompt.text, /2025-01-01 04:05:01/);
});

test('早晚子时、五不遇、日破、黄黑道与纳音均以有效日柱为依据', async () => {
  const { data } = await calculate('almanac', { question, topic: 'move', startDate: '2024-01-06', endDate: '2024-01-06' });
  const day = data.days[0], late = shichenFacts(day.ganzhi.day, 23), early = shichenFacts(day.ganzhi.day, 0);
  assert.equal(day.ganzhi.day, '己巳');
  assert.deepEqual([late.effectiveDayGanZhi, late.ganzhi, late.twelveStar, late.huangdao, late.wuBuYu, late.dayBreak],
    ['庚午', '丙子', '金匮', true, true, true]);
  assert.equal(early.effectiveDayGanZhi, '己巳');
  assert.equal(early.wuBuYu, false);
  assert.deepEqual(late.nayin, { dayElement: '土', hourElement: '水', relation: '日克时' });
  assert.deepEqual(day.hours.at(-1)?.nayin, late.nayin);
  assert.deepEqual(day.hours.at(-1)?.hourCautions, ['日破时', '五不遇时']);
  const fortune = buildDailyHoursTimeline(2024, 1, 6);
  assert.deepEqual(fortune.map(({ ganzhi, twelveStar }) => [ganzhi, twelveStar]), day.hours.map(({ ganzhi, twelveStar }) => [ganzhi, twelveStar]));
  assert.equal(fortune.at(-1)?.rating, '慎');
  assert.equal(fortune.at(-1)?.score, 48);
  assert.match(fortune.at(-1)!.note, /五不遇时/);
});

test('罗盘标出中心读数，每个坐山和交界运期都有对应盘与建议', async () => {
  const orientation = { kind: 'degree', reading: 'sit', degree: 8, uncertaintyDegrees: 1, northReference: 'true' } as const;
  const { candidates } = measureSitDirection(orientation);
  assert.deepEqual(candidates.map(({ sitMountain, isCenterReading }) => [sitMountain, isCenterReading]), [['子', false], ['癸', true]]);
  const result = await calculate('residential', { question, orientation, construction: { year: 2024 }, person: { kind: 'gua', mingGua: '坎' } });
  assert.deepEqual(result.data.xuankong?.charts.map((chart) => [chart.period.yun, chart.sitMountain, chart.isCenterReading]),
    [[8, '子', false], [8, '癸', true], [9, '子', false], [9, '癸', true]]);
  for (const period of [8, 9]) {
    assert.ok(result.data.advice.some((line) => new RegExp(`先看宅运：.*${period}运.*坐癸向丁.*中心读数盘`).test(line)));
    assert.ok(result.data.advice.some((line) => new RegExp(`先看宅运：.*${period}运.*坐子向午.*误差范围候选盘`).test(line)));
  }
  assert.match(result.prompt.text, /癸山丁向[^\n]*中心读数盘/);
  assert.doesNotMatch(result.prompt.text, /(?:子山午向|坐子向午)[^\n；]*中心读数盘/);
  const small = { ...orientation, degree: 4.4, uncertaintyDegrees: 0.2 };
  const cases = [
    [small, /超过 4\.5°/],
    [{ ...small, degree: 5.8 }, /至少 6°/],
  ] as const;
  for (const [orientation, warning] of cases) {
    const source = { question, construction: { year: 2025 }, orientation };
    const [xuan, house] = await Promise.all([calculate('xuankong', source), calculate('residential', source)]);
    assert.deepEqual(house.data.measurement, xuan.data.measurement);
    assert.match(xuan.prompt.text, warning);
    assert.match(house.prompt.text, warning);
  }
  assert.equal(measureSitDirection({ degree: 4.4, uncertaintyDegrees: 0.1 }).jianXiang.extendsBeyondLowerPlate, false);
  const noConstruction = await calculate('residential', { question, orientation: small });
  assert.match(noConstruction.prompt.text, /超过 4\.5°/);
  assert.equal(measureSitDirection({ degree: 5, uncertaintyDegrees: 0.5 }).jianXiang.whollyWithinSubstituteBand, false);
});

test('四离四绝用于自定义事项的初筛与综合分级，依据为实际节气', async () => {
  for (const [date, god, basis] of [['2025-06-20', '四离', '夏至前一日'], ['2025-11-06', '四绝', '立冬前一日']]) {
    const { data } = await calculate('almanac', { question, topic: 'custom', customKeyword: '出行', startDate: date, endDate: date });
    const day = data.days[0];
    assert.deepEqual(day.match.support, ['出行']);
    assert.equal(day.screening.status, '有明确限制');
    assert.ok(day.screening.reasons.some((reason) => reason.source === '四离四绝' && reason.text.includes(basis)));
    assert.deepEqual(day.taboos.find((entry) => entry.name === god), { name: god, basis, appliesTo: '全部事项', source: '四离四绝', strength: '明确限制' });
    assert.equal(data.recommendations.ranked[0].tier, '慎用');
    assert.ok(data.recommendations.ranked[0].majorTabooGods.includes(god));
  }
});

test('选定日期贯穿择日提示词，完整页与请求下一页的游标仍保留', async () => {
  const input = { question, topic: 'move', startDate: '2024-01-01', endDate: '2024-01-15', page: { offset: 2, limit: 5 } };
  const prompt = { dates: ['2024-01-05'], schools: ['xiejibianfang', 'tongshu'], includeClassics: true };
  const saved = await calculate('almanac', { ...input, prompt });
  assert.equal(saved.data.days.length, 5);
  assert.equal(saved.data.recommendations.ranked.length, 5);
  assert.equal(saved.data.page?.nextOffset, 7);
  for (const text of [saved.prompt.text, (await reprompt({ method: 'almanac', result: saved, question, prompt })).prompt.text]) {
    assert.match(text, /2024-01-05/);
    assert.doesNotMatch(text, /2024-01-0[3467]/);
    assert.match(text, /page.offset=7/);
    assert.match(text, /范围共 1 天/);
  }
  await assert.rejects(reprompt({ method: 'almanac', result: saved, question, prompt: { dates: ['2024-01-08'] } }), /当前结果页/);
});

test('发与髮按实际字形核算，等笔画的發可以作为发的附带写法', async () => {
  for (const [glyph, strokes] of [['髮', 15], ['发', 12]] as const) {
    const { data } = await calculate('chinese-naming', { question, surname: '王', givenNameLength: 1, generationCharacter: glyph,
      preferredCharacters: '髮发發', limit: 2 });
    const candidate = data.candidates[0];
    const exact = await calculate('chinese-name', { question, fullName: '王' + glyph });
    assert.equal(candidate.fullName, '王' + glyph);
    assert.equal(candidate.analysis.chars[1].kangxiStrokes, strokes);
    assert.deepEqual(candidate.analysis.rawGrids, { tian: 5, ren: 4 + strokes, di: strokes + 1, wai: 2, zong: 4 + strokes });
    assert.deepEqual(candidate.analysis.gridDerivations, exact.data.analysis.gridDerivations);
    assert.deepEqual(candidate.alternateSpellings ?? [], glyph === '发' ? ['王發'] : []);
  }
  const { data } = await calculate('chinese-naming', { question, surname: '王', givenNameLength: 1, preferredCharacters: '髮发' });
  assert.ok(data.selectedCharacters.includes('髮') && data.selectedCharacters.includes('发'));
});

test('并发周易查询、十翼与追问按加载器隔离，且同一数据集复用加载', { timeout: 5000 }, async () => {
  const releases: Array<() => void> = [];
  const loadingCalls: string[] = [];
  const allStarted = Promise.withResolvers<void>();
  function loader(edition: string): StaticDatasetLoader {
    return async (name) => {
      loadingCalls.push(edition + name);
      await new Promise<void>((resolve) => {
        releases.push(resolve);
        if (releases.length === 4) allStarted.resolve();
      });
      if (name === 'zhouyi-texts') return [{ id: 1, name: '乾', shortName: '乾', guaCi: edition + '卦辞', yaos: [], sourceRevision: edition === '甲' ? 1 : 2 }];
      return [{ id: 'test-wing', wing: '文言传', chapter: '乾文言', title: '乾文言', text: edition + '十翼' }];
    };
  }
  const contexts = ['甲', '乙'].map((edition) => ({ staticDataset: loader(edition) }));
  const pending = contexts.map((context) => [
    calculate('zhouyi', { question, query: { kind: 'hexagram', id: 1 } }, context),
    calculate('zhouyi', { question, query: { kind: 'hexagram', name: '乾' } }, context),
    calculate('zhouyi', { question, query: { kind: 'wings', wing: '文言' } }, context),
  ]);
  await allStarted.promise;
  releases.forEach((release) => release());
  const [a, b] = await Promise.all(pending.map((group) => Promise.all(group)));
  assert.deepEqual([...loadingCalls].sort(), ['乙zhouyi-texts', '乙zhouyi-wings', '甲zhouyi-texts', '甲zhouyi-wings'].sort());
  for (const [index, [byId, byName, wings]] of [a, b].entries()) {
    const edition = index === 0 ? '甲' : '乙';
    assert.match(byId.prompt.text, new RegExp(edition + '卦辞'));
    assert.match(byName.prompt.text, new RegExp(edition + '卦辞'));
    assert.match(wings.prompt.text, new RegExp(edition + '十翼'));
    assert.match((await reprompt({ method: 'zhouyi', result: byId, question }, contexts[index])).prompt.text, new RegExp(edition + '卦辞'));
  }
  await assert.rejects(reprompt({ method: 'zhouyi', result: a[0], question }, contexts[1]), /不一致/);
});

test('精简响应按查询与候选比较投影游标，目录列出十翼模式', async () => {
  assert.deepEqual(getPromptCatalog(['zhouyi']).zhouyi.modes, ['hexagram', 'search', 'wings']);
  for (const result of [
    await calculate('zhouyi', { question, query: { kind: 'search', text: '利', limit: 1 } }),
    await calculate('zhouyi', { question, query: { kind: 'wings', wing: '系辞', limit: 1 } }),
    await calculate('character-query', { question, query: { kind: 'search', pinyin: 'an', limit: 1 } }),
  ]) {
    const compact = await toCompactResult(result);
    assert.equal(compact.pagination?.page?.nextOffset, 1);
    assert.equal(compact.pagination?.page?.total, result.data.result.total);
    assert.equal('items' in compact.pagination!.page!, false);
    assert.deepEqual((await unpackRepromptToken(compact.repromptToken)).data, JSON.parse(JSON.stringify(result.data)));
  }
  const person = (gender: 'male' | 'female', index: number) => ({
    gender, birth: { year: 1990, month: 5, day: 15, clock: { kind: 'shichen', index }, timezone: 8, timeStandard: 'true-solar', longitude: 87.6 },
  });
  const synastry = await calculate('ziwei-synastry', { question, person1: person('female', 7), person2: person('male', 5), comparisonPage: { limit: 1 } });
  const comparison = synastry.data.comparison!;
  const compact = await toCompactResult(synastry, 1_000_000);
  assert.equal(comparison.page.nextOffset, 1);
  assert.deepEqual(compact.pagination?.comparison, { ...comparison.page, total: comparison.variableTotal });
  const last = await calculate('zhouyi', { question, query: { kind: 'wings', wing: '文言', chapter: '乾文言', limit: 1 } });
  assert.equal((await toCompactResult(last)).pagination?.page?.nextOffset, null);
});

test('三个占法分别核验外层原计算时间与盘内占时，追问参考时间可独立变化', async () => {
  const divinationTime = '2025-01-01T12:01:02+08:00';
  assert.throws(() => parseSnapshotTime('2025-01-01T00:00:00', '无效时刻'), /无效时刻/);
  assert.throws(() => parseSnapshotTime('2025-02-29T00:00:00Z', '无效时刻'), /无效时刻/);
  for (const method of ['ssgw', 'sanshan-shengbei', 'ziwei-cards'] as const) {
    for (const anchor of [undefined, divinationTime]) {
      const saved = await calculate(method, { question, currentTime, divinationTime: anchor });
      const payload = { method, question, currentTime: later };
      const response = await reprompt({ ...payload, result: saved });
      assert.equal(response.currentTime, later);
      assert.match(response.prompt.text, /2025-01-01[T ](?:04:01:02|12:01:02)|2026-06-15[T ](?:04:00:00|12:00:00)/, method);
      const sameInstant = { ...saved, currentTime: '2026-06-15T12:00:00.125+08:00' };
      await reprompt({ ...payload, result: sameInstant });
      await assert.rejects(reprompt({ ...payload, result: { ...saved, currentTime: later } }), /原计算时间资料不一致/);
      const tampered = structuredClone(saved);
      tampered.data.timeBasis.divinationTime = later;
      await assert.rejects(reprompt({ ...payload, result: tampered }), /原计算时间资料不一致/);
      const { timeBasis: _basis, ...stripped } = saved.data;
      await assert.rejects(reprompt({ ...payload, result: { ...saved, data: stripped } }), /原计算时间资料不一致/);
    }
  }
  const saved = await calculate('random-divination', { question, currentTime, methods: ['ssgw'] });
  await assert.rejects(reprompt({ method: 'random-divination', question, result: { ...saved, currentTime: later } }), /原计算时间/);
});

test('所有静态表校验必需字段，静态资源打包入口调用相同校验', async () => {
  const root = mkdtempSync(join(tmpdir(), 'mingyu-static-validation-'));
  try {
    for (const spec of staticDataSpecs) {
      const path = join(root, spec.relativePath);
      mkdirSync(dirname(path), { recursive: true });
      cpSync(spec.relativePath, path);
      const data = JSON.parse(readFileSync(path, 'utf8'));
      const name = spec.name;
      assert.doesNotThrow(() => validateStaticDataset(data, name));
      const invalid = structuredClone(data);
      switch (name) {
        case 'yilin': invalid.hexagrams[1] = invalid.hexagrams[0]; break;
        case 'zhuge-signs': delete invalid[0].interpretation; break;
        case 'ssgw-data': invalid[0].details = {}; break;
        case 'bazi-climate-rules': delete invalid[0].months; break;
        case 'bazi-climate-details': delete Object.values(invalid)[0].description; break;
        case 'zhouyi-texts': invalid[1].name = invalid[0].name; break;
        case 'zhouyi-wings': delete invalid[0].text; break;
      }
      const message = new RegExp(`格式无效.*${name}`);
      await assert.rejects(parseStaticDataset(Response.json(invalid), name), message);
    }
    assert.equal(Object.keys(staticDataAssets(root).files).length, staticDataSpecs.length);
    const zhuge = JSON.parse(readFileSync(join(root, 'src/systems/zhuge-signs.json'), 'utf8'));
    [zhuge[0], zhuge[1]] = [zhuge[1], zhuge[0]];
    assert.throws(() => validateStaticDataset(zhuge, 'zhuge-signs'), /格式无效/);
    for (const [name, key] of [['zhuge-signs', 'number'], ['zhouyi-texts', 'id']] as const) {
      const spec = staticDataSpecs.find((spec) => spec.name === name)!;
      const path = join(root, spec.relativePath);
      const data = JSON.parse(readFileSync(path, 'utf8'));
      data[1][key] = data[0][key];
      writeFileSync(path, JSON.stringify(data));
      assert.throws(() => staticDataAssets(root), new RegExp(`格式无效.*${name}`));
      cpSync(spec.relativePath, path);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('browserStaticDataset 遇到非 JSON 或损坏响应时触发一次 reload 重试', async (t) => {
  const validSsgw = JSON.parse(readFileSync('src/systems/ssgw-data.json', 'utf8'));
  const calls: Array<{ cache: RequestCache | undefined }> = [];
  t.mock.method(globalThis, 'fetch', async (_input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ cache: init?.cache });
    if (calls.length === 1) {
      return new Response('<html>SPA fallback</html>', { status: 200, headers: { 'content-type': 'text/html' } });
    }
    return Response.json(validSsgw);
  });
  const loaded = await browserStaticDataset('ssgw-data');
  assert.equal(Array.isArray(loaded), true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0]?.cache, undefined);
  assert.equal(calls[1]?.cache, 'reload');
});

test('Schema 整秒/时区校验与 calculate/executeCalculate 非法输入边界一致', async () => {
  const subMsQimen = qimenLifetimeInput.safeParse({
    question: '边界核对',
    birth: { year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 48, timezone: 8 },
    birthRange: { start: '2024-02-19T03:24:48.0001Z', end: '2024-02-19T03:24:50Z' },
  });
  assert.equal(subMsQimen.success, false, 'qimenLifetimeInput.birthRange 应拒绝亚毫秒非零小数秒');

  const blankZoneAstro = astrolabeIndependentInput.safeParse({
    question: '边界核对',
    birth: { year: 2000, month: 5, day: 15, hour: 10, minute: 30, latitude: 39.9, longitude: 116.4, timeZoneId: '   ' },
  });
  assert.equal(blankZoneAstro.success, false, 'astroBirth.timeZoneId 应裁剪并拒绝纯空白字符串');

  await assert.rejects(
    calculate('unknown-method' as Method, {}),
    (err: unknown) => err instanceof DomainError && err.code === 'UNSUPPORTED_METHOD',
  );

  await assert.rejects(
    executeCalculate({ method: 'tarot', input: null as unknown as Record<string, unknown>, outputLanguage: 'en' }),
    (err: unknown) => !(err instanceof TypeError),
  );
});
