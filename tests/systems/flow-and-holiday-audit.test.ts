import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { hourFlyingStar } from '../../src/systems/xuankong/flow';
import { annualFengShuiOverview, computeAnnualFengShuiSha } from '../../src/systems/xuankong/rules';
import { buildBazhaiSanYaoLines } from '../../src/systems/bazhai/sanyao-prompt';

const base = { currentTime: '2026-06-15T04:00:00Z' };
const contract = { ...base, question: '公司签约工作日', topic: 'contract', weekendPreference: 'avoid' } as const;

test('国办 2026 年放假调休记录与周末偏好、传统节期分开，篡改后拒绝复盘', async () => {
  const result = await calculate('almanac', { ...contract, startDate: '2026-09-20', endDate: '2026-09-25' });
  const [work, ordinary, , , , rest] = result.data.days;
  assert.deepEqual(work.mainlandHoliday, {
    region: '中国大陆', name: '国庆节', status: '调休上班', source: 'tyme4ts LegalHoliday',
  });
  assert.deepEqual(work.preference, { isWeekend: true, matchesWeekend: false });
  assert.equal(ordinary.mainlandHoliday, undefined);
  assert.equal(rest.mainlandHoliday?.status, '放假');
  assert.deepEqual(rest.preference, { isWeekend: false, matchesWeekend: true });
  assert.match(result.prompt.text, /2026-09-20[^\n]+国庆节（中国大陆调休上班）[^\n]+不符合周末偏好/);
  assert.match(result.prompt.text, /2026-09-25[^\n]+中秋节（中国大陆放假）[^\n]+地方和机构安排另核/);
  for (const date of ['2026-01-04', '2026-10-10']) {
    const single = await calculate('almanac', { ...contract, startDate: date, endDate: date });
    assert.equal(single.data.days[0].mainlandHoliday?.status, '调休上班');
  }
  work.mainlandHoliday.status = '放假';
  await assert.rejects(reprompt({ method: 'almanac', result, question: '签约时段' }), /原始资料或现行筛选口径不一致.*重新排盘/);
});

test('没有调休记录的年份不推定放假或上班', async () => {
  const result = await calculate('almanac', { ...contract, startDate: '1995-10-01', endDate: '1995-10-01' });
  assert.equal(result.data.days[0].mainlandHoliday, undefined);
  assert.match(result.prompt.text, /国庆前后。未计当年调休/);
  assert.doesNotMatch(result.prompt.text, /中国大陆(?:放假|调休上班)/);
});

test('住宅与玄空按相同问题取层，流年不带入月日风险，改问时辰还原原始飞星', async () => {
  const query = { ...base, question: '只看全年流年', orientation: { kind: 'mountain', sitMountain: '子' }, construction: { year: 2008 } } as const;
  const flow = { kind: 'date', year: 2026, month: 6, day: 15, hour: 13 } as const;
  const annual = { kind: 'year', year: 2026 } as const;
  const person = { kind: 'gua', mingGua: '坎' } as const;
  for (const method of ['residential', 'xuankong'] as const) {
    const opts = method === 'residential' ? { ...query, person } : query;
    const result = await calculate(method, { ...opts, flow });
    const yearOnly = await calculate(method, { ...opts, flow: annual });
    assert.equal(result.prompt.text, yearOnly.prompt.text);
    assert.match(result.prompt.text, /【流年】/);
    assert.doesNotMatch(result.prompt.text, /流月|流日|流时/);
    const month = await reprompt({ method, result, question: '看六月流月' });
    assert.match(month.prompt.text, /【流年流月】/);
    assert.doesNotMatch(month.prompt.text, /流日|流时/);
    for (const question of ['以2026年13时飞星为准', '今年六月下午一点方位', '看2026年未时', '看本月13:00']) {
      const hour = await reprompt({ method, result, question });
      assert.match(hour.prompt.text, /【流年流月流日流时】/);
      assert.match(hour.prompt.text, /流时（13:00:00）顺飞中宫5/);
      assert.match(hour.prompt.text, /流时星单列参考，不计入方位仲裁/);
      const direct = await calculate(method, { ...opts, flow, question });
      assert.equal(hour.prompt.text, direct.prompt.text);
    }
  }
});

test('逐支验算冬夏两遁的流时紫白，晚子与次日零时相同', () => {
  // 2024-02-10 甲辰，隔 180 天仍为甲辰。子时在仲、季、孟日分组起星。
  for (const [month, start, step] of [[2, 10, 1], [8, 8, -1]] as const) {
    for (const [i, branch] of [...'辰巳午未申酉戌亥子丑寅卯'].entries()) {
      const day = start + i;
      const first = '子午卯酉'.includes(branch) ? 1 : '辰戌丑未'.includes(branch) ? 4 : 7;
      for (const mode of ['solstice', 'nearest-jiazi'] as const) {
        for (let index = 0; index < 12; index++) {
          const star = hourFlyingStar(2024, month, day, 2 * index, mode);
          const startStar = step === 1 ? first : 10 - first;
          assert.equal(star.dayBranch, branch);
          assert.equal(star.centerStar, 1 + ((startStar - 1 + step * index + 18) % 9));
          assert.equal(star.plate[4], star.centerStar);
        }
        const night = hourFlyingStar(2024, month, day, 23, mode);
        const morning = hourFlyingStar(2024, month, day + 1, 0, mode);
        assert.deepEqual(night.plate, morning.plate);
        assert.equal(night.dayBranch, morning.dayBranch);
      }
    }
  }
});

