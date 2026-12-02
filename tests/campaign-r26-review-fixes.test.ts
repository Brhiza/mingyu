import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { SolarTime } from 'tyme4ts';
import { calculate, reprompt } from '../src/core';
import { getLegacySolarTermName, getSplitSolarPillars } from '../src/systems/calendar';
import { generateJinkouRange } from '../src/systems/jinkoujue';
import { generateJinkoujue } from '../src/systems/jinkoujue/chart';
import { generateLiurenRange } from '../src/systems/liuren';
import { generateLiurenChart } from '../src/systems/liuren/chart';
import { calculateLiuyaoChart, reconstruct } from '../src/systems/liuyao';
import { generateMeihuaChart } from '../src/systems/meihua/chart';
import { houseAt } from '../src/systems/astrology/geometry';
import { getCivilDateTimeAtFixedOffset } from '../src/systems/shared/civil-time';

test('R26-1: 小六壬旧版零点换日（23时日柱推进）快照在复问中保留原日柱干支', async () => {
  const input = {
    divinationTime: '2000-09-11T15:30:00Z',
    xiaoliuren: { rule: 'common' as const, ziHourMode: '00:00' as const },
    question: '复问小六壬历史口径',
  };
  const modern = await calculate('xiaoliuren', input);
  const modernData = modern.data as Record<string, any>;
  assert.equal(modernData.ganzhi.day, '壬申');
  assert.equal(modern.prompt.text.includes('壬申'), true);

  const wall = getCivilDateTimeAtFixedOffset(new Date('2000-09-11T15:30:00Z'));
  const legacyLunar = SolarTime.fromYmdHms(wall.year, wall.month, wall.day, wall.hour, wall.minute, 0).getLunarHour().getLunarDay();
  const legacyPillars = getSplitSolarPillars(wall, wall);
  assert.equal(legacyPillars.day, '癸酉');

  const lunarMonth = Math.abs(legacyLunar.getMonth());
  const lunarDay = legacyLunar.getDay();
  const hourNumber = (modernData.hourIndex % 12) + 1;
  const legacySnapshot = structuredClone(modernData);
  legacySnapshot.lunarMonth = lunarMonth;
  legacySnapshot.lunarDay = lunarDay;
  legacySnapshot.isLeapMonth = legacyLunar.getMonth() < 0;
  legacySnapshot.ganzhi = legacyPillars;
  const monthCount = lunarMonth;
  const dayCount = lunarMonth + lunarDay - 1;
  const hourCount = lunarMonth + lunarDay + hourNumber - 2;
  legacySnapshot.calculation = {
    ...legacySnapshot.calculation,
    lunarMonth,
    lunarDay,
    hourNumber,
    monthCount,
    dayCount,
    hourCount,
    monthPalaceIndex: (monthCount - 1) % 6,
    dayPalaceIndex: (dayCount - 1) % 6,
    hourPalaceIndex: (hourCount - 1) % 6,
  };
  const palaces = legacySnapshot.palaceOrder as Array<{ index: number; name: string; verse: string }>;
  const pick = (count: number) => palaces[(count - 1) % 6]!;
  legacySnapshot.sequence = {
    month: pick(monthCount),
    day: pick(dayCount),
    hour: pick(hourCount),
  };
  legacySnapshot.primary = legacySnapshot.sequence.hour;

  const reprompted = await reprompt({
    method: 'xiaoliuren',
    result: { ...modern, data: legacySnapshot },
    question: '确认保留癸酉日柱',
  });
  assert.ok(reprompted.prompt.text.includes('癸酉'));
  assert.equal(reprompted.prompt.text.includes('壬申'), false);
});

test('R26-2: 梅花易数改历前时间卦旧快照在复问中保留原主卦', async () => {
  const input = {
    divinationTime: '1582-10-02T16:03:10Z',
    meihua: { method: 'time' as const },
    question: '复问梅花改历前旧卦',
  };
  const modern = await calculate('meihua', input);
  assert.equal((modern.data as { originalName: string }).originalName, '山地剥');

  const legacyChart = generateMeihuaChart(new Date('1582-10-02T16:03:10Z'), { method: 'time' }, undefined, true);
  assert.equal(legacyChart.originalName, '天泽履');

  const reprompted = await reprompt({
    method: 'meihua',
    result: { ...modern, data: legacyChart },
    question: '确认保留天泽履主卦',
  });
  assert.ok(reprompted.prompt.text.includes('天泽履'));
  assert.equal(reprompted.prompt.text.includes('山地剥'), false);
});

