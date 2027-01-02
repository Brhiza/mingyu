import assert from 'node:assert/strict';
import test from 'node:test';
import * as AstronomyNamespace from 'astronomy-engine';
const Astronomy = (AstronomyNamespace as unknown as { default?: typeof AstronomyNamespace }).default ?? AstronomyNamespace;
import { LunarYear } from 'tyme4ts';
import { calculate } from '../../src/core';
import { calculateAlmanacData } from '../../src/systems/almanac';
import { getDayDuty, getDayTwelveStar, getDayTwentyEightStar } from '../../src/systems/almanac/rules';
import { almanacTradition } from '../../src/systems/almanac/tradition';
import {
  bazhai,
  buildBazhaiThreeEssentials,
  promptForSavedBazhai,
} from '../../src/systems/bazhai';
import { mingGuaForYear } from '../../src/systems/bazhai/foundation';
import {
  applyBirthSolarCorrection,
  birthSolarDateLineDays,
  lunarDateDiscrepancy,
} from '../../src/systems/birth-time';
import { trueSolarTime } from '../../src/systems/astronomy/true-solar';
import {
  beijingSolarTimeToUtcTimestamp,
  EARTHLY_BRANCHES,
  getHistoricalBeijingDateTimeParts,
  getSolarTerm,
  getSolarYmdDaySixtyCycle,
  getUtcSolarTermTimestamp,
  HEAVENLY_STEMS,
  solarTimeFromCivilParts,
  utcTimestampToHistoricalBeijingLabel,
} from '../../src/systems/calendar';
import { getLunarDayForSolarDate, getSolarDateFromLunarDate } from '../../src/systems/lunar-calendar';
import { calculateSolarTermEvidence } from '../../src/systems/astronomy/solar-term-evidence';
import { resolveWallClockWithDstPolicy } from '../../src/systems/shared/civil-time';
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

test('真太阳时在国际日期变更线两侧校正日期与经度', () => {
  assert.equal(birthSolarDateLineDays(-172, 13), 1);
  assert.equal(birthSolarDateLineDays(175, -10), -1);
  assert.equal(birthSolarDateLineDays(120, 8), 0);

  const samoa = applyBirthSolarCorrection(trueSolarTime(new Date('2025-06-15T00:00:00Z'), -172), 13);
  assert.equal(samoa.dateLineDays, 1);
  assert.equal(samoa.correction.longitudeCorrectionMinutes, -28);

  const aleutian = applyBirthSolarCorrection(trueSolarTime(new Date('2025-06-15T00:00:00Z'), 175), -10);
  assert.equal(aleutian.dateLineDays, -1);
  assert.equal(aleutian.correction.longitudeCorrectionMinutes, -140);

  // 边界包含等号且按中央经线圆弧差计算：±150° 附近连续无 24 小时断崖跳变，远端民用钟表保持不折算
  for (const [lon, tz, expected] of [
    [-150, 14, 1], [-149.9, 14, 1], [-150.1, 14, 1],
    [-150, 13, 1], [-149.9, 13, 1],
    [-150, 12, 1], [-149.9, 12, 1],
    [150, -10, -1], [149.9, -10, -1], [150.1, -10, -1],
    [150, -9, -1], [149.9, -9, -1],
    [-100, 8, 0], [175, 0, 0], [0, 13, 0],
  ] as const) {
    assert.equal(birthSolarDateLineDays(lon, tz), expected, `lon=${lon} tz=${tz}`);
  }
  const s14a = applyBirthSolarCorrection(trueSolarTime(new Date('2025-06-15T00:00:00Z'), -150), 14);
  const s14b = applyBirthSolarCorrection(trueSolarTime(new Date('2025-06-15T00:00:00Z'), -149.9), 14);
  assert.ok(Math.abs(s14a.correction.longitudeCorrectionMinutes - s14b.correction.longitudeCorrectionMinutes) < 1);
});

test('节气独立核验改用 Astronomy Engine 太阳视黄经，1900–2199 全年差值小于 45 秒', () => {
  for (const year of [1900, 1950, 2000, 2024, 2050, 2100, 2199]) {
    for (let idx = 0; idx < 24; idx++) {
      const ev = calculateSolarTermEvidence(year, idx);
      assert.ok(Math.abs(ev.seedDifferenceSeconds) <= 45, `${year} term ${idx}: ${ev.seedDifferenceSeconds}s`);
      assert.ok(ev.residualDegrees < 0.001, `${year} term ${idx}: ${ev.residualDegrees}°`);
    }
  }
});

