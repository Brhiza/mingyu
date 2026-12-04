import { CalendarFacts } from './CalendarFacts';
import * as React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import '../../../styles/ganzhi-calendar-panel.css';
import { SolarDay, SolarTerm, SolarTime } from 'tyme4ts';
import { getAlmanacSolarDayGods } from '../../../systems/almanac/gods';
import { getDayBranchRelations, getDayDuty, getDayTaboos, getDayTwelveStar, getDayTwentyEightStar,
  getHourTwelveStar, getSolarDayNineStar,
} from '../../../systems/almanac/rules';
import { getSolarYmdHmsPillars } from '../../../systems/calendar';
import { stepSixtyCycle } from '../../../systems/ganzhi-foundation';

import { cn } from '../../../lib/utils';

interface CalendarTermItem {
  name: string;
  isJie: boolean;
  dateKey: string;
  chinaDateTime: string;
  beforeMonthPillar: string;
  afterMonthPillar: string;
}

type CalendarCell = ReturnType<typeof buildCalendarCellModel>;
type DayDetail = ReturnType<typeof buildDayDetail>;

const WEEK_LABELS = [ '日', '一', '二', '三', '四', '五', '六'] as const;
const HUANGDAO_STARS = new Set([ '青龙', '明堂', '天德', '玉堂', '司命', '金匮']);
const JIE_TERM_NAMES = new Set([ '立春', '惊蛰', '清明', '立夏', '芒种', '小暑', '立秋', '白露', '寒露', '立冬', '大雪', '小寒']);
const HOUR_RANGES = [ '00:00-01:00', '01:00-03:00', '03:00-05:00', '05:00-07:00', '07:00-09:00', '09:00-11:00', '11:00-13:00',
  '13:00-15:00', '15:00-17:00', '17:00-19:00', '19:00-21:00', '21:00-23:00', '23:00-24:00',
] as const;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const monthNav = 'workspace-ui-button is-secondary is-small inline-flex min-w-8 items-center justify-center px-2';

const beijingClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false,
});
export function getBeijingNowParts() {
  const { year, month, day, hour, minute } = Object.fromEntries(
    beijingClock.formatToParts(new Date()).map(({ type, value }) => [type, value]));
  return { year: Number(year || 2026), dateStr: `${year}-${month}-${day}`, timeStr: `${hour === '24' ? '00' : hour}:${minute}` };
}

