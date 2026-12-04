import profileCluesData from './time-reverse-profile-clues.json';
import { MapPin } from 'lucide-react';
import { clampNumericField } from '../../web/workspace/cases-store';
import { timeReversePlacePatch, FUZZY_TIME_SLOTS, TIME_REVERSE_CHIPS, type TimeReverseDraft, type TimeReverseKnownInfo, type TimeReverseMilestones, type TimeReverseProfileInfo } from '../../web/workspace/time-reverse';
import { Card, Checkbox, DateField, Button } from '../../components/ui/index';
import { cn } from '../../lib/utils';
import { ChipSuggestions, ClozeBlank } from '../components/time-reverse/TimeReverseClozeParts';
import { TimeReverseMilestonesSection } from '../components/time-reverse/TimeReverseMilestonesSection';
import { readClueFields, TimeReverseClueCard } from '../components/time-reverse/TimeReverseClueCard';

const profileClues = profileCluesData.map(readClueFields<keyof TimeReverseProfileInfo>);



const birthCard = 'min-w-0 rounded-xl border border-border bg-popover p-3.5';
const sentenceClass = 'text-sm leading-[2.2] text-card-foreground';
const genders = [['', '不填性别'], ['male', '男'], ['female', '女']] as const;
const calendars = [['solar', '公历'], ['lunar', '农历']] as const;
const dateFields = [
  { id: 'year', suffix: '年', label: '出生年份', placeholder: '如 1995', widthClass: 'w-22 text-center' },
  { id: 'month', suffix: '月', label: '出生月份', placeholder: '月', widthClass: 'w-15 text-center' },
  { id: 'day', suffix: '日', label: '出生日期', placeholder: '日', widthClass: 'w-15 text-center' },
] as const;
const fuzzyFields = [
  { id: 'fuzzyHourFrom', label: '大约几点起', suffix: '点到' },
  { id: 'fuzzyHourTo', label: '大约几点止', suffix: '点之间。' },
] as const;

function Choices<T extends string>({ value, options, onChange }: {
  value: T; options: ReadonlyArray<readonly [T, string]>; onChange: (value: T) => void;
}) {
  return <span className="mx-1 inline-flex items-center gap-1 rounded-lg border border-border bg-card p-0.5 align-middle">
    {options.map(([id, label]) => <Button variant={null} size={null} type="button" key={id} onClick={() => onChange(id)}
      className={cn('cursor-pointer rounded-md px-2 py-0.5 text-xs transition-colors',
        id === value ? 'bg-accent font-bold text-accent-foreground' : 'text-content-secondary hover:text-foreground')}>{label}</Button>)}
  </span>;
}

