import type { MeihuaTimeline } from '../meihua/chart';
import { digestFields, textField } from './fields';
import type { DigestRecord } from './types';

function phaseBalance(timeline?: MeihuaTimeline, season?: string): string | undefined {
  if (!timeline?.balance) return;
  const { supportCount, drainCount, controlCount, tiStrong, endRel, endEffectiveOk } = timeline.balance;
  const control = controlCount ? `、体克${controlCount}位` : '';
  const end = endRel.tone === 'control' ? (endEffectiveOk ? '体克可制' : '体克耗力') : endRel.label;
  return `三阶段呈「${timeline.trend}」，助体${supportCount}位、克泄${drainCount}位${control}；体卦月令${season ?? '未定'}${tiStrong ? '（旺相）' : ''}，变用${end}。`;
}

export function digestMeihua(rec: DigestRecord): string[] {
  const analysis = rec.analysis as { tiYongRaw?: string; changedTiYongRelation?: string; tiSeasonState?: string; timelineTrend?: MeihuaTimeline } | undefined;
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
    ['阶段制衡', phaseBalance(analysis?.timelineTrend, analysis?.tiSeasonState)],
    ['', counterList.length ? `阻力提示：${counterList.join('；')}` : facts?.timingSummaryFact?.promptText || undefined],
  ]);
}
