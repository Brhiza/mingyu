// 大六壬课盘：共用 V2 历法，按天地盘、四课、九宗门和三传计算。
import type { LiurenData, LiurenShehaiMode, LiurenTransmission } from './types';
import { getDivinationTime, getVoidBranches, getBranchWuxing, getSeasonState, getMonthLeaderByZhongqi, getSolarTermName } from '../calendar';
import { buildHeavenlyPlate, DIZHI, describeRelation, getDayStemResidence, getNoblemanBranch, getPlateItemByBranch, getUnderByUpper, getUpperByUnder, TIANJIANG_ATTRIBUTES, type LiurenGuiRenTable, type TianJiangName } from './plate';
import { buildFourLessons, resolveInitialTransmission } from './lessons';
import { resolveLiurenClassicalRules } from './classical-rules';
import { buildLiurenFocusEvidence, buildLiurenTimingEvidence, buildTransmissionDetail, buildTransmissionNote, getLiurenGuaTiFacts, getPatternTag, getTransmissionPattern } from './transmission';
import { resolveNoblemanDayNight, type NoblemanDayNightSettings, type SunlightAt } from '../nobleman-day-night';
import { buildShenShaFacts } from './shensha';

declare const chartBrand: unique symbol;
export type LiurenChart = LiurenData & { readonly [chartBrand]: true };

