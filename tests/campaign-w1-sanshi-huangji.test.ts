import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { getVoidBranches, getBranchWuxing, getSeasonState, isKe } from '../src/systems/calendar';
import { calculateHuangjiGuayi, locateHuangjiGuayiPosition } from '../src/systems/huangji';
import { SIXTY_CYCLE } from '../src/systems/huangji/ganzhi';
import { calculateTaiyiBureau, calculateTaiyiSixteenGodPositions } from '../src/systems/taiyi/bureau';
import { generateTaiyi, readTaiyiBureauTable } from '../src/systems/taiyi/chart';
import { analyzeLiurenBalance } from '../src/systems/liuren/balance';
import { resolveLiurenLessonChart } from '../src/systems/liuren/chart';
import { buildHeavenlyPlate, DIZHI, getDayStemResidence, getGanZhiWuxing, getNoblemanBranch } from '../src/systems/liuren/plate';
import { getLiurenGuaTiFacts, getTransmissionPattern } from '../src/systems/liuren/transmission';
import worker from '../src/worker';

test('挂一图 384 位穷举，240 正卦、16 闰卦和 24 气首', () => {
  const regularEntries = new Set<number>();
  const intercalaryEntries = new Set<number>();
  const lineKeys = new Set<string>();
  const normalHexagrams = new Set<string>();
  const leapHexagrams = new Set<string>();
  const regularIndices: number[] = [];
  const intercalaryIndices: number[] = [];
  for (let index = 1; index <= 384; index++) {
    const position = locateHuangjiGuayiPosition(index);
    const offset = index - 1;
    assert.equal(position.qiIndex, Math.floor(offset / 16) + 1);
    assert.equal(position.isIntercalary, offset % 16 === 0);
    if (position.regularIndex === null) intercalaryIndices.push(index);
    else regularIndices.push(position.regularIndex);
    assert.equal(position.lines.length, 4);
    for (const line of position.lines) {
      assert.equal(line.isIntercalary, position.isIntercalary);
      assert.equal(line.middleLine, line.divisionIndex + 1);
      assert.equal(line.division, '日月星辰'[line.divisionIndex - 1]);
      (line.isIntercalary ? intercalaryEntries : regularEntries).add(line.sequence);
      lineKeys.add(`${line.hexagram}/${line.middleLine}/${line.line}`);
      (line.isIntercalary ? leapHexagrams : normalHexagrams).add(line.hexagram);
    }
  }
  assert.equal(regularEntries.size, 240);
  assert.equal(intercalaryEntries.size, 16);
  assert.equal(new Set([...regularEntries, ...intercalaryEntries]).size, 256);
  assert.equal(lineKeys.size, 1536);
  assert.equal(normalHexagrams.size, 60);
  assert.deepEqual(leapHexagrams, new Set(['乾', '坤', '坎', '离']));
  assert.deepEqual(regularIndices, Array.from({ length: 360 }, (_, index) => index + 1));
  assert.deepEqual(intercalaryIndices, Array.from({ length: 24 }, (_, index) => index * 16 + 1));
  assert.throws(() => locateHuangjiGuayiPosition(385), /1至384/);
  for (let offset = 0; offset < 129600; offset += 30) {
    const guayi = calculateHuangjiGuayi(offset);
    assert.equal(guayi.hui.regularIndex, Math.floor(offset / 10800) * 30 + 1);
    assert.equal(guayi.yun.regularIndex, Math.floor(offset / 360) + 1);
    assert.equal(guayi.shi.indexInYun, offset % 360 / 30 + 1);
    assert.equal(guayi.shi.line, guayi.yun.lines[Math.floor(offset % 360 / 90)].line);
    const lastYear = calculateHuangjiGuayi(offset + 29);
    assert.deepEqual(lastYear.shi, guayi.shi);
    assert.equal(lastYear.year.regularIndex, offset % 360 + 30);
    assert.equal(guayi.qiIntercalary.qiIndex, guayi.yun.qiIndex);
  }
});

