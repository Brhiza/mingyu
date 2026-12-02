import { isKe, isSheng } from '../calendar';
import type { DigestRecord } from './types';

export function digestMeihua(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const analysis = rec.analysis as {
    tiYongRaw?: string;
    tiYongSummary?: string;
    tiSeasonState?: string;
    yongSeasonState?: string;
  } | undefined;
  const orig = typeof rec.originalName === 'string' ? rec.originalName : '';
  const chg = typeof rec.changedName === 'string' ? rec.changedName : '';
  const ev = rec.evidenceAnalysis as { timingSummaryFact?: { promptText?: string }; counterEvidenceFacts?: Array<{ promptText?: string }> } | undefined;
  if (orig) {
    lines.push(
      `体用脉络：${orig}${chg ? ` 变 ${chg}` : ''}${analysis?.tiYongRaw ? `，${analysis.tiYongRaw}` : ''}。`,
    );
  }
  const tiGua = rec.tiGua as { element?: string } | undefined;
  const yongGua = rec.yongGua as { element?: string } | undefined;
  const interTi = rec.interTiGua as { element?: string } | undefined;
  const interYong = rec.interYongGua as { element?: string } | undefined;
  const changedTi = rec.changedTiGua as { element?: string } | undefined;
  const changedYong = rec.changedYongGua as { element?: string } | undefined;
  if (tiGua?.element && yongGua?.element && interTi?.element && interYong?.element && changedTi?.element && changedYong?.element) {
    const toneOf = (other: string, ti: string) =>
      other === ti || isSheng(other, ti) ? 'support' : isKe(ti, other) ? 'control' : 'drain';
    const sTone = toneOf(yongGua.element, tiGua.element);
    const m1Tone = toneOf(interTi.element, tiGua.element);
    const m2Tone = toneOf(interYong.element, tiGua.element);
    const eTone = toneOf(changedYong.element, changedTi.element);
    const startOk = sTone !== 'drain';
    const endOk = eTone !== 'drain';
    const midDrain = m1Tone === 'drain' || m2Tone === 'drain';
    const trajectory =
      startOk && !midDrain && endOk
        ? '全程顺势'
        : startOk && !endOk
          ? '先顺后阻'
          : !startOk && endOk
            ? '先阻后通'
            : !startOk && midDrain && !endOk
              ? '全程受制'
              : '波动拉锯';
    const tones = [sTone, m1Tone, m2Tone, eTone];
    const sup = tones.filter((t) => t === 'support').length;
    const drn = tones.filter((t) => t === 'drain').length;
    const party = sup > drn ? `体党占优(${sup}:${drn})` : drn > sup ? `克泄偏重(${drn}:${sup})` : `势均(${sup}:${drn})`;
    const season = analysis?.tiSeasonState
      ? `；体卦月令${analysis.tiSeasonState}${analysis.tiSeasonState === '旺' || analysis.tiSeasonState === '相' ? '（抗克有力）' : '（体衰忌克泄）'}`
      : '';
    lines.push(`阶段制衡：三阶段呈「${trajectory}」，${party}${season}。`);
  }
  if (ev?.counterEvidenceFacts?.length) {
    lines.push(`阻力提示：${ev.counterEvidenceFacts[0]?.promptText ?? ''}`);
  } else if (ev?.timingSummaryFact?.promptText) {
    lines.push(ev.timingSummaryFact.promptText);
  }
  return lines;
}
