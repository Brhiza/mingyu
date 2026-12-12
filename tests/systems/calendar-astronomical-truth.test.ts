import assert from 'node:assert/strict';
import test from 'node:test';
import AstronomyNamespace from 'astronomy-engine';
const Astronomy = (AstronomyNamespace as unknown as { default?: typeof AstronomyNamespace }).default ?? AstronomyNamespace;
import { LunarYear } from 'tyme4ts';
import { calculate } from '../../src/core';
import { calculateAlmanacData } from '../../src/systems/almanac';
import { getDayDuty, getDayTwelveStar, getDayTwentyEightStar } from '../../src/systems/almanac/rules';
import { almanacTradition } from '../../src/systems/almanac/tradition';
import {
  analyzeYangZhaiSanYao,
  bazhai,
  buildBazhaiThreeEssentials,
  deriveDaYouNianChain,
  deriveMultiCourtDaYouNian,
  promptForSavedBazhai,
} from '../../src/systems/bazhai';
import { birthYearCandidates, mingGuaForYear } from '../../src/systems/bazhai/foundation';
import {
  applyBirthSolarCorrection,
  birthSolarDateLineDays,
  checkChinaDst,
  CHINA_DST_RANGES,
  lunarDateDiscrepancy,
} from '../../src/systems/birth-time';
import { trueSolarTime } from '../../src/systems/astronomy/true-solar';
import {
  EARTHLY_BRANCHES,
  getSolarTerm,
  getSolarTermBoundary,
  getUtcSolarTermTimestamp,
  HEAVENLY_STEMS,
} from '../../src/systems/calendar';
import { getLunarDayForSolarDate, getSolarDateFromLunarDate } from '../../src/systems/lunar-calendar';
import {
  lunarBirthCivilDate,
  lunarBirthMonthLength,
  lunarBirthToCivilDate,
  lunarYearForCivilDate,
} from '../../src/systems/lunar-birth-date';
import {
  birthForNaming,
  evaluatePhoneticsAndForm,
  nameStructure,
  resolveNamingPreferences,
} from '../../src/systems/naming-foundation';
import { createTimezoneOffsetReader } from '../../src/systems/shared/civil-time';
import { calculateWuyunLiuqi, evaluateWuyunDepressionsAndRevenge } from '../../src/systems/wuyun/index';
import { castleGate } from '../../src/systems/xuankong/castle-gate';
import { calculateXuanKongPlate } from '../../src/systems/xuankong/foundation';

