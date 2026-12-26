import * as React from 'react';
import { CalendarDays } from 'lucide-react';
import { createClientId } from '../../../lib/client-id';
import { StudioButton } from './StudioButton';
import { isChinaDstApplicable } from '../../../systems/china-dst';
import { civilShichenHours } from '../../../systems/shared/shichen';
import { Button, DateField } from '../../../components/ui/index';
import { GanzhiCalendarPanel } from '../culture/GanzhiCalendarPanel';
import { PersonBirthWheel } from '../person/PersonBirthWheel';
import { buildBirthWheelColumns } from '../person/birth-wheel-columns';
import {
  ALMANAC_TOPICS, LabeledInput, LabeledSelect, SHICHEN_OPTIONS, addDaysToDateStr,
  type AlmanacParticipantDraft,
} from './divination-shared';

const sectionClass = 'almanac-form-section grid min-w-0 gap-3 border-t border-t-border py-4 first:border-t-0 first:pt-0.5 last:pb-0.5 max-[721px]:gap-2.5 max-[721px]:py-3.5';
const sectionHead = 'almanac-form-section-head flex flex-wrap items-center justify-between gap-2 text-sm font-bold';
const CALENDARS = [{ value: 'solar', label: '公历' }, { value: 'lunar', label: '农历' }] as const;
const GENDERS = [{ value: '', label: '不限' }, { value: '男', label: '男命' }, { value: '女', label: '女命' }] as const;
const WEEKENDS = [['any', '日期不限'], ['prefer', '优先周末'], ['avoid', '避开周末']] as const;
const TIMES = [['work-hours', '工作时间'], ['morning', '优先上午'], ['afternoon', '优先下午']] as const;
const EXTRAS = [['bazi', '结合八字喜用'], ['moon', '附带月相']] as const;
type Weekend = typeof WEEKENDS[number][0];
type TimePreference = typeof TIMES[number][0];
type Change<T = string> = (next: T) => void;
function joinSummaryParts(parts: readonly string[]) {
  return parts.filter(Boolean).join(' · ');
}

interface AlmanacFormProps {
  topic: string; customKeyword: string; startDate: string; endDate: string; nowDateStr: string; weekendPref: Weekend; timePrefs: readonly TimePreference[];
  participants: readonly AlmanacParticipantDraft[];
  includeBaziMatch?: boolean; includeMoonPhase?: boolean;
  paged?: boolean; pageOffset?: number;
  onChangeTopic: Change; onChangeCustomKeyword: Change; onChangeStartDate: Change; onChangeEndDate: Change; onChangeWeekendPref: Change<Weekend>; onChangeTimePrefs: Change<TimePreference[]>;
  onChangeIncludeBaziMatch?: Change<boolean>; onChangeIncludeMoonPhase?: Change<boolean>;
  onChangePaged?: Change<boolean>; onChangePageOffset?: Change<number>;
  onChangeParticipants: Change<AlmanacParticipantDraft[]>;
}

function PreferenceButtons<T extends string>({ options, active, onClick, ariaLabel }: {
  options: ReadonlyArray<readonly [T, string]>; active: readonly T[]; onClick: Change<T>; ariaLabel: string;
}) {
  return <div role="group" aria-label={ariaLabel} className="flex flex-wrap gap-1">
    {options.map(([id, label]) => <Button key={id} variant={active.includes(id) ? 'pillActive' : 'pill'} size="xs" aria-pressed={active.includes(id)} onClick={() => onClick(id)}>{label}</Button>)}
  </div>;
}

