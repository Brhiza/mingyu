import { useId, useState } from 'react';
import {
  type calculateSuyaoData, calculateSuyaoMonthFlow, calculateSuyaoYearFlow, evaluateSanKuWithRyohan,
  LUNAR_MONTH_MANSION_IDX, SANJIU_POLARITY_LABELS, SUYAO_27_MANSIONS,
} from '../../../../systems/suyao';
import { TRADITIONAL_MANSIONS_28, type TraditionalMansion } from '../../../../systems/suyao/mansions28';
import { TermChipsBar } from '../shared/BoardPrimitives';
import { BoardBadge, BoardHeader, BoardMetaGrid, BoardShell } from '../shared/BoardShell';
import { buildArcPath, buildWedgePath, polarXY, svgButton, WheelRings } from '../shared/WheelSvg';
import { readFields, asNumber, asRecord, asString, strings, type BoardComponentProps, type UnknownRecord } from '../shared/types';
import { TagList } from '../shared/BoardLayout';
import { AstroChoices, AstroPanel, CycleStats, STRIP, STRIP_BUTTON } from './AstroLayout';
import { readBoardData } from './board-utils';
import { CycleStrip } from '../shared/CycleStrip';

const SUYAO_MODES = [['27', '二十七宿 · 宿曜三九'], ['28', '二十八星宿 · 传统演禽']] as const;
const SANJIU_ROLES = ['命', '荣', '衰', '安', '危', '成', '坏', '友', '亲'] as const;

const QUADRANT_CLASS: Record<string, string> = {
  东方苍龙: 'east', 东方青龙: 'east', 北方玄武: 'north', 西方白虎: 'west', 南方朱雀: 'south',
};

function quadrantRanges(mansions: ReadonlyArray<{ quadrant: string }>) {
  const ranges: Array<{ cls: string; startIdx: number; endIdx: number }> = [];
  mansions.forEach(({ quadrant }, index) => {
    const cls = QUADRANT_CLASS[quadrant];
    const last = ranges.at(-1);
    if (last?.cls === cls) last.endIdx = index;
    else ranges.push({ cls, startIdx: index, endIdx: index });
  });
  return ranges;
}

const QUADRANT_RANGES = quadrantRanges(SUYAO_27_MANSIONS);
const QUADRANT28_RANGES = quadrantRanges(TRADITIONAL_MANSIONS_28);

function describeSanjiuStep(fromIndex27: number, targetIndex27: number): {
  shortChar: string;
  fullLabel: string;
} {
  const diff = (targetIndex27 - fromIndex27 + 27) % 27;
  if (diff === 0) return { shortChar: '命', fullLabel: '本命星（同宿）' };
  const dist = diff <= 8 ? '近距离' : diff <= 17 ? '中距离' : '远距离';
  if (diff === 9) return { shortChar: '业', fullLabel: `${dist} · 业胎（业宿）` };
  if (diff === 18) return { shortChar: '胎', fullLabel: `${dist} · 业胎（胎宿）` };
  const step = diff % 9;
  const char = SANJIU_ROLES[step] ?? '命';
  const pair =
    char === '荣' || char === '亲'
      ? '荣亲'
      : char === '友' || char === '衰'
        ? '友衰'
        : char === '安' || char === '坏'
          ? '安坏'
          : '危成';
  return { shortChar: char, fullLabel: `${dist} · ${pair}（${char}宿）` };
}

function polarityBadgeTone(polarity: keyof typeof SANJIU_POLARITY_LABELS): 'good' | 'bad' | 'neutral' {
  if (polarity === 'auspicious') return 'good';
  if (polarity === 'inauspicious' || polarity === 'extreme_inauspicious') return 'bad';
  return 'neutral';
}

type SuyaoData = Awaited<ReturnType<typeof calculateSuyaoData>>;
type Marker = { cls: string; index?: number; text: string; detail?: string };
type Mansion = { name: string; fullName: string; quadrant: string };
type WheelDetail = { subtitle: string; text: string; luck?: string };

