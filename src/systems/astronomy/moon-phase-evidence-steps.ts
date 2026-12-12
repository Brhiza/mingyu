import moonPhaseEvidenceData from './moon-phase-evidence-tables.json';
import {
  CALCULATION_STEP_LIMITATION,
  EVENT_SUMMARY_LIMITATION,
  LIMITATION_FACT_LIMITATION,
  PRINCIPAL_PHASE_METHOD,
  SUMMARY_FACT_LIMITATION,
  type EightMoonPhaseName,
  type MoonPhaseCalculationStep,
  type MoonPhaseEventSummaryFact,
  type MoonPhaseLimitationFact,
  type MoonPhaseSummaryFact,
  type PrincipalMoonPhaseEvent,
} from './moon-phase-evidence-types';

export interface MoonPhasePositionsSnapshot {
  julianDay: number;
  sunLongitude: number;
  sunLatitude: number;
  sunDistance: number;
  moonLongitude: number;
  moonLatitude: number;
  moonDistance: number;
  phaseAngle: number;
}

export function buildMoonPhaseStepsAndFacts(params: {
  utcTimestamp: number;
  utcDateTime: string;
  sourceName: string;
  positions: MoonPhasePositionsSnapshot;
  phaseAngleDegrees: number;
  elongationDegrees: number;
  illuminationFraction: number;
  eightPhaseName: EightMoonPhaseName;
  waxing: boolean;
  approximateMoonAgeDays: number;
  events: { previous: PrincipalMoonPhaseEvent; next: PrincipalMoonPhaseEvent; current?: PrincipalMoonPhaseEvent };
  limitations: string[];
}) {
  const {
    utcTimestamp,
    utcDateTime,
    sourceName,
    positions,
    phaseAngleDegrees,
    elongationDegrees,
    illuminationFraction,
    eightPhaseName,
    waxing,
    approximateMoonAgeDays,
    events,
    limitations,
  } = params;
  const principalPhaseSources = [`${sourceName} 日月地心黄经`, PRINCIPAL_PHASE_METHOD];
  const previousEventKey = events.previous.key;
  const nextEventKey = events.next.key;
  const currentEventKey = events.current?.key;
  const calculationSteps: MoonPhaseCalculationStep[] = [
    {
      key: 'moon-phase:calculation:positions',
      stage: '日月位置',
      status: '已计算',
      dependsOnStepKeys: [],
      inputs: { utcTimestamp, utcDateTime },
      result: {
        julianDayUtc: Number(positions.julianDay.toFixed(9)),
        sunLongitudeDegrees: Number(positions.sunLongitude.toFixed(8)),
        sunLatitudeDegrees: Number(positions.sunLatitude.toFixed(8)),
        sunDistanceAu: Number(positions.sunDistance.toFixed(8)),
        moonLongitudeDegrees: Number(positions.moonLongitude.toFixed(8)),
        moonLatitudeDegrees: Number(positions.moonLatitude.toFixed(8)),
        moonDistanceAu: Number(positions.moonDistance.toFixed(8)),
      },
      promptText: `UTC ${utcDateTime} 的地心黄经、黄纬：太阳${positions.sunLongitude.toFixed(6)}°、${positions.sunLatitude.toFixed(6)}°；月亮${positions.moonLongitude.toFixed(6)}°、${positions.moonLatitude.toFixed(6)}°`,
      sources: [`${sourceName} 日月地心黄经、黄纬和距离`],
      limitation: CALCULATION_STEP_LIMITATION,
    },
    {
      key: 'moon-phase:calculation:angle-illumination',
      stage: '月相角与照明',
      status: '已计算',
      dependsOnStepKeys: ['moon-phase:calculation:positions'],
      inputs: {
        sunLongitudeDegrees: Number(positions.sunLongitude.toFixed(8)),
        moonLongitudeDegrees: Number(positions.moonLongitude.toFixed(8)),
        sunLatitudeDegrees: Number(positions.sunLatitude.toFixed(8)),
        moonLatitudeDegrees: Number(positions.moonLatitude.toFixed(8)),
        sunDistanceAu: Number(positions.sunDistance.toFixed(8)),
        moonDistanceAu: Number(positions.moonDistance.toFixed(8)),
      },
      result: {
        phaseAngleDegrees: Number(phaseAngleDegrees.toFixed(8)),
        elongationDegrees: Number(elongationDegrees.toFixed(8)),
        illuminationPercent: Number((illuminationFraction * 100).toFixed(3)),
        approximateMoonAgeDays: Number(approximateMoonAgeDays.toFixed(4)),
      },
      promptText: `由日月地心黄经差${phaseAngleDegrees.toFixed(6)}°判定${eightPhaseName}、${waxing ? '盈' : '亏'}；日月球面角距${elongationDegrees.toFixed(6)}°，月面照明${(illuminationFraction * 100).toFixed(3)}%`,
      sources: ['日月黄经差定义', '日月球面角距与月面照明几何公式'],
      limitation: CALCULATION_STEP_LIMITATION,
    },
  ];
  const principalSteps = [
    { id: 'previous', stage: '前一四正相位', event: events.previous, direction: '前' },
    { id: 'next', stage: '下一四正相位', event: events.next, direction: '后' },
    { id: 'current', stage: '当前四正相位', event: events.current, direction: undefined },
  ] as const;
  for (const { id, stage, event, direction } of principalSteps) {
    if (!event) continue;
    calculationSteps.push({
      key: `moon-phase:calculation:${id}-principal`, stage, status: '已求根',
      dependsOnStepKeys: ['moon-phase:calculation:angle-illumination'],
      inputs: { utcTimestamp, phaseAngleDegrees }, result: { eventKey: event.key, utcDateTime: event.utcDateTime },
      promptText: direction
        ? `以${direction}一相邻目标角度${event.targetAngleDegrees}°为初值，二分求根得到${event.name} ${event.utcDateTime}`
        : `参考时刻与${event.name}的整秒求根时刻相同：${event.utcDateTime}`,
      sources: [...principalPhaseSources], limitation: CALCULATION_STEP_LIMITATION,
    });
  }
  const principalKeys = calculationSteps.slice(2).map(({ key }) => key);
  const eventSummaryFact: MoonPhaseEventSummaryFact = {
    key: 'moon-phase:event-summary',
    status: events.current ? '已记录当前与前后四正相位' : '已记录前后四正相位',
    previousEventKey,
    nextEventKey,
    ...(currentEventKey ? { currentEventKey } : {}),
    factKeys: [
      previousEventKey,
      nextEventKey,
      ...(currentEventKey ? [currentEventKey, 'moon-phase:calculation:current-principal'] : []),
      'moon-phase:calculation:previous-principal',
      'moon-phase:calculation:next-principal',
    ],
    ownerFactKeys: [...principalKeys],
    calculationStepKeys: [...principalKeys],
    promptText: `${events.current ? `当前四正相位为${events.current.name}（${events.current.utcDateTime}），` : ''}前一四正相位为${events.previous.name}（${events.previous.utcDateTime}），下一四正相位为${events.next.name}（${events.next.utcDateTime}）`,
    sources: [...principalPhaseSources],
    limitation: EVENT_SUMMARY_LIMITATION,
  };
  const limitationFacts: MoonPhaseLimitationFact[] = moonPhaseEvidenceData.limitationFacts.map((fact, i) => {
    const steps = fact.steps.map((step) => `moon-phase:calculation:${step}`);
    return {
      key: `moon-phase:limitation:${fact.id}`, type: fact.type as MoonPhaseLimitationFact['type'], status: '适用',
      ownerFactKeys: steps, ownerStepKeys: [...steps], promptText: limitations[i],
      sources: fact.id === 'ephemeris' ? [`${sourceName} 日月星历模型`, ...fact.sources] : [...fact.sources],
      limitation: LIMITATION_FACT_LIMITATION,
    };
  });
  const summaryFact: MoonPhaseSummaryFact = {
    key: 'moon-phase:evidence-summary',
    status: '证据链完整',
    factKeys: [
      ...calculationSteps.map((item) => item.key),
      events.previous.key,
      events.next.key,
      ...(events.current ? [events.current.key] : []),
      eventSummaryFact.key,
      ...limitationFacts.map((item) => item.key),
    ],
    calculationStepCount: calculationSteps.length,
    principalEventCount: events.current ? 3 : 2,
    limitationFactCount: limitationFacts.length,
    promptText: `月相证据链记录计算步骤${calculationSteps.length}项、四正事件${events.current ? 3 : 2}项、限制${limitationFacts.length}项`,
    sources: ['日月黄经、月相角照明、前后四正事件与限制事实汇总'],
    limitation: SUMMARY_FACT_LIMITATION,
  };
  return { calculationSteps, eventSummaryFact, limitationFacts, summaryFact };
}
