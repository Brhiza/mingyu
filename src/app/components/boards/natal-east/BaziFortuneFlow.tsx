import { useMemo, useState } from 'react';
import {
  getCurrentSolarTermMonthIndex, getFlowDayHoursForDay, getFlowMonthDays, getFlowMonthStartMeta,
  getShichenIndexForBeijingHour,
} from '../../../../systems/bazi/flow-calendar';
import { buildPillarFact } from '../../../../systems/bazi/pillars';
import { getHistoricalBeijingDateTimeParts } from '../../../../systems/calendar';
import { EARTHLY_BRANCHES, getYearMonthList, getYearSixtyCycle } from '../../../../systems/ganzhi-foundation';
import { CycleStrip } from '../shared/CycleStrip';
import { getWuxing } from '../shared/wuxing';
import { formatApproxAgeText, formatTenGodAbbr, formatYear, type BaziChartPayload, type BaziShellOptions } from './bazi-data';

type RowKey = 'dayun' | 'year' | 'month' | 'day' | 'hour';

interface Selection {
  cycle: number;
  year: number;
  month: number;
  day: string;
  hour: number;
}

function dateKey({ year, month, day }: { year: number; month: number; day: number }) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getToday(timestamp: number) {
  const date = new Date(timestamp + 8 * 3600_000);
  const { flowYear, monthIndex } = getCurrentSolarTermMonthIndex(date);
  const year = date.getUTCFullYear();
  return {
    timestamp, flowYear, year, month: monthIndex,
    day: dateKey({ year, month: date.getUTCMonth() + 1, day: date.getUTCDate() }),
    hour: getShichenIndexForBeijingHour(date.getUTCHours()),
  };
}

export function useBaziFortune(payload: BaziChartPayload) {
  const { chart, fortune, located } = payload;
  const cycles = fortune?.cycles ?? [];
  const annualPillar = located?.year ?? payload.timeline?.year;
  const hasFortune = Boolean(cycles.length || annualPillar?.ganZhi || located?.month?.ganZhi);
  const [today] = useState(() => getToday(Date.now()));
  const locatedDate = located?.timestamp !== undefined ? getHistoricalBeijingDateTimeParts(located.timestamp) : undefined;
  const locatedDay = locatedDate ? dateKey(locatedDate) : '';
  const todayCycle = Math.max(0, cycles.findIndex((cycle) => cycle.startTimestamp <= today.timestamp && today.timestamp < cycle.endTimestamp));
  const initialCycle = Math.max(0, cycles.findIndex((cycle) =>
    located?.cycle ? cycle.index === located.cycle.index : cycle.startTimestamp <= today.timestamp && today.timestamp < cycle.endTimestamp,
  ));
  const yearForCycle = (index: number) => {
    const start = cycles[index] ? Number(formatYear(cycles[index].startTimestamp)) : today.flowYear;
    return today.flowYear >= start && today.flowYear < start + 10 ? today.flowYear : start;
  };
  const [selection, setSelection] = useState<Selection>(() => {
    const year = located?.flowYear ?? yearForCycle(initialCycle);
    const locatedMonth = located?.month?.ganZhi ? getYearMonthList(year).indexOf(located.month.ganZhi) : -1;
    const hourBranch = EARTHLY_BRANCHES.findIndex((branch) => branch === located?.hour?.zhi);
    return {
      cycle: initialCycle, year, month: locatedMonth >= 0 ? locatedMonth : today.month,
      day: locatedDay || today.day,
      hour: located?.hour?.zhi === '子' && locatedDate
        ? getShichenIndexForBeijingHour(locatedDate.hour) : hourBranch >= 0 ? hourBranch : today.hour,
    };
  });
  const activeCycle = cycles[selection.cycle];
  const startYear = activeCycle ? Number(formatYear(activeCycle.startTimestamp)) : selection.year;
  const year = selection.year >= startYear && selection.year < startYear + 10 ? selection.year : startYear;
  const months = useMemo(() => hasFortune ? getYearMonthList(year).map((ganZhi, index) => ({
    ganZhi, ...getFlowMonthStartMeta(year, index),
  })) : [], [hasFortune, year]);
  const month = months[selection.month] ? selection.month : 0;
  const days = useMemo(() => hasFortune ? getFlowMonthDays(year, month) : [], [hasFortune, year, month]);
  const activeDay = days.find((day) => day.key === selection.day) ?? days.find((day) => day.key === today.day) ?? days[0];
  const hours = useMemo(() => activeDay?.ganZhi ? getFlowDayHoursForDay(activeDay) : [], [activeDay]);
  const activeHour = hours.find(({ index }) => index === selection.hour) ??
    (selection.hour > (hours.at(-1)?.index ?? -1) ? hours.at(-1) : hours[0]);

  const current: Selection = { ...selection, year, month, day: activeDay?.key ?? selection.day, hour: activeHour?.index ?? selection.hour };
  const select = (patch: Partial<Selection>) => setSelection({ ...current, ...patch });
  const reset = () => {
    setSelection({ cycle: todayCycle, year: yearForCycle(todayCycle), month: today.month, day: today.day, hour: today.hour });
  };

  return {
    chart, fortune, located, cycles, startYear, activeCycle, annualPillar, year, month, months, days, hours, startAge: fortune?.startAge?.years ?? 0,
    selectedCycle: selection.cycle, activeDay, activeHour, today, locatedDay, select, yearForCycle, reset,
    hasFortune,
  };
}

export type BaziFortune = ReturnType<typeof useBaziFortune>;

interface FlowItem {
  title: string;
  subtitle: string;
  ganZhi: string;
  god?: string;
  selected: boolean;
  current?: boolean;
  select: () => void;
}

