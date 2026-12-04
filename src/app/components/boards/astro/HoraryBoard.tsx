import { useState } from 'react';
import { CLASSICAL_PLANETS, WESTERN_PLANET_NAMES_ZH } from '../../../../systems/astrology/constants';
import { TermTrigger } from '../shared/BoardPrimitives';
import { BoardHeader, BoardMetaGrid, BoardShell } from '../shared/BoardShell';
import { angularDiff, toWheelPoint, ZodiacHouseWheelLayer, ZODIAC_WHEEL, svgButton } from '../shared/WheelSvg';
import { DetailList, KvGrid } from '../shared/BoardLayout';
import { AstroSection, AstroTable } from './AstroLayout';
import { readFields, asArray, asNumber, asRecord, asString, records, type BoardComponentProps, type UnknownRecord } from '../shared/types';
import { readBoardData } from './board-utils';

const PLANET_GLYPHS: Record<string, string> = { sun: '☉', moon: '☽', mercury: '☿', venus: '♀', mars: '♂', jupiter: '♃', saturn: '♄' };
const HOUSE_SYSTEM_ZH: Record<string, string> = {
  regiomontanus: '雷乔蒙塔努斯制', alcabitius: '阿尔卡比图斯制', whole_sign: '整宫制',
};
const SOLAR_CONDITION_ZH: Record<string, string> = { cazimi: '日心合相', combust: '灼伤', under_beams: '日光掩蔽' };
const ASPECT_ZH: Record<string, string> = { conjunction: '合相', sextile: '六合', sextitle: '六合', square: '四分相', trine: '三合', opposition: '对冲' };
const PHASE_ZH: Record<string, string> = { applying: '入相', separating: '出相', exact: '正相' };