interface MansionWheelSpec {
  ariaLabel: string;
  mansions: readonly Mansion[];
  quadrants: typeof QUADRANT_RANGES;
  selectedIndex: number;
  partnerIndex?: number;
  isTraditional?: boolean;
  center: readonly [string, string, string];
  markers: Marker[];
  role: (index: number) => string;
  detail: (index: number) => WheelDetail;
}

function getSuyaoWheel(person1: UnknownRecord, person2?: UnknownRecord, synastry?: UnknownRecord, targetDay?: UnknownRecord): MansionWheelSpec | undefined {
  const lunar = asRecord(person1.lunarMansion), natal = asNumber(lunar?.index27);
  if (natal === undefined || !SUYAO_27_MANSIONS[natal]) return;
  const sidereal = asNumber(asRecord(person1.siderealMansion)?.index27);
  const spouse = asRecord(person2?.lunarMansion), partner = asNumber(spouse?.index27);
  const birthDuty = asRecord(person1.dutyMansion), duty = asRecord(targetDay?.dutyMansion);
  const dutyIndex = (row?: UnknownRecord) => asNumber(row?.mergedIndex27) ?? asNumber(row?.index27);
  const activeDuty = dutyIndex(duty) ?? dutyIndex(birthDuty);
  const relation = person2 && asRecord(synastry?.lunarRelation);
  const name1 = asString(person1.name), name2 = asString(person2?.name) ?? '命主二';
  const dutyLabel = targetDay ? '目标值日宿' : '出生值日宿';
  const weekday = asString(asRecord(person1.weekday)?.yaoName) ?? '';

  return {
    ariaLabel: '宿曜二十七宿三九星宿盘', mansions: SUYAO_27_MANSIONS, quadrants: QUADRANT_RANGES,
    selectedIndex: natal, partnerIndex: partner,
    center: [
      relation ? asString(relation.relationType) ?? '关系' : asString(lunar?.fullName) ?? '',
      relation ? asString(relation.distance) ?? '三九关系' : `${asString(lunar?.quadrant) ?? ''} · ${asString(lunar?.category7) ?? ''}`,
      person2 ? `${asString(lunar?.name) ?? ''}宿 ↔ ${asString(spouse?.name) ?? ''}宿`
        : `${weekday}${birthDuty?.name28 ? ` · 值日${asString(birthDuty.name28)}` : ''}`,
    ],
    markers: [
      { index: natal, cls: 'is-natal', text: `${person2 ? name1 ?? '命主一' : '本命'}农历宿`, detail: `${name1 ?? '命主'}农历命宿` },
      { index: partner, cls: 'is-partner', text: `${name2}宿`, detail: `${name2}农历命宿` },
      { index: person2 ? undefined : sidereal, cls: 'is-sidereal', text: sidereal === natal ? '' : '恒星对照宿', detail: '恒星真宿' },
      { index: activeDuty, cls: 'is-duty', text: dutyLabel },
    ],
    role: (index) => describeSanjiuStep(natal, index).shortChar,
    detail: (index) => {
      const info = SUYAO_27_MANSIONS[index];
      return {
        subtitle: `${info.quadrant} · ${info.category7}宿 · 象意「${info.imageMetaphor}」`,
        text: `${person2 ? `相对${name1 ?? '命主一'}` : '三九秘法'}：${describeSanjiuStep(natal, index).fullLabel} · 印占对照 ${info.nakshatraSanskrit}`,
      };
    },
  };
}

