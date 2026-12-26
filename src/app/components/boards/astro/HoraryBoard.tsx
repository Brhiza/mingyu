import { WesternClockNote } from './WesternClockNote';
import { formatOrb } from '../../../../systems/astronomy/circle-math';
import { useState } from 'react';
import { CLASSICAL_PLANETS, WESTERN_PLANET_NAMES_ZH } from '../../../../systems/astrology/constants';
import { formatHoraryTime, formatPlanetaryHour } from '../../../../systems/horary/time-format';
import { horaryAspectRows, horaryRoles } from '../../../../systems/horary/significator-roles';
import { formatAstroHouseSystem } from '../../../../systems/prompt-format';
import { TermTrigger } from '../shared/BoardPrimitives';
import { BoardHeader, BoardMetaGrid, BoardShell } from '../shared/BoardShell';
import { angularDiff, toWheelPoint, ZodiacHouseWheelLayer, ZODIAC_WHEEL, svgButton } from '../shared/WheelSvg';
import { DetailList, KvGrid } from '../shared/BoardLayout';
import { AstroSection, AstroTable, formatUtcZh } from './AstroLayout';
import type { MethodData } from '../shared/method-types';
import { strings, type BoardComponentProps } from '../shared/types';
import { ASTRO_PLANET_GLYPHS, readTypedAstroBoardData } from './board-utils';

type HoraryChartData = MethodData<'horary'>;
type HoraryPlanet = HoraryChartData['planets'][keyof HoraryChartData['planets']];
type HoraryMoonStep = NonNullable<HoraryChartData['moonFlow']>['lastAspect'];

const SOLAR_CONDITION_ZH: Record<string, string> = { cazimi: '日心合相', combust: '灼伤', under_beams: '日光掩蔽' };
const ASPECT_ZH: Record<string, string> = { conjunction: '合相', sextile: '六合', sextitle: '六合', square: '四分相', trine: '三合', opposition: '对冲' };
const PHASE_ZH: Record<string, string> = { applying: '入相', separating: '出相', exact: '正相' };

function moonStep(step?: HoraryMoonStep | null) {
  if (!step) return '无';
  const aspect = step.aspect ?? '';
  const other = step.other ?? '';
  return `${ASPECT_ZH[aspect.toLowerCase()] ?? aspect} ${WESTERN_PLANET_NAMES_ZH[other.toLowerCase()] ?? other}`.trim();
}

function solarCondition(planet: HoraryPlanet) {
  const condition = planet.solarCondition;
  return condition ? SOLAR_CONDITION_ZH[condition] ?? condition : '';
}

