import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { calculateQizhengData, toBaselineQizhengChart } from '../src/systems/qizheng';
import { houseAt } from '../src/systems/astrology/geometry';

const SIGNS = ['白羊', '金牛', '双子', '巨蟹', '狮子', '处女', '天秤', '天蝎', '射手', '摩羯', '水瓶', '双鱼'] as const;
const norm = (value: number) => ((value % 360) + 360) % 360;
function legacyCircularMidpoint(lon1: number, lon2: number) {
  const a = norm(lon1), b = norm(lon2);
  const delta = ((b - a + 540) % 360) - 180;
  if (Math.abs(delta + 180) < 1e-9) return norm(Math.min(a, b) + 90);
  return norm(a + delta / 2);
}

function signPosition(longitude: number) {
  const normalized = norm(longitude);
  const signIndex = Math.floor(normalized / 30) % 12;
  return { longitude: normalized, sign: SIGNS[signIndex]!, signIndex, degreeInSign: normalized % 30 };
}

test('R25-1: 七政日度周期扫描排除午夜回拨间隙内的次日事件，且兼容旧日窗口基线快照', async () => {
  const input = {
    question: '检查 1988 年 Goose Bay 回拨日流曜事件归属',
    birth: {
      year: 1988,
      month: 10,
      day: 30,
      hour: 0,
      minute: 0,
      second: 30,
      timeZoneId: 'America/Goose_Bay',
      timezone: -2,
      latitude: 53.3,
      longitude: -60.4,
    },
    flow: { kind: 'day' as const, year: 1988, month: 10, day: 29 },
    periodEvents: true,
  };
  const current = await calculate('qizheng', input);
  const period = (current.data as { flowing: { period: { startUtcMs: number; endUtcMs: number; events: Array<{ localDateTime: string }> } } }).flowing.period;

  assert.ok(period.events.length > 0);
  assert.equal(period.events.some((event) => !event.localDateTime.startsWith('1988-10-29')), false);

  const repromptedModern = await reprompt({ method: 'qizheng', result: current, question: '复问现代离散区间日度扫描' });
  assert.ok(repromptedModern.prompt.text.includes('复问现代离散区间日度扫描'));

  // 构造旧版 HEAD（无 intervals 且使用旧日窗口边界的基线）七政日度快照并验证复问与防篡改
  const legacyFull = await calculateQizhengData(input, undefined, true);
  const legacyBaseline = toBaselineQizhengChart(legacyFull);
  const repromptedLegacy = await reprompt({
    method: 'qizheng',
    result: { ...current, data: legacyBaseline },
    question: '复问旧版日窗口七政快照',
  });
  assert.ok(repromptedLegacy.prompt.text.includes('复问旧版日窗口七政快照'));

  const tampered = structuredClone(legacyBaseline) as Record<string, any>;
  tampered.flowing.period.endUtcMs += 60_000;
  await assert.rejects(
    reprompt({ method: 'qizheng', result: { ...current, data: tampered }, question: '篡改日窗口' }),
    /不一致/,
  );
});

test('R25-2: 西洋双人合盘校验 v2 旧快照沿用旧版组合盘中点规则并拒绝篡改', async () => {
  const input = {
    question: '赤道经度对冲组合盘',
    person1: { year: 1990, month: 5, day: 15, hour: 12, minute: 0, second: 0, latitude: 0, longitude: -90, timezone: 0 },
    person2: { year: 1990, month: 5, day: 15, hour: 12, minute: 0, second: 0, latitude: 0, longitude: 90, timezone: 0 },
    options: { points: ['sun', 'moon', 'asc', 'desc', 'mc', 'ic'] as const, includeHouseOverlays: false, includeComposite: true, includeDavison: false, includeMarks: false },
  };
  const current = await calculate('astrolabe-synastry', input);
  const currentData = current.data as Record<string, any>;
  assert.ok(Array.isArray(currentData.composite.ambiguousAxes));

  // 用 HEAD 的 legacyCircularMidpoint + v2 规则构造历史 v2 组合盘快照
  const p1Angles = currentData.charts.person1.angles as Array<{ id: string; longitude: number }>;
  const p2Angles = currentData.charts.person2.angles as Array<{ id: string; longitude: number }>;
  const compositeAsc = legacyCircularMidpoint(
    p1Angles.find((item) => item.id === 'asc')!.longitude,
    p2Angles.find((item) => item.id === 'asc')!.longitude,
  );
  const cusps = Array.from({ length: 12 }, (_, idx) => norm(compositeAsc + idx * 30));
  const houses = cusps.map((lon, idx) => ({ house: idx + 1, ...signPosition(lon) }));
  const p1Points = currentData.charts.person1.points as Array<{ id: string; name: string; longitude: number }>;
  const p2Points = currentData.charts.person2.points as Array<{ id: string; name: string; longitude: number }>;
  const pointById = (list: typeof p1Points, angles: typeof p1Angles, id: string) =>
    list.find((item) => item.id === id) ?? { id, name: id === 'asc' ? '上升' : id === 'desc' ? '下降' : id === 'mc' ? '天顶' : '天底', longitude: angles.find((a) => a.id === id)!.longitude };

  const legacyPoints = input.options.points.map((id) => {
    const first = pointById(p1Points, p1Angles, id);
    const second = pointById(p2Points, p2Angles, id);
    const lon = legacyCircularMidpoint(first.longitude, second.longitude);
    return { id, name: first.name, ...signPosition(lon), house: houseAt(lon, cusps) };
  });

  // 确认至少存在一个点在旧/新规则下差 180°（验证精确命中旧/新规则分歧）
  const icCurrent = currentData.composite.points.find((p: { id: string }) => p.id === 'ic').longitude;
  const icLegacy = legacyPoints.find((p) => p.id === 'ic')!.longitude;
  const icDiff = Math.abs(((icCurrent - icLegacy + 540) % 360) - 180);
  const mcCurrent = currentData.composite.points.find((p: { id: string }) => p.id === 'mc').longitude;
  const mcLegacy = legacyPoints.find((p) => p.id === 'mc')!.longitude;
  const mcDiff = Math.abs(((mcCurrent - mcLegacy + 540) % 360) - 180);
  assert.ok(icDiff > 179 || mcDiff > 179, `预期对冲轴存在 180° 中点差异: icDiff=${icDiff}, mcDiff=${mcDiff}`);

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

  const legacySnapshot = structuredClone(currentData);
  legacySnapshot.composite = {
    model: currentData.composite.model,
    ascendant: signPosition(compositeAsc),
    houses,
    points: legacyPoints,
    aspects: legacyAspects.slice(0, 40),
    totalAspects: legacyAspects.length,
  };

  const reprompted = await reprompt({
    method: 'astrolabe-synastry',
    result: { ...current, data: legacySnapshot },
    question: '复问旧版 v2 组合盘中点',
  });
  assert.ok(reprompted.prompt.text.includes('复问旧版 v2 组合盘中点'));

  const tampered = structuredClone(legacySnapshot);
  tampered.composite.points[0].longitude = norm(tampered.composite.points[0].longitude + 5);
  await assert.rejects(
    reprompt({ method: 'astrolabe-synastry', result: { ...current, data: tampered }, question: '篡改组合盘' }),
    /不一致/,
  );
});