function parseDateParts(dateStr: string) {
  const [year, month, day] = dateStr.split('-').map((part) => Number.parseInt(part, 10));
  return { year: year || 2026, month: month || 1, day: day || 1 };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDateKey(y: number, m: number, d: number): string {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

function addDaysUtc(dateKey: string, delta: number): string {
  const { year, month, day } = parseDateParts(dateKey);
  const dt = new Date(Date.UTC(year, month - 1, day + delta));
  return formatDateKey(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function shiftMonthKey(monthKey: string, delta: number): string {
  const [yStr, mStr] = monthKey.split('-');
  const dt = new Date(Date.UTC(Number(yStr) || 2026, (Number(mStr) || 1) - 1 + delta, 1));
  const y = Math.min(2100, Math.max(1900, dt.getUTCFullYear()));
  return `${y}-${pad2(dt.getUTCMonth() + 1)}`;
}

function collectYearSolarTerms(year: number): CalendarTermItem[] {
  const list: CalendarTermItem[] = [];
  for (const y of [year - 1, year, year + 1]) {
    if (y < 1900 || y > 2100) continue;
    for (let idx = 0; idx < 24; idx++) {
      try {
        const term = SolarTerm.fromIndex(y, idx);
        const st = term.getJulianDay().getSolarTime();
        const ty = st.getYear();
        const tm = st.getMonth();
        const td = st.getDay();
        const dateKey = formatDateKey(ty, tm, td);
        const timeText = `${pad2(st.getHour())}:${pad2(st.getMinute())}:${pad2(st.getSecond())}`;
        const name = term.getName();
        const isJie = JIE_TERM_NAMES.has(name);
        const beforePillars = getSolarYmdHmsPillars(ty, tm, td, 0, 0, 0);
        const afterPillars = getSolarYmdHmsPillars(ty, tm, td, 23, 59, 59);
        list.push({
          name,
          isJie,
          dateKey,
          chinaDateTime: `${dateKey} ${timeText}`,
          beforeMonthPillar: beforePillars.month,
          afterMonthPillar: afterPillars.month,
        });
      } catch {}
    }
  }
  return list;
}

const fortuneFor = (star: string): '黄道' | '黑道' => HUANGDAO_STARS.has(star) ? '黄道' : '黑道';

function buildCalendarCellModel(
  date: string, monthKey: string, today: string, termsByDate: Map<string, CalendarTermItem[]>,
) {
  const { year, month, day } = parseDateParts(date);
  const solarDay = SolarDay.fromYmd(year, month, day);
  const lunar = solarDay.getLunarDay();
  const pillars = getSolarYmdHmsPillars(year, month, day, 12, 0, 0);
  const valueGod = getDayTwelveStar(pillars.month[1], pillars.day[1]);
  const lunarFull = lunar.toString(), lunarName = lunar.getName();
  const lunarMonthDay = lunarFull.replace(/^农历[^年]+年/u, '');
  const lunarDate = lunar.getDay() !== 1 ? lunarName
    : lunarMonthDay.endsWith(lunarName) ? lunarMonthDay.slice(0, -lunarName.length) || lunarName : lunarMonthDay;

  return { date, year, month, day, solarDay, lunar, lunarFull, lunarDate, pillars, dayGanzhi: pillars.day,
    valueGod, valueGodFortune: fortuneFor(valueGod), isCurrentMonth: date.slice(0, 7) === monthKey,
    isToday: date === today, solarTerms: termsByDate.get(date) ?? [],
  };
}

function buildDayDetail(cell: CalendarCell) {
  const { year, month, day, lunar, pillars, solarDay } = cell;
  const { year: yearGanzhi, month: monthGanzhi, day: dayGanzhi } = pillars;
  const dayBranch = dayGanzhi[1], monthBranch = monthGanzhi[1];
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const { zodiac, oppositeZodiac, oppositeBranch, ominous } = getDayBranchRelations(dayBranch);
  let luckyGods: string[] = [], unluckyGods: string[] = [];
  try {
    const gods = getAlmanacSolarDayGods(solarDay, SolarTime.fromYmdHms(year, month, day, 12, 0, 0));
    for (const { luck, name } of gods) (luck === '吉' ? luckyGods : unluckyGods).push(name);
  } catch {}

  const hours = lunar.getHours().map((hour, index) => {
    const branch = '子丑寅卯辰巳午未申酉戌亥子'[index] ?? '子';
    const effectiveDayBranch = index === 12 ? stepSixtyCycle(dayGanzhi, 1)[1] : dayBranch;
    const twelveStar = getHourTwelveStar(effectiveDayBranch, branch);
    return { name: index === 0 ? '早子时' : index === 12 ? '晚子时' : `${branch}时`,
      range: HOUR_RANGES[index] ?? '', ganzhi: hour.getSixtyCycle().getName(), twelveStar, fortune: fortuneFor(twelveStar),
    };
  });

  return { ...cell, yearGanzhi, monthGanzhi, weekday: `星期${WEEK_LABELS[weekday]}`,
    dayOfficer: getDayDuty(monthBranch, dayBranch),
    clashText: `${zodiac}日冲${oppositeZodiac}（${dayBranch}${oppositeBranch}相冲 · 煞${ominous}）`,
    nineStar: getSolarDayNineStar(solarDay).fullName,
    twentyEightStar: `${getDayTwentyEightStar(weekday, dayBranch).name}宿`,
    ...getDayTaboos(monthBranch, dayGanzhi), luckyGods, unluckyGods, hours,
  };
}

function CalendarSection({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="grid gap-2">
    <h3 className="text-xs font-bold text-foreground">{title}</h3>
    {children}
  </section>;
}

function DayRecommendations({ title, recommend, avoid }: {
  title: string;
  recommend: readonly [string, string];
  avoid: readonly [string, string];
}) {
  return <CalendarSection title={title}>
    <div className="grid gap-2 sm:grid-cols-2">
      {[recommend, avoid].map(([label, text], index) => (
        <div className="flex items-start gap-1.5 rounded-md bg-card px-2 py-1.5 text-xs" key={label}>
          <span className={cn('shrink-0 font-extrabold', index === 0 ? 'text-[var(--success-text)]' : 'text-destructive')}>
            {label}
          </span>
          <p className="text-content-secondary">{text}</p>
        </div>
      ))}
    </div>
  </CalendarSection>;
}

export interface GanzhiCalendarPanelProps {
  selectedDate?: string;
  embedded?: boolean;
  onSelectDate?: (dateKey: string) => void;
}

export function GanzhiCalendarPanel({ selectedDate: externalDate, embedded = false, onSelectDate }: GanzhiCalendarPanelProps) {
  const now = React.useMemo(getBeijingNowParts, []);
  const [selected, setSelected] = React.useState(() => externalDate && DATE_PATTERN.test(externalDate) ? externalDate : now.dateStr);
  const [moreOpen, setMoreOpen] = React.useState(() => typeof window === 'undefined' || window.innerWidth >= 680);
  const monthKey = selected.slice(0, 7);
  const [year = now.year, month = 1] = monthKey.split('-').map(Number);

  React.useEffect(() => {
    if (externalDate && DATE_PATTERN.test(externalDate)) setSelected(externalDate);
  }, [externalDate]);

  const allTerms = React.useMemo(() => collectYearSolarTerms(year), [year]);
  const termsByDate = React.useMemo(() => {
    const byDate = new Map<string, CalendarTermItem[]>();
    for (const term of allTerms) {
      const entries = byDate.get(term.dateKey);
      if (entries) entries.push(term);
      else byDate.set(term.dateKey, [term]);
    }
    return byDate;
  }, [allTerms]);

  const cells = React.useMemo(() => {
    const start = new Date(Date.UTC(year, month - 1, 1));
    const gridStart = addDaysUtc(formatDateKey(year, month, 1), -start.getUTCDay());
    return Array.from({ length: 42 }, (_, index) =>
      buildCalendarCellModel(addDaysUtc(gridStart, index), monthKey, now.dateStr, termsByDate));
  }, [year, month, monthKey, now.dateStr, termsByDate]);
  const detail = React.useMemo(() => buildDayDetail(
    cells.find((cell) => cell.date === selected) ?? buildCalendarCellModel(selected, monthKey, now.dateStr, termsByDate),
  ), [cells, selected, monthKey, now.dateStr, termsByDate]);
  const boundaries = allTerms.filter((term) => term.isJie);
  const lastBoundary = [...boundaries].reverse().find((term) => term.dateKey <= selected);
  const nextBoundary = boundaries.find((term) => term.dateKey > selected);
  const monthTerms = allTerms.filter((term) => term.dateKey.startsWith(monthKey));

  const selectDate = (date: string) => {
    setSelected(date);
    onSelectDate?.(date);
  };
  const selectMonth = (value: string) => {
    if (value) selectDate(`${value}-${pad2(Math.min(28, Number(selected.slice(8, 10)) || 1))}`);
  };

  const monthButton = (step: -1 | 1) => {
    const previous = step === -1;
    const Chevron = previous ? ChevronLeft : ChevronRight;
    return <button type="button" className={monthNav} aria-label={previous ? '查看上个月' : '查看下个月'}
      disabled={previous ? monthKey <= '1900-01' : monthKey >= '2100-12'}
      onClick={() => selectMonth(shiftMonthKey(monthKey, step))}><Chevron className="size-4" aria-hidden="true" /></button>;
  };

  return <div className={cn('ganzhi-calendar-page ganzhi-calendar-panel', embedded && 'is-embedded')}>
    <section className={cn('workspace-ui-surface ganzhi-calendar-surface @container grid min-w-0 gap-3.5 p-3.5',
      embedded && 'border-0 bg-transparent p-0 shadow-none', 'max-sm:gap-2.5 max-sm:p-1')}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
            {monthButton(-1)}
            <label className="relative grid min-w-28 justify-items-center text-lg font-extrabold text-foreground focus-within:outline-2 focus-within:outline-primary">
              <span>{year}年{month}月</span>
              <input className="absolute inset-0 w-full cursor-pointer opacity-0" type="month" min="1900-01" max="2100-12"
                aria-label="选择月份" value={monthKey} onChange={(event) => selectMonth(event.target.value)} />
            </label>
            {monthButton(1)}
          </div>
        <button type="button" className={monthNav} onClick={() => selectDate(now.dateStr)}>今天</button>
      </header>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground" aria-label="月历图例">
        {(['黄道', '黑道'] as const).map((label) => (
          <span className="inline-flex items-center gap-1.5" key={label}>
            <i aria-hidden="true" className={cn('size-1.5 rounded-full', label === '黄道' ? 'bg-[#c48a2c]' : 'bg-[#7b6d8f]')} />
            {label}值神
          </span>
        ))}
        <span>节气标注· 节切月 / 中气不切月</span>
      </div>

      <div className="grid items-start gap-3.5 @[830px]:grid-cols-[minmax(0,1.45fr)_minmax(285px,0.8fr)]">
        <section className="min-w-0" aria-label={`${year}年${month}月干支月历`}>
          <div className="mb-1 grid grid-cols-7 text-center text-xs font-bold text-muted-foreground" aria-hidden="true">
            {WEEK_LABELS.map((day, index) => <span className={index % 6 === 0 ? 'text-primary-deep' : ''} key={day}>{day}</span>)}
          </div>
          <div className="ganzhi-calendar-grid grid grid-cols-7 gap-0.5 sm:gap-1" role="group">
            {cells.map((cell) => <MonthDay key={cell.date} cell={cell} selected={cell.date === selected} onSelect={selectDate} />)}
          </div>
          <div className="mt-3 grid gap-1 text-xs text-content-secondary" aria-label="本月节气交接">
            {monthTerms.map((term) => (
              <p className="flex flex-wrap gap-x-2" key={term.chinaDateTime}>
                <strong className="text-primary-deep">{term.name}</strong> {term.chinaDateTime.slice(5)}
                <span>{term.isJie ? `月柱 ${term.beforeMonthPillar} → ${term.afterMonthPillar}` : '中气 · 不切月'}</span>
              </p>
            ))}
          </div>
        </section>

        <section className="ganzhi-calendar-detail grid min-w-0 gap-3.5 rounded-xl bg-muted p-3.5">
          <header className="flex flex-wrap items-start justify-between gap-2.5">
            <div className="text-xs text-content-secondary">
              <p>选中日期 · {detail.weekday}</p>
              <h2 className="text-lg font-bold text-foreground">{detail.year}年{detail.month}月{detail.day}日</h2>
              <p>{detail.lunarFull} · <strong>{detail.dayGanzhi}日</strong></p>
            </div>
            <span className={cn('rounded-full px-2 py-1 text-xs font-bold',
              detail.valueGodFortune === '黄道' ? 'bg-amber-100 text-amber-950' : 'bg-violet-100 text-violet-950')}>
              {detail.valueGod} · {detail.valueGodFortune}
            </span>
          </header>

          <DayRecommendations title="传统宜忌" recommend={['宜', detail.recommends.join('、') || '诸事不宜']}
            avoid={['忌', detail.avoids.join('、') || '无特别忌项']} />
          <CalendarFacts rows={[
            ['四柱干支', `${detail.yearGanzhi} · ${detail.monthGanzhi} · ${detail.dayGanzhi}`],
            ['建除十二神', `${detail.dayOfficer}日`], ['冲煞', detail.clashText],
            ['九星 / 廿八宿', `${detail.nineStar} · ${detail.twentyEightStar}`],
          ]} />
          <details open={moreOpen} onToggle={(event) => setMoreOpen(event.currentTarget.open)}>
            <summary className="cursor-pointer rounded-md border border-border bg-card px-3 py-2 text-center text-xs font-bold text-content-secondary hover:text-primary-strong">
              {moreOpen ? '收起当日详历' : '展开当日详历'}
            </summary>
            <CalendarDayDetails detail={detail} lastBoundary={lastBoundary} nextBoundary={nextBoundary} />
          </details>
        </section>
      </div>
    </section>
  </div>;
}

function MonthDay({ cell, selected, onSelect }: { cell: CalendarCell; selected: boolean; onSelect: (date: string) => void }) {
  const dayTerm = cell.solarTerms[0]?.name;
  const termText = cell.solarTerms.map(({ name, isJie }) => isJie ? `${name}·节` : name).join(' ');
  const compactLunarDate = cell.lunarDate.endsWith('初一') ? cell.lunarDate.slice(0, -2) || '初一' : cell.lunarDate.slice(-2);
  const lucky = cell.valueGodFortune === '黄道';
  return <button type="button" aria-pressed={selected} aria-current={cell.isToday ? 'date' : undefined}
    onClick={() => onSelect(cell.date)}
    className={cn('ganzhi-calendar-cell grid min-w-0 cursor-pointer content-start gap-0.5 rounded-md border border-border bg-background px-1 py-1.5 text-center text-xs hover:border-primary sm:min-h-23 sm:px-1.5 sm:text-left',
      !cell.isCurrentMonth && 'opacity-60', selected && 'is-selected border-primary bg-ring-soft')}>
    <span className="flex items-center justify-center gap-1 sm:justify-between">
      <strong className={cn('text-sm text-foreground', cell.isToday && 'text-primary-deep')}>{cell.day}</strong>
      {cell.isToday && <em className="hidden rounded-full bg-ring-soft px-1 text-[10px] font-bold not-italic text-primary-deep sm:inline">今</em>}
    </span>
    <span className={cn('truncate text-[10px] sm:hidden', dayTerm ? 'text-primary-deep' : 'text-content-secondary')}>
      {dayTerm || compactLunarDate}
    </span>
    <i aria-hidden="true" className={cn('mx-auto size-1 rounded-full sm:hidden', lucky ? 'bg-[#c48a2c]' : 'bg-[#7b6d8f]')} />
    <span className="hidden truncate text-content-secondary sm:block">{cell.lunarDate}</span>
    <strong className="hidden text-foreground sm:block">{cell.dayGanzhi}</strong>
    <span className={cn('hidden truncate text-[10px] sm:block', lucky ? 'text-primary-deep' : 'text-muted-foreground')}>
      {cell.valueGod} · {cell.valueGodFortune}
    </span>
    {termText && <span title={termText} className="hidden truncate text-[10px] font-bold text-primary-deep sm:block">{termText}</span>}
  </button>;
}

function CalendarDayDetails({ detail, lastBoundary, nextBoundary }: {
  detail: DayDetail;
  lastBoundary?: CalendarTermItem;
  nextBoundary?: CalendarTermItem;
}) {
  return <div className="mt-3.5 grid gap-3.5">
    <CalendarSection title="月令交节">
      {([['前一交节', lastBoundary], ['后一交节', nextBoundary]] as const).map(([label, term]) => term && (
        <div key={label} className="flex gap-2 rounded-md bg-card p-2 text-xs">
          <span className="shrink-0 text-muted-foreground">{label}</span>
          <div className="grid gap-0.5">
            <strong className="text-foreground">{term.name}</strong>
            <small className="text-muted-foreground">{term.chinaDateTime} 中国标准时间</small>
            <b className="text-primary-deep">{term.beforeMonthPillar} → {term.afterMonthPillar}</b>
          </div>
        </div>
      ))}
    </CalendarSection>
    <CalendarSection title="本日节气">
      {detail.solarTerms.length ? detail.solarTerms.map((term) => (
        <div className="flex flex-wrap items-center gap-2 rounded-md bg-card p-2 text-xs" key={term.chinaDateTime}>
          <strong className="text-foreground">{term.name}</strong>
          <span className="text-muted-foreground">{term.chinaDateTime} 中国标准时间</span>
          <small className="text-primary-deep">{term.isJie ? '节 · 切月边界' : '中气 · 不切月'}</small>
        </div>
      )) : <p className="text-xs text-muted-foreground">本日无节气交接。</p>}
    </CalendarSection>
    <DayRecommendations title="吉神凶煞" recommend={['吉神', detail.luckyGods.slice(0, 12).join('、') || '—']}
      avoid={['凶煞', detail.unluckyGods.slice(0, 12).join('、') || '—']} />
    <CalendarSection title="十二时辰">
      <div className="grid grid-cols-2 gap-1.5 min-[351px]:grid-cols-3">
        {detail.hours.map(({ name, range, ganzhi, twelveStar, fortune }) => (
          <div key={name} className="grid min-w-0 gap-0.5 rounded-md bg-card p-1.5 text-xs last:col-span-full">
            <strong className="text-foreground">{name} · {ganzhi}</strong>
            <span className="text-muted-foreground">{range}</span>
            <small>{twelveStar} · {fortune}</small>
          </div>
        ))}
      </div>
    </CalendarSection>
  </div>;
}
