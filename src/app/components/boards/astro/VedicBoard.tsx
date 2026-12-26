import { ingressLordComparison } from '../../../../systems/vedic/ingress-lords';
import { formatSkyInstant } from '../../../../systems/shared/sky-clock';
import { formatZodiacDegree } from '../../../../systems/astronomy/circle-math';
import { formatSandhiNotice } from '../../../../systems/vedic/sandhi-notice';
import { vedicDegree } from '../../../../systems/vedic/degree-precision';
import { useState } from 'react';
import { BoardDetailBar, BoardModalTrigger, TermChipsBar } from '../shared/BoardPrimitives';
import { BoardDensityToggle, useBoardDensity } from '../shared/board-density';
import { BoardHeader, BoardMetaGrid, BoardShell } from '../shared/BoardShell';
import { asArray, asNumber, asRecord, asString, formatPersonalBoardTitle, records, type BoardComponentProps, type UnknownRecord } from '../shared/types';
import { BadgeList, DetailList } from '../shared/BoardLayout';
import { AstroChoices, AstroSection, AstroTable, CHOICE, SPLIT } from './AstroLayout';
import { savedSkyLabel, readTypedAstroBoardData } from './board-utils';
import { svgButton } from '../shared/WheelSvg';
import { DashaCard, DoshaCard, GocharaCard, SavCard, SynastryCard } from './VedicSections';
import { PanchangaCard, ShadbalaCard, VedicDeepDetailTriggers } from './VedicDeepCards';

type VedicStyle = 'north' | 'south';
type VedicVarga = 'D1' | 'D9' | 'D10';

const SIGN_SHORT = ['白羊', '金牛', '双子', '巨蟹', '狮子', '处女', '天秤', '天蝎', '射手', '摩羯', '水瓶', '双鱼'] as const;

const GRAHA_SHORT: Record<string, string> = {
  lagna: '命', sun: '日', moon: '月', mars: '火', mercury: '水',
  jupiter: '木', venus: '金', saturn: '土', rahu: '罗', ketu: '计',
};

const VARGAS = ['D1', 'D9', 'D10'] as const;

function parsePlacement(rec: UnknownRecord, key: string) {
  const nak = asRecord(rec.nakshatra);
  const lon = asNumber(rec.lon);
  const signIndex = asNumber(rec.signIndex);
  const signDeg = asNumber(rec.signDeg) ?? 0;
  const degreeText = lon !== undefined && signIndex !== undefined ? vedicDegree({ signIndex, signDeg, lon }, 1) : formatZodiacDegree(signDeg, 1);
  const positions = Object.fromEntries(VARGAS.map((id) => {
    const prefix = id.toLowerCase();
    const signIndex = asNumber(rec[id === 'D1' ? 'signIndex' : `${prefix}SignIndex`]) ?? 0;
    return [id, {
      signIndex, signZh: asString(rec[id === 'D1' ? 'signZh' : `${prefix}SignZh`]) || SIGN_SHORT[signIndex] || '',
      house: asNumber(rec[id === 'D1' ? 'houseD1' : `${prefix}House`]) ?? 1,
    }];
  }));
  return {
    key, positions, zhName: asString(rec.zhName) ?? key, short: GRAHA_SHORT[key] ?? key,
    degreeText, nakSuyao: asString(nak?.suyaoZh) ?? '', pada: asNumber(nak?.pada) ?? 1,
    dignityZh: asString(rec.dignityZh) ?? '', dignityState: asString(rec.dignityState) ?? 'neutral',
    retrograde: Boolean(rec.retrograde), isCombust: Boolean(rec.isCombust),
  };
}
type PlacementRow = ReturnType<typeof parsePlacement>;

function dignityBadgeTone(state: string): 'good' | 'warn' | 'neutral' {
  if (state === 'exalted' || state === 'own' || state === 'moolatrikona' || state === 'vargottama') return 'good';
  if (state === 'debilitated' || state === 'enemy') return 'warn';
  return 'neutral';
}