export function generateLiurenChart(customDate: Date, termReferenceDate?: Date, options?: NoblemanDayNightSettings & { guiRenTable?: LiurenGuiRenTable; shehaiMode?: LiurenShehaiMode; sunlight?: SunlightAt }): LiurenChart {
  const guiRenTable: LiurenGuiRenTable = options?.guiRenTable ?? 'jia-wu-geng-chou-wei';
  const clock = getDivinationTime(customDate);
  const actual = termReferenceDate ? getDivinationTime(termReferenceDate) : clock;
  const { timestamp, timezoneOffsetMinutes } = clock;
  const ganzhi = { ...clock.ganzhi, year: actual.ganzhi.year, month: actual.ganzhi.month };
  const dayStem = ganzhi.day.charAt(0);
  const dayBranch = ganzhi.day.charAt(1);
  const hourStem = ganzhi.hour.charAt(0);
  const hourBranch = ganzhi.hour.charAt(1);
  const termTimestamp = termReferenceDate?.getTime() ?? timestamp;
  const { dayNight, basis, rule } = resolveNoblemanDayNight(termTimestamp, hourBranch, options, options?.sunlight);
  const monthLeader = getMonthLeaderByZhongqi(termTimestamp);
  const noblemanBranch = getNoblemanBranch(dayStem, dayNight, guiRenTable);
  const xunKong = getVoidBranches(ganzhi.day);
  const heavenlyPlate = buildHeavenlyPlate({
    monthLeader,
    divinationBranch: hourBranch,
    noblemanBranch,
    dayNight,
  });
  const noblemanGroundBranch = getUnderByUpper(heavenlyPlate, noblemanBranch);

  const dayStemResidence = getDayStemResidence(dayStem);
  const fourLessons = buildFourLessons({
    heavenlyPlate,
    dayStem,
    dayBranch,
    dayStemResidence,
    xunKong,
  });

  const initialResult = resolveInitialTransmission(fourLessons, {
    dayStem,
    dayBranch,
    dayStemResidence,
    hourStem,
    hourBranch,
    heavenlyPlate,
    shehaiMode: options?.shehaiMode,
  });
  const chu = initialResult.initial;
  let zhong: string;
  let mo: string;
  if (initialResult.branches) {
    if (initialResult.branches.length !== 3 || initialResult.branches[0] !== chu) {
      throw new Error(`${initialResult.rule}返回的三传结构不完整或与初传不一致。`);
    }
    [, zhong, mo] = initialResult.branches;
  } else {
    zhong = getUpperByUnder(heavenlyPlate, chu);
    mo = getUpperByUnder(heavenlyPlate, zhong);
  }
  const transmissionPattern = getTransmissionPattern(chu, zhong, mo, initialResult.rule);
  const transmissionBranches = [chu, zhong, mo];
  const transmissionStages: LiurenTransmission['stage'][] = ['初传', '中传', '末传'];
  const stemToNativeBranch: Record<string, string> = {
    甲: '寅', 乙: '卯', 丙: '巳', 丁: '午', 戊: '辰', 己: '未', 庚: '申', 辛: '酉', 壬: '亥', 癸: '子',
  };
  const threeTransmissions = transmissionBranches.map((branch, index) => {
    const plateItem = getPlateItemByBranch(heavenlyPlate, branch);
    const dayStemBranch = stemToNativeBranch[dayStem] ?? dayStemResidence;
    const referenceBranch = index === 0 ? dayStemBranch : transmissionBranches[index - 1];
    const relation = describeRelation(branch, referenceBranch);
    const wuxing = getBranchWuxing(branch);
    const dayStemRelation = describeRelation(branch, dayStemBranch);

    return {
      stage: transmissionStages[index],
      branch,
      god: plateItem.god,
      relation,
      note: buildTransmissionNote(transmissionStages[index], relation),
      wuxing,
      seasonState: getSeasonState(wuxing, ganzhi.month.charAt(1)),
      isVoid: xunKong.includes(branch),
      dayRelation: describeRelation(branch, dayBranch),
      dayStemRelation,
      ...(index === 0 ? { residenceRelation: describeRelation(branch, dayStemResidence) } : {}),
    };
  }) satisfies LiurenTransmission[];
  const classicalRules = options?.shehaiMode === 'meng-zhong-ji' && initialResult.rule.includes('涉害')
    ? [{ source: '《六壬指南》', rule: initialResult.rule, category: '取传', summary: '见机察微，先比较所临地盘孟仲季，同类再比较涉害深度，复等取干支上神。' }]
    : resolveLiurenClassicalRules(initialResult.rule);

  const transmissionDetail = buildTransmissionDetail(
    initialResult.rule,
    transmissionPattern,
    threeTransmissions,
    classicalRules,
  );

  const patternTags = [
    `${threeTransmissions[0].god}发用`,
    initialResult.tag,
    threeTransmissions.some((item) => xunKong.includes(item.branch)) ? '空亡入传' : '传不逢空',
    getPatternTag(transmissionPattern),
  ];
  const initialGroundBranch = getPlateItemByBranch(heavenlyPlate, chu).under;
  const guaTiFacts = getLiurenGuaTiFacts({
    transmissionBranches,
    initialGroundBranch,
    initialGod: threeTransmissions[0].god,
    yearBranch: ganzhi.year.charAt(1),
    monthBranch: ganzhi.month.charAt(1),
    monthLeader,
    noblemanBranch,
    noblemanGroundBranch,
    fourLessons,
    dayStem,
    dayStemResidence,
    dayBranch,
  });
  const guaTi = guaTiFacts.map((fact) => fact.name);
  patternTags.push(...guaTi);

  const lessonSummary = `四课源于日干寄宫${dayStemResidence}与日支${dayBranch}，关系呈${fourLessons
    .map((item) => item.relation)
    .join('、')}，重点先看${initialResult.tag}落点。`;
  const transmissionSummary = `三传${transmissionPattern}，主线依次为${threeTransmissions
    .map((item) => `${item.stage}${item.branch}`)
    .join(' → ')}。`;
  const shenShaFacts = buildShenShaFacts(
    ganzhi.month.charAt(1),
    ganzhi.day.charAt(1),
    ganzhi.day.charAt(0),
  );
  const shenShaSummary = shenShaFacts.map((item) => `${item.name}在${item.target}`);
  const focusEvidence = buildLiurenFocusEvidence({
    rule: initialResult.rule,
    transmissions: threeTransmissions,
    dayStem,
    dayStemResidence,
    dayBranch,
    fourLessons,
  });
  const timingEvidence = buildLiurenTimingEvidence({
    transmissions: threeTransmissions,
    dayBranch,
    monthBranch: ganzhi.month.charAt(1),
  });

  // 为入传天将附加可核验的基础属性。
  const tianJiangProps = threeTransmissions.reduce<
    Record<
      string,
      {
        wuxing: string;
        yinYang: string;
        category: string;
        description?: string;
      }
    >
  >((acc, t) => {
    const attr = TIANJIANG_ATTRIBUTES[t.god as TianJiangName];
    if (attr) {
      acc[t.god] = {
        wuxing: attr.wuxing,
        yinYang: attr.yinYang,
        category: attr.category,
        description: attr.description,
      };
    }
    return acc;
  }, {});

  const result: LiurenData = {
    ganzhi,
    timestamp,
    timezoneOffsetMinutes,
    ...(termReferenceDate ? { termReferenceTimestamp: termTimestamp } : {}),
    ...(guiRenTable === 'jia-yang-wu-geng-niu' ? { guiRenTable } : {}),
    ...(basis ? { ...basis, dayNightRule: rule } : {}),
    ...(options?.shehaiMode === 'meng-zhong-ji' ? { shehaiMode: options.shehaiMode } : {}),
    dayNight,
    monthLeader,
    divinationBranch: hourBranch,
    noblemanBranch,
    noblemanGroundBranch,
    xunKong,
    transmissionRule: initialResult.rule,
    ordinaryTransmissionAdjudication: initialResult.ordinaryAdjudication,
    transmissionPattern,
    transmissionDetail,
    earthlyPlate: [...DIZHI],
    dayStemResidence,
    heavenlyPlate,
    fourLessons,
    threeTransmissions,
    patternTags,
    classicalRules,
    lessonSummary: `${lessonSummary} 当前节气为${getSolarTermName(termTimestamp)}。`,
    transmissionSummary,
    guaTi,
    guaTiFacts,
    shenShaSummary,
    shenShaFacts,
    tianJiangProps,
    focusEvidence,
    timingEvidence,
  };
  return result as LiurenChart;
}
