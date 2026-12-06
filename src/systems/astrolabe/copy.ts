import type { westernChartAt } from '../astrology/geometry';
import type { calculateAstrolabeFlow } from '../astrolabe-flow';

export type NatalGeometry = ReturnType<typeof westernChartAt>;
export type CalculatedFlow = Awaited<ReturnType<typeof calculateAstrolabeFlow>>;
export type AstroWarning = NatalGeometry['warnings'][number];
type ValidatedSpan = Extract<AstroWarning, { kind: 'outside_validated_range' }>['validated'];

export function copyChartWarnings(warnings: AstroWarning[], spans?: Map<ValidatedSpan, ValidatedSpan>): AstroWarning[] {
  return warnings.map((warning) => {
    if (warning.kind !== 'outside_validated_range') return { ...warning };
    spans ??= new Map();
    let validated = spans.get(warning.validated);
    if (!validated) spans.set(warning.validated, validated = { ...warning.validated });
    return { ...warning, validated };
  });
}

export function copySolarReturnFlow(flow: CalculatedFlow): CalculatedFlow {
  // The natal flow used by Minglu contains transits, returns, profections and firdaria.
  if (flow.secondary || flow.solarArc || flow.zodiacalReleasing || flow.astrocartography || flow.period) {
    return structuredClone(flow);
  }
  const { transit, solarReturn, profection, firdaria } = flow;
  const spans = new Map<ValidatedSpan, ValidatedSpan>();
  return {
    ...flow,
    reference: { ...flow.reference },
    selected: [...flow.selected],
    transit: transit && {
      ...transit,
      points: transit.points.map((point) => ({ ...point })),
      aspects: transit.aspects.map((aspect) => ({ ...aspect })),
    },
    solarReturn: solarReturn?.status === 'calculated' ? {
      ...solarReturn,
      charts: solarReturn.charts.map((chart) => ({
        ...chart,
        points: chart.points.map((point) => ({ ...point })),
        angles: chart.angles.map((angle) => ({ ...angle })),
        houses: [...chart.houses],
        internalAspects: chart.internalAspects.map((aspect) => ({ ...aspect })),
        ...(chart.rawMeridian ? { rawMeridian: { ...chart.rawMeridian } } : {}),
        natalAspects: chart.natalAspects.map((aspect) => ({ ...aspect })),
        warnings: copyChartWarnings(chart.warnings, spans),
      })),
      location: { ...solarReturn.location },
    } : solarReturn && { ...solarReturn },
    ...(firdaria ? { firdaria: { ...firdaria } } : {}),
    profection: profection?.status === 'calculated' ? {
      ...profection,
      annual: { ...profection.annual, lordNatalState: { ...profection.annual.lordNatalState } },
      monthly: { ...profection.monthly, lordNatalState: { ...profection.monthly.lordNatalState } },
    } : profection && { ...profection },
    limitations: [...flow.limitations],
  };
}
