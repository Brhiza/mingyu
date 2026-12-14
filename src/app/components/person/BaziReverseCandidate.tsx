import { pad2 } from '../../../components/ui/date-picker-utils';
import { Button } from '../../../components/ui/index';
import { getTimeIndexFromClock, type BaziReversePillars, type BaziReverseSource } from '../../../web/workspace/cases-store';
import type { BaziReverseRangeRules } from '../../../web/workspace/chart-payloads';
import { caseReverseRange } from '../../../web/workspace/case-reverse-codec';
import { resolveTimeReverseMidpoint } from '../../../web/workspace/case-birth-validation';
import type { BaziReversePanelProps } from './BaziReversePanel';

export type Candidate = Pick<BaziReverseSource, 'startTimestamp' | 'endTimestamp'> & {
  start: string; end: string; startBoundary: string; endBoundary: string;
  birthRange?: { rules: NonNullable<BaziReverseRangeRules> };
  transferLimitation?: string;
};

function parseCandidateTime(text: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})/.exec(text.trim());
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match;
  return {
    year: Number(year), month: Number(month), day: Number(day),
    hour: Number(hour), minute: Number(minute), second: Number(second),
    display: `${year}-${month}-${day} ${hour}:${minute}:${second}`,
  };
}

export function CandidateRow({ item, index, pillars, onSelect }: {
  item: Candidate; index: number; pillars: BaziReversePillars; onSelect: BaziReversePanelProps['onSelect'];
}) {
  const start = parseCandidateTime(item.start);
  const end = parseCandidateTime(item.end)?.display ?? item.end;
  function select(time: NonNullable<typeof start>, rules: NonNullable<BaziReverseRangeRules>) {
    const source: BaziReverseSource = {
      pillars: { ...pillars }, intervalStart: time.display, intervalEnd: end, timezone: 8, endExclusive: true,
      startTimestamp: item.startTimestamp, endTimestamp: item.endTimestamp,
      rules,
    };
    const { year, month, day, hour, minute, second } = resolveTimeReverseMidpoint(caseReverseRange({ reverseSource: source })!);
    onSelect({
      year: String(year), month: String(month), day: String(day), timeIndex: Math.max(0, getTimeIndexFromClock(hour, minute)),
      birthHour: pad2(hour), birthMinute: pad2(minute), birthSecond: pad2(second),
      source: {
        ...source, representativeYear: year, representativeMonth: month, representativeDay: day,
        representativeHour: hour, representativeMinute: minute, representativeSecond: second,
      },
    });
  }
  return <article className="bazi-reverse-input-candidate flex items-center justify-between gap-2.5 rounded-lg border border-border bg-card p-2.5 max-[560px]:flex-col max-[560px]:items-start">
    <div className="bazi-reverse-input-candidate-copy grid min-w-0 gap-0.5">
      <strong className="text-xs text-content-secondary">{start?.display ?? item.start} 至 {end}</strong>
      <small className="text-[10px] text-muted-foreground">{index + 1}. 起点含、终点不含 · {item.startBoundary} → {item.endBoundary}</small>
      {item.birthRange && <small className="text-[10px] text-muted-foreground">八字保留区间，命录其余章节和仅接受单一时刻的项目按区间中点估算。</small>}
    </div>
    {start && item.birthRange?.rules
      ? <Button variant={null} size={null} type="button" className="workspace-ui-button is-secondary is-small max-[560px]:w-full" onClick={() => select(start, item.birthRange!.rules)}>选择候选 {index + 1}</Button>
      : <span className="bazi-reverse-input-unsupported text-right text-[10px] text-muted-foreground">{item.transferLimitation ?? '时段资料不完整，请重新反推'}</span>}
  </article>;
}