test('太乙阴阳遁各 72 局以独立逐宫公式校核立成表', () => {
  const expectedGods = '地主 阳德 和德 吕申 高丛 太阳 大炅 大神 大威 天道 大武 武德 太簇 阴主 阴德 大义'.split(' ');
  for (const dun of ['阳遁', '阴遁'] as const) {
    for (let bureau = 1; bureau <= 72; bureau++) {
      const { sixteenGods, ...table } = readTaiyiBureauTable(bureau, dun);
      const { setEyePosition, ...formula } = calculateTaiyiBureau(bureau, dun);
      assert.deepEqual(formula, table, `${dun}${bureau}`);
      assert.ok('子丑艮寅卯辰巽巳午未坤申酉戌乾亥'.includes(setEyePosition));
      const deityPositions = calculateTaiyiSixteenGodPositions();
      assert.deepEqual(sixteenGods, deityPositions.map(({ position, palace }, index) => ({
        branch: position, palace, name: expectedGods[index],
      })), `${dun}${bureau}十六神`);
    }
  }
  // 《武备志》庚午、辛未两例，分别检验间辰起一与定目六合加支。
  assert.deepEqual(calculateTaiyiBureau(31, '阳遁'), {
    taiyiPosition: '艮', taiyiPalace: 3, wenChangPosition: '巽', jiShenPosition: '申',
    shiJiPosition: '戌', setEyePosition: '辰', lordCount: 33, guestCount: 10, setCount: 34,
  });
  const xinWei = calculateTaiyiBureau(32, '阳遁');
  assert.equal(xinWei.setEyePosition, '午');
  assert.equal(xinWei.setCount, 24);
  for (const scope of ['year', 'month', 'day', 'hour'] as const) {
    const chart = generateTaiyi(scope === 'year' ? { scope, year: 2025 } : { scope, date: new Date('2025-07-03T04:00:00Z') });
    const formula = calculateTaiyiBureau(chart.bureau, chart.yinYang, chart.ganZhi[1]);
    for (const key of Object.keys(formula) as (keyof typeof formula)[]) assert.equal(chart[key], formula[key]);
    const { host, guest, formations } = chart.adjudication;
    for (const side of [host, guest]) {
      assert.equal(side.length, side.count >= 11 ? '长算' : '短算');
      assert.equal(side.parity, side.count % 2 ? '奇' : '偶');
      assert.equal(side.harmonized, side.pairs.every((pair) => pair.matched));
    }
    for (const fact of formations) {
      if (fact.kind === '掩' || fact.kind === '囚' || fact.kind === '关') assert.equal(fact.offset, 0);
      if (fact.kind === '击' || fact.kind === '迫') assert.ok(fact.direction === '外' || fact.direction === '内');
    }
  }
});

function family(rule: string) {
  if (rule.startsWith('伏吟')) return '伏吟';
  if (rule.startsWith('返吟')) return '返吟';
  if (rule.startsWith('遥克')) return '遥克';
  if (rule === '重审法' || rule === '元首法') return '贼克';
  return rule.replace(/法$/, '');
}

