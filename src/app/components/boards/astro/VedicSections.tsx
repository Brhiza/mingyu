import { useState } from 'react';
import { ASHTAKAVARGA_PLANETS, gradeSavBindus, SAV_GRADE_LABELS } from '../../../../systems/vedic/ashtakavarga';
import { GRAHA_NAMES, VIMSHOTTARI_ORDER, type GrahaKey } from '../../../../systems/vedic/constants';
import { DAY_PER_DASHA_YEAR, visibleVimAntars } from '../../../../systems/vedic/dasha-intervals';
import { julianDayToRoundedTimestamp } from '../../../../systems/shared/julian-day';
import {
  DHAIYA_LABELS, KALA_SARPA_STATUS_LABELS, MANGALIK_SEVERITY_LABELS,
  SADE_SATI_LABELS, TRANSIT_OUTLOOK_LABELS, TRANSIT_WEIGHT_LABELS, vedicDoubleTransitEvidence,
} from '../../../../systems/vedic/dosha';
import type { MethodData } from '../shared/method-types';
import { BoardBadge, BoardMetaGrid } from '../shared/BoardShell';
import { asRecord, asString, records, strings } from '../shared/types';
import { CycleStrip } from '../shared/CycleStrip';
import { AstroPanel, CycleStats, STRIP, STRIP_BUTTON } from './AstroLayout';

export type VedicData = MethodData<'vedic'>;


function formatFriendlyUtcTime(raw?: string): string {
  if (!raw) return '—';
  const cleaned = raw.trim();
  const match = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?)(Z|[+-]\d{2}:?\d{2})?$/);
  if (!match) return cleaned.replace('T', ' ');
  const [, y, m, d, time, tz] = match;
  const tzNote = tz === 'Z' ? '（世界时）' : tz ? `（${tz}）` : '';
  return `${y}年${Number(m)}月${Number(d)}日 ${time}${tzNote}`;
}

function periodLabel(period?: { startIso: string; endIso: string } | null) {
  if (!period?.startIso || !period.endIso) return '';
  return `${period.startIso} 至 ${period.endIso}（UTC，不含终点）`;
}

function jdDate(jd: number) {
  return new Date(julianDayToRoundedTimestamp(jd)).toISOString();
}

function isValidJd(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 10_000_000;
}

