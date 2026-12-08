import { useState } from 'react';
import { TRADITIONAL_RULER_BY_SIGN, WESTERN_SIGNS_ZH } from '../../../../systems/astrology/constants';
import { formatAstroChartWarnings, formatAstroHouseSystem } from '../../../../systems/prompt-format';
import { BoardTabs, DataTable, KvGrid } from '../shared/BoardLayout';
import { BoardDetailBar, BoardModalTrigger, TermTrigger } from '../shared/BoardPrimitives';
import { BoardDensityToggle, useBoardDensity } from '../shared/board-density';
import { BoardHeader, BoardShell } from '../shared/BoardShell';
import { BoardClassicsTrigger } from '../shared/ClassicsCard';
import { buildWedgePath, toWheelPoint, ZodiacHouseWheelLayer, ZODIAC_WHEEL, svgButton } from '../shared/WheelSvg';
import type { MethodData } from '../shared/method-types';
import { asArray, asNumber, asRecord, asString, formatPersonalBoardTitle, records, strings, type BoardComponentProps, type UnknownRecord } from '../shared/types';
import { AstroPanel, AstroSection, AstroTable, SPLIT } from './AstroLayout';
import { ASTRO_PLANET_GLYPHS, readTypedAstroBoardData } from './board-utils';

interface Position { longitude: number; sign: string; degreeInSign: number }
interface AstrolabePoint extends Position {
  id: string; name: string; house?: number;
  retrograde?: boolean; dignities?: string[]; dignity?: string[];
}
interface AstrolabeHouse extends Position { house: number }
interface AstrolabeAspect {
  first: string; second: string; firstName?: string; secondName?: string;
  type: string; name: string; deviation?: number; strength?: number; applying?: boolean;
}
interface AstrolabePayload {
  basis?: { utcDateTime?: string; houseSystem?: string; dayChart?: boolean };
  points: AstrolabePoint[]; derived?: AstrolabePoint[]; angles?: AstrolabePoint[];
  axisStatus?: 'degenerate'; axisDegeneracyReason?: string;
  houses: AstrolabeHouse[]; aspects: AstrolabeAspect[];
}

const MAIN_PLANET_IDS = new Set([
  'sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto',
]);

const ASPECT_PAINT: Record<string, 'tense' | 'harmonious'> = {
  square: 'tense', opposition: 'tense', 'semi-square': 'tense', sesquiquadrate: 'tense',
  trine: 'harmonious', sextile: 'harmonious',
};
const LEGACY_ASPECT_TYPES: Record<string, string> = {
  合相: 'conjunction',
  六合: 'sextile',
  刑相: 'square',
  拱相: 'trine',
  冲相: 'opposition',
};

function extractAstrolabePayload(data: UnknownRecord | undefined): AstrolabePayload | undefined {
  if (!data || !Array.isArray(data.points)) return undefined;
  const hasNoAxes = data.axisStatus === 'degenerate';
  if (!hasNoAxes && !Array.isArray(data.houses)) return undefined;
  const zodiacPosition = (item: unknown) => {
    const row = asRecord(item);
    return row && asNumber(row.longitude) !== undefined &&
      asNumber(row.degreeInSign) !== undefined && Boolean(asString(row.sign));
  };
  const validPoint = (item: unknown): item is AstrolabePoint => {
    const row = asRecord(item);
    return Boolean(row && zodiacPosition(row) && asString(row.id) && asString(row.name) &&
      (row.house === undefined || asNumber(row.house) !== undefined));
  };
  const points = data.points.filter(validPoint);
  const houses = asArray(data.houses).filter((item): item is AstrolabeHouse => {
    const row = asRecord(item);
    const house = asNumber(row?.house);
    return house !== undefined && Number.isInteger(house) && house >= 1 && house <= 12 && Boolean(zodiacPosition(row));
  });
  if (!points.length || (!hasNoAxes && new Set(houses.map((house) => house.house)).size !== 12)) return undefined;
  const basis = asRecord(data.basis);
  return {
    ...data,
    points,
    houses: hasNoAxes ? [] : [...new Map(houses.map((house) => [house.house, house])).values()],
    axisStatus: hasNoAxes ? 'degenerate' : undefined,
    axisDegeneracyReason: hasNoAxes ? asString(data.axisDegeneracyReason) : undefined,
    basis: {
      utcDateTime: asString(basis?.utcDateTime) ?? asString(data.utcDateTime),
      houseSystem: asString(basis?.houseSystem) ?? asString(data.houseSystem),
      dayChart: typeof basis?.dayChart === 'boolean' ? basis.dayChart : undefined,
    },
    derived: Array.isArray(data.derived) ? data.derived.filter(validPoint) : [],
    angles: !hasNoAxes && Array.isArray(data.angles) ? data.angles.filter(validPoint).map((angle) => {
      const id = angle.id === 'midheaven' ? 'mc' : angle.id === 'imum_coeli' ? 'ic' : angle.id;
      return id === angle.id ? angle : { ...angle, id };
    }) : [],
    aspects: asArray(data.aspects ?? data.tightAspects).flatMap((item) => {
      const row = asRecord(item);
      const first = asString(row?.first) ?? asString(row?.point1);
      const second = asString(row?.second) ?? asString(row?.point2);
      const name = asString(row?.name) ?? asString(row?.label);
      const type = asString(row?.type) ?? (name ? asString(LEGACY_ASPECT_TYPES[name]) : undefined);
      return first && second && type && name ? [{
        first, second, type, name,
        firstName: asString(row?.firstName) ?? asString(row?.point1Name),
        secondName: asString(row?.secondName) ?? asString(row?.point2Name),
        deviation: asNumber(row?.deviation), strength: asNumber(row?.strength),
        applying: typeof row?.applying === 'boolean' ? row.applying : undefined,
      }] : [];
    }),
  };
}

