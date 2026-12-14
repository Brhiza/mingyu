import { formatZodiacDegree } from '../../../../systems/astronomy/circle-math';
import { toWheelPoint, ZODIAC_WHEEL } from '../shared/WheelSvg';
import type { AstrolabePoint, AstrolabeAspect, decodeAstrolabeBoard } from './astrolabe-board-decode';

const MAIN_PLANET_IDS = new Set([
  'sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto',
]);

export const ASPECT_PAINT: Record<string, 'tense' | 'harmonious'> = {
  square: 'tense', opposition: 'tense', 'semi-square': 'tense', sesquiquadrate: 'tense',
  trine: 'harmonious', sextile: 'harmonious',
};
export const DIGNITY_SHORT: Record<string, string> = { domicile: '庙', exaltation: '升', detriment: '失', fall: '陷' };
const EXTRA_POINT_NAMES: Record<string, string> = {
  true_lilith: '真莉莉丝', mean_lilith: '平莉莉丝', chiron: '凯龙星', true_node: '北交点',
  mean_node: '平均北交', south_node: '南交点', fortune: '福点',
};
export const ASPECT_GLYPHS: Record<string, string> = {
  conjunction: '☌', sextile: '⚹', square: '□', trine: '△', opposition: '☍',
};
export const ROMAN_HOUSES = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
export function positionText(point: { sign: string; degreeInSign: number }) {
  return `${point.sign} ${formatZodiacDegree(point.degreeInSign, 1)}°`;
}

function placeMarkers(points: AstrolabePoint[], ascLongitude: number) {
  const placed: Array<{ x: number; y: number }> = [];
  const radii = [106, 80, 132];
  return points.map((point) => {
    let position = toWheelPoint(point.longitude, ascLongitude, radii[0]);
    for (let step = 0; step < 20; step += 1) {
      const offset = Math.ceil(step / 2) * 18 * (step % 2 === 0 ? -1 : 1);
      const available = radii
        .map((radius) => toWheelPoint(point.longitude + offset, ascLongitude, radius))
        .find((candidate) => placed.every(({ x, y }) => Math.hypot(candidate.x - x, candidate.y - y) >= 25));
      if (!available) continue;
      position = available;
      break;
    }
    placed.push(position);
    return { point, position, rim: toWheelPoint(point.longitude, ascLongitude, ZODIAC_WHEEL.zodiacInner) };
  });
}

export function aspectTone(type: string) {
  return ASPECT_PAINT[type] ? `is-${ASPECT_PAINT[type]}` : '';
}

export function aspectDetails(aspect: AstrolabeAspect) {
  return [
    aspect.deviation === undefined ? '' : `${aspect.deviation.toFixed(2)}°`,
    aspect.strength === undefined ? '' : `${Math.round(aspect.strength)}%`,
    aspect.applying === undefined ? '' : aspect.applying ? '入相位' : '出相位',
  ].filter(Boolean).join(' · ');
}

export function buildAstrolabeBoardModel(decoded: NonNullable<ReturnType<typeof decodeAstrolabeBoard>>, simple: boolean) {
  const { chart, details } = decoded;
  const pointById = new Map([...chart.points, ...(chart.derived ?? [])].map((point) => [point.id, point]));
  const fortune = pointById.get('fortune');
  const allVisiblePoints = [...new Map([
    ...chart.points.filter(({ id }) => id !== 'true_lilith'),
    ...(chart.derived ?? []).filter(({ id }) => id === 'fortune' || id === 'south_node'),
  ].map((point) => [point.id, point])).values()];
  const visiblePoints = simple ? allVisiblePoints.filter(({ id }) => MAIN_PLANET_IDS.has(id)) : allVisiblePoints;
  const houses = [...chart.houses].sort((a, b) => a.house - b.house);
  const asc = chart.angles?.find((angle) => angle.id === 'ascendant' || angle.name.includes('上升'));
  const mc = chart.angles?.find((angle) => angle.id === 'mc' || angle.name.includes('中天'));
  const ascLongitude = asc?.longitude ?? houses[0]?.longitude ?? 0;
  const axes = chart.axisStatus === 'degenerate' ? [] : [
    { label: '上升', longitude: ascLongitude },
    { label: '下降', longitude: chart.angles?.find(({ id }) => id === 'descendant')?.longitude ?? ascLongitude + 180 },
    ...(mc ? [
      { label: '天顶', longitude: mc.longitude },
      { label: '天底', longitude: chart.angles?.find(({ id }) => id === 'ic')?.longitude ?? mc.longitude + 180 },
    ] : []),
  ];
  const nameOf = (id: string, fallback?: string) => pointById.get(id)?.name ?? fallback ?? EXTRA_POINT_NAMES[id] ?? id;

  const diagnostics = [
    ...(chart.derived ?? []).map((point) => ({ title: point.name,
      description: `${positionText(point)}${point.house ? ` · 第${point.house}宫` : ''}` })),
    ...details.warnings.map((description) => ({ title: '校验', description })),
  ];

  const markers = placeMarkers(visiblePoints, ascLongitude);
  const houseSystem = chart.basis?.houseSystem;
  const common = {
    chart, raw: decoded.raw, pointById, fortune, visiblePoints, nameOf, markers, ascLongitude,
    details: { ...details, diagnostics },
  };
  return chart.axisStatus === 'degenerate'
    ? { ...common, kind: 'degenerate' as const, houses: [], axes: [], axisDegeneracyReason: chart.axisDegeneracyReason }
    : { ...common, kind: 'charted' as const, houses, axes, houseSystem };
}
