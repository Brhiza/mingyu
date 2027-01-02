import { memo, useMemo, useState } from 'react';
import { selectedSmallFortune } from './bazi-selected-fortune';
import {
  getBaziFlowMonths, getFlowDayHoursForDay, getFlowMonthDays,
  getShichenIndexForBeijingHour,
} from '../../../../systems/bazi/flow-calendar';
import { baziFlowYearForPillar, flowYearAtBeijingInstant, type BaziFlowRules } from '../../../../systems/bazi/flow-boundaries';
import { buildPillarFact } from '../../../../systems/bazi/pillars';
import { formatCivilDate, parseIsoTimestamp } from '../../../../systems/shared/fixed-offset-time';
import { cycleCoverage } from '../../../../systems/bazi/decadal-window';
import { getHistoricalBeijingDateTimeParts } from '../../../../systems/calendar';
import { EARTHLY_BRANCHES, getYearSixtyCycle, type EarthRule } from '../../../../systems/ganzhi-foundation';
import type { TenGodDisplayMode } from '../../../../web/workspace/workspace-preferences';
import { useBoardDisplayPreferences } from '../../../hooks/useWorkspacePreferences';
import { CycleStrip } from '../shared/CycleStrip';
import { getWuxing } from '../shared/wuxing';
import { formatApproxAgeText, formatTenGod, formatYear, type BaziChartPayload, type BaziShellOptions } from './bazi-data';

type RowKey = 'dayun' | 'year' | 'month' | 'day' | 'hour';

interface Selection {
  cycle: number;
  anchor: number;
  year: number;
  month: number;
  day: string;
  hour: number;
}

const dateKey = formatCivilDate;

function getToday(timestamp: number, rules?: BaziFlowRules) {
  const date = new Date(timestamp + 8 * 3600_000);
  const flowYear = flowYearAtBeijingInstant(timestamp, rules);
  const year = date.getUTCFullYear();
  return {
    timestamp, flowYear, year,
    day: dateKey({ year, month: date.getUTCMonth() + 1, day: date.getUTCDate() }),
    hour: getShichenIndexForBeijingHour(date.getUTCHours()),
  };
}

function flowYearAt(timestamp: number, rules?: BaziFlowRules): number {
  try {
    return flowYearAtBeijingInstant(timestamp, rules);
  } catch {
    return Number(formatYear(timestamp));
  }
}