function HoraryWheel({ chart, ascLon, mcLon, planets, cusps }: {
  chart: HoraryChartData;
  ascLon: number;
  mcLon: number | undefined;
  planets: HoraryChartData['planets'];
  cusps: number[];
}) {
  const [selectedKey, setSelectedKey] = useState<string>();
  const querent = chart.querentLord;
  const quesited = chart.quesitedLord;
  const houses = cusps.map((longitude, index) => ({ house: index + 1, longitude }));
  const { cx, cy, outer, zodiacInner } = ZODIAC_WHEEL;
  const point = (longitude: number, radius: number) => toWheelPoint(longitude, ascLon, radius);
  const markers: Array<{ key: string; st: HoraryPlanet; lon: number; radius: number }> = [];
  for (const key of CLASSICAL_PLANETS) {
    const st = planets[key as keyof typeof planets];
    const lon = st?.lon;
    if (!st || typeof lon !== 'number' || !Number.isFinite(lon)) continue;
    const nearby = markers.filter((marker) => angularDiff(marker.lon, lon) < 15).length;
    markers.push({ key, st, lon, radius: [110, 86, 126][nearby % 3] });
  }
  const selected = markers.find(({ key }) => key === selectedKey)
    ?? markers.find(({ key }) => key === querent)
    ?? markers.find(({ key }) => key === 'moon')
    ?? markers[0];
  const roles = [
    { key: 'is-querent', label: '1宫主（问卜方）', match: querent },
    { key: 'is-quesited', label: '事体宫主', match: quesited },
    { key: 'is-moon', label: '月亮（共征象）', match: 'moon' },
  ];
  return <section className="horary-wheel-card grid min-w-0 gap-2 rounded-lg border border-border bg-card p-2">
    <svg className="horary-wheel-svg mx-auto block h-auto w-full max-w-[440px]" viewBox="0 0 420 420" role="group" aria-label="古典卜卦十二宫星盘图">
      <ZodiacHouseWheelLayer variant="horary" ascLongitude={ascLon} houses={houses} quesitedHouse={typeof chart.quesitedHouse === 'number' ? chart.quesitedHouse : undefined} />
      {[{ label: '上升', longitude: ascLon }, { label: '中天', longitude: mcLon }].map(({ label, longitude }) => {
        if (longitude === undefined || !Number.isFinite(longitude)) return null;
        const pos = point(longitude, outer + 13);
        return <text key={label} x={pos.x} y={pos.y} className="horary-axis-tag fill-(--accent-strong)" textAnchor="middle" dominantBaseline="central">{label}</text>;
      })}
      <text x={cx} y={cy - 11} className="horary-core-title fill-(--text-strong)" textAnchor="middle" dominantBaseline="central">
        {(chart.quesitedHouseLabelZh ?? '卜卦事体').split('（')[0]}
      </text>
      <text x={cx} y={cy + 10} className="horary-core-sub fill-(--accent-strong)" textAnchor="middle" dominantBaseline="central">
        {chart.sect === 'day' ? '日生盘' : '夜生盘'}
      </text>
      {markers.map(({ key, st, lon, radius }) => {
        const pos = point(lon, radius);
        const rim = point(lon, zodiacInner);
        const role = roles.find(({ match }) => match === key)?.key ?? '';
        const active = key === selected?.key;
        const label = [st.nameZh ?? WESTERN_PLANET_NAMES_ZH[key], st.formattedDeg ?? st.signZh].filter(Boolean).join(' ');
        return <g key={key} className={`horary-planet-marker ${role}${active ? ' is-selected' : ''}`}
          {...svgButton(label, active, () => setSelectedKey(key))}>
          <title>{label}</title>
          <line x1={pos.x} y1={pos.y} x2={rim.x} y2={rim.y} className="horary-planet-tick stroke-(--border-strong) stroke-[0.8] [stroke-dasharray:2_2]" />
          <circle cx={pos.x} cy={pos.y} r={12.5} className="horary-planet-dot" />
          <text x={pos.x} y={pos.y} textAnchor="middle" dominantBaseline="central" className="horary-planet-label fill-(--text-strong)">
            {ASTRO_PLANET_GLYPHS[key]}{st.retrograde === true ? '℞' : ''}
          </text>
        </g>;
      })}
    </svg>
    <div className="horary-wheel-legend flex flex-wrap justify-center gap-2 text-xs text-content-secondary">
      {roles.map(({ key, label }) => (
        <span key={key} className="horary-legend-item inline-flex items-center gap-1"><span className={`horary-legend-dot ${key} size-2 rounded-full bg-border`} />{label}</span>
      ))}
    </div>
    {selected && (
      <div className="horary-wheel-detail grid gap-1 rounded-md border border-border bg-muted p-2" aria-live="polite">
        <div className="horary-wheel-detail-head flex flex-wrap items-center gap-[6px]">
          <strong>{ASTRO_PLANET_GLYPHS[selected.key]} {selected.st.nameZh ?? WESTERN_PLANET_NAMES_ZH[selected.key]} · {selected.st.formattedDeg}</strong>
          <span className="board-chip">第 {selected.st.house ?? '—'} 宫</span>
          {roles.filter(({ match }) => match === selected.key).map(({ key, label }) => (
            <span key={key} className="board-chip is-accent">{label}</span>
          ))}
        </div>
        <div className="horary-wheel-detail-text text-xs/relaxed text-content-secondary">
          {[
            selected.st.inSect === true ? '得时' : '失时',
            selected.st.retrograde === true ? '逆行℞' : '',
            selected.st.outOfBounds ? '赤纬出界' : '',
            solarCondition(selected.st),
            `尊贵分 ${selected.st.dignityBreakdown?.total ?? 0}`,
          ].filter(Boolean).join(' · ')}
        </div>
      </div>
    )}
  </section>;
}

