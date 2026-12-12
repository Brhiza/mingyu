import { getSeasonState, isKe, isSheng } from '../calendar';
import { digestFields, textField } from './fields';
import type { DigestRecord } from './types';

const STAGE_WEIGHTS = [0.25, 0.125, 0.125, 0.5] as const;

function phaseBalance(rec: DigestRecord, season?: string, monthBranch?: string): string | undefined {
  const keys = ['tiGua', 'yongGua', 'interTiGua', 'interYongGua', 'changedTiGua', 'changedYongGua'] as const;
  const [ti, yong, interTi, interYong, finalTi, finalYong] = keys.map((key) => (rec[key] as { element?: string } | undefined)?.element);
  if (!ti || !yong || !interTi || !interYong || !finalTi || !finalYong) return undefined;
  const tone = (other: string, host: string) => other === host || isSheng(other, host) ? 'support' : isKe(host, other) ? 'control' : 'drain';
  const stageScore = (other: string, host: string) => other === host ? 1 : isSheng(other, host) ? 2 : isKe(host, other) ? 0.5 : isKe(other, host) ? -2 : -1;
  const stages = [tone(yong, ti), tone(interTi, ti), tone(interYong, ti), tone(finalYong, finalTi)];
  const weightedRaw = [
    stageScore(yong, ti) * STAGE_WEIGHTS[0],
    stageScore(interTi, ti) * STAGE_WEIGHTS[1],
    stageScore(interYong, ti) * STAGE_WEIGHTS[2],
    stageScore(finalYong, finalTi) * STAGE_WEIGHTS[3],
  ].reduce((a, b) => a + b, 0);
  const tiStrong = ['旺', '相'].includes(season ?? '');
  const weightedTotal = weightedRaw + (tiStrong ? 0.35 : -0.25);
  const weightedTier = weightedTotal >= 0.9 ? '加权偏吉' : weightedTotal >= 0.1 ? '加权持平偏顺' : weightedTotal >= -0.6 ? '加权承压' : '加权偏阻';
  const start = stages[0] !== 'drain', endControl = stages[3] === 'control';
  const sup = stages.filter((stage) => stage === 'support').length, drn = stages.filter((stage) => stage === 'drain').length;
  const finalYongSeason = monthBranch ? getSeasonState(finalYong, monthBranch) : '';
  const finalYongStrong = ['旺', '相'].includes(finalYongSeason);
  const endEffective = stages[3] === 'support' || (endControl && tiStrong && sup >= drn);
  const middle = stages.slice(1, 3).includes('drain');
  const trajectory = start && !middle && endEffective ? '全程顺势'
    : !start && endControl && !endEffective ? (tiStrong ? '先阻后控' : '先阻后耗')
    : start && endControl && !endEffective ? (tiStrong ? '先顺后控' : '先顺后耗')
    : start && !endEffective ? '先顺后阻'
    : !start && endEffective ? '先阻后通'
    : !start && middle && !endEffective ? '全程受制' : '波动拉锯';
  const ctl = stages.filter((stage) => stage === 'control').length;
  const ctlSuffix = ctl ? `:${ctl}${tiStrong ? '克控' : '耗'}` : '';
  const party = sup > drn
    ? !tiStrong && stages[3] === 'drain' && finalYongStrong
      ? `卦数体众(${sup}:${drn}${ctlSuffix})但体衰变克（虚众实寡）`
      : `生扶占优(${sup}:${drn}${ctlSuffix})`
    : drn > sup ? `克泄偏重(${drn}:${sup}${ctlSuffix})` : `势均(${sup}:${drn}${ctlSuffix})`;
  const climate = season ? `；体卦月令${season}${tiStrong ? '（抗克有力）' : '（体衰忌克泄）'}` : '';
  return `三阶段呈「${trajectory}」（${weightedTier}${weightedTotal.toFixed(1)}），${party}${climate}。`;
}

export function digestMeihua(rec: DigestRecord): string[] {
  const analysis = rec.analysis as { tiYongRaw?: string; changedTiYongRelation?: string; tiSeasonState?: string; monthBranch?: string } | undefined;
  const original = textField(rec.originalName), changed = textField(rec.changedName);
  const facts = rec.evidenceAnalysis as { timingSummaryFact?: { promptText?: string };
    counterEvidenceFacts?: Array<{ promptText?: string }> } | undefined;
  const changedRel = analysis?.changedTiYongRelation;
  const counters = facts?.counterEvidenceFacts ?? [];
  const changedCounter = counters.find((c) => /变卦|用克体|体生用/.test(c.promptText ?? ''));
  const counterList = changedCounter && changedCounter !== counters[0]
    ? [counters[0]?.promptText, changedCounter.promptText].filter(Boolean)
    : counters.slice(0, 1).map((c) => c.promptText).filter(Boolean);
  return digestFields([
    ['体用脉络', original && `${original}${analysis?.tiYongRaw ? `(${analysis.tiYongRaw})` : ''}${changed ? ` 变 ${changed}${changedRel ? `(${changedRel})` : ''}` : ''}。`],
    ['阶段制衡', phaseBalance(rec, analysis?.tiSeasonState, analysis?.monthBranch)],
    ['', counterList.length ? `阻力提示：${counterList.join('；')}` : facts?.timingSummaryFact?.promptText || undefined],
  ]);
}
