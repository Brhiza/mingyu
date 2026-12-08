import { StudioButton } from './StudioButton';
import { Button, DateField } from '../../../components/ui/index';
import { GanzhiCalendarPanel } from '../culture/GanzhiCalendarPanel';
import {
  ALMANAC_TOPICS, LabeledInput, LabeledSelect, SHICHEN_OPTIONS, addDaysToDateStr,
  type AlmanacParticipantDraft,
} from './divination-shared';

const sectionClass = 'almanac-form-section grid min-w-0 gap-3 border-t border-t-border py-4 first:border-t-0 first:pt-0.5 last:pb-0.5 max-[721px]:gap-2.5 max-[721px]:py-3.5';
const sectionHead = 'almanac-form-section-head flex flex-wrap items-center justify-between gap-2 text-sm font-bold';
const DATE_FIELDS = [['year', '年', '1990'], ['month', '月', '5'], ['day', '日', '15']] as const;
const CALENDARS = [{ value: 'solar', label: '公历' }, { value: 'lunar', label: '农历' }] as const;
const WEEKENDS = [['any', '日期不限'], ['prefer', '优先周末'], ['avoid', '避开周末']] as const;
const TIMES = [['work-hours', '工作时间'], ['morning', '优先上午'], ['afternoon', '优先下午']] as const;
type Weekend = typeof WEEKENDS[number][0];
type TimePreference = typeof TIMES[number][0];
type Change<T = string> = (next: T) => void;

interface AlmanacFormProps {
  topic: string; customKeyword: string; startDate: string; endDate: string; nowDateStr: string; weekendPref: Weekend; timePrefs: readonly TimePreference[];
  participants: readonly AlmanacParticipantDraft[]; onChangeTopic: Change; onChangeCustomKeyword: Change; onChangeStartDate: Change; onChangeEndDate: Change; onChangeWeekendPref: Change<Weekend>; onChangeTimePrefs: Change<TimePreference[]>;
  onChangeParticipants: Change<AlmanacParticipantDraft[]>;
}

function PreferenceButtons<T extends string>({ options, active, onClick }: {
  options: ReadonlyArray<readonly [T, string]>; active: readonly T[]; onClick: Change<T>;
}) {
  return <div role="group" className="flex flex-wrap gap-1">
    {options.map(([id, label]) => <Button key={id} variant={active.includes(id) ? 'pillActive' : 'pill'} size="xs" aria-pressed={active.includes(id)} onClick={() => onClick(id)}>{label}</Button>)}
  </div>;
}

export function AlmanacForm({ topic, customKeyword, startDate, endDate, nowDateStr, weekendPref, timePrefs, participants,
  onChangeTopic, onChangeCustomKeyword, onChangeStartDate, onChangeEndDate, onChangeWeekendPref, onChangeTimePrefs, onChangeParticipants,
}: AlmanacFormProps) {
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
    id: `p-${Date.now()}`, name: '本人', gender: '', year: '1990', month: '5', day: '15',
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
        <div className="flex flex-wrap items-center gap-2"><span>日期</span><PreferenceButtons options={WEEKENDS} active={[weekendPref]} onClick={onChangeWeekendPref} /></div>
        <div className="flex flex-wrap items-center gap-2"><span>时段</span><PreferenceButtons options={TIMES} active={timePrefs} onClick={(id) =>
          onChangeTimePrefs(timePrefs.includes(id) ? timePrefs.filter((item) => item !== id) : [...timePrefs, id])} /></div>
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
  const { name, year, month, day, calendar, shichenIndex } = participant;
  const shichen = SHICHEN_OPTIONS.find(({ value }) => value === shichenIndex)?.label ?? '时辰不详';
  return <details className="almanac-participant-item border-b border-border last:border-b-0" open>
    <summary className="flex cursor-pointer list-none items-center gap-2 p-2.5">
      <span className="almanac-participant-index grid size-7 place-items-center rounded-[9px] bg-[var(--accent-surface)] text-xs font-bold text-primary-deep">{index + 1}</span>
      <span className="almanac-participant-summary grid min-w-0 flex-1 gap-0.5 text-xs">
        <strong className="truncate">{name || `参与人${index + 1}`}</strong>
        <small className="truncate text-muted-foreground">{`${calendar === 'lunar' ? '农历' : '公历'} ${year}-${month}-${day} · ${shichen}`}</small>
      </span>
      <span className="almanac-participant-edit text-[11px] text-muted-foreground">编辑</span>
    </summary>
    <div className="almanac-participant-editor grid gap-2.5 border-t border-t-border bg-[var(--surface-muted)] p-3">
      <div className="grid grid-cols-2 gap-2">
        <LabeledInput label="称呼" value={name} placeholder="本人" onChange={(name) => update({ name })} />
        <LabeledSelect label="历法" options={CALENDARS} value={calendar} onChange={(calendar) => update({ calendar })} />
      </div>
      <div className="grid grid-cols-3 gap-2">
        {DATE_FIELDS.map(([key, label, placeholder]) => <LabeledInput key={key} label={label} value={participant[key]} placeholder={placeholder}
          onChange={(value) => update({ [key]: value.replace(/[^\d]/g, '').slice(0, key === 'year' ? 4 : 2) })} />)}
      </div>
      <div className="workspace-ui-form-row">
        <LabeledSelect label="时辰" options={SHICHEN_OPTIONS} value={shichenIndex}
          onChange={(shichenIndex) => update({ shichenIndex })} />
      </div>
      <StudioButton onClick={remove} className="almanac-participant-remove min-h-7 cursor-pointer justify-self-end border-0 bg-transparent px-[7px] py-[3px] text-[11px] text-muted-foreground hover:text-destructive">
        移除此人
      </StudioButton>
    </div>
  </details>;
}