export function HoraryBoard({ method, data, result }: BoardComponentProps) {
  const chart = readTypedAstroBoardData<'horary'>({ method, data, result });
  const planets = chart?.planets;
  if (!chart || !planets) return null;

  const { asc, mc } = chart;
  const degenerateAxes = chart.axisStatus === 'degenerate' || asc === null;
  const axisNotice = chart.axisDegeneracyReason ?? '上升点或宫位无法确定，仍可查看古典七星落位。';
  const ascLon = typeof asc?.lon === 'number' && Number.isFinite(asc.lon) ? asc.lon : undefined;
  const cusps = (Array.isArray(chart.cusps) ? chart.cusps : []).filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  const isVoid = chart.voidOfCourse?.isVoid === true;
  const strictures = Array.isArray(chart.strictures) ? chart.strictures : [];
  const sigAspects = chart.significatorAspects;
  const moonFlow = chart.moonFlow;
  const system = chart.houseSystem ?? (degenerateAxes ? '宫制不可用' : 'regiomontanus');
  const pairs = horaryAspectRows(chart.querentLord, chart.quesitedLord);
  const roles = horaryRoles(chart.querentLord, chart.quesitedLord);

  return <BoardShell className="horary-board-shell" ariaLabel="古典卜卦占星盘">
    <BoardHeader title="古典卜卦占星" subtitle={`${formatUtcZh(chart.utcIso)} ｜ ${formatAstroHouseSystem(system)}`}
      badges={[
        { text: strictures.length ? `审盘警示 ${strictures.length} 项` : degenerateAxes ? '盘轴退化' : roles.gap ? '征象缺证' : '盘面有效', tone: !roles.gap && !degenerateAxes && chart.isChartFitForJudgment === true ? 'good' : 'warn' },
        { text: isVoid ? '月亮空亡' : '月亮出座前有入相', tone: isVoid ? 'warn' : 'accent' },
      ]} />
    <WesternClockNote />
    {strings(chart.solarProjection).map(text => <p className="wb-note-box" key={text}>{text}</p>)}
    <BoardMetaGrid items={[
      ['上升点', asc?.formattedDeg ?? '—'],
      ['中天', mc?.formattedDeg ?? '—'],
      ['事体宫位', chart.quesitedHouseLabelZh ?? '—'],
      ['得时区间', chart.sect === 'day' ? '日生盘' : '夜生盘'],
      ['起卦时刻', chart.utcIso ? formatHoraryTime(chart, chart.utcIso) : '—'],
      ['行星时', formatPlanetaryHour(chart)],
      ['合根性', chart.radicality?.reasonZh ?? '—'],
    ]} />
    <div className="horary-layout grid min-w-0 items-start gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))]">
      {ascLon !== undefined && cusps.length === 12 &&
        <HoraryWheel chart={chart} ascLon={ascLon} mcLon={typeof mc?.lon === 'number' && Number.isFinite(mc.lon) ? mc.lon : undefined} planets={planets} cusps={cusps} />}
      <div className="horary-info-col grid gap-[10px] min-w-0">
        {degenerateAxes && !strictures.some((item) => item.code === 'degenerate_axes' && item.messageZh) &&
          <p className="wb-note-box">盘轴退化：{axisNotice}</p>}
        {!!strictures.length && <AstroSection title="审盘警示（判前核验）">
          <DetailList items={strictures.map((r) => ({ description: r.messageZh, tone: 'bad' }))} />
        </AstroSection>}
        <AstroSection title="成事征象与月亮动向">
          {roles.note && <p className="wb-note-box">{roles.note}{roles.gap ? '，不据此断成败或应期。' : '。'}</p>}
          <KvGrid className="grid gap-1 text-xs" rowClassName="flex flex-wrap justify-between gap-1 border-b border-border pb-1"
            facts={pairs.map(({ key, label, reason }) => {
              if (reason) return { label, value: reason };
              const aspect = sigAspects?.[key];
              const type = aspect?.aspect ?? '', phase = aspect?.phase ?? '';
              return { label, value: aspect
                ? `${ASPECT_ZH[type.toLowerCase()] ?? type}（${PHASE_ZH[phase.toLowerCase()] ?? phase}，相位偏差 ${typeof aspect.orb === 'number' ? formatOrb(aspect.orb) : '—'}°）`
                : '无符合阈值的托勒密相位' };
            })} />
          <p className="wb-note-box">月亮{moonFlow?.lastAspect?.phase === 'exact' ? '当前正相' : '上一出相'}：{moonStep(moonFlow?.lastAspect)} ｜ 下一入相：{moonStep(moonFlow?.nextAspectBeforeSignExit)}</p>
          <DetailList items={([
            ['光线传递', chart.lightTransfers ?? []],
            ['互容关系', chart.mutualReceptions ?? []],
          ] as const).flatMap(([tagLabel, items]) =>
            (Array.isArray(items) ? items : []).map((item) => ({
              title: tagLabel,
              description: item.descriptionZh,
            })),
          )} />
        </AstroSection>
        <AstroSection title="古典七星落位与尊贵">
          <AstroTable className="horary-planet-table text-xs" aria-label="古典七星落位与尊贵表"
            rows={CLASSICAL_PLANETS.flatMap((key) => {
              const st = planets[key as keyof typeof planets];
              return st ? [[key, st] as const] : [];
            })}
            rowKey={([key]) => key}
            columns={[
              ['星体', ([key, st]) => <><strong>{ASTRO_PLANET_GLYPHS[key]} {st.nameZh ?? WESTERN_PLANET_NAMES_ZH[key]}</strong>{st.retrograde && ' ℞'}{st.outOfBounds && ' 赤纬出界'}</>],
              ['黄道宫度', ([, st]) => `${st.formattedDeg ?? `${st.signZh ?? ''} ${st.signDeg ?? ''}`}${st.house !== null && st.house !== undefined ? ` · ${st.house}宫` : ''}`],
              ['得时 / 状态', ([key, st]) => [st.inSect ? '得时' : '失时', solarCondition(st), key === chart.querentLord && '1宫主', key === chart.quesitedLord && '事体主'].filter(Boolean).join(' · ')],
              ['先天 / 后天尊贵', ([, st]) => st.dignities?.length ? `${st.dignities.join(' · ')}（${st.dignityBreakdown?.total ?? 0}分）` : `${st.dignityBreakdown?.total ?? 0}分`],
            ]} />
        </AstroSection>
        <div className="horary-terms flex flex-wrap gap-1.5">
          {['日生夜生', '映点与反映点', '灼伤与日光掩蔽', '互容与接纳'].map((label) => (
            <TermTrigger key={label} label={label} query={label} fallback={{ category: '西占与星曜' }} />
          ))}
        </div>
      </div>
    </div>
  </BoardShell>;
}