function getMansions28Wheel(data: SuyaoData['mansions28'], people: Array<UnknownRecord | undefined>, dateLabel?: string): MansionWheelSpec {
  const pair = data.pair, duty = data.person1.duty, partner = data.person2?.duty.index28;
  const { sun, moon } = data.person1.astronomical;
  const name1 = asString(people[0]?.name) ?? (people[1] ? '甲方' : '命主');
  const name2 = asString(people[1]?.name) ?? '乙方';
  return {
    ariaLabel: '中国传统二十八星宿演禽盘', mansions: TRADITIONAL_MANSIONS_28, quadrants: QUADRANT28_RANGES,
    selectedIndex: duty.index28, partnerIndex: partner, isTraditional: true,
    center: [
      pair ? pair.quadrantRelation : duty.fullName,
      pair ? `禽${pair.animalRelation} · 七曜${pair.yaoRelation}` : `${duty.quadrant} · ${duty.luck}`,
      pair ? `${pair.person1.name}宿 ↔ ${pair.person2.name}宿` : `${duty.yaoName}${duty.planet} · 禽属${duty.animalElement}`,
    ],
    markers: [
      { index: duty.index28, cls: 'is-natal', text: `${people[1] ? name1 : '出生'}值日宿`, detail: `${name1}出生值日` },
      { index: partner, cls: 'is-partner', text: `${name2}值日宿`, detail: `${name2}出生值日` },
      ...([['is-sun', '太阳', sun], ['is-moon', '月亮', moon]] as const).map(([cls, name, point]) => {
        return { index: partner === undefined ? point.mansion.index28 : undefined, cls: String(cls),
          text: `${name}距星宿`, detail: `${name}距星（${point.degreeInMansion.toFixed(1)}°）` };
      }),
      { index: data.targetDuty.index28, cls: 'is-duty', text: dateLabel ? `${dateLabel}值日` : '参考日值日' },
    ],
    role: (index) => TRADITIONAL_MANSIONS_28[index].animal,
    detail: (index) => {
      const m = TRADITIONAL_MANSIONS_28[index];
      return { subtitle: `${m.quadrant} · ${m.yaoName}${m.planet} · 禽${m.animal}属${m.animalElement}`,
        text: `择日象意：${m.dateSelectionImage}`, luck: m.luck };
    },
  };
}