function FortuneRow({ id, label, items, dayStem }: { id: RowKey; label: string; items: FlowItem[]; dayStem: string }) {
  return <div className="bazi-fortune-row" data-row-key={id}>
    <div className="bazi-fortune-row-title">{label}</div>
    <CycleStrip label={label} className="bazi-fortune-strip" buttonClassName="bazi-fortune-item"
      active={items.findIndex((item) => item.selected)} layoutKey={items[0]?.title} onSelect={(index) => items[index].select()}
      choices={items.map(({ title, subtitle, ganZhi, god, current }, value) => {
        const [gan, zhi] = ganZhi;
        const fact = gan && zhi && dayStem ? buildPillarFact(ganZhi, dayStem) : undefined;
        const pairs = [[gan || '—', fact?.stemElement, god || fact?.tenGod], [zhi, fact?.branchElement, fact?.hiddenStems?.[0]?.tenGod]] as const;
        return { value, current, content: <>
          <span className="bazi-fortune-top">{title}</span><span className="bazi-fortune-sub">{subtitle}</span>
          <span className="grid justify-items-center gap-px">{pairs.map(([char, element, tenGod], index) =>
            <span key={index} className="flex items-baseline gap-0.5">
              <span className="font-serif text-base font-bold" data-wuxing={element ?? getWuxing(char)}>{char}</span>
              {tenGod && <small className="text-[10px] text-muted-foreground">{formatTenGodAbbr(tenGod)}</small>}
            </span>)}</span>
        </> };
      })} />
  </div>;
}

export function BaziFortuneFlow({ flow, approximate }: { flow: BaziFortune; approximate?: BaziShellOptions['approximateFortune'] }) {
  const { cycles, chart, fortune, located, startAge, startYear, selectedCycle, year, month, months,
    days, hours, activeDay, activeHour, today, select, reset } = flow;
  if (!flow.hasFortune) return null;
  const small = located?.smallFortune;
  const birthYear = chart.basis?.utcTimestamp !== undefined ? Number(formatYear(chart.basis.utcTimestamp)) : undefined;
  const subtitle = [
    approximate
      ? `区间估算起运 ${formatApproxAgeText(approximate.minStartAge)}～${formatApproxAgeText(approximate.maxStartAge)}（未定精确交运日）`
      : fortune?.startAge && `${startAge}岁起运`,
    small?.pillar?.ganZhi && `小运 ${small.pillar.ganZhi}${small.nominalAge ? `(${small.nominalAge}岁)` : ''}`,
  ].filter(Boolean).join(' · ');
  const rows: Array<{ id: RowKey; label: string; items: FlowItem[] }> = [
    { id: 'dayun', label: '大运', items: cycles.map((cycle, index) => ({
      title: formatYear(cycle.startTimestamp), subtitle: `${startAge + index * 10}岁`,
      ganZhi: cycle.pillar?.ganZhi ?? cycle.ganZhi, god: cycle.pillar?.tenGod, selected: selectedCycle === index,
      current: located?.cycle?.index === cycle.index,
      select: () => select({ cycle: index, year: flow.yearForCycle(index) }),
    })) },
    { id: 'year', label: '流年', items: Array.from({ length: flow.activeCycle ? 10 : 1 }, (_, index) => {
      const value = startYear + index;
      const age = birthYear ? Math.max(1, value - birthYear + 1) : flow.activeCycle ? startAge + selectedCycle * 10 + index : 1;
      return { title: String(value), subtitle: `${age}岁`, ganZhi: getYearSixtyCycle(value),
        selected: year === value, current: today.year === value, select: () => select({ year: value }) };
    }) },
    { id: 'month', label: '流月', items: months.map((item, index) => ({
      title: `${item.ganZhi[1]}月`, subtitle: `${item.termName} ${item.shortDate}`, ganZhi: item.ganZhi,
      selected: month === index, current: year === today.flowYear && today.month === index,
      select: () => select({ month: index }),
    })) },
    { id: 'day', label: '流日', items: days.map((day) => ({
      title: day.shortDate, subtitle: day.lunarLabel, ganZhi: day.ganZhi,
      selected: activeDay?.key === day.key, current: day.key === today.day, select: () => select({ day: day.key }),
    })) },
    { id: 'hour', label: '流时', items: hours.map((hour) => ({
      title: hour.label, subtitle: hour.range.includes('–') ? `${hour.range}（交节）` : hour.range, ganZhi: hour.ganZhi,
      selected: activeHour?.index === hour.index, current: activeDay?.key === today.day && hour.index === today.hour &&
        activeDay.monthOverlap.startTimestamp <= today.timestamp && today.timestamp < activeDay.monthOverlap.endTimestamp,
      select: () => select({ hour: hour.index }),
    })) },
  ];

  return <section className="bazi-fortune-card" aria-label="岁运联动选择">
    <div className="bazi-dayun-head">
      <div className="bazi-dayun-head-left flex flex-wrap items-baseline gap-[8px]">
        <div className="bazi-dayun-title text-sm font-bold">岁运</div>
        {subtitle && <span className="bazi-dayun-sub text-xs text-muted-foreground">{subtitle}</span>}
      </div>
      {cycles.length > 0 && <button className="bazi-dayun-today-btn cursor-pointer rounded-full border border-border-contrast bg-ring-soft px-2 py-0.5 text-xs font-bold text-primary-strong hover:bg-hover" type="button" title="回到今日流运"
        aria-label="回到今日流运" onClick={reset}>今</button>}
    </div>
    <div className="bazi-fortune-grid flex flex-col gap-[6px] min-w-0">
      {rows.filter(({ items }) => items.length).map(({ id, label, items }) =>
        <FortuneRow key={id} id={id} label={label} items={items} dayStem={chart.pillars.day.gan} />)}
    </div>
  </section>;
}
