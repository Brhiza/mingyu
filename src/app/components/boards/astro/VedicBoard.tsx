import { useState } from 'react';
import type { calculateVedicData } from '../../../../systems/vedic';
import { ASHTAKAVARGA_PLANETS, gradeSavBindus, SAV_GRADE_LABELS } from '../../../../systems/vedic/ashtakavarga';
import { GRAHA_NAMES, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, type GrahaKey } from '../../../../systems/vedic/constants';
import {
  DHAIYA_LABELS, KALA_SARPA_STATUS_LABELS, MANGALIK_SEVERITY_LABELS,
  SADE_SATI_LABELS, TRANSIT_OUTLOOK_LABELS, TRANSIT_WEIGHT_LABELS,
} from '../../../../systems/vedic/dosha';
import { BoardDetailBar, BoardModalTrigger, TermChipsBar } from '../shared/BoardPrimitives';
import { BoardBadge, BoardHeader, BoardMetaGrid, BoardShell } from '../shared/BoardShell';
import { asArray, asNumber, asRecord, asString, records, strings, type BoardComponentProps, type UnknownRecord } from '../shared/types';
import { BadgeList, DetailList } from '../shared/BoardLayout';
import { AstroChoices, AstroPanel, AstroSection, AstroTable, CHOICE, CycleStats, SPLIT, STRIP, STRIP_BUTTON } from './AstroLayout';
import { readBoardData } from './board-utils';
import { CycleStrip } from '../shared/CycleStrip';
import { svgButton } from '../shared/WheelSvg';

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
    signDeg: asNumber(rec.signDeg) ?? 0, nakSuyao: asString(nak?.suyaoZh) ?? '', pada: asNumber(nak?.pada) ?? 1,
    dignityZh: asString(rec.dignityZh) ?? '', dignityState: asString(rec.dignityState) ?? 'neutral',
    retrograde: Boolean(rec.retrograde), isCombust: Boolean(rec.isCombust),
  };
}
type PlacementRow = ReturnType<typeof parsePlacement>;

function formatFriendlyUtcTime(raw?: string): string {
  if (!raw) return '—';
  const cleaned = raw.trim();
  const match = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::\d{2})?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/);
  if (!match) return cleaned.replace('T', ' ');
  const [, y, m, d, hh, mm, tz] = match;
  const tzNote = tz === 'Z' ? '（世界时）' : tz ? `（${tz}）` : '';
  return `${y}年${Number(m)}月${Number(d)}日 ${hh}:${mm}${tzNote}`;
}

function dignityBadgeTone(state: string): 'good' | 'warn' | 'neutral' {
  if (state === 'exalted' || state === 'own' || state === 'moolatrikona' || state === 'vargottama') return 'good';
  if (state === 'debilitated' || state === 'enemy') return 'warn';
  return 'neutral';
}

type VedicData = Awaited<ReturnType<typeof calculateVedicData>>;