test('R26-3: 大六壬单盘与范围改历前旧快照在复问中保留原干支与旬空', async () => {
  const input = {
    divinationTime: '1582-10-02T16:03:10Z',
    liuren: {},
    question: '复问大六壬改历前旧课',
  };
  const modern = await calculate('liuren', input);
  assert.equal((modern.data as { ganzhi: { day: string } }).ganzhi.day, '壬戌');

  const legacyChart = generateLiurenChart(new Date('1582-10-02T16:03:10Z'), undefined, { legacyCalendar: true });
  assert.equal(legacyChart.ganzhi.month, '庚戌');
  assert.equal(legacyChart.ganzhi.day, '壬申');

  const reprompted = await reprompt({
    method: 'liuren',
    result: { ...modern, data: { ...(modern.data as Record<string, unknown>), ...legacyChart } },
    question: '确认保留壬申旧课',
  });
  assert.ok(reprompted.prompt.text.includes('庚戌'));
  assert.ok(reprompted.prompt.text.includes('壬申'));
  assert.equal(reprompted.prompt.text.includes('壬戌'), false);

  const rangeInput = {
    range: { start: '1582-10-02T16:03:10.000Z', end: '1582-10-02T16:04:10.000Z' },
    liuren: {},
    question: '复问大六壬改历前范围旧课',
  };
  const modernRange = await calculate('liuren', rangeInput);
  const legacyRange = await generateLiurenRange(rangeInput.range, rangeInput.liuren, true);
  const repromptedRange = await reprompt({
    method: 'liuren',
    result: { ...modernRange, data: legacyRange },
    question: '确认范围提示词保留庚戌壬申',
  });
  assert.ok(repromptedRange.prompt.text.includes('庚戌'));
  assert.ok(repromptedRange.prompt.text.includes('壬申'));
  assert.equal(repromptedRange.prompt.text.includes('壬戌'), false);
});

test('R26-4: 金口诀单盘与范围改历前旧快照在复问中保留原日柱干支与旬空', async () => {
  const input = {
    divinationTime: '1582-10-02T16:03:10Z',
    jinkoujue: { method: 'branch' as const, branch: '子' as const },
    question: '复问金口诀改历前旧课',
  };
  const modern = await calculate('jinkoujue', input);
  assert.equal((modern.data as { ganzhi: { day: string } }).ganzhi.day, '壬戌');

  const legacyChart = generateJinkoujue({ method: 'branch', branch: '子', customDate: new Date('1582-10-02T16:03:10Z'), legacyCalendar: true });
  assert.equal(legacyChart.ganzhi.day, '壬申');

  const reprompted = await reprompt({
    method: 'jinkoujue',
    result: { ...modern, data: { ...(modern.data as Record<string, unknown>), ...legacyChart } },
    question: '确认保留壬申旧课',
  });
  assert.ok(reprompted.prompt.text.includes('壬申'));
  assert.equal(reprompted.prompt.text.includes('壬戌'), false);

  const rangeInput = {
    range: { start: '1582-10-02T16:03:10.000Z', end: '1582-10-02T16:04:10.000Z' },
    jinkoujue: { method: 'branch' as const, branch: '子' as const },
    question: '复问金口诀改历前范围旧课',
  };
  const modernRange = await calculate('jinkoujue', rangeInput);
  const legacyRange = await generateJinkouRange(rangeInput.range, rangeInput.jinkoujue, undefined, true);
  const repromptedRange = await reprompt({
    method: 'jinkoujue',
    result: { ...modernRange, data: legacyRange },
    question: '确认范围提示词保留壬申',
  });
  assert.ok(repromptedRange.prompt.text.includes('壬申'));
  assert.equal(repromptedRange.prompt.text.includes('壬戌'), false);
});