export function TimeReverseClues({
  updateKnown, draft, handleOpenPlaceModal, updateProfile, updateMilestones, handleAddCustomMilestone, handleUpdateCustomMilestone, handleRemoveCustomMilestone,
}: {
  updateKnown: (patch: Partial<TimeReverseKnownInfo>) => void;
  draft: TimeReverseDraft;
  handleOpenPlaceModal: () => void;
  updateProfile: (patch: Partial<TimeReverseProfileInfo>) => void;
  updateMilestones: (patch: Partial<TimeReverseMilestones>) => void;
  handleAddCustomMilestone: () => void;
  handleUpdateCustomMilestone: (id: string, patch: Partial<{ when: string; event: string; impact: string; }>) => void;
  handleRemoveCustomMilestone: (id: string) => void;
}) {
  const { known } = draft;
  const lunar = known.calendar === 'lunar';
  const date = known.year.length === 4 && known.month && known.day
    ? `${known.year}-${known.month.padStart(2, '0')}-${known.day.padStart(2, '0')}` : '';
  function selectDate(next: string) {
    const [year = '', month = '', day = ''] = next.split('-');
    updateKnown({ year, month: month ? String(Number(month)) : '', day: day ? String(Number(day)) : '' });
  }

  return <>
    <Card className="grid min-w-0 grid-cols-1 gap-3.5 p-4 sm:p-5">
      <h2 className="m-0 text-[15px] font-bold text-foreground">一、出生线索</h2>
      <div className={birthCard}>
        <div className={sentenceClass}>
          <span>我是</span>
          <Choices value={known.gender} options={genders} onChange={(gender) => updateKnown({ gender })} />
          <span>，</span>
          <Choices value={known.calendar} options={calendars} onChange={(calendar) =>
            updateKnown({ calendar, ...(calendar === 'solar' && { isLeapMonth: false }) })} />
          {lunar && <Checkbox className="mx-1 align-middle" checked={known.isLeapMonth} label="闰月"
            onChange={(event) => updateKnown({ isLeapMonth: event.target.checked })} />}
          <span className="whitespace-nowrap">出生在</span>
          {!lunar ? <DateField compact title="选择出生公历日期" ariaLabel="出生公历日期" placeholder="选择出生日期"
            defaultPickerValue="1995-01-01" className="mx-1 inline-flex w-auto align-middle" value={date} onChange={selectDate} />
            : dateFields.map(({ id, label, suffix, placeholder, widthClass }) => <span key={id}>
              <ClozeBlank value={known[id]} placeholder={placeholder} widthClass={widthClass} ariaLabel={label} inputMode="numeric"
                onChange={(value) => updateKnown({ [id]: clampNumericField(id, value) })} /><span>{suffix}</span>
            </span>)}
          <span>，出生地大概在</span>
          <ClozeBlank value={known.birthPlace} onChange={(value) => updateKnown({ ...timeReversePlacePatch(value), birthPlace: value })}
            placeholder="如 四川成都 / 不填" widthClass="min-w-37.5" ariaLabel="出生地点" />
          <Button variant={null} size={null} type="button" onClick={handleOpenPlaceModal}
            className="mx-1 inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-border bg-card px-2 align-middle text-xs font-semibold text-content-secondary hover:border-border-contrast hover:text-foreground">
            <MapPin className="size-3" aria-hidden="true" /><span>选择城市</span>
          </Button>
        </div>
      </div>
      <div className={birthCard}>
        <div className={sentenceClass}>
          <span>家里人隐约记得我大约是在</span>
          <ClozeBlank value={known.fuzzyTimeSlot} onChange={(fuzzyTimeSlot) => updateKnown({ fuzzyTimeSlot })}
            placeholder="如：上午 / 天快亮 / 饭点前后" widthClass="min-w-50" ariaLabel="模糊出生时段" />
          <span>出生的；如果记得大概钟点，大约在</span>
          {fuzzyFields.map(({ id, label, suffix }) => <span key={id}>
            <ClozeBlank value={known[id]} onChange={(value) => updateKnown({ [id]: value })} placeholder="几"
              widthClass="w-14 text-center" ariaLabel={label} inputMode="numeric" /><span>{suffix}</span>
          </span>)}
        </div>
        <ChipSuggestions chips={FUZZY_TIME_SLOTS} value={known.fuzzyTimeSlot}
          onSelect={(fuzzyTimeSlot) => updateKnown({ fuzzyTimeSlot })} mode="replace" />
      </div>
      <div className={birthCard}>
        <div className={sentenceClass}>
          <span>关于出生当天，家人还常提起的一个小细节是：</span>
          <ClozeBlank value={known.birthMemory} onChange={(birthMemory) => updateKnown({ birthMemory })}
            placeholder="比如：刚吃完午饭、外面在下雨、剖腹产选的时间" widthClass="min-w-60 sm:min-w-80" ariaLabel="出生当天细节" />
          <span>。</span>
        </div>
        <ChipSuggestions chips={TIME_REVERSE_CHIPS.birthMemory} value={known.birthMemory} onSelect={(birthMemory) => updateKnown({ birthMemory })} />
      </div>
    </Card>
    <Card className="grid gap-3.5 p-4 sm:p-5">
      <h2 className="m-0 text-[15px] font-bold text-foreground">二、外貌、体质与性格</h2>
      {profileClues.map((fields) => <TimeReverseClueCard key={fields[0][0]} fields={fields} values={draft.profile}
        onChange={(field, value) => updateProfile({ [field]: value })} />)}
    </Card>
    <TimeReverseMilestonesSection draft={draft} onUpdateMilestones={updateMilestones} onAddCustomMilestone={handleAddCustomMilestone}
      onUpdateCustomMilestone={handleUpdateCustomMilestone} onRemoveCustomMilestone={handleRemoveCustomMilestone} />
  </>;
}