const DIGNITY_SHORT: Record<string, string> = { domicile: '庙', exaltation: '升', detriment: '失', fall: '陷' };
const EXTRA_POINT_NAMES: Record<string, string> = {
  true_lilith: '真莉莉丝', mean_lilith: '平莉莉丝', chiron: '凯龙星', true_node: '北交点',
  mean_node: '平均北交', south_node: '南交点', fortune: '福点',
};
const ASPECT_GLYPHS: Record<string, string> = {
  conjunction: '☌', sextile: '⚹', square: '□', trine: '△', opposition: '☍',
};
const ROMAN_HOUSES = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

type Selection = { point: string } | { house: number } | null;

function positionText(point: { sign: string; degreeInSign: number }) {
  return `${point.sign} ${point.degreeInSign.toFixed(1)}°`;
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

function aspectTone(type: string) {
  return ASPECT_PAINT[type] ? `is-${ASPECT_PAINT[type]}` : '';
}

function aspectDetails(aspect: AstrolabeAspect) {
  return [
    aspect.deviation === undefined ? '' : `${aspect.deviation.toFixed(2)}°`,
    aspect.strength === undefined ? '' : `${Math.round(aspect.strength)}%`,
    aspect.applying === undefined ? '' : aspect.applying ? '入相位' : '出相位',
  ].filter(Boolean).join(' · ');
}

function AstrolabeDetails({ method, raw, chart, simple }: { method: string; raw: UnknownRecord; chart: AstrolabePayload; simple: boolean }) {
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
  const flowRows = [['年月小限', flow?.profection], ['黄道释放', flow?.zodiacalReleasing], ['星图地理', flow?.astrocartography]]
    .flatMap(([title, value]) => {
      const row = asRecord(value), description = asString(row?.summaryText);
      return row?.status === 'calculated' && description ? [{ title: String(title), description }] : [];
    });
  const warnings = formatAstroChartWarnings(asArray(raw.warnings));
  const diagnostics = [
    ...(chart.derived ?? []).map((point) => ({ title: point.name,
      description: `${positionText(point)}${point.house ? ` · 第${point.house}宫` : ''}` })),
    ...warnings.map((description) => ({ title: '校验', description })),
  ];

  return <>
    {!simple && <>
      <div className={SPLIT}>
        {!!facts.length && <AstroSection title="元素与模式分布"><KvGrid facts={facts}
          className="grid gap-1 text-xs" rowClassName="flex justify-between gap-2 border-b border-border py-1"
          valueClassName="text-right text-content-secondary" /></AstroSection>}
        <AstroSection title="星盘格局与逆行星体" items={patterns} />
      </div>
      <AstroSection title="高阶推运与地理线摘要" items={flowRows} />
    </>}
    <BoardDetailBar>
      {!!diagnostics.length && <BoardModalTrigger label="虚点与盘面校验" title="虚点交点与星盘校验提示"
        badge={`${diagnostics.length}项`} details={diagnostics} />}
      <BoardClassicsTrigger method={method} data={raw} />
    </BoardDetailBar>
  </>;
}

function AspectMatrix({ aspects, names, isHighlighted }: {
  aspects: AstrolabeAspect[];
  names: (id: string, fallback?: string) => string;
  isHighlighted: (id: string) => boolean;
}) {
  const points = new Map<string, string>();
  const pairs = new Map<string, AstrolabeAspect[]>();
  for (const aspect of aspects) {
    points.set(aspect.first, names(aspect.first, aspect.firstName ?? points.get(aspect.first)));
    points.set(aspect.second, names(aspect.second, aspect.secondName ?? points.get(aspect.second)));
    const key = [aspect.first, aspect.second].sort().join('|');
    const pair = pairs.get(key) ?? [];
    pair.push(aspect);
    pairs.set(key, pair);
  }
  const ids = [...points.keys()];
  return <div className="astrolabe-matrix-scroll table-scroll ws-scroll-fade-x ws-scroll-fade-sm min-w-0 overflow-x-auto">
    <DataTable className="astrolabe-matrix text-xs" aria-label="星体相位矩阵" rows={ids} rowKey={(id) => id}
      columns={[
        { id: 'planet', heading: '星体', rowHeader: true, cell: (id) => points.get(id) },
        ...ids.map((other, column) => ({
          id: `aspect-${other}`,
          heading: points.get(other),
          className: (id: string) => isHighlighted(id) || isHighlighted(other) ? 'is-active' : undefined,
          cell: (id: string, row: number) => {
            if (column === row) return '—';
            if (column > row) return null;
            return pairs.get([id, other].sort().join('|'))?.map((aspect, index) => (
              <span className={aspectTone(aspect.type)} key={index}
                title={[aspect.name, aspectDetails(aspect)].filter(Boolean).join(' · ')}
                aria-label={aspect.name}>{ASPECT_GLYPHS[aspect.type] ?? aspect.name}</span>
            ));
          },
        })),
      ]}
    />
  </div>;
}

export function AstrolabeBoard({ method, data, result, personName, showDensityToggle = true }: BoardComponentProps & {
  showDensityToggle?: boolean;
}) {
  const [density] = useBoardDensity();
  const simple = density === 'simple';
  const [selection, setSelection] = useState<Selection>(null);
  const [aspectView, setAspectView] = useState<'list' | 'matrix'>('list');
  const raw = asRecord(readTypedAstroBoardData<'astrolabe'>({ method, data, result }));
  const chart = extractAstrolabePayload(raw);
  if (!raw || !chart) return null;

  const pointById = new Map([...chart.points, ...(chart.derived ?? [])].map((point) => [point.id, point]));
  const fortune = pointById.get('fortune');
  const allVisiblePoints = [...new Map([
    ...chart.points.filter(({ id }) => id !== 'true_lilith'),
    ...(chart.derived ?? []).filter(({ id }) => id === 'fortune' || id === 'south_node'),
  ].map((point) => [point.id, point])).values()];
  const visiblePoints = simple
    ? allVisiblePoints.filter(({ id }) => MAIN_PLANET_IDS.has(id))
    : allVisiblePoints;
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
  const activePoint = selection && 'point' in selection ? pointById.get(selection.point) : undefined;
  const activeHouse = selection && 'house' in selection && houses.some(({ house }) => house === selection.house)
    ? selection.house : undefined;
  const highlighted = (id: string) => id === activePoint?.id ||
    (activeHouse !== undefined && pointById.get(id)?.house === activeHouse);
  const selectPoint = (id: string) => setSelection((prev) => prev && 'point' in prev && prev.point === id ? null : { point: id });
  const selectHouse = (house: number) => setSelection((prev) => prev && 'house' in prev && prev.house === house ? null : { house });
  const nameOf = (id: string, fallback?: string) => pointById.get(id)?.name ?? fallback ?? EXTRA_POINT_NAMES[id] ?? id;
  const { cx, cy, core, outer, zodiacInner } = ZODIAC_WHEEL;
  const hasSelection = Boolean(activePoint) || activeHouse !== undefined;
  const houseSystem = chart.axisStatus !== 'degenerate' ? chart.basis?.houseSystem : undefined;

  return <BoardShell className="astrolabe-board-shell" ariaLabel="西洋星盘图">
    <BoardHeader title={formatPersonalBoardTitle('西洋占星星盘', personName, '西洋星盘')} subtitle={chart.basis?.utcDateTime?.replace('T', ' ').replace('.000Z', ' 世界时')}
      action={showDensityToggle ? <BoardDensityToggle /> : undefined}
      badges={[
        { text: houseSystem ? formatAstroHouseSystem(houseSystem) : '' },
        { text: chart.basis?.dayChart === undefined ? '' : chart.basis.dayChart ? '日生盘' : '夜生盘', tone: 'accent' },
      ]} />
    {chart.axisStatus === 'degenerate' && (
      <p className="wb-subtitle">{chart.axisDegeneracyReason ?? '四轴退化，无法计算宫位。以下保留星体与相位。'}</p>
    )}
    <div className="astrolabe-layout grid min-w-0 grid-cols-1 items-start gap-3 @[640px]:grid-cols-2">
      <div className="astrolabe-svg-wrap flex min-w-0 justify-center @[640px]:sticky @[640px]:top-2">
        <svg className="astrolabe-svg mx-auto block h-auto w-full max-w-[440px]" viewBox="0 0 420 420" role="group"
          aria-label={fortune ? `西洋星盘图，福点位于${positionText(fortune)}` : '西洋星盘图'}>
          <ZodiacHouseWheelLayer variant="astrolabe" ascLongitude={ascLongitude} houses={houses} />
          {houses.map(({ house, longitude }, index) => {
            const span = (houses[(index + 1) % houses.length].longitude - longitude + 360) % 360;
            const start = 270 - (longitude + span - ascLongitude);
            const label = toWheelPoint(longitude + span / 2, ascLongitude, 144);
            const selected = house === activeHouse || house === activePoint?.house;
            return <g key={house} className={`astrolabe-house-sector group${selected ? ' is-active' : ''}`}
              {...svgButton(`第${house}宫`, house === activeHouse, () => selectHouse(house))}>
              <path className="astrolabe-house-hit fill-transparent" d={buildWedgePath(cx, cy, core, zodiacInner, start, start + span)} />
              <text x={label.x} y={label.y} dominantBaseline="central" className="astrolabe-house-num astrolabe-house-active-label invisible pointer-events-none group-hover:visible group-focus-visible:visible group-[.is-active]:visible fill-(--text-muted)">
                {ROMAN_HOUSES[house - 1]}
              </text>
            </g>;
          })}
          {axes.map(({ label, longitude }) => {
            const pos = toWheelPoint(longitude, ascLongitude, outer + 13);
            return <text key={label} x={pos.x} y={pos.y} className="astrolabe-axis-tag fill-(--accent-strong)" dominantBaseline="central">{label}</text>;
          })}
          {chart.aspects.slice(0, simple ? 8 : 16).map((aspect, index) => {
            const first = pointById.get(aspect.first);
            const second = pointById.get(aspect.second);
            if (!first || !second) return null;
            const a = toWheelPoint(first.longitude, ascLongitude, core - 2);
            const b = toWheelPoint(second.longitude, ascLongitude, core - 2);
            const tone = ASPECT_PAINT[aspect.type];
            const active = hasSelection && (highlighted(aspect.first) || highlighted(aspect.second));
            const color = tone === 'tense' ? 'stroke-(--accent)' : tone === 'harmonious' ? 'stroke-(--wuxing-shui)' : 'stroke-border-strong';
            return <line key={index} className={color} strokeWidth={active ? 1.7 : 0.75}
              opacity={active ? 1 : hasSelection ? 0.15 : tone ? 0.78 : 0.65}
              x1={a.x} y1={a.y} x2={b.x} y2={b.y} />;
          })}
          {placeMarkers(visiblePoints, ascLongitude).map(({ point, position, rim }) => {
            const label = `${point.name} · ${positionText(point)}${point.house ? ` · 第${point.house}宫` : ''}${point.retrograde ? ' · 逆行' : ''}`;
            return <g key={point.id} className={`astrolabe-planet-marker${point.id === 'fortune' ? ' is-fortune' : ''}${highlighted(point.id) ? ' is-active' : ''}`}
              {...svgButton(label, point.id === activePoint?.id, () => selectPoint(point.id))}>
              <title>{label}</title>
              <line x1={position.x} y1={position.y} x2={rim.x} y2={rim.y} className="astrolabe-planet-tick stroke-(--border-strong) stroke-[0.7] [stroke-dasharray:1.5_1.5]" />
              <circle cx={position.x} cy={position.y} r={12} className="astrolabe-planet-dot fill-(--surface-elevated-strong) stroke-(--secondary) stroke-[1.1]" />
              <text x={position.x} y={position.y} className="astrolabe-planet-label fill-(--text-strong)" dominantBaseline="central">
                {ASTRO_PLANET_GLYPHS[point.id] ?? point.name.slice(0, 1)}{point.retrograde ? '℞' : ''}
              </text>
            </g>;
          })}
        </svg>
      </div>
      <div className="astrolabe-sidebar flex flex-col gap-[12px]">
        {!!chart.angles?.length && (
          <div className="astrolabe-angles grid grid-cols-2 gap-[8px]">
            {chart.angles.map((angle) => (
              <div className="astrolabe-angle-chip flex flex-wrap items-baseline justify-between gap-0.5 rounded-md border border-border bg-muted p-1 text-xs" key={angle.id}>
                <TermTrigger className="astrolabe-angle-name text-muted-foreground" label={angle.name} query={angle.name} fallback={{ category: '占星' }} />
                <strong className="astrolabe-angle-pos">{positionText(angle)}</strong>
              </div>
            ))}
          </div>
        )}
        <div className="astrolabe-planet-list grid min-w-0 gap-1">
          {visiblePoints.map((point) => {
            const dignity = strings(point.dignities ?? point.dignity).map((item) => DIGNITY_SHORT[item] ?? item).join('');
            return <button type="button" key={point.id} aria-pressed={point.id === activePoint?.id} onClick={() => selectPoint(point.id)}
              className={`astrolabe-planet-row${point.id === 'fortune' ? ' is-fortune' : ''}${highlighted(point.id) ? ' is-active' : ''} grid cursor-pointer grid-cols-[1rem_minmax(0,1fr)_auto_auto_1rem] items-center gap-1 rounded-md border border-border bg-muted px-2 py-1 text-left text-xs hover:bg-hover`}>
              <span className="astrolabe-row-glyph text-center text-primary-strong">{ASTRO_PLANET_GLYPHS[point.id]}</span>
              <span className="astrolabe-row-name truncate font-semibold">{point.name}{!simple && dignity ? `(${dignity})` : ''}</span>
              <span className="astrolabe-row-pos whitespace-nowrap tabular-nums text-content-secondary">{positionText(point)}</span>
              <span className="astrolabe-row-house whitespace-nowrap tabular-nums text-content-secondary">{point.house ? `${point.house}宫` : '—'}</span>
              {point.retrograde && <span className="astrolabe-row-rx text-center text-primary-strong">逆</span>}
            </button>;
          })}
        </div>
      </div>
    </div>
    {!simple && <div className={SPLIT}>
      {!!houses.length && <AstroSection title="十二宫宫头星座与宫主飞宫">
        <AstroTable rows={houses} columns={[
          ['宫位', ({ house }) => <button type="button" aria-pressed={house === activeHouse}
            className="cursor-pointer rounded px-1 py-0.5 hover:bg-hover aria-pressed:bg-ring-soft"
            onClick={() => selectHouse(house)}>第{house}宫</button>],
          ['宫头', positionText],
          ['宫主飞宫', (house) => {
            const index = WESTERN_SIGNS_ZH.findIndex((name) => name === house.sign.replace(/座$/u, ''));
            const ruler = pointById.get(TRADITIONAL_RULER_BY_SIGN[index]);
            return ruler?.house ? `主${ruler.name.slice(0, 1)}飞${ruler.house}宫` : '—';
          }],
        ]} rowClassName={({ house }) => house === (activeHouse ?? activePoint?.house) ? 'bg-ring-soft' : undefined} />
      </AstroSection>}
      {!!chart.aspects.length && <AstroPanel
        heading={`主要相位（${chart.aspects.length} 条）`}
        badge={<BoardTabs label="相位视图切换" active={aspectView} onSelect={setAspectView} options={[
          { value: 'list', label: '列表' },
          { value: 'matrix', label: '矩阵' },
        ]} />}
      >
        {aspectView === 'list' ? (
          <AstroTable rows={chart.aspects.slice(0, 16)} columns={[
            ['星体相位', (a) => `${nameOf(a.first, a.firstName)} · ${a.name} · ${nameOf(a.second, a.secondName)}`],
            ['相位详情', aspectDetails],
          ]} rowClassName={(a) => aspectTone(a.type) === 'is-tense' ? 'text-primary-strong'
            : aspectTone(a.type) === 'is-harmonious' ? 'text-(--success-text)' : undefined} />
        ) : (
          <AspectMatrix aspects={chart.aspects} names={nameOf} isHighlighted={highlighted} />
        )}
      </AstroPanel>}
    </div>}
    <AstrolabeDetails method={method} raw={raw} chart={chart} simple={simple} />
  </BoardShell>;
}
