import chartRules from './data/chart-rules.json';
// 大六壬课盘：共用 V2 历法，按天地盘、四课、九宗门和三传计算。
import type { LiurenData, LiurenShehaiMode, LiurenTransmission } from './types';
import {
  getSolarTermName,
  getBranchWuxing,
  getSeasonState,
} from '../calendar';
import { buildHeavenlyPlate, DIZHI, describeRelation, getDayStemResidence, getNoblemanBranch, getPlateItemByBranch, getUnderByUpper, getUpperByUnder, placeLiurenXunStems, TIANJIANG_ATTRIBUTES, type LiurenGuiRenTable, type TianJiangName } from './plate';
import { buildFourLessons, resolveInitialTransmission, type ResolveTransmissionContext } from './lessons';
import { resolveLiurenClassicalRules } from './classical-rules';
import { buildLiurenFocusEvidence, buildLiurenTimingEvidence, buildTransmissionDetail, buildTransmissionNote, getLiurenGuaTiFacts, getPatternTag, getTransmissionPattern } from './transmission';
import type { NoblemanDayNightSettings, SunlightAt } from '../nobleman-day-night';
import { renSetup } from '../shared/ren-setup';
import { TIANYI_STANDARD } from '../shared/tianyi';
import { buildShenShaFacts } from './shensha';
import { getElementLifeStage, getStemWuxing, getXunHead } from '../ganzhi-foundation';
import type { TaggedTransmissionResult } from './lesson-candidates';

type XunDingFact = ReturnType<typeof buildShenShaFacts>[number] & {
  name: '旬丁';
  lessonNames: LiurenData['fourLessons'][number]['name'][];
  transmissionStages: LiurenTransmission['stage'][];
};

declare const chartBrand: unique symbol;
export type LiurenChart = LiurenData & {
  readonly [chartBrand]: true;
  heavenlyPlate: ReturnType<typeof placeLiurenXunStems>;
  threeTransmissions: Array<LiurenTransmission & Pick<ReturnType<typeof placeLiurenXunStems>[number], 'xunStem' | 'isVoid'> & {
    dayStemStage: ReturnType<typeof getElementLifeStage>;
  }>;
  shenShaFacts: Array<ReturnType<typeof buildShenShaFacts>[number] | XunDingFact>;
};

/** 历法定日与月将后，直接在盘上取四课和三传。 */
export function resolveLiurenLessonChart(context: ResolveTransmissionContext, xunKong: string[]) {
  const fourLessons = buildFourLessons({ ...context, xunKong });
  const initialResult: TaggedTransmissionResult = resolveInitialTransmission(fourLessons, context);
  const { initial: chu, branches, rule } = initialResult;
  if (branches) {
    if (branches.length !== 3 || branches[0] !== chu) {
      throw new Error(`${rule}返回的三传结构不完整或与初传不一致。`);
    }
    return { fourLessons, initialResult, transmissionBranches: branches };
  }
  const zhong = getUpperByUnder(context.heavenlyPlate, chu);
  const mo = getUpperByUnder(context.heavenlyPlate, zhong);
  return { fourLessons, initialResult, transmissionBranches: [chu, zhong, mo] };
}