function buildVimshottariAntardashas(mahaLord: GrahaKey, mahaStartJd: number) {
  const startIndex = VIMSHOTTARI_ORDER.indexOf(mahaLord);
  const mahaYears = VIMSHOTTARI_YEARS[mahaLord];
  let startJd = mahaStartJd;
  return Array.from({ length: VIMSHOTTARI_ORDER.length }, (_, index) => {
    const lord = VIMSHOTTARI_ORDER[(startIndex + index) % VIMSHOTTARI_ORDER.length]!;
    const years = mahaYears * (VIMSHOTTARI_YEARS[lord] / 120);
    const endJd = startJd + years * 365.25;
    const period = { lord, startJd, endJd, years };
    startJd = endJd;
    return period;
  });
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

function jdDate(jd: number) {
  return new Date(Math.round((jd - 2_440_587.5) * 86_400_000)).toISOString().slice(0, 10);
}

function isValidJd(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 10_000_000;
}

function DashaCard({ dashas }: { dashas: VedicData['dashas'] }) {
  const timeline = dashas.vimshottariTimeline;
  const [selection, setSelection] = useState<{ index: number; antar?: GrahaKey }>();
  if (!Array.isArray(timeline) || !timeline.length || !timeline.every((item) =>
    item && VIMSHOTTARI_ORDER.includes(item.lord) && asString(item.lordZh) &&
    asString(item.startYearMonth) && asString(item.endYearMonth) && isValidJd(item.startJd) && isValidJd(item.endJd))) return null;

  const activeIndex = timeline.findIndex((period) => period.isActive);
  const index = selection && timeline[selection.index] ? selection.index : Math.max(0, activeIndex);
  const maha = timeline[index];
  const firstStart = isValidJd(dashas.firstMahaStartJd) ? dashas.firstMahaStartJd : maha.endJd - VIMSHOTTARI_YEARS[maha.lord] * 365.25;
  const start = index === 0 ? firstStart : maha.startJd;
  const periods = buildVimshottariAntardashas(maha.lord, start);
  const currentLord = maha.isActive ? dashas.active?.vimshottari?.antarKey : undefined;
  const antar = periods.find(({ lord }) => index === selection?.index && lord === selection.antar)
    ?? periods.find(({ lord }) => lord === currentLord)
    ?? periods[0];
  const antarName = GRAHA_NAMES[antar.lord].zh;
  const stats: Array<[string, string, string]> = [
    ['选中大运', `${maha.lordZh}大运`, `${maha.startYearMonth} 至 ${maha.endYearMonth}（${maha.years}年）`],
    ['选中中运', `${antarName}中运`, `${jdDate(antar.startJd)} 至 ${jdDate(antar.endJd)}`],
    ['中运时长', `${antar.years.toFixed(2)} 年`, antar.lord === currentLord ? '当前正在运行中' : ''],
  ];
  const choice = (name: string, range: string, current: boolean) => <>
    <strong>{name}</strong><small className="text-muted-foreground">{range}</small>{current && <small>当前</small>}
  </>;
  return <AstroPanel aria-label="月宿大运与中运" heading="月宿大运与中运" headClassName="items-baseline" badge={<span className="board-chip">{maha.lordZh}大运 · {antarName}中运</span>}>
    <div className="text-xs font-semibold text-muted-foreground">百廿大运（点击切换对应中运）</div>
    <CycleStrip className={STRIP} buttonClassName={STRIP_BUTTON} label="大运"
      active={index} layoutKey={timeline} onSelect={(value) => setSelection({ index: value })}
      choices={timeline.map((period, value) => ({ value, current: period.isActive,
        content: choice(period.lordZh, `${period.startYearMonth.slice(0, 4)}–${period.endYearMonth.slice(0, 4)}`, period.isActive),
      }))} />
    <div className="text-xs font-semibold text-muted-foreground">对应中运区间</div>
    <CycleStrip className={STRIP} buttonClassName={STRIP_BUTTON} label="中运"
      active={antar.lord} layoutKey={timeline} selectionKey={selection} onSelect={(lord) => setSelection({ index, antar: lord })}
      choices={periods.map(({ lord, startJd }) => ({ value: lord, current: lord === currentLord,
        content: choice(GRAHA_NAMES[lord].zh, `${jdDate(startJd).slice(0, 7)}起`, lord === currentLord),
      }))} />
    <CycleStats stats={stats} />
  </AstroPanel>;
}

function SavCard({ data }: { data: VedicData['ashtakavarga'] }) {
  const [index, setIndex] = useState(0);
  const hasHouseValues = (values: unknown) => Array.isArray(values) && values.length === 12 && values.every(Number.isInteger);
  if (!Number.isFinite(data.grandTotal) || !hasHouseValues(data.savByHouse) ||
    !ASHTAKAVARGA_PLANETS.every((key) => hasHouseValues(data.bavByHouse?.[key]))) return null;
  const score = data.savByHouse[index];
  return <AstroPanel aria-label="八分盘吉点" heading={<>八分盘吉点 · 总计 {data.grandTotal}</>} headClassName="vedic-card-head">
    <div className="vedic-sav-grid grid grid-cols-[repeat(auto-fit,minmax(6rem,1fr))] gap-1" role="group" aria-label="选择单星吉点宫位">
      {data.savByHouse.map((value, i) => (
        <button type="button" key={i} aria-pressed={i === index} onClick={() => setIndex(i)}
          className={`vedic-sav-btn is-${value >= 28 ? 'good' : value < 25 ? 'warn' : 'neutral'}${i === index ? ' is-selected' : ''} cursor-pointer rounded-md border border-border bg-muted px-2 py-1 text-xs hover:bg-hover aria-pressed:bg-ring-soft aria-pressed:border-border-contrast`}>
          {i + 1}宫 · {value}点 · {SAV_GRADE_LABELS[gradeSavBindus(value)]}
        </button>
      ))}
    </div>
    <div className="vedic-sav-detail grid gap-1 rounded-md bg-muted p-2 text-sm" aria-live="polite">
      <strong>第 {index + 1} 宫单星吉点分布（SAV {score} 点 · {SAV_GRADE_LABELS[gradeSavBindus(score)]}）</strong>
      <div className="vedic-sav-chips flex flex-wrap gap-1">
        {ASHTAKAVARGA_PLANETS.map((key) => {
          const value = data.bavByHouse[key][index];
          return <span className={`board-chip ${value >= 5 ? 'is-good' : value <= 2 ? 'is-warn' : ''}`} key={key}>{GRAHA_NAMES[key].zh} {value}</span>;
        })}
      </div>
    </div>
  </AstroPanel>;
}

function GocharaCard({ data, paired }: { data: VedicData['gochara']; paired: boolean }) {
  const { saturn, jupiter, dasha } = data;
  if (!asString(saturn?.signZh) || !asString(jupiter?.signZh) || !asRecord(dasha) || !asString(data.referenceTime) ||
      (dasha.lord && !Object.hasOwn(GRAHA_NAMES, dasha.lord))) return null;
  const saturnStage = saturn.sadeSatiPhase
    ? `土星七年半期 · ${SADE_SATI_LABELS[saturn.sadeSatiPhase]}`
    : saturn.dhaiyaType ? DHAIYA_LABELS[saturn.dhaiyaType]
    : saturn.beneficFromMoon ? '土星月宫吉位' : '土星常规过境';
  const weight = (planet: typeof saturn | typeof jupiter) =>
    `单星吉点 ${planet.bavBindus} · 总吉点 ${planet.savBindus} · ${TRANSIT_WEIGHT_LABELS[planet.weight]}`;
  const position = (planet: typeof saturn | typeof jupiter) =>
    `${planet.signZh} · 月亮起第${planet.houseFromMoon}宫 · 上升起第${planet.houseFromLagna}宫`;
  const vedha = strings(jupiter.vedhaPlanets).map((key) => GRAHA_NAMES[key as GrahaKey]?.zh ?? key).join('、');
  const synergy = jupiter.vedhaActive && dasha.dashaTransitSynergy !== 'none'
    ? '阻滞削弱联动' : dasha.dashaTransitSynergy === 'strong_auspicious' ? '联动支持较强' : '';
  const outlook = jupiter.effectiveOutlook ?? (jupiter.vedhaActive ? 'mixed' : jupiter.outlook);
  return <AstroPanel heading={<>{paired ? '甲方' : ''}土星与木星过境</>} headClassName="vedic-card-head" badge={<BoardBadge tone={saturn.sadeSatiPhase || saturn.dhaiyaType ? 'warn' : 'neutral'}>{saturnStage}</BoardBadge>}>
    <div className="vedic-time-note text-xs/relaxed text-muted-foreground">参考时刻：{formatFriendlyUtcTime(data.referenceTime)}</div>
    <BoardMetaGrid items={[
      ['土星过境', `${position(saturn)} · ${weight(saturn)}`],
      ['木星过境', `${position(jupiter)} · ${TRANSIT_OUTLOOK_LABELS[outlook]} · ${weight(jupiter)}`],
      ['木星过境阻滞', jupiter.vedhaActive ? `第${jupiter.vedhaHouse}宫见${vedha}` : undefined],
      ['大运联动', dasha.lord ? [
        GRAHA_NAMES[dasha.lord].zh,
        dasha.natalActivation ? (dasha.aspectFromJupiter === 1 ? '过境木星同宫' : `过境木星第${dasha.aspectFromJupiter}宫相位`) : '本命未受木星照临',
        dasha.doubleTransit ? '双星过境同宫或对望' : '',
        synergy,
      ].filter(Boolean).join(' · ') : undefined],
    ]} />
  </AstroPanel>;
}

function DoshaCard({ data, paired }: { data: VedicData['doshas']; paired: boolean }) {
  const { manglik, kalaSarpa } = data;
  if (!manglik || !kalaSarpa || !Object.hasOwn(MANGALIK_SEVERITY_LABELS, manglik.effectiveSeverity) ||
    !Object.hasOwn(KALA_SARPA_STATUS_LABELS, kalaSarpa.status) || !Array.isArray(manglik.exemptions)) return null;
  return <AstroPanel heading={<>{paired ? '甲方' : ''}本命煞格</>} headClassName="vedic-card-head">
    <div className="wb-chip-wrap">
      <BoardBadge tone={manglik.effectiveSeverity === 'cancelled' ? 'good' : manglik.rawManglik ? 'warn' : 'neutral'}>
        火星煞 · {MANGALIK_SEVERITY_LABELS[manglik.effectiveSeverity]}
      </BoardBadge>
      <BoardBadge tone={kalaSarpa.status === 'none' ? 'neutral' : 'warn'}>
        蛇局 · {KALA_SARPA_STATUS_LABELS[kalaSarpa.status]}{kalaSarpa.typeNameZh ? ` · ${kalaSarpa.typeNameZh}` : ''}
      </BoardBadge>
    </div>
    {manglik.exemptions.length > 0 && (
      <div className="vedic-exemption-list flex flex-wrap gap-1">
        {manglik.exemptions.map((item, index) => item && (
          <span className="board-chip is-accent" key={index}>{item.effect ? MANGALIK_SEVERITY_LABELS[item.effect] : '原判依据'} · {item.label}</span>
        ))}
      </div>
    )}
  </AstroPanel>;
}

function SynastryCard({ synastry, partner }: {
  synastry: NonNullable<VedicData['synastry']>;
  partner: NonNullable<VedicData['partner']>;
}) {
  const moon = partner.grahas?.moon;
  if (!moon?.nakshatra || !partner.lagna || !Array.isArray(synastry.kootas) ||
      !Array.isArray(synastry.warnings) || !Array.isArray(synastry.cancellationReasons)) return null;
  const { totalScore, maxScore, grade, kootas, manglikSummary, cancellationReasons, warnings } = synastry;
  const isWarn = warnings.includes(manglikSummary);
  return <AstroPanel heading={<>八部合婚 · {totalScore}/{maxScore} 分</>} headClassName="vedic-card-head" badge={<BoardBadge tone="accent">{grade}</BoardBadge>}>
    <div className="vedic-time-note text-xs/relaxed text-muted-foreground">乙方上升 {partner.lagna.signZh} · 月亮 {moon.signZh} · {moon.nakshatra.zhCN}第{moon.nakshatra.pada}足</div>
    <div className="vedic-synastry-meters grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-2">
      {kootas.map((item, index) => item && (
        <div className="vedic-koota-item grid gap-1 text-xs" key={index}>
          <div className="vedic-koota-row flex justify-between gap-[6px]"><span>{item.label}</span><strong>{item.score}/{item.maxScore}</strong></div>
          <progress className="vedic-koota-bar h-1.5 w-full accent-primary" aria-label={item.label} max={item.maxScore} value={item.score} />
        </div>
      ))}
    </div>
    <div className="wb-chip-wrap">
      <BoardBadge tone={isWarn ? 'warn' : synastry.mutual_manglik_cancellation ? 'good' : 'neutral'}>{manglikSummary}</BoardBadge>
      {records(partner.doshas?.manglik?.exemptions).map((item, index) => (
        <span className="board-chip is-accent" key={index}>乙方火星煞豁免 · {asString(item.label)}</span>
      ))}
      {strings(cancellationReasons).filter((reason) => reason !== manglikSummary).map((text) => <span key={text} className="board-chip">{text}</span>)}
      {strings(warnings).filter((warning) => warning !== manglikSummary).map((text) => <BoardBadge key={text} tone="warn">{text}</BoardBadge>)}
    </div>
  </AstroPanel>;
}

export function VedicBoard({ method, data, result }: BoardComponentProps) {
  const [style, setStyle] = useState<VedicStyle>('north');
  const [requestedVarga, setVarga] = useState<VedicVarga>('D1');
  const [selectedHouse, selectHouse] = useState(1);
  const chart = readBoardData({ method, data, result });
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
  const ascSign = lagna.positions[varga].signIndex;
  const houseSign = SIGN_SHORT[(ascSign + selectedHouse - 1) % 12];
  const inHouse = points.filter((point) => point.positions[varga].house === selectedHouse);
  const basis = asRecord(chart.basis);
  const dashas = asRecord(chart.dashas);
  const moonNak = asRecord(dashas?.birthMoonNakshatra);
  const activeVim = asRecord(asRecord(dashas?.active)?.vimshottari);
  const yogas = records(asRecord(chart.yogas)?.verifiedList);
  const activeYogas = yogas.filter((item) => item.present);
  const detailedYogas = yogas.filter((item) => item.present || item.status === 'suppressed');
  const drishti = records(chart.drishtiNetwork).filter((item) => asArray(item.targetsInHouse).length > 0);
  const atmakaraka = asRecord(chart.atmakaraka);
  const synastry = asRecord(chart.synastry) as VedicData['synastry'] | undefined;
  const partner = asRecord(chart.partner) as VedicData['partner'] | undefined;
  const sav = asRecord(chart.ashtakavarga) as VedicData['ashtakavarga'] | undefined;
  const gochara = asRecord(chart.gochara) as VedicData['gochara'] | undefined;
  const doshas = asRecord(chart.doshas) as VedicData['doshas'] | undefined;

  return <BoardShell className="vedic-board-shell" ariaLabel="印度占星">
    <BoardHeader title={synastry ? '印度占星双盘' : '印度占星 · Jyotish'}
      subtitle={asString(basis?.ayanamsaLabel)?.split('（')[0]} badges={[
        { text: '整宫制' },
        { text: `上升 ${asString(rawLagna.signZh) ?? ''}`, tone: 'accent' },
        { text: moonNak ? `月宿 ${asString(moonNak.suyaoZh) ?? ''}` : '', tone: 'good' },
        { text: activeVim ? `当前大运 ${asString(activeVim.maha) ?? ''}/${asString(activeVim.antar) ?? ''}` : '', tone: 'accent' },
      ]} />
    {synastry && partner && <SynastryCard synastry={synastry} partner={partner} />}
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
                return `${signZh}${varga === 'D1' ? ` ${p.signDeg.toFixed(1)}°` : ''} · ${house}宫`;
              }],
              ['月宿与状态', (p) => <BadgeList tags={[
                { text: p.nakSuyao && `${p.nakSuyao}·${p.pada}足` },
                { text: p.key !== 'lagna' && p.dignityZh, className: `wb-badge-${dignityBadgeTone(p.dignityState)}` },
                { text: p.retrograde && '逆' }, { text: p.isCombust && '灼', className: 'wb-badge-warn' },
              ].filter(({ text }) => text)} />],
            ]} />
        </AstroSection>
        <TermChipsBar category="占星" items={['二十七宿', '九分盘', '大运Dasha', '上升点', '北交点', '南交点']} />
      </div>
    </div>
    {dashas && <DashaCard dashas={dashas as VedicData['dashas']} />}
    {sav && <SavCard data={sav} />}
    {(gochara || doshas) && (
      <div className={SPLIT}>
        {gochara && <GocharaCard data={gochara} paired={Boolean(partner)} />}
        {doshas && <DoshaCard data={doshas} paired={Boolean(partner)} />}
      </div>
    )}
    <BoardDetailBar>
      <BoardModalTrigger label="九曜分盘与相位详情" title={`印度占星 ${available.join('/')} 与九曜相照详情`} badge={`${grahas.length}曜`}
        renderContent={() => <>
          <AstroTable rows={points} rowKey={(p) => p.key} columns={[
            ['星曜', (p) => p.zhName],
            ['D1', (p) => `第${p.positions.D1.house}宫 ${p.positions.D1.signZh} ${p.signDeg.toFixed(1)}°${p.dignityZh ? `（${p.dignityZh}）` : ''}`],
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