function MansionWheel({ spec }: { spec: MansionWheelSpec }) {
  const [selection, setSelection] = useState<number>();
  const selected = selection !== undefined && spec.mansions[selection] ? selection : spec.selectedIndex;
  const sector = spec.mansions[selected];
  const detail = spec.detail(selected);
  const center = 210;
  const rOut = 191;
  const rMid = 148;
  const rIn = 112;
  const rCore = 70;
  const step = 360 / spec.mansions.length;
  const point = (r: number, deg: number) => polarXY(center, center, r, deg);
  const [selfX, selfY] = point(rIn - 16, spec.selectedIndex * step);
  const [partnerX, partnerY] = point(rIn - 16, (spec.partnerIndex ?? spec.selectedIndex) * step);
  const traditional = spec.isTraditional ? ' is-28' : '';
  const gap = spec.isTraditional ? 1.1 : 1.2;
  const tags = spec.markers.filter(({ index }) => index === selected).map(({ text, detail }) => detail ?? text);
  if (spec.isTraditional && sector.name === '牛') tags.push('二十八宿含牛位');
  const [centerTop, centerMid, centerSub] = spec.center;

  return <section className="suyao-wheel-card grid min-w-0 gap-2 rounded-lg border border-border bg-card p-2">
    <svg className="suyao-wheel-svg mx-auto block h-auto w-full max-w-[440px]" viewBox="0 0 420 420" role="group" aria-label={spec.ariaLabel}>
      {spec.quadrants.map(({ cls, startIdx, endIdx }) => (
        <path key={cls} className={`suyao-quad-arc is-${cls} fill-none stroke-[5.5] [stroke-linecap:round] opacity-[0.85]`}
          d={buildArcPath(center, center, 200, startIdx * step - step / 2 + gap, (endIdx + 1) * step - step / 2 - gap)} />
      ))}
      <WheelRings cx={center} cy={center} prefix="suyao" rings={{ outer: rOut, mid: rMid, inner: rIn, core: rCore }} />
      {spec.partnerIndex !== undefined && spec.partnerIndex !== spec.selectedIndex && (
        <path d={`M ${selfX} ${selfY} Q ${center} ${center} ${partnerX} ${partnerY}`} className="suyao-synastry-chord fill-none stroke-(--accent) stroke-[1.5] [stroke-dasharray:4_3] opacity-[0.72]" />
      )}
      {spec.mansions.map(({ fullName, quadrant, name }, index) => {
        const markers = spec.markers.filter((marker) => marker.index === index && marker.text).map(({ cls }) => cls);
        const classes = spec.isTraditional ? markers.filter((cls) => cls !== 'is-sun' && cls !== 'is-moon') : markers;
        if (spec.isTraditional && name === '牛') classes.push('is-ox');
        const deg = index * step;
        const start = deg - step / 2;
        const end = deg + step / 2;
        const [x1, y1] = point(rIn, start);
        const [x2, y2] = point(rOut, start);
        const [labelX, labelY] = point((rOut + rMid) / 2, deg);
        const [roleX, roleY] = point((rMid + rIn) / 2, deg);
        return <g key={index} className={['suyao-sector', ...classes, selected === index ? 'is-selected' : ''].join(' ')}
          {...svgButton(`${fullName}（${quadrant}）`, selected === index, () => setSelection(index))}>
          <path d={buildWedgePath(center, center, rIn, rOut, start, end)} className="suyao-sector-wedge" />
          <line x1={x1} y1={y1} x2={x2} y2={y2} className="suyao-spoke stroke-(--border-soft) stroke-[0.75]" />
          <text x={labelX} y={labelY} textAnchor="middle" dominantBaseline="central"
            className={`suyao-mansion-name${traditional} is-${QUADRANT_CLASS[quadrant]} fill-(--text-strong)`}>{name}</text>
          <text x={roleX} y={roleY} textAnchor="middle" dominantBaseline="central"
            className={`suyao-role-char${traditional}${index === spec.selectedIndex ? ' is-self' : ''} fill-(--text-muted)`}>{spec.role(index)}</text>
          {markers.map((cls, marker) => {
            const [x, y] = point(rIn - 8, deg + (marker - (markers.length - 1) / 2) * 3.5);
            return <circle key={cls} cx={x} cy={y} r={markers.length > 2 ? 3.4 : 4} className={`suyao-marker-dot ${cls}`} />;
          })}
        </g>;
      })}
      <g textAnchor="middle" dominantBaseline="central" pointerEvents="none">
        <text x={center} y={center - 16} className="suyao-core-title fill-(--text-strong)">{centerTop}</text>
        <text x={center} y={center + 4} className="suyao-core-sub fill-(--accent-strong)">{centerMid}</text>
        <text x={center} y={center + 22} className="suyao-core-meta fill-(--text-muted)">{centerSub}</text>
      </g>
    </svg>
    <div className="suyao-wheel-legend flex flex-wrap justify-center gap-2 text-xs text-content-secondary">
      {spec.markers.filter(({ index, text }) => index !== undefined && text).map(({ cls, text }) => <span key={cls} className="suyao-legend-item inline-flex items-center gap-1"><span className={`suyao-legend-dot ${cls} size-2 rounded-full bg-border`} />{text}</span>)}
    </div>
    <div className="suyao-wheel-detail grid gap-1 rounded-md border border-border bg-muted p-2" aria-live="polite">
      <div className="suyao-wheel-detail-head flex flex-wrap items-baseline justify-between gap-1 text-sm">
        <strong className="suyao-wheel-detail-title">{sector.fullName}</strong>
        {detail.luck && <span className={`suyao-luck-pill ${detail.luck === '吉' ? 'is-good' : 'is-bad'} wb-badge`}>{detail.luck}宿</span>}
        <span className="suyao-wheel-detail-sub text-xs/relaxed text-content-secondary">{detail.subtitle}</span>
      </div>
      {!!tags.length && <TagList className="wb-chip-wrap" tagClassName="board-chip"
        tags={tags.map((text, index) => ({ text, className: index === 0 ? 'is-accent' : undefined }))} />}
      <div className="suyao-wheel-detail-text text-xs/relaxed text-content-secondary">{detail.text}</div>
    </div>
  </section>;
}