test('R26-5: 六爻范围改历前旧快照在复问中保留原月日干支分支', async () => {
  const input = {
    range: { start: '1582-10-02T16:03:10.000Z', end: '1582-10-02T16:04:10.000Z' },
    liuyao: { method: 'time' as const },
    question: '复问六爻改历前范围旧卦',
  };
  const modern = await calculate('liuyao', input);
  const modernData = modern.data as Record<string, any>;
  const firstBranch = modernData.branches[0];
  const { cast } = reconstruct(firstBranch.data);
  const startMs = Date.parse(input.range.start);
  const legacyChart = calculateLiuyaoChart(new Date(startMs), cast, input.liuyao, true);
  assert.equal(legacyChart.ganzhi.day, '壬申');
  assert.notEqual(legacyChart.ganzhi.day, firstBranch.data.ganzhi.day);

  const legacyRangeSnapshot = structuredClone(modernData);
  legacyRangeSnapshot.branches[0].background.solarTerm = getLegacySolarTermName(startMs);
  legacyRangeSnapshot.branches[0].data = { ...legacyChart };

  const reprompted = await reprompt({
    method: 'liuyao',
    result: { ...modern, data: legacyRangeSnapshot },
    question: '确认六爻范围保留庚戌壬申旧干支',
  });
  assert.ok(reprompted.prompt.text.includes('庚戌'));
  assert.ok(reprompted.prompt.text.includes('壬申'));
  assert.equal(reprompted.prompt.text.includes('壬戌'), false);
});

test('R26-6: 三山圣筶改历前手工旧快照在复问中保留原候象与干支', async () => {
  const input = {
    divinationTime: '1582-10-02T16:03:10Z',
    sanshanShengbei: { method: 'manual' as const, casts: ['sacred', 'laugh', 'sacred', 'yin'] as const },
    question: '复问三山圣筶改历前旧卦',
  };
  const modern = await calculate('sanshan-shengbei', input);
  const modernData = modern.data as Record<string, any>;
  assert.equal(modernData.ganzhi.day, '壬戌');

  const wall = getCivilDateTimeAtFixedOffset(new Date('1582-10-02T16:03:10Z'));
  const legacyGanzhi = getSplitSolarPillars(wall, wall);
  assert.equal(legacyGanzhi.day, '壬申');

  const legacySnapshot = structuredClone(modernData);
  legacySnapshot.ganzhi = legacyGanzhi;
  const reprompted = await reprompt({
    method: 'sanshan-shengbei',
    result: { ...modern, data: legacySnapshot },
    question: '确认保留火候与壬申日柱',
  });
  assert.ok(reprompted.prompt.text.includes('火候'));
  assert.ok(reprompted.prompt.text.includes('壬申'));
  assert.equal(reprompted.prompt.text.includes(modernData.climate.name), false);
  assert.equal(reprompted.prompt.text.includes('壬戌'), false);
});

