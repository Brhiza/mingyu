import { WesternClockNote } from './WesternClockNote';
import { useMemo, useState } from 'react';
import { TRADITIONAL_RULER_BY_SIGN, WESTERN_SIGNS_ZH } from '../../../../systems/astrology/constants';
import { formatAstroHouseSystem } from '../../../../systems/prompt-format';
import { BoardTabs } from '../shared/BoardLayout';
import { TermTrigger } from '../shared/BoardPrimitives';
import { BoardDensityToggle, useBoardDensity } from '../shared/board-density';
import { BoardHeader, BoardShell } from '../shared/BoardShell';
import { buildWedgePath, toWheelPoint, zodiacHouseSectors, ZodiacHouseWheelLayer, ZODIAC_WHEEL, svgButton } from '../shared/WheelSvg';
import { formatPersonalBoardTitle, strings, type BoardComponentProps } from '../shared/types';
import { AstroPanel, AstroSection, AstroTable, SPLIT } from './AstroLayout';
import { ASTRO_PLANET_GLYPHS } from './board-utils';
import { decodeAstrolabeBoard } from './astrolabe-board-decode';
import { buildAstrolabeBoardModel, DIGNITY_SHORT, ASPECT_PAINT, ROMAN_HOUSES, positionText, aspectTone, aspectDetails } from './astrolabe-board-model';
import { AstrolabeDetails, AspectMatrix } from './AstrolabeBoardDetails';

type Selection = { point: string } | { house: number } | null;

export function AstrolabeBoard({ method, data, result, personName, showDensityToggle = true }: BoardComponentProps & {
  showDensityToggle?: boolean;
}) {
  const [density] = useBoardDensity();
  const simple = density === 'simple';
  const [selection, setSelection] = useState<Selection>(null);
  const [aspectView, setAspectView] = useState<'list' | 'matrix'>('list');
  const decoded = useMemo(() => decodeAstrolabeBoard({ method, data, result }), [method, data, result]);
  const model = useMemo(() => decoded && buildAstrolabeBoardModel(decoded, simple), [decoded, simple]);
  const staticWheelLayer = useMemo(
    () => model ? <ZodiacHouseWheelLayer variant="astrolabe" ascLongitude={model.ascLongitude} houses={model.houses} /> : null,
    [model],
  );
  const houseSectors = useMemo(() => {
    if (!model) return [];
    const { cx, cy, core, zodiacInner } = ZODIAC_WHEEL;
    return zodiacHouseSectors(model.houses, model.ascLongitude).flatMap(({ house, midpoint, start, span }) => {
      if (!span) return [];
      return [{
        house,
        label: toWheelPoint(midpoint, model.ascLongitude, 144),
        path: buildWedgePath(cx, cy, core, zodiacInner, start, start + span),
      }];
    });
  }, [model]);
  const axisLabels = useMemo(() => {
    if (!model) return [];
    const { outer } = ZODIAC_WHEEL;
    return model.axes.map(({ label, longitude }) => ({
      label,
      pos: toWheelPoint(longitude, model.ascLongitude, outer + 13),
    }));
  }, [model]);
  if (!model) return null;
  const { chart, raw, houses, pointById, fortune, visiblePoints, nameOf, markers, details } = model;
  const ascLongitude = model.ascLongitude;
  const houseSystem = model.kind === 'charted' ? model.houseSystem : undefined;
  const activePoint = selection && 'point' in selection ? pointById.get(selection.point) : undefined;
  const activeHouse = selection && 'house' in selection && houses.some(({ house }) => house === selection.house)
    ? selection.house : undefined;
  const highlighted = (id: string) => id === activePoint?.id ||
    (activeHouse !== undefined && pointById.get(id)?.house === activeHouse);
  const selectPoint = (id: string) => setSelection((prev) => prev && 'point' in prev && prev.point === id ? null : { point: id });
  const selectHouse = (house: number) => setSelection((prev) => prev && 'house' in prev && prev.house === house ? null : { house });
  const { core } = ZODIAC_WHEEL;
  const hasSelection = Boolean(activePoint) || activeHouse !== undefined;
  return <BoardShell className="astrolabe-board-shell" ariaLabel="西洋星盘图">
    <BoardHeader title={formatPersonalBoardTitle('西洋占星星盘', personName, '西洋星盘')} subtitle={chart.basis?.utcDateTime?.replace('T', ' ').replace('.000Z', ' 世界时')}
      action={showDensityToggle ? <BoardDensityToggle /> : undefined}
      badges={[
        { text: houseSystem ? formatAstroHouseSystem(houseSystem) : '' },
        { text: chart.basis?.dayChart === undefined ? '' : chart.basis.dayChart ? '日生盘' : '夜生盘', tone: 'accent' },
      ]} />
    <WesternClockNote />
    {strings(chart.basis?.solarProjection).map(text => <p className="wb-note-box" key={text}>{text}</p>)}
    {model.kind === 'degenerate' && (
      <p className="wb-subtitle">{model.axisDegeneracyReason ?? '四轴退化，无法计算宫位。以下保留星体与相位。'}</p>
    )}
    <div className="astrolabe-layout grid min-w-0 grid-cols-1 items-start gap-3 @[640px]:grid-cols-2">
      <div className="astrolabe-svg-wrap flex min-w-0 justify-center @[640px]:sticky @[640px]:top-2">
        <svg className="astrolabe-svg mx-auto block h-auto w-full max-w-[440px]" viewBox="0 0 420 420" role="group"
          aria-label={fortune ? `西洋星盘图，福点位于${positionText(fortune)}` : '西洋星盘图'}>
          {staticWheelLayer}
          {houseSectors.map(({ house, label, path }) => {
            const selected = house === activeHouse || house === activePoint?.house;
            return <g key={house} className={`astrolabe-house-sector group${selected ? ' is-active' : ''}`}
              {...svgButton(`第${house}宫`, house === activeHouse, () => selectHouse(house))}>
              <path className="astrolabe-house-hit fill-transparent" d={path} />
              <text x={label.x} y={label.y} dominantBaseline="central" className="astrolabe-house-num astrolabe-house-active-label invisible pointer-events-none group-hover:visible group-focus-visible:visible group-[.is-active]:visible fill-(--text-muted)">
                {ROMAN_HOUSES[house - 1]}
              </text>
            </g>;
          })}
          {axisLabels.map(({ label, pos }) => (
            <text key={label} x={pos.x} y={pos.y} className="astrolabe-axis-tag fill-(--accent-strong)" dominantBaseline="central">{label}</text>
          ))}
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
          {markers.map(({ point, position, rim }) => {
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
            const signName = typeof house.sign === 'string' ? house.sign.replace(/座$/u, '') : '';
            const index = WESTERN_SIGNS_ZH.findIndex((name) => name === signName);
            const ruler = index >= 0 ? pointById.get(TRADITIONAL_RULER_BY_SIGN[index]) : undefined;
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
          <AstroTable rows={chart.aspects} columns={[
            ['星体相位', (a) => `${nameOf(a.first, a.firstName)} · ${a.name} · ${nameOf(a.second, a.secondName)}`],
            ['相位详情', aspectDetails],
          ]} rowClassName={(a) => aspectTone(a.type) === 'is-tense' ? 'text-primary-strong'
            : aspectTone(a.type) === 'is-harmonious' ? 'text-(--success-text)' : undefined} />
        ) : (
          <AspectMatrix aspects={chart.aspects} names={nameOf} isHighlighted={highlighted} />
        )}
      </AstroPanel>}
    </div>}
    <AstrolabeDetails method={method} raw={raw} details={details} simple={simple} />
  </BoardShell>;
}