function PersonCard({ person }: { person: UnknownRecord }) {
  const [lunar, sidereal, weekday, duty, lunarDate] = readFields(person, asRecord, 'lunarMansion', 'siderealMansion', 'weekday', 'dutyMansion', 'lunarDate');
  const lunarIdx = asNumber(lunar?.index27);
  const siderealIdx = asNumber(sidereal?.index27);
  const diff = lunarIdx !== undefined && siderealIdx !== undefined ? (siderealIdx - lunarIdx + 27) % 27 : undefined;
  const match = Boolean(person.dualCaliberMatch);
  const lunarText = lunarDate
    ? `农历${lunarDate.isLeapMonth ? '闰' : ''}${Math.abs(asNumber(lunarDate.rawMonth) ?? asNumber(lunarDate.effectiveMonth) ?? 0) || ''}月${asNumber(lunarDate.day) ?? ''}日`
    : undefined;
  const badge = match ? '农历与恒星同宿' : person.clockProvided === false
    ? '农历查表为主 · 恒星正午估算' : `农历查表为主 · 恒星差 ${diff === undefined ? 1 : Math.min(diff, 27 - diff)} 宿`;

  return <AstroPanel heading={<>{asString(person.name) ?? '命主'} · {asString(person.solarDate)}</>} headClassName="suyao-person-head items-baseline gap-1 text-sm" badge={<BoardBadge tone={match ? 'good' : 'neutral'}>{badge}</BoardBadge>}>
    <BoardMetaGrid items={[
      ['农历查表宿（主流）', lunar ? `${asString(lunar.fullName) ?? ''}（${asString(lunar.quadrant) ?? ''} · ${asString(lunar.category7) ?? ''}）` : undefined],
      ['恒星月亮真宿（对照）', sidereal ? `${asString(sidereal.fullName) ?? ''}（${asString(sidereal.nakshatraSanskrit) ?? ''} Pada ${asNumber(sidereal.pada) ?? ''}）` : undefined],
      ['本命七曜 / 出生值日', `${asString(weekday?.yaoName) ?? ''} · ${asString(duty?.name28) ?? ''}${duty?.isOxMansion ? `（归并${asString(duty.mergedName27) ?? ''}）` : ''}`],
      ['农历换算', lunarText],
      ['特殊日象', strings(person.specialDayTags).join('、')],
    ]} />
    {!match && <div className="suyao-caliber-note text-xs/relaxed text-muted-foreground">传统宿曜以农历查表宿为准；天文月亮因变速与闰月常差 1 宿，属正常口径差异。</div>}
  </AstroPanel>;
}

function isValidTiming(timing: SuyaoData['timing']) {
  return Number.isInteger(timing.year?.lunarYear) && Number.isInteger(timing.month?.lunarMonth) &&
    timing.month.lunarMonth >= 1 && timing.month.lunarMonth <= 12 &&
    asString(timing.month.mansion?.fullName) && asString(timing.month.relation?.relation) &&
    asString(timing.day?.mansion?.fullName) && asString(timing.day.relation?.polarity);
}

