import { isKe, isSheng } from '../calendar';
import { digestFields, textField } from './fields';
import type { DigestRecord } from './types';

function phaseBalance(rec: DigestRecord, season?: string): string | undefined {
  const keys = ['tiGua', 'yongGua', 'interTiGua', 'interYongGua', 'changedTiGua', 'changedYongGua'] as const;
  const [ti, yong, interTi, interYong, finalTi, finalYong] = keys.map((key) => (rec[key] as { element?: string } | undefined)?.element);
  if (!ti || !yong || !interTi || !interYong || !finalTi || !finalYong) return undefined;
  const tone = (other: string, host: string) => other === host || isSheng(other, host) ? 'support' : isKe(host, other) ? 'control' : 'drain';
  const stages = [tone(yong, ti), tone(interTi, ti), tone(interYong, ti), tone(finalYong, finalTi)];
  const start = stages[0] !== 'drain', end = stages[3] !== 'drain', middle = stages.slice(1, 3).includes('drain');
  const trajectory = start && !middle && end ? '全程顺势' : start && !end ? '先顺后阻'
    : !start && end ? '先阻后通' : !start && middle && !end ? '全程受制' : '波动拉锯';
  const sup = stages.filter((stage) => stage === 'support').length, drn = stages.filter((stage) => stage === 'drain').length;
  const party = sup > drn ? `体党占优(${sup}:${drn})` : drn > sup ? `克泄偏重(${drn}:${sup})` : `势均(${sup}:${drn})`;
  const climate = season ? `；体卦月令${season}${['旺', '相'].includes(season) ? '（抗克有力）' : '（体衰忌克泄）'}` : '';
  return `三阶段呈「${trajectory}」，${party}${climate}。`;
}

export function digestMeihua(rec: DigestRecord): string[] {
  const analysis = rec.analysis as { tiYongRaw?: string; tiSeasonState?: string } | undefined;
  const original = textField(rec.originalName), changed = textField(rec.changedName);
  const facts = rec.evidenceAnalysis as { timingSummaryFact?: { promptText?: string };
    counterEvidenceFacts?: Array<{ promptText?: string }> } | undefined;
  return digestFields([
    ['体用脉络', original && `${original}${changed ? ' 变 ' + changed : ''}${analysis?.tiYongRaw ? '，' + analysis.tiYongRaw : ''}。`],
    ['阶段制衡', phaseBalance(rec, analysis?.tiSeasonState)],
    ['', facts?.counterEvidenceFacts?.length ? `阻力提示：${facts.counterEvidenceFacts[0]?.promptText ?? ''}` : facts?.timingSummaryFact?.promptText || undefined],
  ]);
}