test('月度宫格按所属立春年取星、当运和动土提示，不能沿用公历年份', () => {
  for (const year of [1900, 2024, 2025, 2026, 2100]) {
    const report = computeAnnualFengShuiSha(year);
    assert.equal(report.monthlyPlates.length, 24);
    const [january, januaryAfterJie, februaryBeforeJie, february] = report.monthlyPlates;
    assert.deepEqual(report.monthlyPlates.map(m => m.month), Array.from({length:24}, (_,i) => 1 + Math.floor(i/2)));
    assert.equal(februaryBeforeJie.endTimestamp, february.startTimestamp);
    assert.equal(february.jie, '立春');
    if (year === 2024) assert.equal(february.startTimestamp, Date.parse('2024-02-04T16:27:07+08:00'));
    for (const m of [januaryAfterJie, februaryBeforeJie]) assert.deepEqual(m.yearPlate, january.yearPlate);
    const jan = annualFengShuiOverview(january.yearPlate);
    assert.deepEqual(jan.annualPalaces, computeAnnualFengShuiSha(year - 1).annualPalaces);
    assert.notDeepEqual(jan.annualPalaces, report.annualPalaces);
    assert.deepEqual(annualFengShuiOverview(february.yearPlate).annualPalaces, report.annualPalaces);
  }
});

test('八宅缺门主灶资料时单独推导大游年，不引入假定三要', () => {
  const lines = buildBazhaiSanYaoLines({ question: '大游年翻卦', houseLuckyDirs: [], fallbackGua: '坎' });
  assert.equal(lines.length, 1);
  assert.match(lines[0], /大游年翻卦（坎宫北起/);
  assert.doesNotMatch(lines[0], /阳宅三要|理论选址|实测/);
});

test('2027 法定节假日与调休已覆盖，超界年份提示官方调休未收录', async () => {
  const jan = await calculate('almanac', { ...contract, startDate: '2027-01-02', endDate: '2027-01-02' });
  assert.equal(jan.data.days[0].mainlandHoliday?.name, '元旦');
  assert.equal(jan.data.days[0].mainlandHoliday?.status, '放假');
  assert.equal(jan.data.days[0].mainlandHoliday?.source, 'tyme4ts LegalHoliday');
  const springWork = await calculate('almanac', { ...contract, startDate: '2027-01-31', endDate: '2027-01-31' });
  assert.equal(springWork.data.days[0].mainlandHoliday?.name, '春节');
  assert.equal(springWork.data.days[0].mainlandHoliday?.status, '调休上班');
  assert.equal(springWork.data.days[0].mainlandHoliday?.source, 'tyme4ts LegalHoliday');
  const uncovered = await calculate('almanac', { ...contract, startDate: '2029-10-01', endDate: '2029-10-01' });
  assert.equal(uncovered.data.days[0].mainlandHoliday, undefined);
  assert.match(uncovered.prompt.text, /官方调休安排尚未收录/);
});

test('六爻失物钞票归妻财，雷诺曼篡改快照返回 REPROMPT_SNAPSHOT_TAMPERED', async () => {
  const { lostRelative } = await import('../../src/systems/liuyao/question-focus');
  assert.equal(lostRelative('丢了一叠钞票能找回吗？'), '妻财');
  assert.equal(lostRelative('丢了银行卡能找回吗？'), '父母');

  const lenormandResult = await calculate('lenormand', { question: '这次沟通如何？', lenormand: { spread: 'three' }, currentTime: '2026-06-15T04:00:00Z' });
  const tampered = structuredClone(lenormandResult);
  tampered.data.cards[0]!.id = tampered.data.cards[1]!.id;
  await assert.rejects(() => reprompt({ method: 'lenormand', result: tampered, question: '追问' }), (err: { code?: string }) => err.code === 'REPROMPT_SNAPSHOT_TAMPERED');
});

test('合参透传固定 currentTime 保持确定性', async () => {
  const { calculateFullHecan } = await import('../../src/systems/hecan/calculate');
  const { result } = await calculateFullHecan({
    name: '甲',
    gender: 'male',
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
    location: { longitude: 116.4, latitude: 39.9 },
    systems: ['bazi'],
    question: '今年如何？',
    currentTime: '2026-06-15T04:00:00Z',
  });
  assert.equal(result.currentTime, '2026-06-15T04:00:00Z');
});