function SuyaoCycles({ timing, natalIndex }: { timing: SuyaoData['timing']; natalIndex: number }) {
  const referenceYear = timing.year.lunarYear;
  const referenceMonth = timing.month.lunarMonth;
  const cycleStart = referenceYear - ((referenceYear - 2009) % 28 + 28) % 28;
  const [pickedYear, setYear] = useState<number>();
  const [pickedMonth, setMonth] = useState<number>();
  const year = pickedYear !== undefined && pickedYear >= cycleStart && pickedYear < cycleStart + 28 ? pickedYear : referenceYear;
  const month = pickedMonth ?? referenceMonth;
  const isReference = year === referenceYear && month === referenceMonth;
  const yearFlow = calculateSuyaoYearFlow(year, natalIndex);
  const monthFlow = isReference ? timing.month : calculateSuyaoMonthFlow(year, month, natalIndex);
  const ryohan = monthFlow.ryohan;
  const dayRelation = isReference ? timing.day.relation : undefined;
  const ryohanText = ryohan ? `凌犯期：农历 ${ryohan.startLunarDay}–${ryohan.endLunarDay} 日，三九吉凶反转` : '本月无凌犯反转期';
  const stats = [
    { label: `${year} 流年值宿`, ...yearFlow },
    { label: `${monthFlow.isLeapMonth ? '闰' : ''}${month} 月值宿`, ...monthFlow },
  ];

  const choiceContent = (label: string, name: string, relation: typeof yearFlow.relation) => <>
    <small>{label}</small><strong>{name}</strong>
    <span className={`suyao-cycle-tag is-${polarityBadgeTone(relation.polarity)} text-xs`}>{relation.relation} · {relation.distanceTier}</span>
  </>;
  return <AstroPanel aria-label="三九流年流月" heading="三九流年流月" headClassName="items-baseline gap-1" badge={<span className="board-chip">{year}年 · {monthFlow.isLeapMonth ? '闰' : ''}{month}月{ryohan ? ' · 含凌犯' : ''}</span>}>
    <div className="text-xs text-muted-foreground">二十八年流年循环</div>
    <CycleStrip className={STRIP} buttonClassName={STRIP_BUTTON} label="选择农历流年"
      active={year} onSelect={setYear} choices={Array.from({ length: 28 }, (_, index) => {
        const value = cycleStart + index, flow = calculateSuyaoYearFlow(value, natalIndex);
        return { value, current: value === referenceYear, content: choiceContent(`${value}年`, flow.mansion.fullName, flow.relation) };
      })} />
    <div className="text-xs text-muted-foreground">农历十二月流月</div>
    <CycleStrip className={STRIP} buttonClassName={STRIP_BUTTON} label="选择农历流月"
      active={month} onSelect={setMonth} choices={LUNAR_MONTH_MANSION_IDX.map((mansionIndex, index) => ({
        value: index + 1, current: index + 1 === referenceMonth,
        content: choiceContent(`${index + 1}月`, SUYAO_27_MANSIONS[mansionIndex].fullName, evaluateSanKuWithRyohan(mansionIndex - natalIndex, false)),
      }))} />
    <CycleStats stats={[
      ...stats.map(({ label, mansion, relation }) => [
        label, `${mansion.fullName} · ${relation.relation}（${relation.distanceTier}）`,
        `${mansion.quadrant} · ${mansion.category7}宿 · ${SANJIU_POLARITY_LABELS[relation.polarity]}`,
      ] as const),
      [isReference ? '参考日与凌犯提示' : '凌犯期间提示', dayRelation
        ? `${timing.day.mansion.fullName} · ${SANJIU_POLARITY_LABELS[dayRelation.polarity]}`
        : ryohan ? `农历 ${ryohan.startLunarDay}–${ryohan.endLunarDay} 日凌犯` : '本月平稳无凌犯',
      ryohanText + (dayRelation?.rokugai ? `｜六害${dayRelation.rokugai}：${dayRelation.note}` : '')],
    ]} />
  </AstroPanel>;
}

function hasTraditionalWheel(data: SuyaoData['mansions28'], paired: boolean) {
  if (!asString(data.targetDuty?.fullName) || !TRADITIONAL_MANSIONS_28[data.targetDuty.index28] ||
      (paired && !data.person2) || (data.pair && (!data.pair.person1 || !data.pair.person2))) return false;
  return [data.person1, ...(data.person2 ? [data.person2] : [])].every((person) =>
    person?.duty && TRADITIONAL_MANSIONS_28[person.duty.index28] &&
    [person.astronomical?.sun, person.astronomical?.moon].every((point) =>
      point?.mansion && TRADITIONAL_MANSIONS_28[point.mansion.index28] && Number.isFinite(point.degreeInMansion)));
}

