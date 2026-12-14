import { forecastClockNote } from '../../../../systems/astronomy/clock-coverage';

export function WesternClockNote() {
  return <details className="text-xs text-muted-foreground">
    <summary className="cursor-pointer">星历时标与预报范围</summary>
    <p>{forecastClockNote}</p>
  </details>;
}
