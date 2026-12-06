import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/calculate';
import { getMonthQimenJuShu, getYearQimenJuShu } from '../../src/systems/qimen/year-month';
import { generateQimen } from '../../src/systems/qimen/chart';
import { buildQimenStarDoorStateSummary } from '../../src/systems/qimen/evidence-state';
import { getNamedStemPairPattern } from '../../src/systems/qimen/stem-pairs';
import { formatZhengLing, ZHENG_LING_TABLE } from '../../src/systems/xuankong/rules';
import { dayFlyingStar, hourFlyingStar } from '../../src/systems/xuankong/flow';
import { generateLiuyaoChart } from '../../src/systems/liuyao/chart';
import { castLiuyao } from '../../src/systems/liuyao/cast';
import { analyzeLiuyaoEvidence } from '../../src/systems/liuyao/evidence';
import { buildLiuyaoGuaShenAndShenshaSummary } from '../../src/systems/liuyao/pattern-relations';
import { generateMeihuaChart } from '../../src/systems/meihua/chart';
import { analyzeMeihuaEvidence } from '../../src/systems/meihua/evidence';
import { getLiurenGuaTiFacts } from '../../src/systems/liuren/transmission';
import { generateTaiyi } from '../../src/systems/taiyi/chart';

test('P0-1: 月家奇门按《奇门遁甲统宗》五年三元定局（四孟阴一/四仲阴七/四季阴四），年家保持上1中4下7', () => {
  assert.deepEqual(getMonthQimenJuShu('庚寅', '丙午'), { isYangDun: false, juShu: 4, yuan: '下元' }); // 2024甲辰-2028戊申 四季
  assert.deepEqual(getMonthQimenJuShu('丙寅', '甲子'), { isYangDun: false, juShu: 7, yuan: '中元' }); // 甲子-戊辰 四仲
  assert.deepEqual(getMonthQimenJuShu('丙寅', '己巳'), { isYangDun: false, juShu: 1, yuan: '上元' }); // 己巳-癸酉 四孟
  assert.deepEqual(getYearQimenJuShu('甲子', 1984), { isYangDun: false, juShu: 7, yuan: '下元' });
  assert.deepEqual(getYearQimenJuShu('甲子', 1864), { isYangDun: false, juShu: 1, yuan: '上元' });
  assert.deepEqual(getYearQimenJuShu('甲子', 1924), { isYangDun: false, juShu: 4, yuan: '中元' });
});