function TraditionalCards({ chart, people, dateLabel }: {
  chart: SuyaoData['mansions28']; people: Array<UnknownRecord | undefined>; dateLabel?: string;
}) {
  const { pair, targetDuty } = chart;
  const dutyText = (duty: TraditionalMansion) => `${duty.yaoName}（${duty.planet}）｜禽${duty.animal}属${duty.animalElement}`;
  const dutyBadge = (duty: TraditionalMansion) => ({
    text: `${duty.quadrant} · ${duty.luck}`, className: duty.luck === '吉' ? 'wb-badge-good' : 'wb-badge-warn',
  });
  const cards: Array<{ title: string; tag: ReturnType<typeof dutyBadge>; items: Array<[string, string]> }> = [
    ...(pair ? [{
      title: '双人演禽合参', tag: { text: `${pair.quadrantRelation} · 七曜${pair.yaoRelation}`, className: pair.yaoSupports ? 'wb-badge-good' : 'wb-badge-neutral' },
      items: [
        ['双方值日星宿', `${pair.person1.fullName} × ${pair.person2.fullName}`],
        ['演禽五行生克', `${pair.person1.animal}（${pair.person1.animalElement}）与 ${pair.person2.animal}（${pair.person2.animalElement}）：${pair.animalRelation}`],
        ['四象方位与七曜', `${pair.quadrantRelation}｜${pair.person1.yaoName}与${pair.person2.yaoName}：${pair.yaoRelation}`],
      ] as Array<[string, string]>,
    }] : []),
    ...[chart.person1, chart.person2].flatMap((person, index) => {
      if (!person) return [];
      const { astronomical: { sun, moon }, duty } = person;
      const name = asString(people[index]?.name) ?? (chart.person2 ? (index ? '乙方' : '甲方') : '命主');
      return [{ title: `${name} · 出生值日 ${duty.fullName}`, tag: dutyBadge(duty), items: [
        ['值日七曜与演禽', dutyText(duty)], ['太阳距星宿位', `${sun.mansion.fullName} ${sun.degreeInMansion.toFixed(2)}°`],
        ['月亮距星宿位', `${moon.mansion.fullName} ${moon.degreeInMansion.toFixed(2)}°${people[index]?.clockProvided ? '' : '（正午估算）'}`],
        ['择日象意', duty.dateSelectionImage],
      ] as Array<[string, string]> }];
    }),
    { title: `${dateLabel ? `${dateLabel} 值日` : '参考日值日'} · ${targetDuty.fullName}`, tag: dutyBadge(targetDuty),
      items: [['七曜与演禽', dutyText(targetDuty)], ['传统择日象意', targetDuty.dateSelectionImage]] },
  ];
  return <div className="grid min-w-0 gap-2">{cards.map(({ title, tag, items }, index) => <AstroPanel key={index} heading={title} headClassName="items-baseline gap-1 text-sm" badge={<span className={`wb-badge ${tag.className}`}>{tag.text}</span>}>
    <BoardMetaGrid items={items} />
  </AstroPanel>)}</div>;
}