const NORTH_CELLS = [
  ['180,10 265,95 180,180 95,95', 180, 95],
  ['10,10 180,10 95,95', 95, 45], ['10,10 95,95 10,180', 46, 95],
  ['95,95 180,180 95,265 10,180', 95, 180],
  ['10,180 95,265 10,350', 46, 265], ['10,350 95,265 180,350', 95, 315],
  ['180,180 265,265 180,350 95,265', 180, 265],
  ['180,350 265,265 350,350', 265, 315], ['265,265 350,180 350,350', 314, 265],
  ['265,95 350,180 265,265 180,180', 265, 180],
  ['265,95 350,10 350,180', 314, 95], ['180,10 350,10 265,95', 265, 45],
] as const;

const SOUTH_BOXES = [
  [1, 0], [2, 0], [3, 0], [3, 1], [3, 2], [3, 3],
  [2, 3], [1, 3], [0, 3], [0, 2], [0, 1], [0, 0],
] as const;
const VARGA_LABELS = { D1: 'D1 本命', D9: 'D9 婚姻', D10: 'D10 事业' } as const;
const STYLES = [{ value: 'north', label: '北印菱形盘' }, { value: 'south', label: '南印方形盘' }] as const;

function getAvailableVargas(rawPoints: Array<UnknownRecord | undefined>): VedicVarga[] {
  const available: VedicVarga[] = ['D1'];
  for (const varga of ['D9', 'D10'] as const) {
    const prefix = varga.toLowerCase();
    if (rawPoints.every((point) => {
      const sign = asNumber(point?.[`${prefix}SignIndex`]);
      const house = asNumber(point?.[`${prefix}House`]);
      return sign !== undefined && Number.isInteger(sign) && sign >= 0 && sign < 12 &&
        house !== undefined && Number.isInteger(house) && house >= 1 && house <= 12;
    })) available.push(varga);
  }
  return available;
}

function chartLabel(point: PlacementRow) {
  return `${point.short}${point.retrograde ? '逆' : ''}${point.isCombust ? '灼' : ''}`;
}

function VedicWheel({ style, varga, ascSign, points, selectedHouse, onSelect }: {
  style: VedicStyle;
  varga: VedicVarga;
  ascSign: number;
  points: PlacementRow[];
  selectedHouse: number;
  onSelect: (house: number) => void;
}) {
  const north = style === 'north';
  return <svg viewBox="0 0 360 360" className="vedic-chart-svg mx-auto block h-auto w-full max-w-[440px]" role="group" aria-label={`${north ? '北印度菱形盘' : '南印度方形盘'} ${varga}`}>
    {SIGN_SHORT.map((_, index) => {
      const sign = north ? (ascSign + index) % 12 : index;
      const house = north ? index + 1 : ((sign - ascSign + 12) % 12) + 1;
      const isAsc = house === 1;
      const isSelected = selectedHouse === house;
      const [col, row] = SOUTH_BOXES[index];
      const cellX = 10 + col * 85;
      const cellY = 10 + row * 85;
      const [polygon, northX, northY] = NORTH_CELLS[index];
      const [x, y] = north ? [northX, northY] : [cellX + 42.5, cellY + 36];
      const inCell = points.filter((point) => {
        const position = point.positions[varga];
        return north ? position.house === house : position.signIndex === sign;
      }).map(chartLabel);
      return <g key={house} className={`vedic-cell-group${isAsc ? ' is-asc' : ''}${isSelected ? ' is-selected' : ''}`}
        {...svgButton(`第${house}宫 ${SIGN_SHORT[sign]}`, isSelected, () => onSelect(house))}>
        {north
          ? <polygon points={polygon} className="vedic-house-hit" />
          : <rect x={cellX} y={cellY} width={85} height={85} className="vedic-south-cell" />}
        <text x={north ? x : cellX + 6} y={north ? y - 11 : cellY + 16}
          textAnchor={north ? 'middle' : undefined} className="vedic-sign-num fill-(--text-muted)">
          {north ? `${house}宫 · ${SIGN_SHORT[sign]}` : `${SIGN_SHORT[sign]} · ${house}宫${isAsc ? ' 命' : ''}`}
        </text>
        {inCell.length > 0 && <text x={x} y={y + 7} textAnchor="middle" className="vedic-graha-txt fill-(--text-strong)">{inCell.slice(0, 3).join(' ')}</text>}
        {inCell.length > 3 && <text x={x} y={y + (north ? 21 : 24)} textAnchor="middle" className="vedic-graha-txt is-sub fill-(--text-strong)">{inCell.slice(3).join(' ')}</text>}
      </g>;
    })}
    {north ? (
      <g pointerEvents="none">
        <rect x="10" y="10" width="340" height="340" className="vedic-line-frame fill-none stroke-(--border-strong) stroke-[1.4]" />
        <line x1="10" y1="10" x2="350" y2="350" className="vedic-line-diag fill-none stroke-(--border-soft) stroke-[1]" />
        <line x1="350" y1="10" x2="10" y2="350" className="vedic-line-diag fill-none stroke-(--border-soft) stroke-[1]" />
        <polygon points="180,10 350,180 180,350 10,180" className="vedic-line-diamond fill-none stroke-(--border-strong) stroke-[1.4]" />
      </g>
    ) : (
      <g textAnchor="middle">
        <text x="180" y="170" className="vedic-core-title fill-(--text-strong)">{VARGA_LABELS[varga]}</text>
        <text x="180" y="193" className="vedic-core-sub fill-(--accent-strong)">上升 {SIGN_SHORT[ascSign]}</text>
      </g>
    )}
  </svg>;
}

