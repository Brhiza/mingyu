import { assertRangePillars, parseDivinationRange, partitionDivinationRange } from '../divination-range';
import type { z } from 'zod';
import type { qimenInput } from '../../schemas/index';
import { computeQimen } from './compute';
import { termPhaseDays } from './calendar-cache';
import { chartCivilDayIndex } from '../shared/ganzhi-date-scan';
import { analyzeQimenEvidence } from './evidence';
import { qimenMoonCuts } from './seasonality';
import type { QimenData } from './types';
import { formatFixedTimezoneOffset } from '../shared/civil-time';

type Input = z.infer<typeof qimenInput>;
type Range = NonNullable<Input['range']>;
type Settings = NonNullable<Input['qimen']>;

export interface QimenRange {
  kind: 'range';
  input: { range: Range; qimen: Settings };
  source: { startTimestamp: number; endTimestamp: number; endExclusive: true; timezone: string };
  status: 'stable' | 'conditional';
  branches: Array<{ startTimestamp: number; endTimestamp: number; endExclusive: true; data: QimenData; moonPhaseEvidence: { start: NonNullable<QimenData['seasonality']>['moonPhaseEvidence']; end: NonNullable<QimenData['seasonality']>['moonPhaseEvidence'] } }>;
}


function fingerprint(data: QimenData) {
  const { timestamp, termReferenceTimestamp: _reference, timeContext: _context, evidenceAnalysis: _evidence, seasonality, ...board } = data;
  // 晚子时与次日早子时可同柱，但“明日”与最近候选日期不同。
  const facts = { ...board, civilDay: chartCivilDayIndex(timestamp, data.timezoneOffsetMinutes) };
  if (!seasonality) return JSON.stringify(facts);
  const { moonPhaseEvidence: moon, moonPhaseText: _phaseText, ...discrete } = seasonality;
  const phase = [moon.eightPhaseName, moon.waxing, moon.currentPrincipalPhase?.name, moon.previousPrincipalPhase.key, moon.nextPrincipalPhase.key];
  return JSON.stringify({ ...facts, phase, seasonality: data.scope === 'month' || data.scope === 'year'
    ? { lunarPhaseDetail: seasonality.lunarPhaseDetail, lunarDateWarning: seasonality.lunarDateWarning ?? null } : discrete });
}

/** 占时半开区间内，时柱、节令、天文八相和四正相位的首个生效秒分别定界。 */
export async function generateQimenRange(range: Range, qimen: Settings = {}): Promise<QimenRange> {
  const { start, end } = parseDivinationRange(range, '奇门');
  const segments = await partitionDivinationRange({ start, end }, qimen, {
    label: '奇门', termOffsetsDays: [0, termPhaseDays, 2 * termPhaseDays], allowIanaOffsetSeconds: true,
    extraCuts: qimenMoonCuts(start, end),
    calculate: (timestamp) => computeQimen(new Date(timestamp), qimen, false), fingerprint,
    check: (data) => { assertRangePillars(range.pillars, data.ganzhi, '奇门'); if (!data.seasonality) throw new Error('奇门范围缺少月相证据。'); },
  });
  const branches: QimenRange['branches'] = segments.map(({ startTimestamp, endTimestamp, endExclusive, first, last }) => {
    first.evidenceAnalysis = analyzeQimenEvidence(first);
    return { startTimestamp, endTimestamp, endExclusive, data: first,
      moonPhaseEvidence: { start: first.seasonality!.moonPhaseEvidence, end: last.seasonality!.moonPhaseEvidence } };
  });
  const timezone = qimen.timeStandard === 'civil' ? qimen.timeZoneId ?? `UTC${formatFixedTimezoneOffset(qimen.timezone!)}` : 'UTC+08:00';
  return { kind: 'range', input: { range, qimen }, source: { startTimestamp: start, endTimestamp: end, endExclusive: true, timezone }, status: branches.length === 1 ? 'stable' : 'conditional', branches };
}
