import { loadBrowserStyles, renderBoard } from '../web/render-board';
import assert from 'node:assert/strict';

import test from 'node:test';
import { Children, isValidElement, type ReactNode } from 'react';
import { calculate, reprompt } from '../../src/core';
import { getSolarTermBoundary, getSolarDayHourPillars } from '../../src/systems/calendar';

import { selectAnnualSyncAspects } from '../../src/systems/astrolabe/annual-sync';

const birth = { year: 1990, month: 5, day: 15, hour: 12, minute: 0, second: 0, timezone: 8 };
const compactYears = (prompt: string) => {
  const section = prompt.split('【阶段运限与流年落宫（压平精要）】\n')[1];
  assert.ok(section);
  return section.split('\n')[1]!;
};
const json = <T>(value: T): T => JSON.parse(JSON.stringify(value));

function findBoardDetail(tree: ReactNode, label: string): (() => ReactNode) | undefined {
  for (const child of Children.toArray(tree)) {
    if (!isValidElement<{ label?: string; renderContent?: () => ReactNode; children?: ReactNode }>(child)) continue;
    if (child.props.label === label) return child.props.renderContent;
    const nested = findBoardDetail(child.props.children, label);
    if (nested) return nested;
  }
}

test('奇门终身局的指定日、相对日和动态扫描共用立春瞬时', async () => {
  const currentTime = '2025-01-15T04:00:00Z';
  const before = await calculate('qimen-lifetime', {
    birth, currentTime, question: '今天如何？',
    periodRange: { startDate: '2025-01-15', endDate: '2025-01-15' },
  });
  assert.match(compactYears(before.prompt.text), /2025年立春前（甲辰）\(天盘甲遁壬落/);
  assert.doesNotMatch(compactYears(before.prompt.text), /乙巳/);
  assert.match(before.prompt.text, /甲辰太岁落巽四宫/);

  const specified = await calculate('qimen-lifetime', {
    birth, currentTime: '2025-05-01T04:00:00Z', question: '2025年1月15日如何？',
  });
  assert.match(compactYears(specified.prompt.text), /^流年：2025年立春前（甲辰）/);
  const relative = await calculate('qimen-lifetime', { birth, currentTime, question: '今天如何？' });
  assert.match(compactYears(relative.prompt.text), /^流年：2025年立春前（甲辰）/);
  const currentYear = await calculate('qimen-lifetime', { birth, currentTime, question: '今年如何？' });
  assert.match(compactYears(currentYear.prompt.text), /^流年：2025年立春前（甲辰）.+2025年立春后（乙巳）/);

  const cross = await calculate('qimen-lifetime', {
    birth, currentTime, question: '立春前后如何安排？',
    periodRange: { startDate: '2025-02-02', endDate: '2025-02-05' },
  });
  const spring = getSolarTermBoundary(2025, 3).utcTimestamp;
  const iso = new Date(spring).toISOString();
  const annual = cross.data.dynamicFacts.filter((fact: any) => fact.kind === 'annual');
  assert.deepEqual(annual.map((fact: any) => fact.flowYear), ['甲辰', '乙巳']);
  assert.equal(annual[0].interval.endTimestamp, spring);
  assert.equal(annual[1].interval.startTimestamp, spring);
  const compact = compactYears(cross.prompt.text).split('｜');
  assert.ok(compact[0]!.includes(`至 ${iso}，起点含、终点不含`));
  assert.ok(compact[1]!.includes(`［${iso} 至`));
  const followup = await reprompt({ method: 'qimen-lifetime', result: json(cross), question: '继续看立春前后' });
  assert.equal(compactYears(followup.prompt.text), compactYears(cross.prompt.text));
});

test('西洋合盘年度共同引动在提示词和详盘均保留双侧证据', async (t) => {
  const location = { latitude: 39.9, longitude: 116.4, timezone: 8 };
  const result = await calculate('astrolabe-synastry', {
    question: '年度同步如何？',
    person1: { ...birth, ...location, name: '甲' },
    person2: { ...birth, ...location, name: '乙', year: 1992, month: 8, day: 12 },
    syncYears: { startYear: 2024, endYear: 2024 },
  });
  const annual = result.data.annualSync.years[0];
  assert.ok(annual.sharedBodies.includes('土星') && annual.sharedBodies.includes('北交点'));
  const line = result.prompt.text.split('\n').find((line) => line.includes('2024年（同引动：'))!;
  const sides = /对甲\[(.+?)\]；对乙\[(.+?)\]/.exec(line)!;
  for (const [index, hits] of [annual.toPerson1, annual.toPerson2].entries()) {
    for (const name of annual.sharedBodies) {
      const hit = hits.find((hit: any) => hit.transitName === name)!;
      const evidence = `${hit.transitName}${hit.label}${hit.natalName}`;
      assert.ok(sides[index + 1]!.includes(evidence), evidence);
    }
  }
  loadBrowserStyles(t);
  const { AstrolabeSynastryBoard } = await import('../../src/app/components/boards/astro/AstrolabeSynastryBoard');
  const boardProps = { data: result.data, result };
  const detailLabel = '完整相位、落宫与多年同步';
  assert.ok((await renderBoard(AstrolabeSynastryBoard, boardProps)).includes(detailLabel));
  const detail = findBoardDetail(AstrolabeSynastryBoard(boardProps), detailLabel);
  assert.ok(detail);
  const markup = await renderBoard(detail, {});
  assert.match(markup, /2024 年/);
  const detailSides = /甲：([^<]+) ｜ 乙：([^<]+)/.exec(markup);
  assert.ok(detailSides);
  for (const [index, hits] of [annual.toPerson1, annual.toPerson2].entries()) {
    for (const name of annual.sharedBodies) {
      const hit = hits.find(({ transitName }: { transitName: string }) => transitName === name)!;
      const evidence = `${hit.transitName}${hit.label}${hit.natalName}`;
      assert.ok(detailSides[index + 1]!.includes(evidence), evidence);
    }
  }
  const hits = ['木星', '土星', '天王星', '海王星', '北交点'].map((transitName) => ({ transitName }));
  assert.deepEqual(selectAnnualSyncAspects(hits, ['土星', '海王星', '北交点'], 2), [hits[1], hits[3], hits[4]]);
  assert.deepEqual(selectAnnualSyncAspects(hits, ['北交点'], 2), [hits[0], hits[4]]);
});

test('玛雅 React 盘面保留闰日双候选，缺少流年字段时仍显示波符和神谕', async (t) => {
  loadBrowserStyles(t);
  const { MayaBoard } = await import('../../src/app/components/boards/astro/MayaBoard');
  const person1 = { year: 2000, month: 2, day: 29 };
  const person2 = { year: 2004, month: 2, day: 29 };
  const result = await calculate('maya', { person1, person2, question: '玛雅合盘如何？', targetDate: { year: 2025, month: 5, day: 15 } });
  const board = (snapshot: typeof result) => renderBoard(MayaBoard, { method: 'maya', data: snapshot.data, result: snapshot });
  const markup = await board(result);
  const [before, after] = result.data.composite.partnerNatalKinCandidates;
  assert.match(markup, /当地 12:00 前 Kin 211，12:00 起 Kin 212/);
  assert.ok(markup.includes(`当地 12:00 前 Kin ${before.kin}，12:00 起 Kin ${after.kin}`));
  assert.equal(markup.match(/class="maya-year-btn/g)?.length, 13);

  for (const field of ['cycle', 'dayNode'] as const) {
    const sparse = json(result);
    if (field === 'cycle') delete sparse.data.personalYear.cycle;
    else delete sparse.data.dailyTransit.dayNode;
    const html = await board(sparse);
    assert.match(html, /缺少个人流年资料/);
    assert.equal(html.match(/class="maya-wavespell-step/g)?.length, 13);
    assert.equal(html.match(/class="maya-oracle-tile/g)?.length, 5);
    assert.match(html, /当地 12:00 前 Kin 211，12:00 起 Kin 212/);
  }
});

test('宿曜列出两人出生与目标日期的农历历表分歧', async () => {
  const targetDate = { year: 2057, month: 9, day: 28 };
  const result = await calculate('suyao', {
    question: '宿曜查表如何？',
    person1: { ...targetDate, timezone: 8 }, person2: { ...targetDate, day: 29, timezone: 8 }, targetDate,
  });
  for (const label of ['甲方出生日期 2057-09-28', '乙方出生日期 2057-09-29', '目标日期 2057-09-28']) {
    assert.ok(result.data.limitations.some((line: string) => line.includes(label) && line.includes('香港天文台')));
    assert.ok(result.summary.lines.some((line: string) => line.includes(label)));
    assert.ok(result.prompt.text.includes(label));
  }
  const followup = await reprompt({ method: 'suyao', result: json(result), question: '宿曜历表如何取用？' });
  assert.match(followup.prompt.text, /目标日期 2057-09-28[^\n]+香港天文台/);
});

test('奇门时局历史秒偏移保留真实节气瞬时，范围按当地钟表切分并验真', async () => {
  const qimen = { timeStandard: 'civil', timeZoneId: 'Europe/Paris' };
  const currentTime = '2025-01-01T00:00:00Z';
  const term = getSolarTermBoundary(1900, 3).utcTimestamp;
  for (const before of [true, false]) {
    const timestamp = term - (before ? 1000 : 0);
    const point = await calculate('qimen', { qimen, currentTime, question: '奇门时局如何？', divinationTime: new Date(timestamp).toISOString() });
    assert.equal(point.data.timestamp, timestamp);
    assert.equal(point.data.timezoneOffsetMinutes, 561 / 60);
    assert.equal(point.data.timeInfo.solarTerm, before ? '大寒' : '立春');
    assert.equal(point.data.seasonality.moonPhaseEvidence.utcTimestamp, timestamp);
    assert.match(point.prompt.text, /UTC\+00:09:21（Europe\/Paris）/);
    assert.match((await reprompt({ method: 'qimen', result: json(point), question: '巴黎旧时追问' })).prompt.text, /巴黎旧时追问/);
    const tampered = json(point);
    tampered.data.timezoneOffsetMinutes = 9;
    await assert.rejects(() => reprompt({ method: 'qimen', result: tampered, question: '追问' }), /不一致/);
  }
  const range = { start: '1900-06-15T00:50:37Z', end: '1900-06-15T00:50:42Z' };
  const result = await calculate('qimen', { qimen, range, currentTime, question: '奇门时局如何？' });
  const boundary = Date.parse('1900-06-15T00:50:39Z');
  assert.deepEqual(result.data.branches.map((branch: any) => branch.startTimestamp), [Date.parse(range.start), boundary]);
  for (const [index, branch] of result.data.branches.entries()) {
    const expected = getSolarDayHourPillars({ year: 1900, month: 6, day: 15, hour: index });
    assert.equal(branch.data.ganzhi.hour, expected.hour);
    assert.equal(branch.moonPhaseEvidence.start.utcTimestamp, branch.startTimestamp);
    assert.equal(branch.moonPhaseEvidence.end.utcTimestamp, branch.endTimestamp - 1000);
  }
  assert.match(result.prompt.text, /1900-06-15 01:00:00（UTC\+00:09:21/);
  assert.match((await reprompt({ method: 'qimen', result: json(result), question: '继续比较范围' })).prompt.text, /继续比较范围/);
  const forged = json(result);
  forged.data.branches[1].startTimestamp += 1000;
  await assert.rejects(() => reprompt({ method: 'qimen', result: forged, question: '追问' }), /不一致/);
});

test('人类图按完整巴黎历史偏移显示出生与设计时刻', async () => {
  const result = await calculate('human-design', {
    question: '人类图如何？',
    birth: { year: 1900, month: 6, day: 15, hour: 0, minute: 0, second: 0, latitude: 48.9, longitude: 2.4, timeZoneId: 'Europe/Paris' },
    referenceTime: '2025-01-01T00:00:00Z',
  });
  const { basis } = result.data;
  assert.equal(basis.natalUtcIso, '1900-06-14T23:50:39.000Z');
  assert.equal(basis.natalLocalIso, '1900-06-15T00:00:00.000+00:09:21');
  const designWall = new Date(Date.parse(basis.designUtcIso) + 561_000).toISOString().slice(0, -1);
  assert.equal(basis.designLocalIso, designWall + '+00:09:21');
  const old = json(result);
  assert.match((await reprompt({ method: 'human-design', result: json(result), question: '继续看人类图' })).prompt.text, /继续看人类图/);
  old.data.basis.designLocalIso = '1900-01-01T23:59:39.000+00:09';
  await assert.rejects(() => reprompt({ method: 'human-design', result: old, question: '追问' }), /不一致/);
});
