import { inputError } from '../../core/domain-error-base';
import { EARTHLY_BRANCHES } from '../shared/ganzhi-constants';
import type { z } from 'zod';
import type { StaticDatasetLoader } from '../../data/loaders/static-data';
import type { almanacInput } from '../../schemas/index';
import { calculateBaziPillars, resolveBaziPillarClock } from '../bazi/pillars';
import { resolveUnknownBaziSegments } from '../bazi/unknown-time';
import { determineUsefulGod } from '../bazi/useful-god';
import { getStemWuxing } from '../ganzhi-foundation';
import { getSanxingType, isLiuchong, isLiuhai, isLiupo, isSanxing } from '../liuyao/relations';

type Participant = NonNullable<z.infer<typeof almanacInput>['participants']>[number];
type Interval = { startTimestamp: number; endTimestamp: number; endExclusive: true };
type Variant = { yearBranch: string; dayBranch: string; intervals: Interval[] };
const branches: readonly string[] = EARTHLY_BRANCHES;

/** 比较两支的四类关系；保留同一对地支可能同时命中的多种关系。 */
export function participantBranchConflicts(candidate: string, target: string) {
  if (!branches.includes(candidate) || !branches.includes(target)) throw new Error('参与人关系需要有效地支。');
  return [
    ...(isLiuchong(candidate, target) ? [{ type: '冲' as const }] : []),
    ...(isSanxing(candidate, target) ? [{ type: '刑' as const, detail: getSanxingType(candidate) }] : []),
    ...(isLiuhai(candidate, target) ? [{ type: '害' as const }] : []),
    ...(isLiupo(candidate, target) ? [{ type: '破' as const }] : []),
  ];
}

export async function participantProfile(person: Participant, index: number, options?: { includeBaziMatch?: boolean; staticDataset?: StaticDatasetLoader }) {
  const { clock, ...birth } = person.birth;
  let variants: Variant[], basis: { precision: string; excludedSeconds: number; utcTimestamp?: number };
  let baziUsefulGod: { dayMaster: string; dayMasterElement: string; incrementStatus: string; favorable: string[]; primaryUnfavorable: string[]; unfavorable: string[]; climateReferenceOrder: string[] } | undefined;
  let baziUsefulGodNote: string | undefined;
  if (clock.kind === 'exact') {
    if (options?.includeBaziMatch) {
      const chart = await calculateBaziPillars({ ...birth, clock }, person.gender, undefined, options.staticDataset);
      variants = [{ yearBranch: chart.pillars.year.zhi, dayBranch: chart.pillars.day.zhi, intervals: [] }];
      basis = { precision: '精确时刻', excludedSeconds: 0, utcTimestamp: chart.basis.utcTimestamp };
      const usefulGod = determineUsefulGod(chart);
      baziUsefulGod = {
        dayMaster: chart.pillars.day.gan,
        dayMasterElement: getStemWuxing(chart.pillars.day.gan),
        incrementStatus: usefulGod.incrementStatus,
        favorable: usefulGod.favorableWuxing,
        primaryUnfavorable: usefulGod.primaryUnfavorableWuxing ? [usefulGod.primaryUnfavorableWuxing] : [],
        unfavorable: usefulGod.unfavorableWuxing,
        climateReferenceOrder: usefulGod.decisionEvidence.climateReferenceOrder ?? [],
      };
    } else {
      const { names, resolved } = await resolveBaziPillarClock({ ...birth, clock });
      variants = [{ yearBranch: names.year[1], dayBranch: names.day[1], intervals: [] }];
      basis = { precision: '精确时刻', excludedSeconds: 0, utcTimestamp: resolved.utcTimestamp };
    }
  } else {
    const result = await resolveUnknownBaziSegments({ ...birth, ...(clock.kind === 'shichen' ? { shichenIndex: clock.index } : {}) });
    variants = [];
    for (const segment of result.states) {
      const yearBranch = segment.names.year[1], dayBranch = segment.names.day[1];
      let variant = variants.find((item) => item.yearBranch === yearBranch && item.dayBranch === dayBranch);
      if (!variant) { variant = { yearBranch, dayBranch, intervals: [] }; variants.push(variant); }
      const previous = variant.intervals.at(-1);
      if (previous?.endTimestamp === segment.startTimestamp) previous.endTimestamp = segment.endTimestamp;
      else variant.intervals.push({ startTimestamp: segment.startTimestamp, endTimestamp: segment.endTimestamp, endExclusive: true });
    }
    if (!variants.length) throw inputError('参与人出生时段没有可用候选。', 'participants');
    basis = { precision: clock.kind === 'shichen' ? '时辰范围' : '时辰未知', excludedSeconds: result.source.excludedSeconds };
    if (options?.includeBaziMatch) {
      baziUsefulGodNote = '出生时刻未精确，暂不结合八字喜用五行，仅核对年支日支关系。';
    }
  }
  const relationsByBranch = branches.map((candidateBranch) => {
    const outcomes = variants.map((variant) => ({ yearBranch: variant.yearBranch, dayBranch: variant.dayBranch, intervals: variant.intervals,
      conflicts: (['year', 'day'] as const).flatMap((scope) => {
        const targetBranch = scope === 'year' ? variant.yearBranch : variant.dayBranch;
        return participantBranchConflicts(candidateBranch, targetBranch).map((relation) => ({ scope, targetBranch, ...relation }));
      }) }));
    const signatures = new Set(outcomes.map((outcome) => JSON.stringify(outcome.conflicts)));
    return { candidateBranch, stability: signatures.size === 1 ? '稳定' as const : '有条件' as const, outcomes };
  });
  return { id: index + 1, name: person.name, basis, variants, relationsByBranch,
    ...(baziUsefulGod ? { baziUsefulGod } : {}),
    ...(baziUsefulGodNote ? { baziUsefulGodNote } : {}),
    limitation: options?.includeBaziMatch
      ? '除核对候选日支或时支与参与人年支、日支的刑冲破害外，对精确出生者结合八字喜用与避忌五行比对干支五行；出生时段不确定时须分别核对各候选，不代表概率。'
      : '只比较候选日支或时支与参与人年支、日支的刑冲破害；不计算喜忌与完整择日合参。出生时段不确定时须分别核对各候选，不代表概率。' };
}
