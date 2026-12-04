import { indexBy } from '../shared/declarative';
import ruleData from './data/lesson-rules.json';
import { formatLiurenOrdinaryStage } from './ordinary-adjudication';
import { rankHarmCandidates, isSameYinYangAsDayStem, isBazhuanDay } from './lesson-candidates';
import type { IndexedTransmissionContext, KeCandidate, MatchedTransmission, buildCandidateSelectionPlan, buildRemoteKeCandidates } from './lesson-candidates';
import type { InitialTransmissionResult, ResolveTransmissionContext } from './lessons';
import type { LiurenOrdinaryTransmissionAdjudication, LiurenOrdinaryTransmissionCandidate, LiurenOrdinaryTransmissionStage } from './types';

const { ORDINARY_METHOD_SOURCE, SHE_HAI_METHOD_SOURCE, ORDINARY_ADJUDICATION_LIMITATION, ordinaryStages, ordinaryCandidateKindIds } = ruleData;

type OrdinaryCandidateKind = LiurenOrdinaryTransmissionCandidate['kind'];
type OrdinaryCandidateFamily = LiurenOrdinaryTransmissionCandidate['family'];

type Family = {
  label: string;
  biYong: LiurenOrdinaryTransmissionStage['id'];
  sheHai: LiurenOrdinaryTransmissionStage['id'];
  biYongSelected: string; biYongTied: string; biYongAbsent: string;
  classFirst: string[]; depthFirst: string[];
};
type DeferredStage = {
  id: string; status: string; reason: string;
  conditions?: string[]; pool?: string; onBazhuan?: string;
};
const candidateFamilies = ruleData.candidateFamilies as Record<OrdinaryCandidateFamily, Family>;

function groupOrdinaryCandidates(
  candidates: KeCandidate[],
  family: OrdinaryCandidateFamily,
  kind: OrdinaryCandidateKind,
  context: ResolveTransmissionContext,
): LiurenOrdinaryTransmissionCandidate[] {
  const grouped = new Map<string, KeCandidate[]>();
  for (const candidate of candidates) {
    const matches = grouped.get(candidate.lesson.upper) ?? [];
    matches.push(candidate);
    grouped.set(candidate.lesson.upper, matches);
  }

  return [...grouped.entries()].map(([upper, matches]) => ({
    key: `liuren:ordinary-transmission-candidate:${family}:${ordinaryCandidateKindIds[kind]}:${upper}`,
    family,
    kind,
    upper,
    sourceLessons: matches.map((candidate) => ({
      position: (candidate.index ?? 0) + 1,
      name: candidate.lesson.name,
      lower: candidate.lesson.lower,
    })),
    sameYinYangAsDayStem: isSameYinYangAsDayStem(upper, context.dayStem),
    status: 'eligible',
    reasons: ['符合本宗门候选生成条件'],
  }));
}

function createOrdinaryStage(
  id: LiurenOrdinaryTransmissionStage['id'],
  status: LiurenOrdinaryTransmissionStage['status'],
  conditions: string[],
  candidateKeys: string[],
  reason: string,
  selectedCandidateKey?: string,
): LiurenOrdinaryTransmissionStage {
  const [order, source] = ordinaryStages[id] as [number, string];
  return {
    id,
    order,
    status,
    conditions,
    candidateKeys,
    ...(selectedCandidateKey ? { selectedCandidateKey } : {}),
    reason,
    sources: [source],
  };
}

function skipOrdinaryStage(id: LiurenOrdinaryTransmissionStage['id'], reason: string) {
  return createOrdinaryStage(id, 'notApplicable', [], [], reason);
}

export function buildDeferredOrdinaryAdjudication(
  actualRule: string,
  reason: string,
): LiurenOrdinaryTransmissionAdjudication {
  const stages = (Object.keys(ordinaryStages) as Array<keyof typeof ordinaryStages>)
    .map((id) => skipOrdinaryStage(id, reason));
  return {
    key: 'liuren:ordinary-transmission-adjudication',
    status: 'deferredToSpecial',
    selectedRule: null,
    selectedInitial: null,
    selectedCandidateKey: null,
    candidates: [],
    stages,
    summary: `${reason}；实际按${actualRule}取传。`,
    sources: [ORDINARY_METHOD_SOURCE, SHE_HAI_METHOD_SOURCE],
    limitation: ORDINARY_ADJUDICATION_LIMITATION,
  };
}