export function VedicBoard({ method, data, result, personName }: BoardComponentProps) {
  const [density] = useBoardDensity();
  const simple = density === 'simple';
  const [style, setStyle] = useState<VedicStyle>('north');
  const [requestedVarga, setVarga] = useState<VedicVarga>('D1');
  const [selectedHouse, selectHouse] = useState(1);
  const chart = readTypedAstroBoardData<'vedic'>({ method, data, result });
  const rawLagna = asRecord(chart?.lagna);
  const rawGrahas = asRecord(chart?.grahas);
  if (!chart || !rawLagna || !rawGrahas) return null;

  const lagna = parsePlacement(rawLagna, 'lagna');
  const grahas = Object.keys(GRAHA_SHORT).slice(1).flatMap((key) => {
    const row = asRecord(rawGrahas[key]);
    return row ? [parsePlacement(row, key)] : [];
  });
  const points = [lagna, ...grahas];
  const available = getAvailableVargas([rawLagna, ...grahas.map(({ key }) => asRecord(rawGrahas[key]))]);
  const varga = available.includes(requestedVarga) ? requestedVarga : 'D1';
  const rawAscSign = lagna.positions[varga].signIndex;
  const ascSign = Number.isFinite(rawAscSign) ? ((Math.trunc(rawAscSign) % 12) + 12) % 12 : 0;
  const houseSign = SIGN_SHORT[(ascSign + selectedHouse - 1) % 12];
  const inHouse = points.filter((point) => point.positions[varga].house === selectedHouse);
  const basis = chart.basis;
  const dashas = chart.dashas;
  const moonNak = dashas?.birthMoonNakshatra;
  const activeVim = dashas?.active?.vimshottari;
  const yogas = Array.isArray(chart.yogas?.verifiedList) ? chart.yogas.verifiedList : [];
  const activeYogas = yogas.filter((item) => item.present);
  const detailedYogas = yogas.filter((item) => item.present || item.status === 'suppressed');
  const drishti = (Array.isArray(chart.drishtiNetwork) ? chart.drishtiNetwork : []).filter((item) => asArray(item.targetsInHouse).length > 0);
  const atmakaraka = chart.atmakaraka;
  const synastry = chart.synastry;
  const partner = chart.partner;
  const sav = chart.ashtakavarga;
  const gochara = chart.gochara;
  const doshas = chart.doshas;
  const rawRec = asRecord(chart);
  const panchanga = asRecord(rawRec?.panchanga);
  const shadbala = rawRec?.shadbala;
  const grahaYuddha = rawRec?.grahaYuddha;
  const rawInput = asRecord(asRecord(chart)?.input);
  const name1 = asString(asRecord(rawInput?.birth)?.name)?.trim() || personName?.trim() || undefined;
  const name2 = asString(asRecord(rawInput?.birth2)?.name)?.trim() || undefined;
  const vedicTitle = synastry
    ? (name1 && name2 ? `${name1} × ${name2} 的印度占星双盘`
      : name1 || name2 ? `${name1 ?? name2} 的印度占星双盘` : '印度占星双盘')
    : formatPersonalBoardTitle('印度占星 · Jyotish', name1, '印度占星');

  return <BoardShell className="vedic-board-shell" ariaLabel="印度占星">
    <BoardHeader title={vedicTitle} action={<BoardDensityToggle />}
      subtitle={asString(basis?.ayanamsaLabel)?.split('（')[0]} badges={[
        { text: '整宫制' },
        { text: `上升 ${asString(rawLagna.signZh) ?? ''}`, tone: 'accent' },
        { text: moonNak ? `月宿 ${asString(moonNak.suyaoZh) ?? ''}` : '', tone: 'good' },
        { text: activeVim ? `当前大运 ${asString(activeVim.maha) ?? ''}/${asString(activeVim.antar) ?? ''}` : '', tone: 'accent' },
      ]} />
    {chart.ephemerisNotices?.map(line => <p key={line} className="text-xs/relaxed">{line}</p>)}
    {chart.sandhi && <p className="text-xs/relaxed">{synastry ? '甲方校时：' : ''}{formatSandhiNotice(chart)}</p>}
    {partner?.sandhi && <p className="text-xs/relaxed">乙方校时：{formatSandhiNotice(partner)}</p>}
    {synastry && partner && <SynastryCard synastry={synastry} partner={partner} partnerName={name2} />}
    <div className="flex flex-wrap gap-2">
      <AstroChoices label="印度盘式切换" active={style} onSelect={setStyle}
        options={STYLES.map((option) => ({ ...option, data: { 'data-style': option.value } }))} />
      <AstroChoices label="分盘切换" active={varga} onSelect={setVarga}
        options={available.map((value) => ({ value, label: VARGA_LABELS[value], data: { 'data-varga': value } }))} />
    </div>
    <div className="vedic-layout grid min-w-0 items-start gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))]">
      <section className="vedic-wheel-card grid min-w-0 gap-2 rounded-lg border border-border bg-card p-2">
        <VedicWheel style={style} varga={varga} ascSign={ascSign} points={points} selectedHouse={selectedHouse} onSelect={selectHouse} />
        <div className="vedic-wheel-detail grid gap-1 rounded-md border border-border bg-muted p-2" aria-live="polite">
          <div className="vedic-wheel-detail-head flex items-center justify-between gap-[8px]"><strong>第 {selectedHouse} 宫 · {houseSign}座</strong><span className="board-chip">{VARGA_LABELS[varga]}</span></div>
          <div className="vedic-wheel-detail-text text-xs/relaxed text-content-secondary">
            {inHouse.length ? `宫内星曜：${inHouse.map((point) => `${point.zhName}${point.retrograde ? '℞' : ''}${point.isCombust ? '灼' : ''}`).join('、')}`
              : '本宫空宫，可参看本宫主星及对宫投射相位（Drishti）。'}
          </div>
        </div>
      </section>
      <div className="vedic-info-col grid min-w-0 content-start gap-2">
        <BoardMetaGrid items={[
          [partner ? (name1 || '甲方') + '出生' : '出生', savedSkyLabel(() =>
            chart.input?.birth && basis?.utcDateTime && formatSkyInstant(basis.utcDateTime, chart.input.birth))],
          [(name2 || '乙方') + '出生', savedSkyLabel(() =>
            chart.input?.birth2 && partner?.basis.utcDateTime && formatSkyInstant(partner.basis.utcDateTime, chart.input.birth2))],
          ['节入对照', savedSkyLabel(() => {
            const ingress = chart.shadbala?.sankrantiLords;
            if (!ingress || !chart.input?.birth || (simple && !ingress.fallback)) return;
            return ingressLordComparison(chart.shadbala.lords, ingress, chart.input.birth);
          })],
          ['灵魂星 AK', atmakaraka ? `${asString(atmakaraka.zhName) ?? ''}（${asString(atmakaraka.signZh) ?? ''} · D9 ${asString(atmakaraka.d9SignZh) ?? ''}）` : undefined],
          ['命中格局', activeYogas.map((item) => asString(item.zhName)).filter(Boolean).join(' · ') || '无重点大格'],
        ]} />
        <AstroSection title={<>九曜核心速览 <span className="board-chip is-accent">{VARGA_LABELS[varga]}</span></>}>
          <AstroTable rows={points} rowKey={(point) => point.key}
            rowClassName={(point) => point.positions[varga].house === selectedHouse ? 'bg-ring-soft' : undefined}
            columns={[
              ['星曜', (p) => <button type="button" className={CHOICE} aria-pressed={p.positions[varga].house === selectedHouse}
                onClick={() => selectHouse(p.positions[varga].house)}>{p.zhName}</button>],
              ['落位', (p) => {
                const { signZh, house } = p.positions[varga];
                return `${signZh}${varga === 'D1' ? ` ${p.degreeText}°` : ''} · ${house}宫`;
              }],
              ['月宿与状态', (p) => <BadgeList tags={[
                { text: p.nakSuyao && `${p.nakSuyao}·${p.pada}足` },
                { text: p.key !== 'lagna' && p.dignityZh, className: `wb-badge-${dignityBadgeTone(p.dignityState)}` },
                { text: p.retrograde && '逆' }, { text: p.isCombust && '灼', className: 'wb-badge-warn' },
              ].filter(({ text }) => text)} />],
            ]} />
        </AstroSection>
        {!simple && <TermChipsBar category="占星" items={['二十七宿', '九分盘', '大运Dasha', '上升点', '北交点', '南交点']} />}
      </div>
    </div>
    {dashas && <DashaCard dashas={dashas} />}
    {!simple && panchanga && <PanchangaCard data={panchanga} />}
    {!simple && (shadbala || asArray(grahaYuddha).length > 0) && <ShadbalaCard shadbala={shadbala} grahaYuddha={grahaYuddha} />}
    {!simple && sav && <SavCard data={sav} />}
    {!simple && (gochara || doshas) && (
      <div className={SPLIT}>
        {gochara && <GocharaCard data={gochara} paired={Boolean(partner)} personName={name1} />}
        {doshas && <DoshaCard data={doshas} paired={Boolean(partner)} personName={name1} />}
      </div>
    )}
    <BoardDetailBar>
      <VedicDeepDetailTriggers chart={chart} />
      <BoardModalTrigger label="九曜分盘与相位详情" title={`印度占星 ${available.join('/')} 与九曜相照详情`} badge={`${grahas.length}曜`}
        renderContent={() => <>
          <AstroTable rows={points} rowKey={(p) => p.key} columns={[
            ['星曜', (p) => p.zhName],
            ['D1', (p) => `第${p.positions.D1.house}宫 ${p.positions.D1.signZh} ${p.degreeText}°${p.dignityZh ? `（${p.dignityZh}）` : ''}`],
            ['月宿', (p) => p.nakSuyao ? `${p.nakSuyao} 第${p.pada}足` : '—'],
            ...available.slice(1).map((id) => [id, (p: PlacementRow) => `${p.positions[id].signZh}(${p.positions[id].house}宫)`] as const),
          ]} />
          {!!drishti.length && <AstroSection title="九曜投射相照（Drishti）">
            <DetailList items={drishti.map((r) => ({ description: asString(r.note) }))} />
          </AstroSection>}
        </>} />
      {!!detailedYogas.length && <BoardModalTrigger label="瑜伽格局" title="印度占星瑜伽格局与核验依据" badge={`${detailedYogas.length}项`}
        renderContent={() => <DetailList items={detailedYogas.map((r) => ({
          key: asString(r.id), title: `${asString(r.zhName)} · ${asString(r.sanskritName)}`,
          description: [asString(r.evidence), asString(r.interpretation), ...records(r.counterevidence).map((note) => asString(note.text))].filter(Boolean).join(' · '),
        }))} />} />}
    </BoardDetailBar>
  </BoardShell>;
}