test('P0-2 & P0-3: 奇门八门月令旺衰与 evidence-state 一致，乙加丁为奇仪相佐吉格', () => {
  const chart = generateQimen(new Date('2026-02-15T04:00:00Z'), 'zhuanpan', 'hour', 'chaibu'); // 庚寅木月
  const doorCombo = chart.patternCombos?.find((item) => item.key.includes('doorSeasonQi'));
  assert.ok(doorCombo);
  const sources = doorCombo.sources.join('；');
  assert.match(sources, /景门属火为相/);
  assert.match(sources, /休门属水为休/);
  assert.match(sources, /死门属土为死/);
  assert.match(sources, /开门属金为囚/);
  assert.match(sources, /伤门属木为旺/);
  const summary = buildQimenStarDoorStateSummary(chart);
  assert.match(summary, /景门\(月相/);
  assert.match(summary, /休门\(月休/);

  const yiDing = getNamedStemPairPattern('乙', '丁');
  assert.equal(yiDing?.name, '奇仪相佐');
  assert.equal(yiDing?.type, 'good');
  const dingGui = getNamedStemPairPattern('丁', '癸');
  assert.equal(dingGui?.name, '朱雀投江');
  assert.equal(dingGui?.type, 'bad');
});

test('P0-4: 玄空照神采用三元玄空零神先天位（1→3,2→6,3→4,4→9,6→2,7→8,8→1,9→7）', () => {
  const expected: Record<number, number> = { 1: 3, 2: 6, 3: 4, 4: 9, 6: 2, 7: 8, 8: 1, 9: 7 };
  for (const [yun, zhao] of Object.entries(expected)) {
    const entry = ZHENG_LING_TABLE[Number(yun)];
    assert.ok(entry && 'zhao' in entry);
    assert.equal(entry.zhao, zhao, `Period ${yun} zhao mismatch`);
  }
  const period9 = formatZhengLing(9, true);
  assert.match(period9.zhao, /^兑（正西，零神先天位·照神辅水）$/);
});

test('P0-5: 皇极经世六日七分比例模型以冬至子半起地雷复，不叠加冬至日干支序号偏移', async () => {
  const ws2024 = await calculate('huangji-jingshi', {
    question: '冬至起复校验',
    huangji: {
      mode: 'six-day',
      calendarModel: 'six-day-seven-part',
      dateTime: '2024-12-21T18:00:00',
      timezone: 8,
    },
  });
  const wsData = ws2024.data as {
    chart: {
      sixDayCycle: {
        dayOfCycle: number;
        hexagrams: { jing: { name: string } };
        calendar: { cardinalSeason: string; logicalElapsedDays: number };
      };
    };
  };
  assert.equal(wsData.chart.sixDayCycle.calendar.logicalElapsedDays, 0);
  assert.equal(wsData.chart.sixDayCycle.calendar.cardinalSeason, '冬');
  assert.equal(wsData.chart.sixDayCycle.dayOfCycle, 1);
  assert.equal(wsData.chart.sixDayCycle.hexagrams.jing.name, '地雷复');

  const ss2025 = await calculate('huangji-jingshi', {
    question: '夏至校验',
    huangji: {
      mode: 'six-day',
      calendarModel: 'six-day-seven-part',
      dateTime: '2025-06-21T12:00:00',
      timezone: 8,
    },
  });
  const ssData = ss2025.data as {
    chart: { sixDayCycle: { hexagrams: { jing: { name: string } }; dayOfCycle: number } };
  };
  assert.equal(ssData.chart.sixDayCycle.hexagrams.jing.name, '天风姤');
  assert.ok(ssData.chart.sixDayCycle.dayOfCycle >= 181 && ssData.chart.sixDayCycle.dayOfCycle <= 186);
});

test('P1-6 & P1-7: 六爻不上卦月卦身保留地支；增删卜易口径将动而化绝/化墓归入退克受制', () => {
  const date = new Date('2026-02-15T04:00:00Z');
  const qianCast = castLiuyao(date.getTime(), { method: 'manual', yaos: [9, 7, 7, 7, 7, 7] });
  const qian = generateLiuyaoChart(date, qianCast);
  assert.equal(qian.guaShen, null);
  assert.equal(qian.guaShenBranch, '巳');
  assert.match(buildLiuyaoGuaShenAndShenshaSummary(qian), /月卦身：巳/);
  const qianEv = analyzeLiuyaoEvidence(qian, { schools: ['bushizhengzong'] });
  assert.match(qianEv.schoolAlgorithms?.[0]?.findings[0] ?? '', /月卦身巳伏藏未上主卦/);

  // 坤为地 6爻老阴化寅（酉金化寅木绝地）
  const kunCast = castLiuyao(date.getTime(), { method: 'manual', yaos: [8, 8, 8, 8, 8, 6] });
  const kun = generateLiuyaoChart(date, kunCast);
  assert.equal(kun.yaosDetail[5].changedLifeStage, '绝');
  const kunEv = analyzeLiuyaoEvidence(kun, { schools: ['zengshanbuyi'] });
  const zs = kunEv.schoolAlgorithms?.find((s) => s.school === 'zengshanbuyi');
  assert.ok(zs?.findings.some((line) => line.includes('动变退克/受制') && line.includes('化绝')));
  assert.ok(!zs?.findings.some((line) => line.includes('动变有用/进生') && line.includes('第6爻')));
});

test('P1-8: 梅花易数主卦比和转变卦克泄时正确触发主变反转反证', () => {
  const chart = generateMeihuaChart(
    new Date('2026-02-15T04:00:00Z'),
    { method: 'random' },
    { upperTrigramIndex: 1, lowerTrigramIndex: 2, movingYaoIndex: 1 },
  );
  assert.equal(chart.analysis.tiYongRaw, '比和');
  assert.equal(chart.analysis.changedTiYongRelation, '体生用');
  const ev = analyzeMeihuaEvidence(chart);
  assert.ok(ev.counterEvidenceFacts.some((fact) => fact.key === 'meihua:counter:origin-to-result-reversal'));
});

test('P1-9: 奇门日家明示时家定局口径；地私门按时支分阳贵阴贵', () => {
  const dayChart = generateQimen(new Date('2026-02-15T04:00:00Z'), 'zhuanpan', 'day', 'chaibu');
  assert.match(dayChart.timeInfo.juMethodNote ?? '', /日家排盘沿用时家二十四节气定局/);

  // 同一丙寅日（固定 dayBranch=寅），比较 00:30（子时阳贵）与 12:30（午时阴贵）
  const ziChart = generateQimen(new Date('2026-02-14T16:30:00Z'), 'zhuanpan', 'hour', 'chaibu');
  const wuChart = generateQimen(new Date('2026-02-15T04:30:00Z'), 'zhuanpan', 'hour', 'chaibu');
  const ziDoor = ziChart.patternCombos?.find((c) => c.key.includes('earthPrivateDoor'));
  const wuDoor = wuChart.patternCombos?.find((c) => c.key.includes('earthPrivateDoor'));
  assert.ok(ziDoor && wuDoor);
  assert.match(ziDoor.summary, /阳贵/);
  assert.match(wuDoor.summary, /阴贵/);
});

test('P1-10 & P1-11: 大六壬返吟比用/涉害正确回溯发用课位；三交卦要求三传为三个不同四仲支', async () => {
  for (const iso of ['2025-01-01T06:00:00Z', '2025-01-03T06:00:00Z']) {
    const res = await calculate('liuren', { divinationTime: iso, question: '返吟发用回溯校验' });
    const ev = (res.data as { evidenceAnalysis: { initialSourceLessons: string[]; transmissionRuleFact: { promptText: string } } }).evidenceAnalysis;
    assert.ok(ev.initialSourceLessons.length > 0, `${iso} should identify initial source lesson`);
    assert.doesNotMatch(ev.transmissionRuleFact.promptText, /特殊取传未直接对应单一课上神/);
  }

  assert.deepEqual(
    getLiurenGuaTiFacts({ transmissionBranches: ['酉', '酉', '酉'] }).map((m) => m.id),
    [],
  );
  assert.deepEqual(
    getLiurenGuaTiFacts({ transmissionBranches: ['卯', '酉', '卯'] }).map((m) => m.id),
    [],
  );
  assert.ok(
    getLiurenGuaTiFacts({ transmissionBranches: ['卯', '午', '子'] }).some((m) => m.id === 'san-jiao'),
  );
});

test('P1-12 & P1-13: 金口诀发用派按真实用爻输出，本命行年按四位表述且不截断', async () => {
  const res = await calculate('jinkoujue', {
    divinationTime: '2020-03-24T12:00:00+08:00',
    question: '出生年：1992，测合作走势',
    jinkoujue: { method: 'number', number: 9 },
    prompt: { schools: ['fayong', 'siwei'] },
  });
  const data = res.data as { yinYangUse: { usePosition: string } };
  assert.equal(data.yinYangUse.usePosition, '贵神');
  assert.match(res.prompt.text, /主用贵神子\(玄武\)/);
  assert.doesNotMatch(res.prompt.text, /主用将神子\(\)/);
  assert.doesNotMatch(res.prompt.text, /地盘.*上见；天盘/);
  assert.doesNotMatch(res.prompt.text, /待结合四课三传参看/);
  assert.match(res.prompt.text, /临地分申/);
});

test('P1-14 & P1-15: 太乙三才算将15/25/35判为杜塞无人、整十补无地算，且收录定算36=次和', async () => {
  const chart2007 = generateTaiyi({ scope: 'year', year: 2007 });
  assert.equal(chart2007.lordCount, 25);
  assert.equal(chart2007.setCount, 36);
  assert.deepEqual(chart2007.adjudication.host.missingThreePowers, ['无人算']);

  const res = await calculate('taiyi', { taiyi: { scope: 'year', year: 2007 }, question: '年计校验' });
  const data = res.data as { chart: { countNatures: { set?: string } } };
  assert.equal(data.chart.countNatures.set, '次和');
  assert.doesNotMatch(res.prompt.text, /主算25：[^。\n]*天地人三才俱足/);
  assert.match(res.prompt.text, /主算25：[^。\n]*逢五杜塞无人/);
});

test('P1-16: 住宅风水中流年二黑在 data.advice 与提示词压制位保持一致', async () => {
  const res = await calculate('residential', {
    person: { kind: 'gua', mingGua: '坎' },
    orientation: { kind: 'mountain', sitMountain: '子' },
    construction: { year: 2008 },
    flow: { kind: 'year', year: 2021 },
    question: '流年二黑校验',
  });
  const advice = (res.data as { advice: string[] }).advice.join('；');
  assert.match(res.prompt.text, /五黄二黑压制位：[^。\n]*北方（年二黑/);
  assert.match(advice, /北[^；。]*叠玄空五黄二黑须先化煞/);
});

test('P1-17: 择日黄历准确计算受死日并纳入大忌筛选', async () => {
  const res = await calculate('almanac', {
    topic: 'custom',
    customKeyword: '祭祀',
    startDate: '2025-02-22',
    endDate: '2025-02-22',
    question: '受死日校验',
  });
  const day = (res.data as {
    days: Array<{
      gods: Array<{ name: string; luck: string }>;
      taboos: Array<{ name: string }>;
      screening: { tier: string };
    }>;
  }).days[0];
  assert.ok(day.gods.some((g) => g.name === '受死' && g.luck === '凶'));
  assert.ok(day.taboos.some((item) => item.name === '受死'));
  assert.notEqual(day.screening.tier, '优选');
});

test('P1-18: 姓名分析与起名手动喜用覆盖生效，且优先用神裁定不将忌神当喜用', async () => {
  const manual = await calculate('chinese-naming', {
    surname: '李',
    givenNameLength: 2,
    limit: 5,
    preferredElements: ['木'],
    birth: { year: 1995, month: 6, day: 15, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8 },
    question: '手动喜用校验',
  });
  assert.doesNotMatch(manual.prompt.text, /涉共同忌神（[^）]*木/);

  const useful = await calculate('chinese-naming', {
    surname: '李',
    givenNameLength: 2,
    limit: 5,
    birth: { year: 2010, month: 7, day: 10, clock: { kind: 'exact', hour: 1, minute: 0, second: 0 }, timezone: 8 },
    question: '用神一致性校验',
  });
  const pref = (useful.data as { preference: { stable: string[] } }).preference;
  assert.ok(!pref.stable.includes('火'));
  assert.doesNotMatch(useful.prompt.text, /补喜:[^｜\n]*\(火\)｜涉忌:[^\n]*\(火\)/);
});

test('P2: 八宅吉星受泄克包含星生宫，玄空流日流时在23时统一换日', async () => {
  const bz = await calculate('bazhai', {
    person: { kind: 'gua', mingGua: '离' },
    question: '八宅星生宫校验',
  });
  assert.match(bz.prompt.text, /吉星受泄克（[^）]*北（延年金\/坎宫水·星生宫）/);

  const d23 = dayFlyingStar(2024, 6, 20, 23);
  const dNext = dayFlyingStar(2024, 6, 21);
  assert.equal(d23.centerStar, dNext.centerStar);
  assert.equal(d23.direction, dNext.direction);
  const h23 = hourFlyingStar(2024, 6, 20, 23, 'solstice');
  assert.equal(h23.direction, '逆飞'); // 2024-06-21 夏至阴遁
});
