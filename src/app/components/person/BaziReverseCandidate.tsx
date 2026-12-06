import { Button } from '../../../components/ui/index';
import { getTimeIndexFromClock, type BaziReversePillars, type BaziReverseSource } from '../../../web/workspace/cases-store';
import type { BaziReverseRangeRules } from '../../../web/workspace/chart-payloads';
import type { BaziReversePanelProps } from './BaziReversePanel';

export type Candidate = Pick<BaziReverseSource, 'startTimestamp' | 'endTimestamp'> & {
  start: string; end: string; startBoundary: string; endBoundary: string;
  birthRange?: { rules?: BaziReverseRangeRules };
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

function pad(value: number) {
  return String(value).padStart(2, '0');
}

export function CandidateRow({ item, index, pillars, onSelect }: {
  item: Candidate; index: number; pillars: BaziReversePillars; onSelect: BaziReversePanelProps['onSelect'];
}) {
  const start = parseCandidateTime(item.start);
  const end = parseCandidateTime(item.end)?.display ?? item.end;
  function select(time: NonNullable<typeof start>) {
    const { year, month, day, hour, minute, second, display } = time;
    const rules = item.birthRange?.rules;
    const source: BaziReverseSource & { rules?: BaziReverseRangeRules } = {
      pillars: { ...pillars }, intervalStart: display, intervalEnd: end, timezone: 8, endExclusive: true,
      startTimestamp: item.startTimestamp, endTimestamp: item.endTimestamp,
      representativeYear: year, representativeMonth: month, representativeDay: day,
      representativeHour: hour, representativeMinute: minute, representativeSecond: second,
      ...(rules ? { rules } : {}),
    };
    onSelect({
      year: String(year), month: String(month), day: String(day), timeIndex: Math.max(0, getTimeIndexFromClock(hour, minute)),
      birthHour: pad(hour), birthMinute: pad(minute), birthSecond: pad(second),
      source,
    });
  }
  return <article className="bazi-reverse-input-candidate flex items-center justify-between gap-2.5 rounded-lg border border-border bg-card p-2.5 max-[560px]:flex-col max-[560px]:items-start">
    <div className="bazi-reverse-input-candidate-copy grid min-w-0 gap-0.5">
      <strong className="text-xs text-content-secondary">{start?.display ?? item.start} 至 {end}</strong>
      <small className="text-[10px] text-muted-foreground">{index + 1}. 起点含、终点不含 · {item.startBoundary} → {item.endBoundary}</small>
    </div>
    {start && (start.year >= 1900 && start.year <= 2100
      ? <Button variant={null} size={null} type="button" className="workspace-ui-button is-secondary is-small max-[560px]:w-full" onClick={() => select(start)}>选择此日期（{pad(start.hour)}:{pad(start.minute)}）</Button>
      : <span className="bazi-reverse-input-unsupported flex-none text-right text-[10px] text-muted-foreground">1900 年前仅查时段</span>)}
  </article>;
}