export function buildOrdinaryTransmissionAdjudication(args: {
  context: IndexedTransmissionContext;
  result: InitialTransmissionResult;
  lowerKeUpper: KeCandidate[];
  upperKeLower: KeCandidate[];
  remoteCandidates: ReturnType<typeof buildRemoteKeCandidates>;
  selection?: { family: OrdinaryCandidateFamily; plan: MatchedTransmission['selectionPlan'] };
}): LiurenOrdinaryTransmissionAdjudication {
  const group = (items: KeCandidate[], family: OrdinaryCandidateFamily, kind: OrdinaryCandidateKind) =>
    groupOrdinaryCandidates(items, family, kind, args.context);
  const directLower = group(args.lowerKeUpper, 'directKe', '下贼上');
  const directUpper = group(args.upperKeLower, 'directKe', '上克下');
  const remoteUpper = group(args.remoteCandidates.upperKeDay, 'remoteKe', '蒿矢');
  const remoteLower = group(args.remoteCandidates.dayKeUpper, 'remoteKe', '弹射');
  const candidates = [...directLower, ...directUpper, ...remoteUpper, ...remoteLower];
  const stages: LiurenOrdinaryTransmissionStage[] = [];
  const bazhuan = isBazhuanDay(args.context);

  const setSuppressed = (values: LiurenOrdinaryTransmissionCandidate[], reason: string) => {
    for (const candidate of values) {
      candidate.status = 'suppressedByPrior';
      candidate.reasons.push(reason);
    }
  };
  const setSelectedPool = (values: LiurenOrdinaryTransmissionCandidate[], reason: string) => {
    for (const candidate of values) {
      if (candidate.upper === args.result.initial) {
        candidate.status = 'selected';
        candidate.reasons.push(reason);
      } else {
        candidate.status = 'excluded';
        candidate.reasons.push(`未通过最终${reason}`);
      }
    }
  };
  const recordSheHaiReasons = (
    candidates: KeCandidate[],
    byUpper: Map<string, LiurenOrdinaryTransmissionCandidate>,
  ) => {
    const { ranked, firstPool, finalists, classFirst, classRank, depth, preference, preferredUpper, preferred } =
      rankHarmCandidates(candidates, args.context);
    for (const item of ranked) {
      const output = byUpper.get(item.candidate.lesson.upper);
      if (!output) continue;
      output.harmAssessment = item.assessment;
      const candidateDepth = item.assessment.depth;
      const inBestClass = item.branchRank === classRank;
      const selected = output.upper === args.result.initial;
      const preferenceText = output.upper === preferredUpper ? `先取${preference}` : `未先见${preference}`;
      let reason: string;
      if (classFirst) {
        if (!inBestClass) reason = '按所临地盘孟仲季优先（见机察微）未取';
        else if (firstPool.length === 1) reason = '按所临地盘孟仲季优先（见机察微）唯一取定';
        else if (candidateDepth < depth) reason = `同孟仲季类中涉害深度${candidateDepth}低于最大深度${depth}`;
        else if (finalists.length === 1) reason = `所临孟仲季相同，涉害深度${depth}为最大深度，取为初传`;
        else if (preferred) reason = `所临孟仲季及涉害深度复等，${preferenceText}`;
        else reason = selected ? '所临孟仲季与涉害深度相同，依原课序取定' : '所临孟仲季与涉害深度相同，按原课序未取';
      } else if (candidateDepth < depth) {
        reason = `涉害深度${candidateDepth}低于最大深度${depth}`;
      } else if (firstPool.length === 1) {
        reason = `涉害深度${depth}为唯一最大值，取为初传`;
      } else if (!inBestClass) {
        reason = `涉害深度同为${depth}，所临地盘孟仲季次序未取`;
      } else if (finalists.length === 1) {
        reason = `涉害深度同为${depth}，按所临地盘孟仲季次序取定`;
      } else if (preferred) {
        reason = `涉害深度及所临孟仲季复等，${preferenceText}`;
      } else {
        reason = selected
          ? `涉害深度同为${depth}，按所临地盘孟仲季后再依原课序取定`
          : '涉害深度与所临地盘孟仲季类别相同，按原课序未取';
      }
      output.reasons.push(reason);
    }
  };
  const markBiYongExclusions = (
    plan: ReturnType<typeof buildCandidateSelectionPlan>,
    values: LiurenOrdinaryTransmissionCandidate[],
  ) => {
    if (plan.method !== 'sheHai' || plan.biYongCandidates.length <= 1) return;
    const retainedUppers = new Set(
      plan.biYongCandidates.map((candidate) => candidate.lesson.upper),
    );
    for (const candidate of values) {
      if (candidate.status !== 'selected' && !retainedUppers.has(candidate.upper)) {
        candidate.reasons[candidate.reasons.length - 1] = '与日干阴阳不同，未进入后续涉害比较';
      }
    }
  };

  const directKeys = [...directLower, ...directUpper].map(({ key }) => key);
  const remoteKeys = [...remoteUpper, ...remoteLower].map(({ key }) => key);
  const deferredStages = (group: keyof typeof ruleData.deferredStages) => {
    const rows: DeferredStage[] = ruleData.deferredStages[group];
    return rows.map(({ id, status, conditions, reason, pool, onBazhuan }) => createOrdinaryStage(
      id as LiurenOrdinaryTransmissionStage['id'],
      bazhuan && onBazhuan ? 'notApplicable' : status as LiurenOrdinaryTransmissionStage['status'],
      [...(conditions ?? [])], pool === 'remote' ? remoteKeys : [], bazhuan && onBazhuan ? onBazhuan : reason,
    ));
  };
  const directCheck = '先查下贼上；没有下贼上时再查上克下';
  const family = args.selection?.family;
  let selectedCandidateKey: string | null = null;

  if (args.selection) {
    const { family, plan } = args.selection;
    const direct = family === 'directKe';
    const config = candidateFamilies[family];
    const [first, second] = direct ? [directLower, directUpper] : [remoteUpper, remoteLower];
    const useFirst = first.length > 0;
    const active = useFirst ? first : second;
    const byUpper = indexBy(active, (candidate) => candidate.upper);
    selectedCandidateKey = byUpper.get(args.result.initial)?.key ?? null;
    const single = plan.uniqueCandidates.length === 1;
    const eligibleKeys = (candidates: KeCandidate[]) => candidates.flatMap(({ lesson }) => {
      const candidate = byUpper.get(lesson.upper);
      return candidate ? [candidate.key] : [];
    });

    const uniqueReason = direct
      ? (useFirst ? '唯一的下贼上候选' : '无下贼上后唯一的上克下候选')
      : (useFirst ? '唯一的神克日干蒿矢候选' : '无神克日干后唯一的日干克神弹射候选');
    const selectedReason = plan.method === 'biYong' ? '阴阳比用取舍' : '涉害深浅与复等取舍';
    setSelectedPool(active, single ? uniqueReason : direct ? selectedReason : `遥克候选${selectedReason}`);
    markBiYongExclusions(plan, active);
    if (useFirst) {
      setSuppressed(second, direct
        ? '下贼上候选前置成立，上克下候选不再参与取舍'
        : '神克日干的蒿矢候选前置成立，弹射候选不再参与取舍');
    }

    if (!direct) stages.push(...deferredStages('preRemote'));
    const [firstLabel, secondLabel] = direct ? ['下贼上', '上克下'] : ['蒿矢', '弹射'];
    const searchReason = useFirst
      ? `发现${first.length}个不同上神的${firstLabel}候选`
      : `无${firstLabel}，发现${second.length}个不同上神的${secondLabel}候选`;
    stages.push(createOrdinaryStage(
      family, single ? 'selected' : 'matched',
      direct ? [directCheck] : ['四课无直接上下克', '先取二三四课上神克日干；没有时再取日干克上神'],
      direct ? directKeys : remoteKeys,
      searchReason,
      single ? selectedCandidateKey ?? undefined : undefined,
    ));

    if (single) {
      stages.push(
        skipOrdinaryStage(config.biYong, `${config.label}只有一个不同上神，无须比用`),
        skipOrdinaryStage(config.sheHai, `${config.label}只有一个不同上神，无须涉害`),
      );
    } else {
      const biYongSelected = plan.method === 'biYong';
      const biYongTied = plan.biYongCandidates.length > 1;
      stages.push(createOrdinaryStage(
        config.biYong, biYongSelected ? 'selected' : biYongTied ? 'matched' : 'notMatched',
        [`${config.label}存在多个不同上神`, biYongSelected ? '取与日干阴阳同类且唯一的上神' : '先取与日干阴阳同类的上神'],
        eligibleKeys(plan.uniqueCandidates),
        biYongSelected ? config.biYongSelected : biYongTied ? config.biYongTied : config.biYongAbsent,
        biYongSelected ? selectedCandidateKey ?? undefined : undefined,
      ));
      if (biYongSelected) {
        stages.push(skipOrdinaryStage(config.sheHai, '比用已唯一取定，无须涉害'));
      } else {
        recordSheHaiReasons(plan.sheHaiCandidates, byUpper);
        const classFirst = args.context.shehaiMode === 'meng-zhong-ji';
        const [condition, reason] = classFirst ? config.classFirst : config.depthFirst;
        stages.push(createOrdinaryStage(
          config.sheHai, 'selected',
          [condition, classFirst ? '复等时再比涉害深浅与干支上神' : '深浅复等时按干支上神与孟仲季次序取舍'],
          eligibleKeys(plan.sheHaiCandidates), reason, selectedCandidateKey ?? undefined,
        ));
      }
    }

    if (direct) {
      setSuppressed([...remoteUpper, ...remoteLower], '四课直接上下克前置成立，取传采用直接克候选');
      stages.push(...deferredStages('suppressedRemote'));
    }
  } else {
    if (bazhuan) setSuppressed([...remoteUpper, ...remoteLower], '八专日普通遥克不适用，转入八专取传');
    stages.push(...deferredStages('noSelection'));
  }

  const status = family ? 'selected' : 'deferredToSpecial';
  return {
    key: 'liuren:ordinary-transmission-adjudication',
    status,
    selectedRule: family ? args.result.rule : null,
    selectedInitial: family ? args.result.initial : null,
    selectedCandidateKey,
    candidates,
    stages,
    summary:
      status === 'selected'
        ? `${stages.map(formatLiurenOrdinaryStage).join(' → ')}；最终按${args.result.rule}取${args.result.initial}发用。`
        : `普通宗门未取定，转入${args.result.rule}。`,
    sources: [ORDINARY_METHOD_SOURCE, SHE_HAI_METHOD_SOURCE],
    limitation: ORDINARY_ADJUDICATION_LIMITATION,
  };
}
