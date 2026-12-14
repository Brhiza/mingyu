import { formatAstroChartWarnings } from '../../../../systems/prompt-format';
import { uniqueFlowAxisContacts } from '../../../../systems/astrolabe/synastry-axes';
import { majorAspectRules } from '../../../../systems/astrology/natal-aspects';
import { astroEclipseLabels, astroEventDirections, astroEventLabels, nodeTurnPrecision } from '../../../../systems/astrology/event-labels';
import { asArray, asNumber, asRecord, asString, records, strings, type BoardComponentProps, type UnknownRecord } from '../shared/types';
import { readTypedAstroBoardData } from './board-utils';

interface Position { longitude: number; sign: string; degreeInSign: number }
export interface AstrolabePoint extends Position {
  id: string; name: string; house?: number;
  retrograde?: boolean; dignities?: string[]; dignity?: string[];
}
interface AstrolabeHouse extends Position { house: number }
export interface AstrolabeAspect {
  first: string; second: string; firstName?: string; secondName?: string;
  type: string; name: string; deviation?: number; strength?: number; applying?: boolean;
}
interface AstrolabeChartFields {
  basis?: { utcDateTime?: string; houseSystem?: string; dayChart?: boolean; solarProjection?: string[] };
  points: AstrolabePoint[];
  derived: AstrolabePoint[];
  aspects: AstrolabeAspect[];
}

export type AstrolabeChart = AstrolabeChartFields & (
  | { axisStatus: 'charted'; houses: AstrolabeHouse[]; angles: AstrolabePoint[] }
  | { axisStatus: 'degenerate'; houses: []; angles: []; axisDegeneracyReason?: string }
);

const LEGACY_ASPECT_TYPES = new Map(majorAspectRules.map(({ label, type }) => [label, type] as const));

function decodeAstrolabeChart(data: UnknownRecord): AstrolabeChart | undefined {
  if (!Array.isArray(data.points)) return undefined;
  const hasNoAxes = data.axisStatus === 'degenerate';
  if (!hasNoAxes && !Array.isArray(data.houses)) return undefined;
  const zodiacPosition = (row: UnknownRecord) => asNumber(row.longitude) !== undefined &&
    asNumber(row.degreeInSign) !== undefined && Boolean(asString(row.sign));
  const validPoint = (item: unknown): item is AstrolabePoint => {
    const row = asRecord(item);
    return Boolean(row && zodiacPosition(row) && asString(row.id) && asString(row.name) &&
      (row.house === undefined || asNumber(row.house) !== undefined));
  };
  const points = data.points.filter(validPoint);
  const houses = asArray(data.houses).filter((item): item is AstrolabeHouse => {
    const row = asRecord(item);
    const house = asNumber(row?.house);
    return house !== undefined && Number.isInteger(house) && house >= 1 && house <= 12 && Boolean(row && zodiacPosition(row));
  });
  if (!points.length || (!hasNoAxes && new Set(houses.map((house) => house.house)).size !== 12)) return undefined;
  const basis = asRecord(data.basis);
  const fields: AstrolabeChartFields = {
    points,
    basis: {
      utcDateTime: asString(basis?.utcDateTime) ?? asString(data.utcDateTime),
      houseSystem: asString(basis?.houseSystem) ?? asString(data.houseSystem),
      dayChart: typeof basis?.dayChart === 'boolean' ? basis.dayChart : undefined,
      solarProjection: strings(basis?.solarProjection),
    },
    derived: Array.isArray(data.derived) ? data.derived.filter(validPoint) : [],
    aspects: asArray(data.aspects ?? data.tightAspects).flatMap((item) => {
      const row = asRecord(item);
      const first = asString(row?.first) ?? asString(row?.point1);
      const second = asString(row?.second) ?? asString(row?.point2);
      const name = asString(row?.name) ?? asString(row?.label);
      const type = asString(row?.type) ?? (name ? LEGACY_ASPECT_TYPES.get(name) : undefined);
      return first && second && type && name ? [{
        first, second, type, name,
        firstName: asString(row?.firstName) ?? asString(row?.point1Name),
        secondName: asString(row?.secondName) ?? asString(row?.point2Name),
        deviation: asNumber(row?.deviation), strength: asNumber(row?.strength),
        applying: typeof row?.applying === 'boolean' ? row.applying : undefined,
      }] : [];
    }),
  };
  if (hasNoAxes) {
    return { ...fields, axisStatus: 'degenerate', houses: [], angles: [], axisDegeneracyReason: asString(data.axisDegeneracyReason) };
  }
  const angles = asArray(data.angles).filter(validPoint).map((angle) => {
    const id = angle.id === 'midheaven' ? 'mc' : angle.id === 'imum_coeli' ? 'ic' : angle.id;
    return id === angle.id ? angle : { ...angle, id };
  });
  return { ...fields, axisStatus: 'charted', houses: [...new Map(houses.map((house) => [house.house, house])).values()], angles };
}

