import { useState } from 'react';
import { calculateSuyaoMonthFlow, calculateSuyaoYearFlow, evaluateSanKuWithRyohan, LUNAR_MONTH_MANSION_IDX, SANJIU_POLARITY_LABELS, SUYAO_27_MANSIONS, type SuyaoOxMergeRule } from '../../../../systems/suyao';
import { suyaoCycleMonths } from '../../../../systems/suyao/ryohan';
import { type TraditionalMansion } from '../../../../systems/suyao/mansions28';
import { BoardBadge, BoardMetaGrid } from '../shared/BoardShell';
import { buildArcPath, buildWedgePath, polarXY, svgButton, WheelRings } from '../shared/WheelSvg';
import { TagList } from '../shared/BoardLayout';
import { AstroPanel, CycleStats, STRIP, STRIP_BUTTON } from './AstroLayout';
import { CycleStrip } from '../shared/CycleStrip';

import { formatSuyaoCycleRelation, QUADRANT_CLASS, type MansionWheelSpec } from './suyao-board-model';
import type { SuyaoData, SuyaoPerson } from './suyao-board-decode';

function polarityBadgeTone(polarity: keyof typeof SANJIU_POLARITY_LABELS): 'good' | 'bad' | 'neutral' {
  if (polarity === 'auspicious') return 'good';
  if (polarity === 'inauspicious' || polarity === 'extreme_inauspicious') return 'bad';
  return 'neutral';
}