export function AlmanacForm({ topic, customKeyword, startDate, endDate, nowDateStr, weekendPref, timePrefs, participants,
  includeBaziMatch = false, includeMoonPhase = false, paged = false, pageOffset = 0,
  onChangeTopic, onChangeCustomKeyword, onChangeStartDate, onChangeEndDate, onChangeWeekendPref, onChangeTimePrefs,
  onChangeIncludeBaziMatch, onChangeIncludeMoonPhase, onChangePaged, onChangePageOffset, onChangeParticipants,
}: AlmanacFormProps) {
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${(endDate >= startDate ? endDate : startDate)}T00:00:00Z`);
  const spanDays = Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1) : 1;
  function selectStart(date: string, offset: number) {
    onChangeStartDate(date);
    if (endDate < date) onChangeEndDate(addDaysToDateStr(date, offset));
  }

  const dateFields = [
    {
      id: 'almanac-start-date-input', label: '开始日期', value: startDate,
      onChange: (date: string) => selectStart(date || nowDateStr, 20)
    },
    {
      id: 'almanac-end-date-input', label: '结束日期', value: endDate,
      minDate: startDate, onChange: (date: string) => onChangeEndDate(date || startDate)
    },
  ];
  const addParticipant = () => onChangeParticipants([...participants, {
    id: createClientId('p'), name: '本人', gender: '', year: '1990', month: '5', day: '15',
    shichenIndex: '', calendar: 'solar',
  }]);

  const renderDate = ({ id, label, ...props }: typeof dateFields[number]) => <div className="form-item workspace-ui-field">
    <label htmlFor={id}>{label}</label>
    <DateField id={id} title={`选择${label}`} ariaLabel={label} showTodayAction {...props} />
  </div>;

  return <div className="almanac-form almanac-form-flow grid min-w-0 gap-3.5">
    <section className={`${sectionClass} almanac-calendar-section`}>
      <GanzhiCalendarPanel selectedDate={startDate} onSelectDate={(date) => selectStart(date, 0)} />
    </section>
    <section className={sectionClass}>
      <div className={sectionHead}><strong>择日事项</strong></div>
      <div className="almanac-topic-grid grid grid-cols-2 gap-1.5 sm:grid-cols-5" role="group" aria-label="择日事项">
        {ALMANAC_TOPICS.map(({ value, label }) => <Button key={value} variant={topic === value ? 'pillActive' : 'secondary'} size="sm"
          aria-pressed={topic === value} onClick={() => onChangeTopic(value)}>{label}</Button>)}
      </div>
      {topic === 'custom' && <LabeledInput label="自定义黄历宜忌词" value={customKeyword} placeholder="输入黄历宜忌关键词" onChange={onChangeCustomKeyword} />}
    </section>
    <section className={`${sectionClass} almanac-date-section`}>
      <div className={sectionHead}>
        <strong>择吉日期范围</strong>
        <div className="almanac-quick-ranges ws-scroll-fade-x ws-scroll-fade-sm flex items-center gap-1 overflow-x-auto rounded-lg bg-muted p-1">
          {[7, 21, 30, 90, 180].map((days) => <Button key={days} variant="ghost" size="xs" onClick={() => onChangeEndDate(addDaysToDateStr(startDate, days - 1))}>{days}天</Button>)}
        </div>
      </div>
      <div className="almanac-date-fields grid w-full grid-cols-[minmax(180px,1fr)_auto_minmax(180px,1fr)] items-end gap-3 max-[721px]:grid-cols-2 max-[721px]:gap-2">
        {renderDate(dateFields[0]!)}<span className="pb-2 text-xs text-muted-foreground max-[721px]:hidden" aria-hidden="true">至</span>{renderDate(dateFields[1]!)}
      </div>
      <div className="almanac-common-options grid gap-2 text-xs text-muted-foreground sm:flex sm:flex-wrap sm:items-center">
        <div className="flex flex-wrap items-center gap-2"><span>日期</span><PreferenceButtons ariaLabel="日期偏好" options={WEEKENDS} active={[weekendPref]} onClick={onChangeWeekendPref} /></div>
        <div className="flex flex-wrap items-center gap-2"><span>时段</span><PreferenceButtons ariaLabel="时段偏好" options={TIMES} active={timePrefs} onClick={(id) =>
          onChangeTimePrefs(timePrefs.includes(id) ? timePrefs.filter((item) => item !== id) : [...timePrefs, id])} /></div>
        {(onChangeIncludeBaziMatch || onChangeIncludeMoonPhase) && <div className="flex flex-wrap items-center gap-2">
          <span>附加</span>
          <PreferenceButtons
            ariaLabel="附加信息"
            options={EXTRAS}
            active={[...(includeBaziMatch ? (['bazi'] as const) : []), ...(includeMoonPhase ? (['moon'] as const) : [])]}
            onClick={(id) => {
              if (id === 'bazi') onChangeIncludeBaziMatch?.(!includeBaziMatch);
              if (id === 'moon') onChangeIncludeMoonPhase?.(!includeMoonPhase);
            }}
          />
        </div>}
        {spanDays > 7 && onChangePaged && (
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant={paged ? 'pillActive' : 'pill'} size="xs" aria-pressed={paged}
              onClick={() => onChangePaged(!paged)}>
              按7天分页查看
            </Button>
            {paged && onChangePageOffset && (
              <span className="inline-flex items-center gap-1">
                <Button type="button" variant="ghost" size="xs" disabled={pageOffset <= 0}
                  onClick={() => onChangePageOffset(Math.max(0, pageOffset - 7))}>上一页</Button>
                <span className="tabular-nums">第 {pageOffset + 1}–{Math.min(spanDays, pageOffset + 7)}/{spanDays}天</span>
                <Button type="button" variant="ghost" size="xs" disabled={pageOffset + 7 >= spanDays}
                  onClick={() => onChangePageOffset(pageOffset + 7)}>下一页</Button>
              </span>
            )}
          </div>
        )}
      </div>
    </section>
    <section className={sectionClass}>
      <div className={sectionHead}>
        <div><strong>参与人</strong></div>
        <div className="almanac-participant-actions flex items-center justify-end gap-[7px]">
          <StudioButton className="workspace-ui-button is-secondary is-small" onClick={addParticipant}>手动添加</StudioButton>
        </div>
      </div>
      {participants.length > 0 && <div className="almanac-participant-list grid overflow-hidden rounded-xl border border-border bg-[var(--surface-elevated)]">
        {participants.map((participant, index) => <ParticipantEditor key={participant.id} participant={participant} index={index}
          update={(patch) => onChangeParticipants(participants.map((item) =>
            item.id === participant.id ? { ...item, ...patch } : item))}
          remove={() => onChangeParticipants(participants.filter(({ id }) => id !== participant.id))} />)}
      </div>}
    </section>
  </div>;
}

function ParticipantEditor({ participant, index, update, remove }: {
  participant: AlmanacParticipantDraft; index: number; update: Change<Partial<AlmanacParticipantDraft>>; remove: () => void;
}) {
  const { name, year, month, day, calendar, shichenIndex, gender } = participant;
  const isLunar = calendar === 'lunar';
  const [wheelOpen, setWheelOpen] = React.useState(false);
  const [wheelDraft, setWheelDraft] = React.useState<string[]>([year || '1990', month || '5', day || '15']);
  const [wheelQuickText, setWheelQuickText] = React.useState('');
  const wheelColumns = React.useMemo(
    () => buildBirthWheelColumns({ year, month }, wheelDraft, isLunar),
    [year, month, wheelDraft, isLunar],
  );
  const openWheel = () => {
    setWheelDraft([
      String(Math.min(2100, Math.max(1900, Number(year) || 1990))),
      String(Math.min(12, Math.max(1, Number(month) || 5))),
      String(Math.min(31, Math.max(1, Number(day) || 15))),
    ]);
    setWheelQuickText('');
    setWheelOpen(true);
  };
  const displayDate = `${isLunar ? '农历' : '公历'} ${year || '----'}-${isLunar && participant.leapMonth ? '闰' : ''}${month ? month.padStart(2, '0') : '--'}-${day ? day.padStart(2, '0') : '--'}`;
  const imported = participant.importedBirth;
  const shichen = imported?.exact
    ? [imported.exact.hour, imported.exact.minute, imported.exact.second].map(n => String(n).padStart(2, '0')).join(':')
    : SHICHEN_OPTIONS.find(({ value }) => value === shichenIndex)?.label ?? '时辰不详';
  const offset = imported?.timezone ?? (imported?.timeZoneId ? undefined : 8);
  const chinaDstActive = Boolean(imported?.applyChinaDst) && isChinaDstApplicable({
    year: Number(year),
    month: Number(month),
    day: Number(day),
    calendar,
    leapMonth: calendar === 'lunar' ? Boolean(participant.leapMonth) : false,
    timezone: imported?.timezone,
    timeZoneId: imported?.timeZoneId,
    ...(imported?.exact
      ? { hour: imported.exact.hour, minute: imported.exact.minute }
      : shichenIndex !== ''
        ? { shichen: civilShichenHours(Number(shichenIndex)) }
        : {}),
  });
  const basis = [
    imported?.timeZoneId,
    offset === undefined ? '' : `UTC${offset >= 0 ? '+' : ''}${offset}`,
    chinaDstActive && '中国历史夏令时校正',
    imported?.trueSolarLongitude !== undefined && `真太阳时（经度 ${imported.trueSolarLongitude}°）`,
  ].filter(Boolean).join(' · ');
  const genderLabel = gender === '男' ? '男命' : gender === '女' ? '女命' : '';
  return <details className="almanac-participant-item border-b border-border last:border-b-0" open>
    <summary className="flex cursor-pointer list-none items-center gap-2 p-2.5">
      <span className="almanac-participant-index grid size-7 place-items-center rounded-[9px] bg-[var(--accent-surface)] text-xs font-bold text-primary-deep">{index + 1}</span>
      <span className="almanac-participant-summary grid min-w-0 flex-1 gap-0.5 text-xs">
        <strong className="truncate">{name || `参与人${index + 1}`}</strong>
        <small className="truncate text-muted-foreground">{joinSummaryParts([displayDate, shichen, genderLabel])}</small>
      </span>
      <span className="almanac-participant-edit text-[11px] text-muted-foreground">编辑</span>
    </summary>
    <div className="almanac-participant-editor grid gap-2.5 border-t border-t-border bg-[var(--surface-muted)] p-3">
      <div className="grid grid-cols-2 gap-2">
        <LabeledInput label="称呼" value={name} placeholder="本人" onChange={(name) => update({ name })} />
        <LabeledSelect label="性别（用于大运神煞）" options={GENDERS} value={gender}
          onChange={(value) => update({ gender: (value === '男' || value === '女' ? value : '') })} />
      </div>
      {!year || !month || !day ? <p className="text-xs text-destructive">出生年月日不全，补齐后才参与择日。</p> : null}
      {imported ? <div className="grid gap-2 text-xs">
        <span>沿用住宅档案 · {displayDate} {shichen} · {basis}</span>
        <StudioButton onClick={() => update({ importedBirth: undefined })}>改为手填（清除档案精确时刻与校正，按 UTC+8）</StudioButton>
      </div> : <>
      <div className="workspace-ui-field form-item">
        <span>出生日期</span>
        <Button type="button" variant={null} size={null}
          className="workspace-ui-control address-trigger justify-between text-left text-[13px] font-normal"
          onClick={openWheel}>
          <span className="inline-flex items-center gap-1.5 truncate text-foreground">
            <CalendarDays className="size-3.5 shrink-0 text-primary-strong" aria-hidden="true" />
            <span className="truncate tabular-nums">{displayDate}</span>
          </span>
          <span className="address-trigger-arrow">选择</span>
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <LabeledSelect label="历法" options={CALENDARS} value={calendar} onChange={(calendar) => update({ calendar, leapMonth: false })} />
        <LabeledSelect label="时辰（UTC+8）" options={SHICHEN_OPTIONS} value={shichenIndex}
          onChange={(shichenIndex) => update({ shichenIndex })} />
      </div>
      {isLunar && <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={!!participant.leapMonth} onChange={(event) => update({ leapMonth: event.currentTarget.checked })} />闰月
      </label>}
      </>}
      <StudioButton onClick={remove} className="almanac-participant-remove min-h-7 cursor-pointer justify-self-end border-0 bg-transparent px-[7px] py-[3px] text-[11px] text-muted-foreground hover:text-destructive">
        移除此人
      </StudioButton>
    </div>
    <PersonBirthWheel
      wheelOpen={wheelOpen}
      isLunar={isLunar}
      wheelColumns={wheelColumns}
      wheelDraft={wheelDraft}
      wheelQuickText={wheelQuickText}
      setWheelQuickText={setWheelQuickText}
      setWheelDraft={setWheelDraft}
      confirmWheelPicker={([nextY = '1990', nextM = '5', nextD = '15']) => {
        update({ year: nextY, month: nextM, day: nextD });
        setWheelOpen(false);
      }}
      setWheelOpen={setWheelOpen}
    />
  </details>;
}