export function generateLiurenChart(customDate: Date, termReferenceDate?: Date, options?: NoblemanDayNightSettings & { guiRenTable?: LiurenGuiRenTable; shehaiMode?: LiurenShehaiMode; sunlight?: SunlightAt }): LiurenChart {
  const { guiRenTable, timestamp, timezoneOffsetMinutes, ganzhi, dayStem, hourBranch, termTimestamp,
    dayNight, basis, rule, monthLeader, xunKong } = renSetup(customDate, termReferenceDate, options);
  const dayBranch = ganzhi.day.charAt(1);
  const hourStem = ganzhi.hour.charAt(0);
  const noblemanBranch = getNoblemanBranch(dayStem, dayNight, guiRenTable);
  const heavenlyPlate = placeLiurenXunStems(buildHeavenlyPlate({
    monthLeader,
    divinationBranch: hourBranch,
    noblemanBranch,
    dayNight,
  }), ganzhi.day);
  const noblemanGroundBranch = getUnderByUpper(heavenlyPlate, noblemanBranch);

  const dayStemResidence = getDayStemResidence(dayStem);
  const { fourLessons, initialResult, transmissionBranches } = resolveLiurenLessonChart({
    dayStem, dayBranch, dayStemResidence, hourStem, hourBranch, heavenlyPlate,
    shehaiMode: options?.shehaiMode,
  }, xunKong);
  const [chu, zhong, mo] = transmissionBranches;
  const transmissionPattern = getTransmissionPattern(chu, zhong, mo, initialResult.rule);
  const transmissionStages: LiurenTransmission['stage'][] = ['初传', '中传', '末传'];
  const stemToNativeBranch: Record<string, string> = chartRules.stemToNativeBranch;
  const dayStemBranch = stemToNativeBranch[dayStem] ?? dayStemResidence;
  const threeTransmissions = transmissionBranches.map((branch, index) => {
    const plateItem = getPlateItemByBranch(heavenlyPlate, branch);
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
      xunStem: plateItem.xunStem,
      isVoid: plateItem.isVoid,
      dayRelation: describeRelation(branch, dayBranch),
      dayStemRelation,
      // 日干十二长生统一按五行水土同宫（follow-water），与毕法上下文一致，并与月令旺衰分别计算。
      dayStemStage: getElementLifeStage(getStemWuxing(dayStem), branch, 'follow-water'),
      ...(index === 0 ? { residenceRelation: describeRelation(branch, dayStemResidence) } : {}),
    };
  });
  const classicalRules = options?.shehaiMode === 'meng-zhong-ji' && initialResult.rule.includes('涉害')
    ? [{ source: chartRules.shehai.source, rule: initialResult.rule, category: chartRules.shehai.category, summary: chartRules.shehai.summary }]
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
    ...(initialResult.subPattern ? [initialResult.subPattern] : []),
    threeTransmissions.some((item) => item.isVoid) ? '空亡入传' : '传不逢空',
    getPatternTag(transmissionPattern),
  ];
  const initialGroundBranch = getPlateItemByBranch(heavenlyPlate, chu).under;
  const guaTiFacts = getLiurenGuaTiFacts({
    transmissionBranches,
    transmissionGods: threeTransmissions.map(({ god }) => god),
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
  const shenShaFacts: LiurenChart['shenShaFacts'] = buildShenShaFacts(
    ganzhi.month.charAt(1),
    ganzhi.day.charAt(1),
    ganzhi.day.charAt(0),
  );
  const xunDing = heavenlyPlate.find((item) => item.xunStem === '丁')!;
  const lessonNames = fourLessons.filter((lesson) => lesson.upper === xunDing.branch).map((lesson) => lesson.name);
  const dingTransmissionStages = threeTransmissions.filter((item) => item.xunStem === '丁').map((item) => item.stage);
  if (lessonNames.length) patternTags.push('旬丁入课');
  if (dingTransmissionStages.length) patternTags.push('旬丁入传');
  shenShaFacts.push({
    name: '旬丁', target: xunDing.branch, targetType: '地支', category: '十天干神煞', basis: '日干',
    input: ganzhi.day, rule: `日柱属${getXunHead(ganzhi.day)}旬，旬首顺布十干，丁遁${xunDing.branch}`,
    sources: ['《六壬粹言》卷一〈丁作动神〉'], limitations: ['按天盘上神核对四课三传入位'],
    lessonNames, transmissionStages: dingTransmissionStages,
  });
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
  const tianJiangProps: LiurenData['tianJiangProps'] = {};
  for (const { god } of threeTransmissions) {
    const attributes = TIANJIANG_ATTRIBUTES[god as TianJiangName];
    if (attributes) tianJiangProps[god] = { ...attributes };
  }

  const result: LiurenData = {
    ganzhi,
    timestamp,
    timezoneOffsetMinutes,
    ...(termReferenceDate ? { termReferenceTimestamp: termTimestamp } : {}),
    ...(guiRenTable !== TIANYI_STANDARD ? { guiRenTable } : {}),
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