test('大六壬 60 日干支 × 12 位移穷举，九宗门与别责九课', (t) => {
  const totals: Record<string, number> = {};
  const distinctCharts = new Set<string>();
  const voidKinds = new Set<string>();
  const intersectingPatterns = new Set<string>();
  for (const day of SIXTY_CYCLE) {
    const [dayStem, dayBranch] = day;
    const dayStemResidence = getDayStemResidence(dayStem);
    const xunKong = getVoidBranches(day);
    for (let step = 0; step < 12; step++) {
      const label = `${day}/${step}`;
      const hourBranch = DIZHI[6];
      const upper = (branch: string) => DIZHI[(DIZHI.indexOf(branch) + step) % 12];
      const heavenlyPlate = buildHeavenlyPlate({
        monthLeader: upper(hourBranch), divinationBranch: hourBranch,
        noblemanBranch: getNoblemanBranch(dayStem, '昼占'), dayNight: '昼占',
      });
      assert.equal(new Set(heavenlyPlate.map(({ branch }) => branch)).size, 12, label);
      assert.equal(new Set(heavenlyPlate.map(({ god }) => god)).size, 12, label);
      assert.ok(heavenlyPlate.every(({ branch, under }) => branch === upper(under)), label);
      const { fourLessons, initialResult, transmissionBranches } = resolveLiurenLessonChart({
        heavenlyPlate, dayStem, dayBranch, dayStemResidence, hourBranch,
      }, xunKong);
      const uppers = [upper(dayStemResidence), upper(upper(dayStemResidence)), upper(dayBranch), upper(upper(dayBranch))];
      assert.deepEqual(fourLessons.map(({ upper }) => upper), uppers, label);
      assert.deepEqual(fourLessons.map(({ lower }) => lower), [dayStem, uppers[0], dayBranch, uppers[2]], label);
      const [initial, middle, final] = transmissionBranches;
      assert.equal(transmissionBranches.length, 3, label);
      assert.ok(transmissionBranches.every((branch) => DIZHI.includes(branch)), label);
      assert.equal(initial, initialResult.initial, label);
      if (!initialResult.branches) assert.deepEqual([middle, final], [upper(initial), upper(upper(initial))], label);
      const group = family(initialResult.rule);
      totals[group] = (totals[group] ?? 0) + 1;
      distinctCharts.add(`${day}/${heavenlyPlate.map(({ branch }) => branch).join('')}`);
      if (step === 0) assert.equal(group, '伏吟', label);
      if (step === 6) assert.equal(group, '返吟', label);
      if (step !== 0 && step !== 6) {
        const distinct = (a: 'upper' | 'lower', b: 'upper' | 'lower') =>
          new Set(fourLessons.filter((lesson) => isKe(getGanZhiWuxing(lesson[a]), getGanZhiWuxing(lesson[b]))).map((lesson) => lesson.upper));
        const thieves = distinct('lower', 'upper');
        const direct = thieves.size ? thieves : distinct('upper', 'lower');
        if (direct.size) {
          assert.ok(direct.has(initial), label);
          const matched = [...direct].filter((branch) => DIZHI.indexOf(branch) % 2 === '甲乙丙丁戊己庚辛壬癸'.indexOf(dayStem) % 2);
          assert.equal(group, direct.size === 1 ? '贼克' : matched.length === 1 ? '比用' : '涉害', label);
        } else {
          const eightSpecial = dayStemResidence === dayBranch;
          const dayElement = getGanZhiWuxing(dayStem);
          const upperAgainstStem = uppers.slice(1).filter((branch) => isKe(getBranchWuxing(branch), dayElement));
          const stemAgainstUpper = uppers.slice(1).filter((branch) => isKe(dayElement, getBranchWuxing(branch)));
          const remote = upperAgainstStem.length ? upperAgainstStem : stemAgainstUpper;
          const distinctLessons = new Set(fourLessons.map((lesson, index) => [lesson.upper, index ? lesson.lower : dayStemResidence].join('/')));
          const expected = eightSpecial ? '八专' : remote.length ? '遥克' : distinctLessons.size === 3 ? '别责' : '昴星';
          assert.equal(group, expected, label);
          if (group === '遥克') assert.ok(remote.includes(initial), label);
        }
      }
      if (group === '别责' || group === '八专') {
        const lessonKeys = fourLessons.map((lesson, index) => [lesson.upper, index ? lesson.lower : dayStemResidence].join('/'));
        assert.equal(new Set(lessonKeys).size, group === '别责' ? 3 : 2, label);
        assert.deepEqual([middle, final], [uppers[0], uppers[0]], label);
      }
      const balance = analyzeLiurenBalance({
        ganzhi: { year: '甲辰', month: '丙寅', day, hour: '庚午' },
        dayStemResidence, heavenlyPlate, fourLessons, xunKong,
        transmissionRule: initialResult.rule,
        guaTiFacts: getLiurenGuaTiFacts({ transmissionBranches }),
        transmissionPattern: getTransmissionPattern(initial, middle, final, initialResult.rule),
        threeTransmissions: transmissionBranches.map((branch, index) => ({
          stage: (['初传', '中传', '末传'] as const)[index], branch,
          god: heavenlyPlate.find((item) => item.branch === branch)!.god,
          note: '', relation: '', seasonState: getSeasonState(getBranchWuxing(branch), '寅'),
        })),
      });
      for (const check of balance.checks) intersectingPatterns.add(check.name);
      assert.equal(balance.checks.some((check) => check.name === '天罗'), step === 1, label);
      assert.equal(balance.checks.some((check) => check.name === '地网'), step === 1, label);
      for (const item of balance.stages) {
        assert.equal(upper(item.ground), item.branch, label);
        assert.equal(item.heavenVoid, xunKong.includes(item.branch), label);
        assert.equal(item.groundVoid, xunKong.includes(item.ground), label);
        voidKinds.add(item.voidStatus);
      }
    }
  }
  assert.equal(distinctCharts.size, 720);
  assert.deepEqual(totals, { 贼克: 337, 比用: 81, 涉害: 76, 遥克: 65, 昴星: 16, 别责: 9, 八专: 16, 伏吟: 60, 返吟: 60 });
  assert.deepEqual(voidKinds, new Set(['实', '旬空', '陷空', '空上乘空']));
  for (const pattern of ['三交', '伏吟', '返吟', '重审', '知一', '天罗', '地网']) assert.ok(intersectingPatterns.has(pattern), pattern);
  t.diagnostic(JSON.stringify(totals));
});