function diffDays(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

test('1900–2100 全 201 年农历天文真值（真朔 + 12 中气）与双向转换全量对抗核验', () => {
  const newMoons: Array<{ utc: Date; bj8Date: string; bj8Time: string }> = [];
  let cursor = new Date('1899-11-01T00:00:00Z');
  while (cursor.getUTCFullYear() < 2103) {
    const nm = Astronomy.SearchMoonPhase(0, cursor, 35);
    assert.ok(nm, 'SearchMoonPhase 应返回有效朔时刻');
    const bj = new Date(nm.date.getTime() + 8 * 3_600_000);
    newMoons.push({
      utc: nm.date,
      bj8Date: bj.toISOString().slice(0, 10),
      bj8Time: bj.toISOString().slice(11, 19),
    });
    cursor = new Date(nm.date.getTime() + 25 * 86_400_000);
  }

  const zqLons = [270, 300, 330, 0, 30, 60, 90, 120, 150, 180, 210, 240];
  const zqDates: Array<{ year: number; idx: number; bj8Date: string }> = [];
  for (let y = 1899; y <= 2101; y++) {
    for (let i = 0; i < 12; i++) {
      const approxMonth = (11 + i) % 12;
      const approxYear = i === 0 ? y : y + 1;
      const st = Astronomy.SearchSunLongitude(zqLons[i], new Date(Date.UTC(approxYear, approxMonth, 10)), 30);
      assert.ok(st);
      const bj = new Date(st.date.getTime() + 8 * 3_600_000);
      zqDates.push({ year: y, idx: i, bj8Date: bj.toISOString().slice(0, 10) });
    }
  }

  const findContainingMonthIdx = (dateStr: string) => {
    for (let i = 0; i < newMoons.length - 1; i++) {
      if (newMoons[i].bj8Date <= dateStr && dateStr < newMoons[i + 1].bj8Date) return i;
    }
    throw new Error(`未找到包含 ${dateStr} 的朔望月`);
  };

  const sui11Idx = new Map<number, number>();
  for (let y = 1899; y <= 2101; y++) {
    const dz = zqDates.find((z) => z.year === y && z.idx === 0)!;
    sui11Idx.set(y, findContainingMonthIdx(dz.bj8Date));
  }

  const monthMeta = new Map<number, { lunarYear: number; month: number; leap: boolean }>();
  for (let y = 1899; y <= 2100; y++) {
    const m11 = sui11Idx.get(y)!;
    const nextM11 = sui11Idx.get(y + 1)!;
    const hasLeap = nextM11 - m11 === 13;
    let leapAssigned = false;
    let curMonth = 11;
    let curYear = y;
    for (let idx = m11; idx < nextM11; idx++) {
      const start = newMoons[idx].bj8Date;
      const end = newMoons[idx + 1].bj8Date;
      const hasZq = zqDates.some((z) => z.bj8Date >= start && z.bj8Date < end);
      if (hasLeap && !leapAssigned && !hasZq) {
        const prev = monthMeta.get(idx - 1)!;
        monthMeta.set(idx, { lunarYear: prev.lunarYear, month: prev.month, leap: true });
        leapAssigned = true;
      } else {
        monthMeta.set(idx, { lunarYear: curYear, month: curMonth, leap: false });
        curMonth++;
        if (curMonth === 13) {
          curMonth = 1;
          curYear++;
        }
      }
    }
  }

  const astroMonthsByYear = new Map<number, Array<{ lunarYear: number; month: number; leap: boolean; start: string; len: number; nmTime: string }>>();
  for (const [idx, meta] of monthMeta.entries()) {
    if (meta.lunarYear < 1900 || meta.lunarYear > 2100) continue;
    const start = newMoons[idx].bj8Date;
    const end = newMoons[idx + 1].bj8Date;
    const list = astroMonthsByYear.get(meta.lunarYear) ?? [];
    list.push({ ...meta, start, len: diffDays(start, end), nmTime: newMoons[idx].bj8Time });
    astroMonthsByYear.set(meta.lunarYear, list);
  }

  const nearMidnightPairs: string[] = [];
  let totalMonths = 0;
  let leapYears = 0;
  for (let ly = 1900; ly <= 2100; ly++) {
    const tyMonths = LunarYear.fromYear(ly).getMonths().filter((m) => m.getYear() === ly);
    const aMonths = astroMonthsByYear.get(ly) ?? [];
    assert.equal(tyMonths.length, aMonths.length, `${ly} 年月数一致`);
    if (aMonths.some((m) => m.leap)) leapYears++;

    for (let i = 0; i < tyMonths.length; i++) {
      totalMonths++;
      const tm = tyMonths[i];
      const am = aMonths[i];
      const tFirst = tm.getFirstDay().getSolarDay();
      const tStart = `${String(tFirst.getYear()).padStart(4, '0')}-${String(tFirst.getMonth()).padStart(2, '0')}-${String(tFirst.getDay()).padStart(2, '0')}`;
      const tLeap = tm.isLeap();
      const tMonth = Math.abs(tm.getMonth());
      const tLen = tm.getDayCount();

      assert.equal(tMonth, am.month, `${ly} 第${i}月月序`);
      assert.equal(tLeap, am.leap, `${ly} 第${i}月闰月标志`);

      if (tStart !== am.start || tLen !== am.len) {
        nearMidnightPairs.push(`${ly}-${tLeap ? 'L' : ''}${tMonth}`);
      }

      // 校验 birth-date 压缩月长表与 tyme4ts 0 差异
      assert.equal(lunarBirthMonthLength(ly, tMonth, tLeap), tLen, `${ly}-${tMonth} 月长`);
      const bCivil = lunarBirthCivilDate(ly, tMonth, 1, tLeap);
      const bStart = `${String(bCivil.year).padStart(4, '0')}-${String(bCivil.month).padStart(2, '0')}-${String(bCivil.day).padStart(2, '0')}`;
      assert.equal(bStart, tStart, `${ly}-${tMonth} 初一公历`);

      // 双向转换（初一、月末）
      const signedM = tLeap ? -tMonth : tMonth;
      for (const d of [1, tLen]) {
        const solar = getSolarDateFromLunarDate(ly, signedM, d);
        const back = getLunarDayForSolarDate(solar);
        assert.equal(back.getYear(), ly);
        assert.equal(back.getMonth(), signedM);
        assert.equal(back.getDay(), d);
        if (!(ly === 2057 && !tLeap && ((tMonth === 8 && d === 30) || tMonth === 9))) {
          const birthSolar = lunarBirthToCivilDate(ly, tMonth, d, tLeap);
          assert.deepEqual(birthSolar, solar);
        }
      }
    }

    // 校验春节边界
    const cny = getSolarDateFromLunarDate(ly, 1, 1);
    assert.equal(lunarYearForCivilDate(cny.year, cny.month, cny.day), ly);
    const eve = new Date(Date.UTC(cny.year, cny.month - 1, cny.day - 1));
    assert.equal(lunarYearForCivilDate(eve.getUTCFullYear(), eve.getUTCMonth() + 1, eve.getUTCDate()), ly - 1);
  }

  assert.equal(totalMonths, 2486);
  assert.equal(leapYears, 74);
  // 2486 个农历月中，仅 4 组近午夜交界月（1914-10、1916-1、1920-10 民国北京本初子午线；2097-7 东八区 00:00:15 仅差 15 秒）
  assert.deepEqual(nearMidnightPairs, [
    '1914-9', '1914-10',
    '1915-12', '1916-1',
    '1920-9', '1920-10',
    '2097-6', '2097-7',
  ]);
  assert.ok(lunarDateDiscrepancy({ year: 2057, month: 9, day: 28 }));
  assert.ok(lunarDateDiscrepancy({ year: 2097, month: 8, day: 7 }));

  // 24 节气瞬时误差 < 60 秒（每 10 年全 24 节气抽检）
  for (let y = 1900; y <= 2100; y += 10) {
    for (let idx = 0; idx < 24; idx++) {
      const ts = getUtcSolarTermTimestamp(getSolarTerm(y, idx));
      const deg = (270 + idx * 15) % 360;
      const astro = Astronomy.SearchSunLongitude(deg, new Date(ts - 5 * 86_400_000), 10)!;
      assert.ok(Math.abs(ts - astro.date.getTime()) / 1000 < 60, `${y} term ${idx}`);
    }
  }
});

test('1986–1991 中国夏令时精确切分点与国际日期变更线真太阳时校验', () => {
  const readShanghai = createTimezoneOffsetReader('Asia/Shanghai');
  for (const { start, end } of CHINA_DST_RANGES) {
    const startUtc = Date.UTC(start[0], start[1] - 1, start[2], start[3] - 9);
    const endUtc = Date.UTC(end[0], end[1] - 1, end[2], end[3] - 9);
    assert.equal(readShanghai(startUtc - 1000), 8);
    assert.equal(readShanghai(startUtc), 9);
    assert.equal(readShanghai(endUtc - 1000), 9);
    assert.equal(readShanghai(endUtc), 8);

    const nonexistent = checkChinaDst(start[0], start[1], start[2], 2, 30);
    assert.equal(nonexistent.nonexistent, true);
    assert.equal(nonexistent.inDst, true);

    const ambiguous = checkChinaDst(end[0], end[1], end[2], 1, 30);
    assert.equal(ambiguous.ambiguous, true);
    assert.equal(ambiguous.offsetMinutes, -60);
  }

  assert.equal(birthSolarDateLineDays(-172, 13), 1);
  assert.equal(birthSolarDateLineDays(175, -10), -1);
  assert.equal(birthSolarDateLineDays(120, 8), 0);

  const samoa = applyBirthSolarCorrection(trueSolarTime(new Date('2025-06-15T00:00:00Z'), -172), 13);
  assert.equal(samoa.dateLineDays, 1);
  assert.equal(samoa.correction.longitudeCorrectionMinutes, -28);

  const aleutian = applyBirthSolarCorrection(trueSolarTime(new Date('2025-06-15T00:00:00Z'), 175), -10);
  assert.equal(aleutian.dateLineDays, -1);
  assert.equal(aleutian.correction.longitudeCorrectionMinutes, -140);
});

test('玄空 9 运 × 24 山 × 2（下卦/替卦）= 432 局与 216 城门全穷举校验', () => {
  const palaceMountains = ['壬子癸', '未坤申', '甲卯乙', '辰巽巳', '', '戌乾亥', '庚酉辛', '丑艮寅', '丙午丁'];
  let totalCharts = 0;
  let totalGates = 0;
  for (let yun = 1; yun <= 9; yun++) {
    const year = 1869 + (yun - 1) * 20;
    for (let sitIdx = 0; sitIdx < 9; sitIdx++) {
      for (const sit of palaceMountains[sitIdx]) {
        for (const mode of ['下卦', '替卦'] as const) {
          const plate = calculateXuanKongPlate(year, sit, mode);
          assert.equal(plate.period.yun, yun);
          assert.equal(plate.palaces.length, 9);
          assert.deepEqual([...plate.plates.yun].sort(), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
          assert.deepEqual([...plate.plates.shan].sort(), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
          assert.deepEqual([...plate.plates.xiang].sort(), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
          totalCharts++;
        }
        const gateInfo = castleGate(yun, sit);
        assert.equal(gateInfo.candidates.length, 2);
        assert.deepEqual(gateInfo.candidates.map((g) => g.role).sort(), ['副城门', '正城门']);
        totalGates++;
      }
    }
  }
  assert.equal(totalCharts, 432);
  assert.equal(totalGates, 216);
});

test('八宅 1900–2100 全 201 年男女命卦、立春秒级边界与 bazhai.ts 重导出兼容', () => {
  const guaMap: Record<number, string> = { 1: '坎', 2: '坤', 3: '震', 4: '巽', 6: '乾', 7: '兑', 8: '艮', 9: '离' };
  for (let y = 1900; y <= 2100; y++) {
    for (const gender of ['male', 'female'] as const) {
      const res = mingGuaForYear(y, gender);
      const raw = gender === 'male' ? ((11 - (y % 9) - 1 + 9) % 9) + 1 : ((4 + (y % 9) - 1 + 9) % 9) + 1;
      const expectedNum = raw === 5 ? (gender === 'male' ? 2 : 8) : raw;
      assert.equal(res.number, expectedNum, `${y}/${gender}`);
      assert.equal(res.gua, guaMap[expectedNum], `${y}/${gender}`);
    }
    const { utcTimestamp: lichun } = getSolarTermBoundary(y, 3);
    const before = new Date(lichun - 1000 + 8 * 3_600_000);
    const after = new Date(lichun + 8 * 3_600_000);
    const cBefore = birthYearCandidates({
      year: y,
      month: before.getUTCMonth() + 1,
      day: before.getUTCDate(),
      clock: { hour: before.getUTCHours(), minute: before.getUTCMinutes(), second: before.getUTCSeconds() },
      timezone: 8,
    });
    const cAfter = birthYearCandidates({
      year: y,
      month: after.getUTCMonth() + 1,
      day: after.getUTCDate(),
      clock: { hour: after.getUTCHours(), minute: after.getUTCMinutes(), second: after.getUTCSeconds() },
      timezone: 8,
    });
    assert.deepEqual(cBefore.years, [y - 1], `${y} 立春前 1 秒`);
    assert.deepEqual(cAfter.years, [y], `${y} 立春时刻`);
  }

  // 验证男五寄坤、女五寄艮及跨 2000 年连续性
  assert.equal(mingGuaForYear(1986, 'male').gua, '坤');
  assert.equal(mingGuaForYear(1990, 'female').gua, '艮');
  assert.equal(mingGuaForYear(1999, 'male').gua, '坎');
  assert.equal(mingGuaForYear(2000, 'male').gua, '离');
  assert.equal(mingGuaForYear(2004, 'male').gua, '坤');
  assert.equal(mingGuaForYear(2008, 'female').gua, '艮');

  // 校验 bazhai.ts 拆瘦后 100% 重导出兼容
  const bz = bazhai({
    question: '大门朝东怎么看？',
    person: { kind: 'birth', year: 1990, month: 6, day: 1, gender: 'female' },
    house: { kind: 'mountain', sitMountain: '子' },
  });
  assert.equal(bz.data.persons[0]?.gua, '艮');
  assert.ok(buildBazhaiThreeEssentials(bz.data, '住宅主卧').length > 0);
  assert.ok(promptForSavedBazhai(JSON.parse(JSON.stringify(bz.data)), { person: bz.data.input.person, house: bz.data.input.house }, '继续').text.includes('艮'));
  assert.equal(deriveDaYouNianChain('巽').steps.length, 8);
  assert.equal(deriveMultiCourtDaYouNian('巽', ['坎', '离']).length, 2);
  assert.ok(analyzeYangZhaiSanYao({ door: '坎', master: '巽', stove: '震', stoveFacing: '震', sameRoomDoorStove: false }).verdict.summary);
});

test('择日建除重日、黄黑道 144 组合、1900–2100 二十八宿 73414 天连续循环与四离四绝彭祖校验', async () => {
  const duties = ['建', '除', '满', '平', '定', '执', '破', '危', '成', '收', '开', '闭'];
  const twelveStars = ['青龙', '明堂', '天刑', '朱雀', '金匮', '天德', '白虎', '玉堂', '天牢', '玄武', '司命', '勾陈'];
  const qinglongStart: Record<string, number> = {
    寅: 0, 申: 0, 卯: 2, 酉: 2, 辰: 4, 戌: 4, 巳: 6, 亥: 6, 子: 8, 午: 8, 丑: 10, 未: 10,
  };
  for (let mb = 0; mb < 12; mb++) {
    for (let db = 0; db < 12; db++) {
      const mName = EARTHLY_BRANCHES[mb];
      const dName = EARTHLY_BRANCHES[db];
      assert.equal(getDayDuty(mName, dName), duties[(db - mb + 12) % 12]);
      assert.equal(getDayTwelveStar(mName, dName), twelveStars[(db - qinglongStart[mName] + 12) % 12]);
    }
  }

  // 1900-01-01（甲戌日，周一）至 2100-12-31 共 73414 天二十八宿严格连续
  const star28Cycle = [
    '角', '亢', '氐', '房', '心', '尾', '箕',
    '斗', '牛', '女', '虚', '危', '室', '壁',
    '奎', '娄', '胃', '昴', '毕', '觜', '参',
    '井', '鬼', '柳', '星', '张', '翼', '轸',
  ];
  let prevIdx = -1;
  let count = 0;
  for (let ms = Date.UTC(1900, 0, 1), dayIdx = 0; ms <= Date.UTC(2100, 11, 31); ms += 86_400_000, dayIdx++) {
    const weekday = new Date(ms).getUTCDay();
    const branch = EARTHLY_BRANCHES[(10 + dayIdx) % 12];
    const idx = star28Cycle.indexOf(getDayTwentyEightStar(weekday, branch).name);
    assert.ok(idx >= 0);
    if (prevIdx >= 0) assert.equal(idx, (prevIdx + 1) % 28);
    prevIdx = idx;
    count++;
  }
  assert.equal(count, 73_414);

  // 2024 整年验证交节重日（12 个节气）与四离四绝（8 日）
  const r1 = await calculateAlmanacData({ topic: 'move', startDate: '2024-01-01', endDate: '2024-06-28' });
  const r2 = await calculateAlmanacData({ topic: 'move', startDate: '2024-06-29', endDate: '2024-12-25' });
  const r3 = await calculateAlmanacData({ topic: 'move', startDate: '2024-12-26', endDate: '2024-12-31' });
  const days2024 = [...r1.days, ...r2.days, ...r3.days];
  const repeats = days2024.filter((d, i) => i > 0 && d.dayOfficer === days2024[i - 1].dayOfficer);
  assert.equal(repeats.length, 12);
  const siliSijue = days2024.filter((d) => d.gods.some((g) => g.name === '四离' || g.name === '四绝'));
  assert.equal(siliSijue.length, 8);

  // 60 甲子彭祖百忌全非空
  for (let i = 0; i < 60; i++) {
    const gz = HEAVENLY_STEMS[i % 10] + EARTHLY_BRANCHES[i % 12];
    const tr = almanacTradition(EARTHLY_BRANCHES[i % 12], gz);
    assert.ok(tr.pengzu.stem.length > 0 && tr.pengzu.branch.length > 0);
  }
});

test('五运六气 60 甲子全周期与姓名学康熙/五格/音律/喜用核验', async () => {
  const counts = { tianfu: 0, suihui: 0, tongtianfu: 0, tongsuihui: 0, taiyi: 0 };
  for (let i = 0; i < 60; i++) {
    const year = 1984 + i;
    const expectedGz = HEAVENLY_STEMS[i % 10] + EARTHLY_BRANCHES[i % 12];
    const w = calculateWuyunLiuqi({ year });
    assert.equal(w.input.yearGanZhi, expectedGz);
    assert.equal(w.movementSteps.length, 5);
    assert.equal(w.qiSteps.length, 6);
    assert.equal(w.qiSteps[2].guestQi.name, w.sitian.name);
    assert.equal(w.qiSteps[5].guestQi.name, w.zaiquan.name);
    if (w.annualConformities.names.includes('天符')) counts.tianfu++;
    if (w.annualConformities.names.includes('岁会')) counts.suihui++;
    if (w.annualConformities.names.includes('同天符')) counts.tongtianfu++;
    if (w.annualConformities.names.includes('同岁会')) counts.tongsuihui++;
    if (w.annualConformities.names.includes('太乙天符')) counts.taiyi++;
    const dr = evaluateWuyunDepressionsAndRevenge(w);
    assert.ok(dr.shengFu.summary.length > 0 && dr.depression.rule.treatmentPrinciple.length > 0);
  }
  assert.deepEqual(counts, { tianfu: 12, suihui: 8, tongtianfu: 6, tongsuihui: 6, taiyi: 4 });

  // 姓名学五格 >81 归余、音律三连上声/双声、八字喜用优先级
  const pf = evaluatePhoneticsAndForm([
    { char: '李', pinyin: 'lǐ', kangxiStrokes: 7, simplifiedStrokes: 7 },
    { char: '小', pinyin: 'xiǎo', kangxiStrokes: 3, simplifiedStrokes: 3 },
    { char: '宝', pinyin: 'bǎo', kangxiStrokes: 20, simplifiedStrokes: 8 },
  ]);
  assert.equal(pf.threeThirdTones, true);
  assert.equal(pf.tones.join('–'), '仄–仄–仄');

  const birth = await birthForNaming({
    year: 1990,
    month: 5,
    day: 15,
    clock: { kind: 'exact', hour: 12, minute: 0, second: 0 },
    timezone: 8,
  });
  const autoPref = resolveNamingPreferences(undefined, birth);
  assert.equal(autoPref.manualOverride, false);
  const manualPref = resolveNamingPreferences(['水'], birth);
  assert.equal(manualPref.manualOverride, true);
  assert.deepEqual(manualPref.preference.stable, ['水']);

  const nameRes = await calculate('chinese-name', { fullName: '欧阳修', question: '分析姓名格局' });
  assert.equal(nameRes.data.analysis.surname, '欧阳');
  assert.equal(nameRes.data.analysis.given, '修');
  const st = nameStructure('张', '三丰', {
    张: { simplified: '张', traditional: '張', kangxiStrokes: 11, simplifiedStrokes: 7, pinyin: 'zhāng', radical: '弓', wuxing: '火', structure: '左右', definition: '张开', readingNote: null, strokeNote: null },
    三: { simplified: '三', traditional: '三', kangxiStrokes: 3, simplifiedStrokes: 3, pinyin: 'sān', radical: '一', wuxing: '金', structure: '独体', definition: '数字', readingNote: null, strokeNote: null },
    丰: { simplified: '丰', traditional: '豐', kangxiStrokes: 18, simplifiedStrokes: 4, pinyin: 'fēng', radical: '豆', wuxing: '火', structure: '独体', definition: '丰盛', readingNote: null, strokeNote: null },
  }, ['火'], []);
  assert.equal(st.rawGrids.tian, 12);
  assert.equal(st.rawGrids.ren, 14);
  assert.equal(st.rawGrids.di, 21);
  assert.equal(st.rawGrids.wai, 19);
  assert.equal(st.rawGrids.zong, 32);
});
