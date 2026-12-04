import type { LiurenLesson, LiurenOrdinaryTransmissionAdjudication, LiurenPlateItem, LiurenShehaiMode } from './types';
import { describeRelation, getPlateItemByBranch, getUpperByUnder } from './plate';
import { indexTransmissionInput } from './lesson-input';
import { buildRemoteKeCandidates, resolveRemoteKe, resolveKeCandidates, getDirectKeCandidates, type IndexedTransmissionContext } from './lesson-candidates';
import { buildDeferredOrdinaryAdjudication, buildOrdinaryTransmissionAdjudication } from './lesson-trace';
import { isFanyinPlate, isFuyinPlate, resolveFanyinTransmission, resolveFuyinTransmission, resolveSpecialTransmission } from './lesson-special';

export interface ResolveTransmissionContext {
  dayStem: string;
  dayBranch: string;
  dayStemResidence: string;
  hourStem?: string;
  hourBranch?: string;
  heavenlyPlate: LiurenPlateItem[];
  shehaiMode?: LiurenShehaiMode;
}

export interface InitialTransmissionResult {
  initial: string;
  rule: string;
  tag: string;
  branches?: string[];
  ordinaryAdjudication?: LiurenOrdinaryTransmissionAdjudication;
}

export function buildLessonNote(relation: string, xunKong: string[], upper: string, lower: string) {
  const voidFacts = [
    xunKong.includes(upper) ? `上神${upper}落日柱旬空` : '',
    xunKong.includes(lower) ? `下位${lower}落日柱旬空` : '',
  ].filter(Boolean);
  return [`上神${upper}与下位${lower}的五行关系为${relation}`, ...voidFacts].join('；') + '。';
}

export function buildFourLessons(args: {
  heavenlyPlate: LiurenPlateItem[];
  dayStem: string;
  dayBranch: string;
  dayStemResidence: string;
  xunKong: string[];
}) {
  const yiKeUpper = getUpperByUnder(args.heavenlyPlate, args.dayStemResidence);
  const erKeUpper = getUpperByUnder(args.heavenlyPlate, yiKeUpper);
  const sanKeUpper = getUpperByUnder(args.heavenlyPlate, args.dayBranch);
  const siKeUpper = getUpperByUnder(args.heavenlyPlate, sanKeUpper);
  const lessonNames: LiurenLesson['name'][] = ['一课', '二课', '三课', '四课'];
  const lessonPairs: Array<{ upper: string; lower: string }> = [
    { upper: yiKeUpper, lower: args.dayStem },
    { upper: erKeUpper, lower: yiKeUpper },
    { upper: sanKeUpper, lower: args.dayBranch },
    { upper: siKeUpper, lower: sanKeUpper },
  ];

  return lessonPairs.map((item, index) => {
    const relation = describeRelation(item.upper, item.lower);
    const god = getPlateItemByBranch(args.heavenlyPlate, item.upper).god;

    return {
      name: lessonNames[index],
      upper: item.upper,
      lower: item.lower,
      god,
      relation,
      note: buildLessonNote(relation, args.xunKong, item.upper, item.lower),
    };
  }) satisfies LiurenLesson[];
}

export function resolveInitialTransmission(
  lessons: LiurenLesson[],
  settings: ResolveTransmissionContext,
) {
  const plate = indexTransmissionInput(lessons, settings);
  const context: IndexedTransmissionContext = { ...settings, ...plate, harmAssessments: new Map() };

  const fuyin = isFuyinPlate(context.heavenlyPlate);
  if (fuyin || isFanyinPlate(context.heavenlyPlate)) {
    const result = fuyin
      ? resolveFuyinTransmission(lessons, context)
      : resolveFanyinTransmission(lessons, context);
    const reason = fuyin ? '天地盘为伏吟，先按伏吟特殊课取传' : '天地盘为返吟，先按返吟特殊课取传';
    return { ...result, ordinaryAdjudication: buildDeferredOrdinaryAdjudication(result.rule, reason) };
  }

  const { lowerKeUpper, upperKeLower } = getDirectKeCandidates(lessons);
  const remoteCandidates = buildRemoteKeCandidates(lessons, context);
  const direct = resolveKeCandidates(lowerKeUpper, upperKeLower, context);
  const remote = direct ? undefined : resolveRemoteKe(remoteCandidates, context);
  const result = direct?.result ?? remote?.result ?? resolveSpecialTransmission(lessons, context);
  const selection = direct
    ? { family: 'directKe' as const, plan: direct.selectionPlan }
    : remote ? { family: 'remoteKe' as const, plan: remote.selectionPlan } : undefined;
  return {
    ...result,
    ordinaryAdjudication: buildOrdinaryTransmissionAdjudication({
      context,
      result,
      lowerKeUpper,
      upperKeLower,
      remoteCandidates,
      selection,
    }),
  };
}