export function useBaziFortune(payload: BaziChartPayload) {
  const { chart, fortune, located } = payload;
  const cycles = fortune?.cycles ?? [];
  const annualPillar = located?.year ?? payload.timeline?.year;
  const hasFortune = Boolean(cycles.length || annualPillar?.ganZhi || located?.month?.ganZhi);
  const rules = payload.input?.rules;
  const earthRule = chart.basis?.earthRule ?? rules?.earthRule;
  const rawGender = payload.input?.gender ?? chart.input?.gender;
  const gender: 'male' | 'female' | undefined = rawGender === 'male' || rawGender === 'female' ? rawGender : undefined;
  const [now] = useState(Date.now);
  const today = useMemo(() => getToday(now, rules), [now, rules]);
  const locatedDate = located?.timestamp !== undefined ? getHistoricalBeijingDateTimeParts(located.timestamp) : undefined;
  const locatedDay = locatedDate ? dateKey(locatedDate) : '';
  const birthTimestamp = chart.basis?.candidatesBornBy ?? chart.basis?.utcTimestamp;
  const yearGanZhi = chart.pillars?.year?.ganZhi ?? '';
  const birthFlowYear = birthTimestamp !== undefined && yearGanZhi
    ? baziFlowYearForPillar(Number(formatYear(birthTimestamp)), yearGanZhi)
    : undefined;
  // 年龄以本命柱归年；流运窗口按北京时界。海外正月初一或交节日可能分属两年。
  const childhoodStartYear = birthTimestamp !== undefined ? flowYearAt(birthTimestamp, rules) : undefined;
  const cycleStartYears = useMemo(() => cycles.map((cycle) => flowYearAt(cycle.startTimestamp, rules)), [cycles, rules]);
  const firstCycle = cycles[0];
  const childhoodEndYear = firstCycle && birthTimestamp !== undefined && firstCycle.startTimestamp > birthTimestamp
    ? flowYearAt(firstCycle.startTimestamp - 1, rules) : undefined;
  const hasChildhood = childhoodStartYear !== undefined && childhoodEndYear !== undefined && childhoodEndYear >= childhoodStartYear;
  const findCycle = (timestamp: number) => cycles.findIndex(cycle => cycleCoverage(cycle, timestamp) !== 'outside');
  const foundTodayCycle = findCycle(today.timestamp);
  const todayCycle = foundTodayCycle >= 0
    ? foundTodayCycle
    : hasChildhood && today.timestamp < cycles[0]!.startTimestamp
      ? -1
      : 0;
  const ref = parseIsoTimestamp(payload.sampleTime ?? '');
  const refTime = Number.isFinite(ref) && birthTimestamp !== undefined && ref >= birthTimestamp ? getToday(ref, rules) : undefined;
  const foundLocatedCycle = located?.cycle ? cycles.findIndex((cycle) => cycle.index === located.cycle!.index)
    : refTime ? findCycle(refTime.timestamp) : -1;
  const initialCycle = (located?.inChildhood || (refTime && firstCycle && refTime.timestamp < firstCycle.startTimestamp)) && hasChildhood
    ? -1
    : foundLocatedCycle >= 0
      ? foundLocatedCycle
      : todayCycle;
  const yearRangeForCycle = (index: number): [number, number] => {
    if (index === -1 && hasChildhood) {
      return [childhoodStartYear, childhoodEndYear];
    }
    const cycle = cycles[index];
    if (cycle) {
      return [cycleStartYears[index], flowYearAt(cycle.endTimestamp - 1, rules)];
    }
    return [today.flowYear, today.flowYear];
  };
  const yearForCycle = (index: number) => {
    const [minY, maxY] = yearRangeForCycle(index);
    return today.flowYear >= minY && today.flowYear <= maxY ? today.flowYear : minY;
  };
  const [selection, setSelection] = useState<Selection>(() => {
    const year = located?.flowYear ?? refTime?.flowYear ?? yearForCycle(initialCycle);
    const hourBranch = EARTHLY_BRANCHES.findIndex((branch) => branch === located?.hour?.zhi);
    return {
      cycle: initialCycle, year, month: -1, anchor: located?.timestamp ?? refTime?.timestamp ?? today.timestamp,
      day: locatedDay || refTime?.day || today.day,
      hour: located?.hour?.zhi === '子' && locatedDate
        ? getShichenIndexForBeijingHour(locatedDate.hour) : hourBranch >= 0 ? hourBranch : refTime?.hour ?? today.hour,
    };
  });
  const activeCycle = selection.cycle >= 0 ? cycles[selection.cycle] : undefined;
  const inChildhood = selection.cycle === -1 && hasChildhood;
  const yearRange = activeCycle || inChildhood ? yearRangeForCycle(selection.cycle) : ([selection.year, selection.year] as [number, number]);
  const [startYear, endYear] = yearRange;
  const year = selection.year >= startYear && selection.year <= endYear ? selection.year : startYear;
  const clipStart = inChildhood ? birthTimestamp : activeCycle
    ? Math.max(activeCycle.startTimestamp, birthTimestamp ?? activeCycle.startTimestamp) : undefined;
  const clipEnd = inChildhood ? firstCycle?.startTimestamp : activeCycle?.endTimestamp;
  const months = useMemo(() => hasFortune ? getBaziFlowMonths(year, rules,
    clipStart !== undefined && clipEnd !== undefined ? { startTimestamp: clipStart, endTimestamp: clipEnd } : undefined) : [],
    [hasFortune, year, rules, clipStart, clipEnd]);
  const anchor = selection.anchor;
  const month = months[selection.month] ? selection.month : Math.max(0, months.findIndex(item =>
    item.startTimestamp <= anchor && anchor < item.endTimestamp));
  const activeMonth = months[month];
  const days = useMemo(() => activeMonth
    ? getFlowMonthDays(activeMonth.year, activeMonth.index, rules, activeMonth) : [], [activeMonth, rules]);
  const activeDay = days.find((day) => day.key === selection.day) ?? days.find((day) => day.key === today.day) ?? days[0];
  const hours = useMemo(() => activeDay?.ganZhi ? getFlowDayHoursForDay(activeDay) : [], [activeDay]);
  const activeHour = hours.find(({ index }) => index === selection.hour) ??
    (selection.hour > (hours.at(-1)?.index ?? -1) ? hours.at(-1) : hours[0]);

  const current: Selection = { ...selection, year, month, day: activeDay?.key ?? selection.day, hour: activeHour?.index ?? selection.hour };
  const select = (patch: Partial<Selection>) => setSelection({ ...current, ...patch });
  const reset = () => {
    setSelection({ anchor: today.timestamp, cycle: todayCycle, year: yearForCycle(todayCycle), month: -1, day: today.day, hour: today.hour });
  };

  return {
    chart, fortune, located, cycles, startYear, yearRange, activeCycle, inChildhood, hasChildhood,
    birthFlowYear, childhoodStartYear, cycleStartYears, annualPillar, year, month, months, days, hours,
    selectedCycle: selection.cycle, activeDay, activeHour,
    today, locatedDay, select, yearForCycle, reset, hasFortune, earthRule, rules, gender,
  };
}