export function SuyaoBoard({ method, data, result }: BoardComponentProps) {
  const [mode, setMode] = useState<'27' | '28'>('27');
  const modeId = useId();
  const chart = readBoardData({ method, data, result });
  const person1 = asRecord(chart?.person1);
  if (!chart || !person1) return null;
  const [person2, synastry, targetDay] = readFields(chart, asRecord, 'person2', 'synastry', 'targetDay');
  const lunar = asRecord(synastry?.lunarRelation);
  const sidereal = asRecord(synastry?.siderealRelation);
  const relation = asString(lunar?.relationType);
  const term = relation && ['荣亲', '安坏', '危成', '友衰'].includes(relation) ? `${relation}关系`
    : relation && ['业', '胎', '业胎'].includes(relation) ? '胎关系' : undefined;
  const wheel = getSuyaoWheel(person1, person2, synastry, targetDay);
  const natal = asNumber(asRecord(person1.lunarMansion)?.index27);
  const timing = asRecord(chart.timing) as SuyaoData['timing'] | undefined;
  const ref = timing?.referenceDate;
  const date = ref && [ref.year, ref.month, ref.day].every(Number.isInteger) ? `${ref.year}年${ref.month}月${ref.day}日` : undefined;
  const traditional = asRecord(chart.mansions28) as SuyaoData['mansions28'] | undefined;
  const hasTraditional = traditional && hasTraditionalWheel(traditional, Boolean(person2));
  const selected = hasTraditional ? mode : '27';
  const people = [person1, person2];

  return <BoardShell className="suyao-board-shell" ariaLabel="宿曜占星">
    <BoardHeader title="宿曜占星" subtitle={person2 ? '双人三九关系' : '二十七宿本命'} badges={[
      { text: lunar ? `农历：${asString(lunar.distance) ?? ''}${relation ?? ''}` : '', tone: 'accent' },
      { text: sidereal ? `恒星：${asString(sidereal.distance) ?? ''}${asString(sidereal.relationType) ?? ''}` : '', tone: 'good' },
    ]} />
    {hasTraditional && <AstroChoices className="suyao-mode-tabs" label="宿曜体系视图切换"
      active={selected} onSelect={setMode} options={SUYAO_MODES.map(([value, label]) => ({
        value, label, controls: `${modeId}-${value}`,
      }))} />}
    <div className="suyao-system-view grid gap-3" id={`${modeId}-27`} hidden={selected !== '27'}>
      <div className={wheel ? 'suyao-layout grid min-w-0 items-start gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))]' : undefined}>
        {wheel && <MansionWheel spec={wheel} />}
        <div className="suyao-info-col grid min-w-0 content-start gap-2">
          {lunar && sidereal && <BoardMetaGrid items={[
            ['农历口径判定', asString(lunar.directionSummary)],
            ['恒星口径判定', asString(sidereal.directionSummary)],
            ['关系基调', asString(lunar.classicalNote)],
          ]} />}
          <div className="suyao-cards-wrap grid min-w-0 content-start gap-2"><PersonCard person={person1} />{person2 && <PersonCard person={person2} />}</div>
          <TermChipsBar items={['本命宿', ...(term ? [term] : ['荣亲关系', '安坏关系', '危成关系', '友衰关系']), '凌犯期间']} category="七政宿曜" />
          {targetDay && <BoardMetaGrid items={[
            [`目标日（${asString(targetDay.date) ?? ''}）`, `${asString(asRecord(targetDay.weekday)?.yaoName) ?? ''} · ${asString(asRecord(targetDay.dutyMansion)?.name28) ?? ''}`],
            ['对农历本命宿', asString(asRecord(targetDay.relationToLunarNatal)?.directionSummary)],
            ['对恒星本命宿', asString(asRecord(targetDay.relationToSiderealNatal)?.directionSummary)],
          ]} />}
        </div>
      </div>
      {timing && natal !== undefined && SUYAO_27_MANSIONS[natal] && isValidTiming(timing) && <SuyaoCycles timing={timing} natalIndex={natal} />}
    </div>
    {traditional && hasTraditional && (
      <div className="suyao-system-view grid gap-3" id={`${modeId}-28`} hidden={selected !== '28'}>
        <div className="suyao-layout grid min-w-0 items-start gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))]">
          <MansionWheel spec={getMansions28Wheel(traditional, people, date)} />
          <TraditionalCards chart={traditional} people={people} dateLabel={date} />
        </div>
      </div>
    )}
  </BoardShell>;
}