export function DashaCard({ dashas }: { dashas: VedicData['dashas'] }) {
  const timeline = dashas.vimshottariTimeline;
  const [selection, setSelection] = useState<{ index: number; antar?: GrahaKey }>();
  if (!Array.isArray(timeline) || !timeline.length || !timeline.every((item) =>
    item && VIMSHOTTARI_ORDER.includes(item.lord) && asString(item.lordZh) &&
    asString(item.startYearMonth) && asString(item.endYearMonth) && isValidJd(item.startJd) && isValidJd(item.endJd))) return null;

  const activeIndex = timeline.findIndex((period) => period.isActive);
  const index = selection && timeline[selection.index] ? selection.index : Math.max(0, activeIndex);
  const maha = timeline[index];
  if (index === 0 && !isValidJd(dashas.firstMahaStartJd)) return null;
  const periods = [...visibleVimAntars(maha, index === 0 ? dashas.firstMahaStartJd : maha.startJd)];
  const currentLord = maha.isActive ? dashas.active?.vimshottari?.antarKey : undefined;
  const antar = periods.find(({ lord }) => index === selection?.index && lord === selection.antar)
    ?? periods.find(({ lord }) => lord === currentLord)
    ?? periods[0];
  if (!antar) return null;
  const antarName = GRAHA_NAMES[antar.lord].zh;
  const activeVim = dashas.active?.vimshottari;
  const activeYogini = dashas.active?.yogini;
  const activeAshtottari = dashas.active?.ashtottari;
  const yoginiTimeline = records((dashas as unknown as { yoginiTimeline?: unknown }).yoginiTimeline);
  const activeYoginiRow = yoginiTimeline.find((item) => item.isActive) ?? yoginiTimeline[0];
  const stats: Array<[string, string, string]> = [
    ['选中大运', `${maha.lordZh}大运`, `${periodLabel(maha)}（${maha.years}年）`],
    ['选中中运', `${antarName}中运`, periodLabel({ startIso: jdDate(antar.startJd), endIso: jdDate(antar.endJd) })],
    ['中运时长', `${((antar.endJd - antar.startJd) / DAY_PER_DASHA_YEAR).toFixed(2)} 年`, antar.lord === currentLord ? '参考时刻所在中运' : ''],
    ...(activeVim?.pratyantar ? [[
      '参考小运 / 细限',
      `${asString(activeVim.pratyantar) ?? ''}${activeVim.sookshma ? ` / ${asString(activeVim.sookshma)}` : ''}`,
      [periodLabel(activeVim.pratyantarPeriod), periodLabel(activeVim.sookshmaPeriod)].filter(Boolean).join(' / '),
    ] as [string, string, string]] : []),
    ...(activeYogini ? [[
      'Yogini 女神大运',
      `${asString(activeYogini.maha) ?? asString(activeYoginiRow?.yogini) ?? ''}${activeYogini.antar ? ` / ${asString(activeYogini.antar)}` : ''}`,
      periodLabel(activeYogini.antarPeriod ?? activeYogini.mahaPeriod),
    ] as [string, string, string]] : []),
    ...(activeAshtottari && activeAshtottari.applicable ? [[
      'Ashtottari 108 运',
      `${asString(activeAshtottari.maha) ?? ''}${activeAshtottari.antar ? ` / ${asString(activeAshtottari.antar)}` : ''}`,
      periodLabel(activeAshtottari.antarPeriod ?? activeAshtottari.mahaPeriod),
    ] as [string, string, string]] : []),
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

export function SavCard({ data }: { data: VedicData['ashtakavarga'] }) {
  const [index, setIndex] = useState(0);
  const hasHouseValues = (values: unknown) => Array.isArray(values) && values.length === 12 && values.every(Number.isInteger);
  if (!Number.isFinite(data.grandTotal) || !hasHouseValues(data.savByHouse) ||
    !ASHTAKAVARGA_PLANETS.every((key) => hasHouseValues(data.bavByHouse?.[key]))) return null;
  const score = data.savByHouse[index];
  const shodhya = asRecord((data as unknown as Record<string, unknown>).shodhyaPinda);
  const shodhyaTotal = shodhya && typeof shodhya.totalShodhyaPinda === 'number' ? shodhya.totalShodhyaPinda : undefined;
  return <AstroPanel aria-label="八分盘吉点" heading={<>八分盘吉点 · 总计 {data.grandTotal}{shodhyaTotal !== undefined ? ` · Shodhya Pinda ${shodhyaTotal}` : ''}</>} headClassName="vedic-card-head">
    <div className="vedic-sav-grid grid grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))] gap-1" role="group" aria-label="选择单星吉点宫位">
      {data.savByHouse.map((value, i) => (
        <button type="button" key={i} aria-pressed={i === index} onClick={() => setIndex(i)}
          className={`vedic-sav-btn is-${value >= 28 ? 'good' : value < 25 ? 'warn' : 'neutral'}${i === index ? ' is-selected' : ''} cursor-pointer rounded-md border border-border bg-muted px-2 py-1 text-left text-xs tabular-nums whitespace-nowrap hover:bg-hover aria-pressed:bg-ring-soft aria-pressed:border-border-contrast`}>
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

export function GocharaCard({ data, paired, personName }: { data: VedicData['gochara']; paired: boolean; personName?: string }) {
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
  const doubleTargets = vedicDoubleTransitEvidence(dasha);
  const synergy = jupiter.vedhaActive && dasha.dashaTransitSynergy !== 'none'
    ? '阻滞削弱联动' : dasha.dashaTransitSynergy === 'strong_auspicious' ? '联动支持较强' : '';
  const outlook = jupiter.effectiveOutlook ?? (jupiter.vedhaActive ? 'mixed' : jupiter.outlook);
  return <AstroPanel heading={<>{paired ? (personName || '甲方') : ''}土星与木星过境</>} headClassName="vedic-card-head" badge={<BoardBadge tone={saturn.sadeSatiPhase || saturn.dhaiyaType ? 'warn' : 'neutral'}>{saturnStage}</BoardBadge>}>
    <div className="vedic-time-note text-xs/relaxed text-muted-foreground">参考时刻：{formatFriendlyUtcTime(data.referenceTime)}</div>
    <BoardMetaGrid items={[
      ['土星过境', `${position(saturn)} · ${weight(saturn)}`],
      ['木星过境', `${position(jupiter)} · ${TRANSIT_OUTLOOK_LABELS[outlook]} · ${weight(jupiter)}`],
      ['木星过境阻滞', jupiter.vedhaActive ? `第${jupiter.vedhaHouse}宫见${vedha}` : undefined],
      ['大运联动', dasha.lord ? [
        GRAHA_NAMES[dasha.lord].zh,
        dasha.natalActivation ? (dasha.aspectFromJupiter === 1 ? '过境木星同宫' : `过境木星第${dasha.aspectFromJupiter}宫相位`) : '大运主星未受木星照临',
        synergy,
      ].filter(Boolean).join(' · ') : undefined],
      ['双重过境', doubleTargets.length ? '木土同时照临' + doubleTargets.join('、') : undefined],
    ]} />
  </AstroPanel>;
}

export function DoshaCard({ data, paired, personName }: { data: VedicData['doshas']; paired: boolean; personName?: string }) {
  const { manglik, kalaSarpa } = data;
  if (!manglik || !kalaSarpa || !Object.hasOwn(MANGALIK_SEVERITY_LABELS, manglik.effectiveSeverity) ||
    !Object.hasOwn(KALA_SARPA_STATUS_LABELS, kalaSarpa.status) || !Array.isArray(manglik.exemptions)) return null;
  return <AstroPanel heading={<>{paired ? (personName || '甲方') : ''}本命煞格</>} headClassName="vedic-card-head">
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

export function SynastryCard({ synastry, partner, partnerName }: {
  synastry: NonNullable<VedicData['synastry']>;
  partner: NonNullable<VedicData['partner']>;
  partnerName?: string;
}) {
  const moon = partner.grahas?.moon;
  if (!moon?.nakshatra || !partner.lagna || !Array.isArray(synastry.kootas) ||
      !Array.isArray(synastry.warnings) || !Array.isArray(synastry.cancellationReasons)) return null;
  const { totalScore, maxScore, grade, kootas, manglikSummary, cancellationReasons, warnings } = synastry;
  const isWarn = warnings.includes(manglikSummary);
  const partnerLabel = partnerName || '乙方';
  return <AstroPanel heading={<>八部合婚 · {totalScore}/{maxScore} 分</>} headClassName="vedic-card-head" badge={<BoardBadge tone="accent">{grade}</BoardBadge>}>
    <div className="vedic-time-note text-xs/relaxed text-muted-foreground">{partnerLabel}上升 {partner.lagna.signZh} · 月亮 {moon.signZh} · {moon.nakshatra.zhCN}第{moon.nakshatra.pada}足</div>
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
        <span className="board-chip is-accent" key={index}>{partnerLabel}火星煞豁免 · {asString(item.label)}</span>
      ))}
      {strings(cancellationReasons).filter((reason) => reason !== manglikSummary).map((text) => <span key={text} className="board-chip">{text}</span>)}
      {strings(warnings).filter((warning) => warning !== manglikSummary).map((text) => <BoardBadge key={text} tone="warn">{text}</BoardBadge>)}
    </div>
  </AstroPanel>;
}
