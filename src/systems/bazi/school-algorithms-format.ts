import tables from './data/school-algorithms-tables.json';
import { indexBy, fillTemplate } from '../shared/declarative';
import type { SchoolAlgorithmEvaluation, SchoolStructuredVerdict } from '../school-algorithms/shared';

export interface SchoolDivergenceItem {
  topic: string;
  schools: string[];
  details: string;
  rootCause: string;
}

export interface SchoolConsensusSummary {
  consensus: string[];
  divergences: SchoolDivergenceItem[];
  formattedText: string;
}

export function buildSchoolConsensusSummary(
  evaluations: readonly SchoolAlgorithmEvaluation[],
): SchoolConsensusSummary {
  const withVerdict = evaluations.filter((e): e is SchoolAlgorithmEvaluation & { structuredVerdict: SchoolStructuredVerdict } =>
    Boolean(e.structuredVerdict),
  );
  if (withVerdict.length < 2) {
    return { consensus: [], divergences: [], formattedText: '' };
  }

  const bySchool = indexBy(withVerdict, (evaluation) => evaluation.school);
  const ziping = bySchool.get('ziping');
  const geju = bySchool.get('geju');
  const tiaohou = bySchool.get('tiaohou');
  const mangpai = bySchool.get('mangpai');
  const xinpai = bySchool.get('xinpai');

  const consensus: string[] = [];
  const divergences: SchoolDivergenceItem[] = [];

  const zipingFav = [...(ziping?.structuredVerdict.signals?.favorableElements ?? [])];
  const zipingAvoid = [...(ziping?.structuredVerdict.signals?.avoidElements ?? [])];
  const xinpaiFav = [...(xinpai?.structuredVerdict.signals?.favorableElements ?? [])];
  const primaryClimate = tiaohou?.structuredVerdict.signals?.primaryClimateElement;

  const divergence = (id: keyof typeof tables.divergences, values: Record<string, string | number>,
    options?: { alternate?: boolean; schools?: string[] }) => {
    const copy = tables.divergences[id];
    divergences.push({
      topic: copy.topic, schools: options?.schools ?? copy.schools.map((label) => fillTemplate(label, values)),
      details: fillTemplate(copy.details, values),
      rootCause: options?.alternate && 'alternate' in copy ? copy.alternate : copy.rootCause,
    });
  };

  const zipingVerdict = ziping?.structuredVerdict;
  const zipingStance = zipingVerdict?.stance;
  const xinpaiStance = xinpai?.structuredVerdict.stance;
  if (zipingStance !== undefined && xinpaiStance !== undefined) {
    const zipingBias = zipingVerdict?.signals?.strengthBias;
    const xinpaiStrength = xinpai?.structuredVerdict.signals?.xinpaiStrength;
    const opposite = (zipingBias === 'suppress-strong' && xinpaiStrength === 'weak')
      || (zipingBias === 'support-weak' && xinpaiStrength === 'strong');
    const common = zipingFav.filter((element) => xinpaiFav.includes(element));
    if (opposite) divergence('strength', { ziping: zipingStance, xinpai: xinpaiStance },
      { alternate: Boolean(xinpai?.structuredVerdict.signals?.monthVoidFallbackToYear) });
    else if (common.length) consensus.push(`子平与新派喜用方向一致（均偏向${common.join('、')}）`);
  }

  if (zipingStance !== undefined && tiaohou && primaryClimate) {
    const tiaohouStance = tiaohou.structuredVerdict.stance;
    const urgency = tiaohou.structuredVerdict.signals?.climateUrgency;
    if (zipingAvoid.includes(primaryClimate)) divergence('climate',
      { element: primaryClimate, ziping: zipingStance, tiaohou: tiaohouStance },
      { alternate: urgency === '极急' });
    else if (zipingFav.includes(primaryClimate)) consensus.push(`扶抑与调候同向协同：均偏向「${primaryClimate}」，另核具体干支与清浊`);
  }

  if (zipingVerdict && geju) {
    const { stance: gejuStance, riskSignals, favorableSignals, signals: gejuSignals } = geju.structuredVerdict;
    const grade = gejuSignals?.patternGrade ?? gejuStance;
    const { score } = zipingVerdict;
    if (grade.includes('破格待救') && (score ?? 50) >= 65) {
      divergence('damaged', { score: String(score), grade: gejuStance, risk: riskSignals.join('、') || '格神受损' });
    } else if (grade.includes('上格清纯')) {
      consensus.push(`子平扶抑与格局派共振：${gejuStance}，格局根基稳健`);
    } else {
      divergence('pattern', { ziping: zipingVerdict.stance, grade: gejuStance, favorable: favorableSignals[0] ?? '相神护格' });
    }
  }

  const tradRef = geju ?? ziping;
  if (mangpai && tradRef) {
    const axis = mangpai.structuredVerdict.stance, stance = tradRef.structuredVerdict.stance;
    const workAxis = mangpai.structuredVerdict.signals?.workAxis ?? axis;
    const mScore = mangpai.structuredVerdict.score ?? 50, tScore = tradRef.structuredVerdict.score ?? 50;
    const traditional = tradRef.label.replace('口径', '');
    if (mScore >= 68 && tScore >= 68) {
      consensus.push(`盲派做功（${mScore}/100，${axis}）与${traditional}（${tScore}/100）形成正向共振`);
    } else if (Math.abs(mScore - tScore) >= 18 || workAxis.includes('宾反制主') || workAxis.includes('开财官库')) {
      divergence('work', { axis, mScore, traditional, stance, tScore });
    }
  }

  const comparable = withVerdict.filter(e => e.structuredVerdict.score !== undefined);
  if (!consensus.length && !divergences.length && comparable.length >= 2) {
    const scores = comparable.map((e) => e.structuredVerdict.score).filter((s): s is number => typeof s === 'number');
    const spread = scores.length >= 2 ? Math.max(...scores) - Math.min(...scores) : 0;
    const labels = comparable.map(({ label }) => label.replace('口径', ''));
    if (spread >= 15) {
      const verdicts = comparable.map(({ structuredVerdict: { score, stance } }, i) =>
        `${labels[i]}(${score ?? '-'}分·${stance})`).join(' vs ');
      divergence('general', { verdicts }, { schools: labels });
    } else {
      const verdicts = comparable.map(({ structuredVerdict: { score } }, i) => `${labels[i]}${score ?? '-'}分`).join('／');
      consensus.push(`所选${comparable.length}个流派整体评估趋势相近（${verdicts}）`);
    }
  }

  if (!consensus.length && !divergences.length) return { consensus, divergences, formattedText: '' };
  const lines: string[] = ['【跨流派共识与分歧研判】'];
  if (consensus.length) {
    lines.push(`共识项：${consensus.join('；')}。`);
  }
  if (divergences.length) {
    lines.push(
      `分歧项与根因：\n${divergences.map((d, idx) => `${idx + 1}. [${d.topic}]（${d.schools.join(' vs ')}）：${d.details}｜分歧根因：${d.rootCause}`).join('\n')}`,
    );
  }

  return {
    consensus,
    divergences,
    formattedText: lines.join('\n'),
  };
}