test('R26-Proactive: 西洋双盘 v2 对冲旧快照复问渲染已校验旧版中点坐标而非现代中点', async () => {
  const norm = (value: number) => ((value % 360) + 360) % 360;
  const legacyCircularMidpoint = (lon1: number, lon2: number) => {
    const a = norm(lon1), b = norm(lon2);
    const delta = ((b - a + 540) % 360) - 180;
    if (Math.abs(delta + 180) < 1e-9) return norm(Math.min(a, b) + 90);
    return norm(a + delta / 2);
  };
  const signs = ['白羊', '金牛', '双子', '巨蟹', '狮子', '处女', '天秤', '天蝎', '射手', '摩羯', '水瓶', '双鱼'] as const;
  const signPos = (longitude: number) => {
    const normalized = norm(longitude);
    const signIndex = Math.floor(normalized / 30) % 12;
    return { longitude: normalized, sign: signs[signIndex]!, signIndex, degreeInSign: normalized % 30 };
  };

  const input = {
    question: '复问旧版 v2 对冲中点',
    person1: { year: 1990, month: 5, day: 15, hour: 12, minute: 0, second: 0, latitude: 0, longitude: -90, timezone: 0 },
    person2: { year: 1990, month: 5, day: 15, hour: 12, minute: 0, second: 0, latitude: 0, longitude: 90, timezone: 0 },
    options: { points: ['sun', 'moon', 'asc', 'desc', 'mc', 'ic'] as const, includeHouseOverlays: false, includeComposite: true, includeDavison: false, includeMarks: false },
  };
  const modern = await calculate('astrolabe-synastry', input);
  const modernData = modern.data as Record<string, any>;
  assert.match(modern.prompt.text, /天顶天蝎/);

  const p1Angles = modernData.charts.person1.angles as Array<{ id: string; longitude: number }>;
  const p2Angles = modernData.charts.person2.angles as Array<{ id: string; longitude: number }>;
  const p1Points = modernData.charts.person1.points as Array<{ id: string; name: string; longitude: number }>;
  const p2Points = modernData.charts.person2.points as Array<{ id: string; name: string; longitude: number }>;
  const pointById = (list: typeof p1Points, angles: typeof p1Angles, id: string) =>
    list.find((item) => item.id === id) ?? { id, name: id === 'asc' ? '上升' : id === 'desc' ? '下降' : id === 'mc' ? '天顶' : '天底', longitude: angles.find((a) => a.id === id)!.longitude };

  const compositeAsc = legacyCircularMidpoint(
    p1Angles.find((item) => item.id === 'asc')!.longitude,
    p2Angles.find((item) => item.id === 'asc')!.longitude,
  );
  const cusps = Array.from({ length: 12 }, (_, idx) => norm(compositeAsc + idx * 30));
  const houses = cusps.map((lon, idx) => ({ house: idx + 1, ...signPos(lon) }));
  const legacyPoints = input.options.points.map((id) => {
    const first = pointById(p1Points, p1Angles, id);
    const second = pointById(p2Points, p2Angles, id);
    const lon = legacyCircularMidpoint(first.longitude, second.longitude);
    return { id, name: first.name, ...signPos(lon), house: houseAt(lon, cusps) };
  });
  const rules = [
    { id: 'conjunction', label: '合相', angle: 0, orb: 8 },
    { id: 'sextile', label: '六合', angle: 60, orb: 4 },
    { id: 'square', label: '刑相', angle: 90, orb: 6 },
    { id: 'trine', label: '拱相', angle: 120, orb: 6 },
    { id: 'opposition', label: '冲相', angle: 180, orb: 8 },
  ] as const;
  const redundant = new Set(['desc', 'ic', 'south_node']);
  const axesSet = new Set(['asc', 'mc', 'true_node']);
  const legacyAspects = legacyPoints.flatMap((first, i) => legacyPoints.slice(i + 1).flatMap((second) => {
    if (redundant.has(first.id) || redundant.has(second.id)) return [];
    if (axesSet.has(first.id) && axesSet.has(second.id)) return [];
    const delta = Math.abs(first.longitude - second.longitude);
    const actual = Math.min(delta, 360 - delta);
    for (const rule of rules) {
      const dev = Math.abs(actual - rule.angle);
      if (dev <= rule.orb) {
        return [{ point1: first.id, point2: second.id, point1Name: first.name, point2Name: second.name, type: rule.id, label: rule.label, angle: rule.angle, actualAngle: actual, deviation: dev, allowedOrb: rule.orb, orbRatio: dev / rule.orb }];
      }
    }
    return [];
  })).sort((a, b) => a.orbRatio - b.orbRatio || a.deviation - b.deviation);

  const legacySnapshot = structuredClone(modernData);
  legacySnapshot.composite = {
    model: modernData.composite.model,
    ascendant: signPos(compositeAsc),
    houses,
    points: legacyPoints,
    aspects: legacyAspects.slice(0, 40),
    totalAspects: legacyAspects.length,
  };

  const reprompted = await reprompt({
    method: 'astrolabe-synastry',
    result: { ...modern, data: legacySnapshot },
    question: '确认提示词渲染旧版天顶金牛中点',
  });
  assert.match(reprompted.prompt.text, /天顶金牛/);
  assert.equal(/天顶天蝎/.test(reprompted.prompt.text), false);
});

test('R26-7: CardDrawStudio 在主题或远程皮肤资源状态变化时清除 banner 失败状态以便重试加载', () => {
  const src = readFileSync(new URL('../src/app/components/divination/CardDrawStudio.tsx', import.meta.url), 'utf8');
  assert.match(src, /const sync = \(\) => \{\s*setFailedUrl\(null\);\s*setTick\(\(t\) => t \+ 1\);\s*\}/);
  assert.match(src, /\[bannerUrl,\s*failedUrl\]/);
});