test('混合历入口拒绝 1582 年 10 月跳日，resolveWallClockWithDstPolicy 对分数秒偏移无浮点漏匹配', () => {
  for (const day of [5, 10, 14]) {
    assert.throws(() => getLunarDayForSolarDate({ year: 1582, month: 10, day }), /illegal solar day/);
    assert.throws(() => getSolarYmdDaySixtyCycle(1582, 10, day), /illegal solar day/);
    assert.throws(() => solarTimeFromCivilParts({ year: 1582, month: 10, day, hour: 12, minute: 0, second: 0 }), /illegal solar day/);
  }
  // 历史秒级偏移 +00:09:21：9/60 + 21/3600 乘以 3_600_000 易带浮点尾差
  const fractionalOffset = 9 / 60 + 21 / 3600;
  const wallMs = Date.UTC(1900, 5, 15, 12, 0, 0);
  const resolved = resolveWallClockWithDstPolicy(wallMs, () => fractionalOffset);
  assert.equal(resolved, wallMs - 561_000);

  // 1500-02-29 儒略历百年闰日：无损字段可读，Date 标签转换显式拒绝静默溢出为 3 月 1 日
  const julianLeap1500 = beijingSolarTimeToUtcTimestamp(solarTimeFromCivilParts({ year: 1500, month: 2, day: 29, hour: 12, minute: 0, second: 0 }));
  assert.deepEqual(getHistoricalBeijingDateTimeParts(julianLeap1500), { year: 1500, month: 2, day: 29, hour: 12, minute: 0, second: 0 });
  assert.throws(() => utcTimestampToHistoricalBeijingLabel(julianLeap1500), /1500-02-29/);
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

test('八宅命卦跨世纪九年周期，男五寄坤、女五寄艮', () => {
  const gua = ['坎', '坤', '震', '巽', '', '乾', '兑', '艮', '离'];
  const cycle = { male: [4, 3, 2, 1, 9, 8, 7, 6, 2], female: [2, 3, 4, 8, 6, 7, 8, 9, 1] };
  for (const gender of ['male', 'female'] as const) {
    for (const [i, number] of cycle[gender].entries()) {
      const year = 1996 + i;
      const actual = mingGuaForYear(year, gender);
      assert.deepEqual([actual.number, actual.gua], [number, gua[number - 1]], `${year}/${gender}`);
    }
  }
  assert.equal(mingGuaForYear(1986, 'male').gua, '坤');
  assert.equal(mingGuaForYear(1990, 'female').gua, '艮');
  assert.equal(mingGuaForYear(2008, 'female').gua, '艮');
});

test('八宅公开入口保留命卦、三要及追问', () => {
  const bz = bazhai({
    question: '大门朝东怎么看？',
    person: { kind: 'birth', year: 1990, month: 6, day: 1, gender: 'female' },
    house: { kind: 'mountain', sitMountain: '子' },
  });
  assert.equal(bz.data.persons[0]?.gua, '艮');
  assert.ok(buildBazhaiThreeEssentials(bz.data, '住宅主卧').length > 0);
  assert.ok(promptForSavedBazhai(JSON.parse(JSON.stringify(bz.data)), { person: bz.data.input.person, house: bz.data.input.house }, '继续').text.includes('艮'));
});

test('择日建除重日、黄黑道 144 组合、二十八宿全部星期与日支组合与四离四绝彭祖校验', async () => {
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

  // 1900-01-01 是周一、甲戌日，值心宿。星期和日支每 84 天同时复位。
  const stars = '心尾箕斗牛女虚危室壁奎娄胃昴毕觜参井鬼柳星张翼轸角亢氐房';
  for (let i = 0; i < 84; i++) {
    const weekday = (1 + i) % 7, branch = EARTHLY_BRANCHES[(10 + i) % 12];
    assert.equal(getDayTwentyEightStar(weekday, branch).name, stars[i % 28], `${weekday}/${branch}`);
  }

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