function formatUtcZh(raw?: string): string {
  if (!raw) return '—';
  const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) return raw;
  return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}（世界时）`;
}

function moonStep(value: unknown) {
  const step = asRecord(value);
  if (!step) return '无';
  const aspect = asString(step.aspect) ?? '';
  const other = asString(step.other) ?? '';
  return `${ASPECT_ZH[aspect.toLowerCase()] ?? aspect} ${WESTERN_PLANET_NAMES_ZH[other.toLowerCase()] ?? other}`.trim();
}

function solarCondition(planet: UnknownRecord) {
  const condition = asString(planet.solarCondition);
  return condition ? SOLAR_CONDITION_ZH[condition] ?? condition : '';
}

function HoraryWheel({ chart, ascLon, mcLon, planets }: {
  chart: UnknownRecord;
  ascLon: number;
  mcLon: number | undefined;
  planets: UnknownRecord;
}) {
  const [selectedKey, setSelectedKey] = useState<string>();
  const querent = asString(chart.querentLord);
  const quesited = asString(chart.quesitedLord);
  const cusps = asArray(chart.cusps).map(asNumber);
  const hasCusps = cusps.length === 12 && cusps.every((value) => value !== undefined);
  const houses = Array.from({ length: 12 }, (_, index) => ({
    house: index + 1,
    longitude: hasCusps ? cusps[index]! : (ascLon + index * 30) % 360,
  }));
  const { cx, cy, outer, zodiacInner } = ZODIAC_WHEEL;
  const point = (longitude: number, radius: number) => toWheelPoint(longitude, ascLon, radius);
  const markers: Array<{ key: string; st: UnknownRecord; lon: number; radius: number }> = [];
  for (const key of CLASSICAL_PLANETS) {
    const st = asRecord(planets[key]);
    const lon = asNumber(st?.lon);
    if (!st || lon === undefined) continue;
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
      <ZodiacHouseWheelLayer variant="horary" ascLongitude={ascLon} houses={houses} quesitedHouse={asNumber(chart.quesitedHouse)} />
      {[{ label: '上升', longitude: ascLon }, { label: '中天', longitude: mcLon }].map(({ label, longitude }) => {
        if (longitude === undefined) return null;
        const pos = point(longitude, outer + 13);
        return <text key={label} x={pos.x} y={pos.y} className="horary-axis-tag fill-(--accent-strong)" textAnchor="middle" dominantBaseline="central">{label}</text>;
      })}
      <text x={cx} y={cy - 11} className="horary-core-title fill-(--text-strong)" textAnchor="middle" dominantBaseline="central">
        {(asString(chart.quesitedHouseLabelZh) ?? '卜卦事体').split('（')[0]}
      </text>
      <text x={cx} y={cy + 10} className="horary-core-sub fill-(--accent-strong)" textAnchor="middle" dominantBaseline="central">
        {chart.sect === 'day' ? '日生盘' : '夜生盘'}
      </text>
      {markers.map(({ key, st, lon, radius }) => {
        const pos = point(lon, radius);
        const rim = point(lon, zodiacInner);
        const role = roles.find(({ match }) => match === key)?.key ?? '';
        const active = key === selected?.key;
        const label = [asString(st.nameZh) ?? WESTERN_PLANET_NAMES_ZH[key], asString(st.formattedDeg) ?? asString(st.signZh)].filter(Boolean).join(' ');
        return <g key={key} className={`horary-planet-marker ${role}${active ? ' is-selected' : ''}`}
          {...svgButton(label, active, () => setSelectedKey(key))}>
          <title>{label}</title>
          <line x1={pos.x} y1={pos.y} x2={rim.x} y2={rim.y} className="horary-planet-tick stroke-(--border-strong) stroke-[0.8] [stroke-dasharray:2_2]" />
          <circle cx={pos.x} cy={pos.y} r={12.5} className="horary-planet-dot" />
          <text x={pos.x} y={pos.y} textAnchor="middle" dominantBaseline="central" className="horary-planet-label fill-(--text-strong)">
            {PLANET_GLYPHS[key]}{st.retrograde === true ? '℞' : ''}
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
          <strong>{PLANET_GLYPHS[selected.key]} {asString(selected.st.nameZh) ?? WESTERN_PLANET_NAMES_ZH[selected.key]} · {asString(selected.st.formattedDeg)}</strong>
          <span className="board-chip">第 {asNumber(selected.st.house) ?? '—'} 宫</span>
          {roles.filter(({ match }) => match === selected.key).map(({ key, label }) => (
            <span key={key} className="board-chip is-accent">{label}</span>
          ))}
        </div>
        <div className="horary-wheel-detail-text text-xs/relaxed text-content-secondary">
          {[
            selected.st.inSect === true ? '得时' : '失时',
            selected.st.retrograde === true ? '逆行℞' : '',
            solarCondition(selected.st),
            `尊贵分 ${asNumber(asRecord(selected.st.dignityBreakdown)?.total) ?? 0}`,
          ].filter(Boolean).join(' · ')}
        </div>
      </div>
    )}
  </section>;
}

export function HoraryBoard({ method, data, result }: BoardComponentProps) {
  const chart = readBoardData({ method, data, result });
  const [asc, mc, planets] = readFields(chart, asRecord, 'asc', 'mc', 'planets');
  if (!chart || !asc || !planets) return null;

  const isVoid = asRecord(chart.voidOfCourse)?.isVoid === true;
  const strictures = records(chart.strictures);
  const sigAspects = asRecord(chart.significatorAspects);
  const moonFlow = asRecord(chart.moonFlow);
  const system = asString(chart.houseSystem) ?? 'regiomontanus';
  const pairs = [
    ['1宫主 ↔ 事体主', sigAspects?.querentToQuesited],
    ['月亮 ↔ 事体主', sigAspects?.moonToQuesited],
    ['月亮 ↔ 1宫主', sigAspects?.moonToQuerent],
  ] as const;

  return <BoardShell className="horary-board-shell" ariaLabel="古典卜卦占星盘">
    <BoardHeader title="古典卜卦占星" subtitle={`${formatUtcZh(asString(chart.utcIso))} ｜ ${HOUSE_SYSTEM_ZH[system] ?? system}`}
      badges={[
        { text: strictures.length ? `审盘警示 ${strictures.length} 项` : '盘面有效', tone: chart.isChartFitForJudgment === true ? 'good' : 'warn' },
        { text: isVoid ? '月亮空亡' : '月亮有传相', tone: isVoid ? 'warn' : 'accent' },
      ]} />
    <BoardMetaGrid items={[
      ['上升点', asString(asc.formattedDeg) ?? '—'],
      ['中天', asString(mc?.formattedDeg) ?? '—'],
      ['事体宫位', asString(chart.quesitedHouseLabelZh) ?? '—'],
      ['得时区间', chart.sect === 'day' ? '日生盘' : '夜生盘'],
      ['合根性', asString(asRecord(chart.radicality)?.reasonZh) ?? '—'],
    ]} />
    <div className="horary-layout grid min-w-0 items-start gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))]">
      <HoraryWheel chart={chart} ascLon={asNumber(asc.lon) ?? 0} mcLon={asNumber(mc?.lon)} planets={planets} />
      <div className="horary-info-col grid gap-[10px] min-w-0">
        {!!strictures.length && <AstroSection title="审盘警示（判前核验）">
          <DetailList items={strictures.map((r) => ({ description: asString(r.messageZh), tone: 'bad' }))} />
        </AstroSection>}
        <AstroSection title="成事征象与月亮动向">
          <KvGrid className="grid gap-1 text-xs" rowClassName="flex flex-wrap justify-between gap-1 border-b border-border pb-1"
            facts={pairs.map(([label, value]) => {
              const aspect = asRecord(value);
              const type = asString(aspect?.aspect) ?? '', phase = asString(aspect?.phase) ?? '';
              return { label, value: aspect
                ? `${ASPECT_ZH[type.toLowerCase()] ?? type}（${PHASE_ZH[phase.toLowerCase()] ?? phase}，容许度 ${String(aspect.orb ?? '')}°）`
                : '无容许度内托勒密相位' };
            })} />
          <p className="wb-note-box">月亮上一出相：{moonStep(moonFlow?.lastAspect)} ｜ 下一入相：{moonStep(moonFlow?.nextAspectBeforeSignExit)}</p>
          <DetailList items={['lightTransfers', 'mutualReceptions'].flatMap((key, index) =>
            records(chart[key]).map((item) => ({
              title: index ? '互容' : '光线传递', description: asString(item.descriptionZh), tone: 'good' as const,
            })))} />
        </AstroSection>
      </div>
    </div>
    <AstroSection title="古典七星落位与尊贵表">
      <AstroTable rowKey={({ key }) => key} rows={CLASSICAL_PLANETS.flatMap((key) => {
        const planet = asRecord(planets[key]);
        return planet ? [{ key, planet }] : [];
      })} columns={[
        ['星体', ({ key, planet }) => {
          const name = asString(planet.nameZh) ?? WESTERN_PLANET_NAMES_ZH[key];
          return <TermTrigger label={`${PLANET_GLYPHS[key]} ${name}`}
            query={key === 'sun' || key === 'moon' ? `${name}（行星）` : name} fallback={{ category: '占星' }} />;
        }],
        ['黄道位置', ({ planet }) => asString(planet.formattedDeg) ?? '—'],
        ['宫位', ({ planet }) => `第 ${asNumber(planet.house) ?? '—'} 宫`],
        ['日态与逆行', ({ planet }) => [
          planet.retrograde === true && '逆行℞', solarCondition(planet),
          planet.viaCombusta === true && '燃烧之路', planet.inSect === true ? '得时' : '失时',
        ].filter(Boolean).join(' · ')],
        ['尊贵分', ({ planet }) => {
          const score = asNumber(asRecord(planet.dignityBreakdown)?.total);
          const tone = (score ?? 0) > 0 ? 'good' : (score ?? 0) < 0 ? 'warn' : 'neutral';
          return <span className={`wb-badge wb-badge-${tone}`}>{score ?? '—'}</span>;
        }],
      ]} />
    </AstroSection>
  </BoardShell>;
}