function decodeAstrolabeDetails(raw: UnknownRecord) {
  const distributions = asRecord(raw.distributions);
  const facts = [['elements', '象'], ['modalities', '']].flatMap(([kind, suffix]) =>
    records(distributions?.[kind]).map((item) => {
      const members = records(item.members);
      return { label: `${asString(item.label) ?? ''}${suffix} (${members.length})`,
        value: members.map((member) => asString(member.name)).filter(Boolean).join('、') || '无' };
    }));
  const patterns = records(raw.patterns).map((pattern) => {
    const apex = asString(asRecord(pattern.apex)?.name), sign = asString(pattern.sign), house = asNumber(pattern.house);
    const extra = apex ? `顶点 ${apex}` : sign ? `${sign}座` : house ? `第${house}宫` : '';
    return { title: asString(pattern.label) ?? '格局',
      description: [...records(pattern.members).map((member) => asString(member.name)), extra].filter(Boolean).join(' · ') };
  });
  const retrogrades = records(distributions?.retrograde);
  if (retrogrades.length) patterns.push({ title: '逆行星体', description: retrogrades.map((r) => asString(r.name)).filter(Boolean).join('、') });
  const flow = asRecord(raw.flow);
  const transit = asRecord(flow?.transit);
  const transitAspectList = uniqueFlowAxisContacts(records(transit?.aspects)).slice(0, 6).map((a) =>
    `${asString(a.movingName) ?? ''}${asString(a.label) ?? ''}本命${asString(a.natalName) ?? ''}(${(asNumber(a.deviation) ?? 0).toFixed(1)}°)`
  ).filter(Boolean);
  const solarReturn = asRecord(flow?.solarReturn);
  const srCharts = records(solarReturn?.charts);
  const activeSr = srCharts.at(-1);
  const secondary = asRecord(flow?.secondary);
  const solarArc = asRecord(flow?.solarArc);
  const firdaria = asRecord(flow?.firdaria);
  const flowPeriod = asRecord(flow?.period);
  const events = records(flowPeriod?.events);
  const formatFlowAspects = (items: unknown[], solarReturn = false) =>
    uniqueFlowAxisContacts(records(items)).filter((a) => !solarReturn || a.moving !== 'sun')
      .slice(0, 5).map((a) => `${asString(a.movingName) ?? ''}${asString(a.label) ?? ''}本命${asString(a.natalName) ?? ''}`).filter(Boolean).join('、') || '当前无紧相位';
  const flowRows = [
    ...(asString(firdaria?.summaryText) ? [{ title: '古典法达星限', description: asString(firdaria?.summaryText)! }] : []),
    ...([['年月小限', flow?.profection], ['黄道释放', flow?.zodiacalReleasing], ['星图地理', flow?.astrocartography]] as const)
      .flatMap(([title, value]) => {
        const row = asRecord(value), description = asString(row?.summaryText) ?? asString(row?.reason);
        return description ? [{ title: String(title), description }] : [];
      }),
    ...(transit ? [{
      title: '行运过境',
      description: `${asString(transit.at)?.replace('T', ' ').replace('.000Z', 'Z') ?? ''} · ${transitAspectList.join('、') || '当前无紧相位'}`,
    }] : []),
    ...(solarReturn ? [{
      title: '太阳返照',
      description: solarReturn.status === 'calculated' && activeSr
        ? `${asString(activeSr.utcDateTime)?.replace('T', ' ').replace('.000Z', 'Z') ?? ''} · ${formatFlowAspects(asArray(activeSr.natalAspects), true)}`
        : asString(solarReturn.reason) ?? '',
    }].filter((row) => row.description) : []),
    ...(secondary ? [{
      title: '次限推运',
      description: secondary.status === 'calculated'
        ? `实龄 ${asNumber(secondary.ageYears)?.toFixed(1) ?? ''} 岁 · ${formatFlowAspects(asArray(secondary.aspects))}`
        : asString(secondary.reason) ?? '',
    }].filter((row) => row.description) : []),
    ...(solarArc ? [{
      title: '太阳弧推运',
      description: solarArc.status === 'calculated'
        ? `太阳弧 ${asNumber(solarArc.arcDegrees)?.toFixed(1) ?? ''}° · ${formatFlowAspects(asArray(solarArc.aspects))}`
        : asString(solarArc.reason) ?? '',
    }].filter((row) => row.description) : []),
    ...(flowPeriod ? [{
      title: '天象周期扫描',
      description: `共检出 ${events.length} 条关键天象事件`,
    }] : []),
  ];
  const warnings = formatAstroChartWarnings(asArray(raw.warnings));
  const periodEvents = events.map((event) => {
    const kind = asString(event.kind) ?? '', zone = asNumber(event.timezone);
    const direction = asString(event.direction), eclipse = asString(event.eclipse), house = asNumber(event.house);
    const offset = zone === undefined ? '' : ` UTC${zone >= 0 ? '+' : ''}${zone}`;
    return {
      title: `${asString(event.localDateTime) ?? ''}${offset} · ${astroEventLabels[kind] ?? kind}`,
      description: [asString(event.movingName), asString(event.aspectName),
        asString(event.targetName) && `${kind === 'transit_aspect' ? '本命' : ''}${asString(event.targetName)}`,
        asString(event.sign), house && `第${house}宫`, direction && (astroEventDirections[direction] ?? direction),
        asString(event.phase), eclipse && (astroEclipseLabels[eclipse] ?? eclipse),
        kind === 'station' && event.moving === 'true_node' && nodeTurnPrecision].filter(Boolean).join(' · '),
    };
  });
  return { facts, patterns, flowRows, warnings, periodEvents, periodEventCount: events.length };
}

export function decodeAstrolabeBoard(props: BoardComponentProps) {
  const raw = readTypedAstroBoardData<'astrolabe'>(props) as UnknownRecord | undefined;
  const chart = raw && decodeAstrolabeChart(raw);
  return raw && chart ? { raw, chart, details: decodeAstrolabeDetails(raw) } : undefined;
}