const currentTime = '2025-07-03T04:00:00Z';
const question = '如何研判';
test('新证据进入真实起盘与追问，校验改写的核心数据', async () => {
  const huangji = await calculate('huangji-jingshi', { currentTime, question, huangji: { mode: 'year', year: 2025 } });
  const taiyi = await calculate('taiyi', { currentTime, question, taiyi: { scope: 'hour', date: currentTime } });
  const liuren = await calculate('liuren', { currentTime, question });
  for (const [method, result, marker] of [
    ['huangji-jingshi', huangji, '挂一图'], ['taiyi', taiyi, '主客判据'], ['liuren', liuren, '三传制衡判据'],
  ] as const) {
    const saved = JSON.parse(JSON.stringify(result));
    assert.ok(result.prompt.text.includes(marker));
    assert.ok((await reprompt({ method, result: saved, question: '续问' })).prompt.text.includes(marker));
  }
  const badHuangji = structuredClone(huangji);
  badHuangji.data.chart.guayi.year.lines[0].sequence++;
  await assert.rejects(reprompt({ method: 'huangji-jingshi', result: badHuangji, question }), /不一致/);
  const badTaiyi = structuredClone(taiyi);
  badTaiyi.data.chart.adjudication.host.count++;
  await assert.rejects(reprompt({ method: 'taiyi', result: badTaiyi, question }), /不一致/);
  const savedLiuren = structuredClone(liuren);
  savedLiuren.data.evidenceAnalysis!.transmissionBalance.limitation = '被改写的缓存证据';
  const rebuilt = await reprompt({ method: 'liuren', result: savedLiuren, question });
  assert.match(rebuilt.prompt.text, /旬空看传支/);
  assert.doesNotMatch(rebuilt.prompt.text, /被改写的缓存证据/);
});

test('三引擎本地 Worker 热态采样', { skip: process.env.MINGYU_CAMPAIGN_WORKER_PERF !== '1' }, async (t) => {
  for (const [method, options] of [
    ['huangji-jingshi', { huangji: { mode: 'datetime', date: currentTime } }],
    ['taiyi', { taiyi: { scope: 'hour', date: currentTime } }],
    ['liuren', { divinationTime: currentTime }],
  ] as const) {
    const body = JSON.stringify({ method, input: { currentTime, question, ...options } });
    const samples: number[] = [];
    for (let i = 0; i < 450; i++) {
      const start = performance.now();
      const response = await worker.fetch(new Request('https://local/api/calculate', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body,
      }), { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: method }, { waitUntil() {} });
      await response.arrayBuffer();
      assert.equal(response.status, 200);
      if (i >= 150) samples.push(performance.now() - start);
    }
    samples.sort((a, b) => a - b);
    const p95 = samples[Math.ceil(samples.length * 0.95) - 1];
    t.diagnostic(`${method} P95 ${p95.toFixed(3)} ms`);
    assert.ok(p95 < 2, `${method} P95 ${p95.toFixed(3)} ms`);
  }
});
