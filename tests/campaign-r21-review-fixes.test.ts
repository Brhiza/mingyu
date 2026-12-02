import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { HEAVENLY_STEMS, stepSixtyCycle } from '../src/systems/ganzhi-foundation';
import { getMutagensByStem, getPalaceNames } from '../src/systems/ziwei/index';
import { locateScopeMutagens } from '../src/systems/ziwei-flying';
import { earthlyBranchToPalaceIndex } from '../src/systems/ziwei/calendar';

test('R21-1: 紫微开启 includeTimeline 的旧版（HEAD 12 流月与无时间戳流年）历史快照可通过复问校验并拒绝篡改', async () => {
  const input = {
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 },
    gender: 'male' as const,
    referenceTime: '2025-07-25T00:00:00Z',
    currentTime: '2026-01-01T00:00:00Z',
    includeTimeline: true,
    question: '查看闰月年流月流年时间线',
  };
  const current = await calculate('ziwei', input);
  const data = structuredClone(current.data) as Record<string, any>;
  assert.equal(data.reference.monthlyTimeline.length, 14);
  assert.ok(data.reference.yearlyTimeline[0].startTimestamp);

  // 构造 HEAD 版本 reference：无 decadalPeriod / monthLabel，12 项流月及旧版无起止时间戳的流年时间线
  const ref = data.reference;
  const BRANCHES = ['寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥', '子', '丑'] as const;
  const janPalaceIdx = ref.monthlyTimeline[0].index as number;
  const janStemIdx = HEAVENLY_STEMS.indexOf(ref.monthlyTimeline[0].heavenlyStem);
  const mutagenSchool = data.basis.rules.mutagenSchool;
  const legacyMonthlyTimeline = Array.from({ length: 12 }, (_, m) => {
    const palaceIndex = (janPalaceIdx + m) % 12;
    const stem = HEAVENLY_STEMS[(janStemIdx + m) % 10]!;
    const branch = BRANCHES[m]!;
    const natalPalace = data.natal.palaces[palaceIndex]!;
    const mutagen = getMutagensByStem(stem, mutagenSchool);
    const palaceNames = getPalaceNames(palaceIndex);
    return {
      lunarMonth: m + 1,
      index: palaceIndex,
      heavenlyStem: stem,
      earthlyBranch: branch,
      natalPalaceName: natalPalace.name,
      mutagen,
      mutagenPlacements: locateScopeMutagens(data.natal.palaces, { name: `流月${m + 1}月`, heavenlyStem: stem, mutagen, palaceNames }),
    };
  });

  const decadalRange = data.natal.palaces[ref.layers.decadal.index].decadal.range as [number, number];
  const refNominalAge = ref.layers.age.nominalAge as number;
  const [startAge, endAge] = decadalRange;
  const cycleOffset = Math.max(0, Math.floor((refNominalAge - startAge) / 120)) * 120;
  const referenceGanZhi = ref.layers.yearly.heavenlyStem + ref.layers.yearly.earthlyBranch;
  const localYear = Number(ref.localDateTime.slice(0, 4));
  const legacyYearlyTimeline = Array.from({ length: endAge - startAge + 1 }, (_, idx) => {
    const age = startAge + cycleOffset + idx;
    const offset = age - refNominalAge;
    const ganZhi = offset === 0 ? referenceGanZhi : stepSixtyCycle(referenceGanZhi, offset);
    const heavenlyStem = ganZhi[0]!;
    const earthlyBranch = ganZhi[1]!;
    const index = offset === 0 ? ref.layers.yearly.index : earthlyBranchToPalaceIndex(earthlyBranch);
    return {
      age,
      solarYear: localYear + offset,
      isReferenceAge: offset === 0,
      index,
      heavenlyStem,
      earthlyBranch,
      ganZhi,
      natalPalaceName: data.natal.palaces[index]?.name ?? '',
      mutagen: offset === 0 ? ref.layers.yearly.mutagen : getMutagensByStem(heavenlyStem as any, mutagenSchool),
    };
  });

  delete data.reference.decadalPeriod;
  delete data.reference.monthLabel;
  data.reference.monthlyTimeline = legacyMonthlyTimeline;
  data.reference.yearlyTimeline = legacyYearlyTimeline;

  const followed = await reprompt({ method: 'ziwei', result: { ...current, data }, question: '继续展开闰月流年流月' });
  assert.match(followed.prompt.text, /继续展开闰月流年流月/);
  assert.match(followed.prompt.text, /流年含闰月的流月/);

  const tamperedMonthly = structuredClone(data);
  tamperedMonthly.reference.monthlyTimeline[0].heavenlyStem = tamperedMonthly.reference.monthlyTimeline[0].heavenlyStem === '甲' ? '乙' : '甲';
  await assert.rejects(
    () => reprompt({ method: 'ziwei', result: { ...current, data: tamperedMonthly }, question: '篡改流月' }),
    /不一致|REPROMPT_SNAPSHOT_TAMPERED/,
  );

  const tamperedYearly = structuredClone(data);
  tamperedYearly.reference.yearlyTimeline[0].ganZhi = tamperedYearly.reference.yearlyTimeline[0].ganZhi === '甲子' ? '乙丑' : '甲子';
  await assert.rejects(
    () => reprompt({ method: 'ziwei', result: { ...current, data: tamperedYearly }, question: '篡改流年' }),
    /不一致|REPROMPT_SNAPSHOT_TAMPERED/,
  );
});

test('R21-2: 运势追问校验盘面稳定事实时放行旧版 actionGuide.suitable 不同子集并按当前无污染逻辑重算输出，但仍拦截核心分值与避坑篡改', async () => {
  const input = {
    scope: 'daily' as const,
    target: { year: 2057, month: 1, day: 1 },
    question: '2057年元旦运势',
  };
  const current = await calculate('fortune', input);
  const expectedSuitable = (current.data as { overview: { actionGuide: { suitable: string[] } } }).overview.actionGuide.suitable;

  // 模拟 HEAD 跨次权重污染选出不同子集的 actionGuide.suitable
  const legacyWithDifferentSuitable = structuredClone(current) as typeof current & {
    data: { overview: { overallScore: number; actionGuide: { suitable: string[]; caution: string[] } } };
  };
  legacyWithDifferentSuitable.data.overview.actionGuide.suitable = [
    '清理收件箱与冗余照',
    '整理桌面与待办单',
    '早睡半小时恢复精力',
    '温和倾听拉近默契',
  ];

  const followed = await reprompt({ method: 'fortune', result: legacyWithDifferentSuitable, question: '再确认今日适宜事项' });
  assert.match(followed.prompt.text, /再确认今日适宜事项/);
  for (const item of expectedSuitable) {
    assert.ok(followed.prompt.text.includes(item), `追问提示词应按当前规则重生 ${item}`);
  }

  const emptySuitable = structuredClone(legacyWithDifferentSuitable);
  emptySuitable.data.overview.actionGuide.suitable = [];
  await assert.rejects(
    () => reprompt({ method: 'fortune', result: emptySuitable, question: '空列表应拒绝' }),
    /不一致|REPROMPT_SNAPSHOT_TAMPERED/,
  );

  const tamperedScore = structuredClone(legacyWithDifferentSuitable);
  tamperedScore.data.overview.overallScore += 2;
  await assert.rejects(
    () => reprompt({ method: 'fortune', result: tamperedScore, question: '篡改总分应拒绝' }),
    /不一致|REPROMPT_SNAPSHOT_TAMPERED/,
  );
});