export function MansionWheel({ spec }: { spec: MansionWheelSpec }) {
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
  const tags = spec.markers.filter(({ index }) => index === selected).map(({ text, detail: label }) => label ?? text);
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

export function PersonCard({ person }: { person: SuyaoPerson }) {
  const { lunarMansion: lunar, siderealMansion: sidereal, weekday, dutyMansion: duty, lunarDate } = person;
  const lunarIdx = lunar?.index27;
  const siderealIdx = sidereal?.index27;
  const diff = typeof lunarIdx === 'number' && typeof siderealIdx === 'number' ? (siderealIdx - lunarIdx + 27) % 27 : undefined;
  const match = Boolean(person.dualCaliberMatch);
  const lunarText = lunarDate
    ? `农历${lunarDate.isLeapMonth ? '闰' : ''}${Math.abs(lunarDate.rawMonth ?? lunarDate.effectiveMonth ?? 0) || ''}月${lunarDate.day ?? ''}日`
    : undefined;
  const badge = person.clockProvided === false ? '恒星正午示例' : match ? '农历与恒星同宿'
    : diff === undefined ? '缺少完整宿距' : `双轨相差 ${Math.min(diff, 27 - diff)} 宿`;

  return <AstroPanel heading={<>{person.name ?? '命主'} · {person.solarDate}</>} headClassName="suyao-person-head items-baseline gap-1 text-sm" badge={<BoardBadge tone={match ? 'good' : 'neutral'}>{badge}</BoardBadge>}>
    <BoardMetaGrid items={[
      ['农历查表宿', lunar ? `${lunar.fullName ?? ''}（${lunar.quadrant ?? ''} · ${lunar.category7 ?? ''}）` : undefined],
      [person.clockProvided === false ? '恒星月亮真宿（正午示例）' : '恒星月亮真宿', sidereal ? `${sidereal.fullName ?? ''}（${sidereal.nakshatraSanskrit ?? ''} Pada ${sidereal.pada ?? ''}）` : undefined],
      ['本命七曜 / 出生值日', `${weekday?.yaoName ?? ''} · ${duty?.name28 ?? ''}${duty?.isOxMansion ? `（归并${duty.mergedName27 ?? ''}）` : ''}`],
      ['农历换算', lunarText],
      ['特殊日象', (person.specialDayTags ?? []).join('、')],
    ]} />
    {!match && person.clockProvided && person.mismatchReason && (
      <div className="suyao-caliber-note text-xs/relaxed text-muted-foreground">
        {person.mismatchReason}
      </div>
    )}
  </AstroPanel>;
}

export function SuyaoCycles({ timing, natalIndex, oxMergeRule }: {
  timing: SuyaoData['timing']; natalIndex: number; oxMergeRule: SuyaoOxMergeRule;
}) {
  const referenceYear = timing.year.lunarYear;
  const referenceMonth = timing.monthKey;
  const cycleStart = referenceYear - ((referenceYear - 2009) % 28 + 28) % 28;
  const [pickedYear, setYear] = useState<number>();
  const [pickedMonth, setMonth] = useState<number>();
  const year = pickedYear !== undefined && pickedYear >= cycleStart && pickedYear < cycleStart + 28 ? pickedYear : referenceYear;
  const months = suyaoCycleMonths(year, timing.leapMonthPolicy);
  const selected = months.find(m => m.key === (pickedMonth ?? referenceMonth))
    ?? months.find(m => m.signedMonth === (timing.month.rawLunarMonth ?? timing.month.lunarMonth))
    ?? months[0];
  if (!selected) return null;
  const isReference = year === referenceYear && selected.key === referenceMonth;
  const getYearFlow = (value: number) => value === referenceYear
    ? timing.year : calculateSuyaoYearFlow(value, natalIndex, oxMergeRule);
  const yearFlow = getYearFlow(year);
  const monthFlow = isReference ? timing.month : calculateSuyaoMonthFlow(year, selected.signedMonth, natalIndex, selected.effectiveMonth, selected.bounds);
  const ryohan = monthFlow.ryohan;
  const dayRelation = isReference ? timing.day.relation : undefined;
  const ryohanText = ryohan ? `凌犯期：农历 ${ryohan.startLunarDay}–${ryohan.endLunarDay} 日，三九吉凶反转` : selected.bounds ? '本段无凌犯反转期' : '本月无凌犯反转期';
  const stats = [
    { label: `${year} 流年值宿`, ...yearFlow },
    { label: selected.label + '值宿', ...monthFlow },
  ];

  const choiceContent = (label: string, name: string, relation: typeof yearFlow.relation) => <>
    <small>{label}</small><strong>{name}</strong>
    <span className={`suyao-cycle-tag is-${polarityBadgeTone(relation.polarity)} text-xs`}>{formatSuyaoCycleRelation(relation)}</span>
  </>;
  return <AstroPanel aria-label="三九流年流月" heading="三九流年流月" headClassName="items-baseline gap-1" badge={<span className="board-chip">{year}年 · {selected.label}{ryohan ? ' · 含凌犯' : ''}</span>}>
    <div className="text-xs text-muted-foreground">二十八年流年循环</div>
    <CycleStrip className={STRIP} buttonClassName={STRIP_BUTTON} label="选择农历流年"
      active={year} onSelect={setYear} choices={Array.from({ length: 28 }, (_, index) => {
        const value = cycleStart + index, flow = getYearFlow(value);
        return { value, current: value === referenceYear, content: choiceContent(`${value}年`, flow.mansion.fullName, flow.relation) };
      })} />
    <div className="text-xs text-muted-foreground">农历流月</div>
    <CycleStrip className={STRIP} buttonClassName={STRIP_BUTTON} label="选择农历流月"
      active={selected.key} onSelect={setMonth} choices={months.map(({ key, label, effectiveMonth }) => {
        const index = LUNAR_MONTH_MANSION_IDX[effectiveMonth - 1]!;
        return { value: key, current: year === referenceYear && key === referenceMonth,
          content: choiceContent(label, SUYAO_27_MANSIONS[index].fullName, evaluateSanKuWithRyohan(index - natalIndex, false)) };
      })} />
    <CycleStats stats={[
      ...stats.map(({ label, mansion, relation }) => [
        label, `${mansion.fullName} · ${formatSuyaoCycleRelation(relation)}`,
        `${mansion.quadrant} · ${mansion.category7}宿 · ${SANJIU_POLARITY_LABELS[relation.polarity]}`,
      ] as const),
      [isReference ? '参考日与凌犯提示' : '凌犯期间提示', dayRelation
        ? `${timing.day.mansion.fullName} · ${SANJIU_POLARITY_LABELS[dayRelation.polarity]}`
        : ryohan ? `农历 ${ryohan.startLunarDay}–${ryohan.endLunarDay} 日凌犯` : selected.bounds ? '本段无凌犯' : '本月平稳无凌犯',
      ryohanText + (dayRelation?.rokugai ? `｜六害${dayRelation.rokugai}：${dayRelation.note}` : '')],
    ]} />
    {isReference && timing.sidereal?.summary && <p className="text-xs text-muted-foreground">{timing.sidereal.summary}</p>}
  </AstroPanel>;
}

export function TraditionalCards({ chart, people, dateLabel }: {
  chart: SuyaoData['mansions28']; people: Array<SuyaoPerson | null | undefined>; dateLabel?: string;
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
      const name = people[index]?.name ?? (chart.person2 ? (index ? '乙方' : '甲方') : '命主');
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