export type BaziFortune = ReturnType<typeof useBaziFortune>;

interface FlowItem {
  title: string;
  subtitle: string;
  tooltip?: string;
  ganZhi: string;
  god?: string;
  selected: boolean;
  current?: boolean;
  select: () => void;
}

export function formatFlowDayChoice(shortDate: string, lunarLabel: string, clipped = false): {
  title: string;
  subtitle: string;
  tooltip?: string;
  solarNote?: string;
} {
  const cut = clipped ? '时段边界' : '交节';
  const interval = /^([^（]+)（(\d{2}:\d{2}):\d{2}–(\d{2}:\d{2}):\d{2}）$/u.exec(shortDate);
  if (interval) return {
    title: interval[1], subtitle: `${interval[2]}-${interval[3]}`,
    tooltip: `${shortDate} · ${lunarLabel}`, solarNote: `流日${cut} ${shortDate}`,
  };
  const match = /^([^（(]+)[（(](\d{2}:\d{2})(?::\d{2})?(起|前)[）)]$/u.exec(shortDate.trim());
  if (!match) return { title: shortDate, subtitle: lunarLabel };
  const [, datePart, hm, bound] = match;
  return {
    title: datePart!,
    subtitle: `${hm}${bound}`,
    tooltip: `${shortDate} · ${lunarLabel}`,
    solarNote: `流日${cut} ${shortDate}`,
  };
}

export function formatFlowHourChoice(label: string, range: string, clipped = false): {
  subtitle: string;
  tooltip?: string;
  solarNote?: string;
} {
  const cut = clipped ? '时段边界' : '交节';
  if (!range.includes('–')) return { subtitle: range };
  const [start = '', end = ''] = range.split('–');
  const startHM = start.slice(0, 5);
  const endHM = end.slice(0, 5);
  const compact = !start.endsWith(':00:00') && startHM
    ? `${startHM}起`
    : !end.endsWith(':00:00') && endHM
      ? `${endHM}前`
      : startHM && endHM
        ? `${startHM}-${endHM}`
        : range;
  return {
    subtitle: compact,
    tooltip: `${label} ${range}（${cut}）`,
    solarNote: `${cut} ${label} ${range}`,
  };
}

const FortuneRow = memo(function FortuneRow({ id, label, items, dayStem, earthRule, tenGodMode }: {
  id: RowKey; label: string; items: FlowItem[]; dayStem: string; earthRule?: EarthRule; tenGodMode: TenGodDisplayMode;
}) {
  return <div className="bazi-fortune-row" data-row-key={id}>
    <div className="bazi-fortune-row-title">{label}</div>
    <CycleStrip label={label} className="bazi-fortune-strip" buttonClassName="bazi-fortune-item"
      active={items.findIndex((item) => item.selected)} layoutKey={items[0]?.title} onSelect={(index) => items[index].select()}
      choices={items.map(({ title, subtitle, tooltip, ganZhi, god, current }, value) => {
        const [gan = '', zhi = ''] = ganZhi ?? '';
        const fact = gan && zhi && dayStem ? buildPillarFact(ganZhi, dayStem, false, earthRule) : undefined;
        const pairs = ganZhi
          ? [[gan || '—', fact?.stemElement, god || fact?.tenGod], [zhi || '—', fact?.branchElement, fact?.hiddenStems?.[0]?.tenGod]] as const
          : [['童', undefined, undefined], ['限', undefined, undefined]] as const;
        return { value, current, tooltip, content: <>
          <span className="bazi-fortune-top">{title}</span><span className="bazi-fortune-sub">{subtitle}</span>
          <span className="grid justify-items-center gap-0">{pairs.map(([char, element, tenGod], index) =>
            <span key={index} className="flex items-baseline gap-0.5 leading-tight">
              <span className="font-serif text-sm font-bold leading-tight" data-wuxing={element ?? (ganZhi ? getWuxing(char) : undefined)}>{char}</span>
              {tenGod && <small className="whitespace-nowrap text-[9.5px] leading-none text-muted-foreground">{formatTenGod(tenGod, tenGodMode, 'strip')}</small>}
            </span>)}</span>
        </> };
      })} />
  </div>;
});

export function BaziFortuneFlow({ flow, approximate, simple = false }: {
  flow: BaziFortune; approximate?: BaziShellOptions['approximateFortune']; simple?: boolean;
}) {
  const { tenGodDisplayMode } = useBoardDisplayPreferences();
  const { cycles, chart, yearRange, activeCycle, inChildhood, hasChildhood,
    birthFlowYear, childhoodStartYear, cycleStartYears, selectedCycle, year, month, months, days, hours, activeDay, activeHour,
    today, select, reset, earthRule } = flow;
  if (!flow.hasFortune) return null;
  const birthTimestamp = chart.basis?.candidatesBornBy ?? chart.basis?.utcTimestamp;
  const todayInChildhood = Boolean(hasChildhood && birthTimestamp !== undefined
    && today.timestamp >= birthTimestamp && today.timestamp < cycles[0].startTimestamp);
  const currentCycle = activeCycle
    ? cycleCoverage(activeCycle, today.timestamp) === 'certain'
    : inChildhood ? todayInChildhood : true;
  const activeDaySolarNote = activeDay ? formatFlowDayChoice(activeDay.shortDate, activeDay.lunarLabel, activeDay.clipped).solarNote : undefined;
  const activeHourSolarNote = activeHour ? formatFlowHourChoice(activeHour.label, activeHour.range, activeDay?.clipped).solarNote : undefined;
  const subtitle = [
    selectedSmallFortune(flow),
    approximate
      ? `全部候选起运 ${formatApproxAgeText(approximate.minStartAge)}～${formatApproxAgeText(approximate.maxStartAge)}，交界按可选范围浏览，仅共同行运标为当前`
      : '',
    activeHourSolarNote || activeDaySolarNote || '',
  ].filter(Boolean).join(' · ');
  const [minYear, maxYear] = activeCycle || inChildhood ? yearRange : [year, year];
  const yearCount = Math.max(1, maxYear - minYear + 1);
  const rows: Array<{ id: RowKey; label: string; items: FlowItem[] }> = [
    { id: 'dayun', label: '大运', items: [
      ...(hasChildhood && childhoodStartYear !== undefined && birthFlowYear !== undefined ? [{
        title: String(childhoodStartYear), subtitle: `虚岁${Math.max(1, childhoodStartYear - birthFlowYear + 1)}`, ganZhi: '',
        selected: inChildhood, current: todayInChildhood,
        select: () => select({ cycle: -1, year: flow.yearForCycle(-1), month: -1 }),
      }] : []),
      ...cycles.map((cycle, index) => {
        const cycleYear = cycleStartYears[index] ?? Number(formatYear(cycle.startTimestamp));
        const latest = cycle.latestStartTimestamp === undefined ? cycleYear : flowYearAt(cycle.latestStartTimestamp, flow.rules);
        const coverage = cycleCoverage(cycle, today.timestamp);
        const ageLabel = approximate ? coverage === 'possible' ? '今日待定' : `第${index + 1}步`
          : birthFlowYear !== undefined
          ? `虚岁${Math.max(1, cycleYear - birthFlowYear + 1)}`
          : `第${index + 1}步`;
        return {
          title: latest === cycleYear ? String(cycleYear) : `${cycleYear}～${latest}`, subtitle: ageLabel,
          ganZhi: cycle.pillar?.ganZhi ?? cycle.ganZhi, god: cycle.pillar?.tenGod, selected: selectedCycle === index,
          current: coverage === 'certain',
          select: () => select({ cycle: index, year: flow.yearForCycle(index), month: -1 }),
        };
      }),
    ] },
    { id: 'year', label: '流年', items: Array.from({ length: yearCount }, (_, index) => {
      const value = minYear + index;
      const age = birthFlowYear !== undefined
        ? Math.max(1, value - birthFlowYear + 1)
        : undefined;
      return { title: String(value), subtitle: age === undefined ? '' : `虚岁${age}`, ganZhi: getYearSixtyCycle(value),
        selected: year === value, current: currentCycle && today.flowYear === value, select: () => select({ year: value, month: -1 }) };
    }) },
    { id: 'month', label: '流月', items: months.map((item, index) => ({
      title: `${item.ganZhi?.[1] ?? '—'}月`, subtitle: `${item.termName} ${item.shortDate}`, ganZhi: item.ganZhi ?? '',
      selected: month === index, current: item.startTimestamp <= today.timestamp && today.timestamp < item.endTimestamp,
      select: () => select({ month: index }),
    })) },
    { id: 'day', label: '流日', items: days.map((day) => {
      const formatted = formatFlowDayChoice(day.shortDate, day.lunarLabel, day.clipped);
      return {
        title: formatted.title, subtitle: formatted.subtitle, tooltip: formatted.tooltip,
        ganZhi: activeDay?.key === day.key ? activeHour?.dayGanZhi ?? day.ganZhi : day.ganZhi,
        selected: activeDay?.key === day.key, current: day.key === today.day && day.monthOverlap.startTimestamp <= today.timestamp && today.timestamp < day.monthOverlap.endTimestamp, select: () => select({ day: day.key }),
      };
    }) },
    { id: 'hour', label: '流时', items: hours.map((hour) => {
      const formatted = formatFlowHourChoice(hour.label, hour.range, activeDay?.clipped);
      return {
        title: hour.label, subtitle: formatted.subtitle, tooltip: formatted.tooltip, ganZhi: hour.ganZhi,
        selected: activeHour?.index === hour.index, current: activeDay?.key === today.day && hour.index === today.hour &&
          activeDay.monthOverlap.startTimestamp <= today.timestamp && today.timestamp < activeDay.monthOverlap.endTimestamp,
        select: () => select({ hour: hour.index }),
      };
    }) },
  ];

  return <section className="bazi-fortune-card" aria-label="岁运联动选择">
    <div className="bazi-dayun-head">
      <div className="bazi-dayun-head-left flex flex-wrap items-baseline gap-[8px]">
        <div className="bazi-dayun-title text-sm font-bold">岁运</div>
        {subtitle && <span className="bazi-dayun-sub text-xs text-muted-foreground">{subtitle}</span>}
      </div>
      {cycles.length > 0 && <button className="bazi-dayun-today-btn cursor-pointer rounded-full border border-border-contrast bg-ring-soft px-2 py-0.5 text-xs font-bold text-primary-strong transition-[background-color,border-color,transform] duration-150 hover:bg-accent active:scale-[0.97]" type="button" title="回到今日流运"
        aria-label="回到今日流运" onClick={reset}>今</button>}
    </div>
    <div className="bazi-fortune-grid flex flex-col gap-1 min-w-0">
      {(simple ? rows.filter((row) => row.id === 'dayun' || row.id === 'year') : rows)
        .filter(({ items }) => items.length)
        .map(({ id, label, items }) =>
          <FortuneRow key={id} id={id} label={label} items={items} dayStem={chart.pillars?.day?.gan ?? ''} earthRule={earthRule} tenGodMode={tenGodDisplayMode} />)}
    </div>
  </section>;
}
