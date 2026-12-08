import { toast } from '../../../components/ui/toast';
import * as React from 'react';
import { CalendarDays, FolderOpen } from 'lucide-react';
import { type BirthPlaceModalController } from '../../contexts/WorkspaceModalContext';
import { clampNumericField, getTimeIndexFromClock, normalizeTimeIndex, type PersonalCase } from '../../../web/workspace/cases-store';
import { validatePersonalCase } from '../../../web/workspace/case-birth';
import { Checkbox, Select, TimeField, Button, Input } from '../../../components/ui/index';
import { SegmentedControl } from '../../../components/ui/segmented-control';
import { BaziReversePanel } from './BaziReversePanel';
import { emptyBirthClock, makeBirthClockPatch, type PersonFormCardHandle, type PersonInputMode, type PersonRole } from './person-form-helpers';
import { PersonBirthWheel } from './PersonBirthWheel';
import { usePersonFormCard } from './usePersonFormCard';

export interface PersonFormCardProps {
  role?: PersonRole;
  sectionTitle?: string;
  initialCase?: Partial<PersonalCase>;
  forcePreciseBirthPlace?: boolean;
  allowUnknownTime?: boolean;
  allowPillarsMode?: boolean;
  showNameField?: boolean;
  showCasePickerButton?: boolean;
  showSaveToCaseOption?: boolean;
  defaultSaveToCase?: boolean;
  footerHint?: string;
  className?: string;
  birthPlaceModal?: BirthPlaceModalController;
  onRequestCasePicker?: (
    role: PersonRole,
    applyCase: (selected: PersonalCase, isTemporary: boolean) => void,
  ) => void;
  onOpenTimeReverse?: (person: PersonalCase, role: PersonRole) => void;
  onOpenRangeScan?: (person: PersonalCase, role: PersonRole) => void;
  onChange?: (
    person: PersonalCase,
    meta: { inputMode: PersonInputMode; saveToCase: boolean },
  ) => void;
}

const button = { type: 'button', variant: null, size: null } as const;
const dateFields = [
  { key: 'year', label: '出生年', placeholder: '如 1995' },
  { key: 'month', label: '月', placeholder: '1-12' },
  { key: 'day', label: '日', placeholder: '1-31' },
] as const;
const hintClass = 'workspace-ui-field-hint text-[11px] leading-normal text-muted-foreground';

function FormField({ label, htmlFor, action, children }: {
  label: string; htmlFor?: string; action?: React.ReactNode; children: React.ReactNode;
}) {
  const title = <label htmlFor={htmlFor}>{label}</label>;
  return <div className="workspace-ui-field">
    {action ? <div className="flex items-center justify-between gap-2">{title}{action}</div> : title}
    {children}
  </div>;
}

export const PersonFormCard = React.forwardRef<PersonFormCardHandle, PersonFormCardProps>(
  function PersonFormCard(props, ref) {
    const {
      role = 'self', sectionTitle, showNameField = true, showCasePickerButton = true,
      showSaveToCaseOption = true, allowUnknownTime = true, onOpenTimeReverse, onOpenRangeScan, footerHint,
    } = props;
    const form = usePersonFormCard(props, ref);
    const { person, inputMode, personRef, stripReverse, commitPerson, manualDateMode } = form;
    const inputId = (field: string) => `${role}-${field}-input`;
    const patch = (changes: Partial<PersonalCase>) => commitPerson({ ...personRef.current, ...changes });
    const patchBirth = (changes: Partial<PersonalCase>) => commitPerson({ ...stripReverse(personRef.current), ...changes });
    const preciseTime = person.birthHour !== '' && person.birthMinute !== ''
      ? `${person.birthHour.padStart(2, '0')}:${person.birthMinute.padStart(2, '0')}` : '';

    function updateClock(time: string) {
      if (!time) return patchBirth(emptyBirthClock);
      const [birthHour = '', birthMinute = ''] = time.split(':');
      patchBirth(makeBirthClockPatch(birthHour, birthMinute));
    }

    const setTimeIndex = (value: string) => patchBirth({ ...emptyBirthClock, timeIndex: normalizeTimeIndex(value) });

    function updateMode(mode: PersonInputMode) {
      const current = personRef.current;
      commitPerson(mode === 'pillars' ? current : {
        ...current, calendar: mode, reverseSource: null,
        ...(mode === 'solar' && { isLeapMonth: false }),
      }, mode);
    }

    function clearPlace() {
      patch({
        birthPlace: '', provinceId: '', provinceName: '', cityId: '', cityName: '', districtId: '', districtName: '',
        longitude: undefined, latitude: undefined, timezone: undefined, timeZoneId: undefined,
      });
    }

    function toggleSolarTime(useTrueSolarTime: boolean) {
      const { birthHour, birthMinute, timeIndex } = personRef.current;
      const needsDefault = useTrueSolarTime && (birthHour === '' || birthMinute === '');
      const nextHour = needsDefault ? '12' : birthHour;
      const nextMinute = needsDefault ? '00' : birthMinute;
      const resolvedIndex = nextHour !== '' && nextMinute !== ''
        ? getTimeIndexFromClock(Number(nextHour), Number(nextMinute))
        : -1;
      patchBirth({
        useTrueSolarTime,
        birthHour: nextHour,
        birthMinute: nextMinute,
        ...(useTrueSolarTime && resolvedIndex >= 0 ? { timeIndex: resolvedIndex } : { timeIndex }),
      });
    }

    const rangeActions = [
      {
        show: onOpenTimeReverse && allowUnknownTime, id: 'unknown-time-reverse-btn',
        title: '我不知道时辰', label: '按过往经历逆推 →', action: () => onOpenTimeReverse?.(form.getDraft(), role),
      },
      {
        show: onOpenRangeScan, id: 'unknown-minute-range-btn', title: '我不知道具体分秒', label: '按时间段排查边界 →',
        action: () => {
          const current = personRef.current;
          const validation = validatePersonalCase({ ...current, useTrueSolarTime: false });
          if (!validation.ok) return void toast.error(validation.message);
          onOpenRangeScan?.({ ...current }, role);
        },
      },
    ];

    return <section className={form.surfaceClasses}>
      <div className="workspace-ui-form-heading person-form-card-heading flex items-center justify-between gap-3 max-[679px]:mb-0.5">
        <h2 className="m-0 text-[15px] font-bold leading-snug text-foreground">{sectionTitle || (role === 'partner' ? '命主二' : '出生资料')}</h2>
        {showCasePickerButton && <Button {...button} className="workspace-ui-button is-secondary is-small" onClick={form.handleOpenPickerDialog}>
          <FolderOpen className="size-3.5 shrink-0" aria-hidden="true" />选择档案
        </Button>}
      </div>
      <div className="workspace-ui-form-body">
        <div className={showNameField
          ? 'workspace-ui-form-row form-row-flex person-name-gender-row grid-cols-[minmax(0,1.3fr)_minmax(130px,0.9fr)] items-end gap-3'
          : 'workspace-ui-form-row'}>
          {showNameField && <FormField label="姓名" htmlFor={inputId('name')}>
            <Input id={inputId('name')} type="text" className="workspace-ui-control" placeholder="请输入姓名"
              value={person.name} onChange={(event) => patch({ name: event.target.value, generatedName: false })} />
          </FormField>}
          <FormField label="性别">
            <SegmentedControl<'male' | 'female'> value={person.gender} onChange={(gender) => patch({ gender })}
              options={[{ label: '男', value: 'male' }, { label: '女', value: 'female' }]} />
          </FormField>
        </div>
        <div className="workspace-ui-form-row">
          <FormField label="日期输入"><SegmentedControl value={inputMode} options={form.modeOptions} onChange={updateMode} /></FormField>
        </div>
        {inputMode === 'pillars' ? <BaziReversePanel key={form.personRevision} source={person.reverseSource}
          onInvalidate={() => { if (personRef.current.reverseSource) patch({ reverseSource: null }); }}
          onSelect={({ source, ...birth }) => patch({
            ...birth, calendar: 'solar', isLeapMonth: false, reverseSource: source,
          })} />
          : <>
            {form.isLunar && <div className="workspace-ui-form-row">
              <FormField label="月别">
                <SegmentedControl<boolean> value={Boolean(person.isLeapMonth)} onChange={(isLeapMonth) => patchBirth({ isLeapMonth })}
                  options={[{ label: '平月', value: false }, { label: '闰月', value: true }]} />
              </FormField>
            </div>}
            <div className="workspace-ui-form-row">
              <FormField label="出生日期与时间" action={
                <Button {...button} onClick={() => form.setManualDateMode((value) => !value)}
                  className="min-h-7.5 cursor-pointer rounded-full border border-border bg-muted px-2.5 text-xs font-semibold text-primary-strong transition-colors hover:border-border-contrast hover:bg-accent">
                  {manualDateMode ? '切回滚轮' : '手动输入'}
                </Button>
              }>
                {!manualDateMode && <Button {...button} data-testid={`${role}-wheel-picker-trigger`}
                  className="workspace-ui-control address-trigger text-[13px] font-normal" onClick={form.openBirthWheelPicker}>
                  <span className="inline-flex items-center gap-1.5 truncate font-normal text-foreground">
                    <CalendarDays className="size-3.5 shrink-0 text-primary-strong" aria-hidden="true" />
                    <span className="truncate">{form.mobileDateDisplay}</span>
                  </span>
                  <span className="address-trigger-arrow">选择</span>
                </Button>}
              </FormField>
            </div>
            {manualDateMode && <div className="workspace-ui-form-row workspace-ui-date-row grid-cols-3 max-[520px]:grid-cols-[1.2fr_0.9fr_0.9fr] max-[520px]:gap-1.75">
              {dateFields.map(({ key, label, placeholder }) => <FormField key={key} label={label} htmlFor={inputId(key)}>
                <Input id={inputId(key)} type="text" inputMode="numeric" pattern="[0-9]*" placeholder={placeholder}
                  className="workspace-ui-control" value={person[key]}
                  onChange={(event) => patchBirth({ [key]: clampNumericField(key, event.target.value) })} />
              </FormField>)}
            </div>}
            <div className="workspace-ui-form-row">
              <FormField label={form.birthTimeLabel} htmlFor={inputId('birth-time')}>
                <TimeField id={inputId('birth-time')} title="选择精准出生时分"
                  ariaLabel={form.candidateMidpoint ? '候选区间中点（估算）' : '精准时分'}
                  placeholder="如 14:30" clearable value={preciseTime} onChange={updateClock} />
                {form.trueSolarHint && <div className={hintClass}>{form.trueSolarHint}</div>}
              </FormField>
            </div>
            {!form.useTrueSolarTime && manualDateMode && <div className="workspace-ui-form-row">
              <FormField label="大致时辰（选填）" htmlFor={inputId('time-index')}>
                <Select id={inputId('time-index')} ariaLabel="选择出生时辰" value={form.currentTimeSelectValue} onValueChange={setTimeIndex}>
                  {form.dropdownOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                </Select>
              </FormField>
            </div>}
            <div className="workspace-ui-form-row">
              <FormField label="出生地（选填）" htmlFor={inputId('birth-place')} action={person.birthPlace && (
                <Button {...button} className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground" onClick={clearPlace}>清除</Button>
              )}>
                <Button {...button} id={inputId('birth-place')} className="workspace-ui-control address-trigger text-[13px] font-normal" onClick={form.handleOpenPlaceModal}>
                  <span className={person.birthPlace ? 'truncate text-foreground' : 'truncate text-subtle-foreground'}>
                    {person.birthPlace || '选择城市'}
                  </span>
                  <span className="address-trigger-arrow">{person.birthPlace ? '更换' : '选择'}</span>
                </Button>
              </FormField>
            </div>
            {!form.forcePrecise && <div className="workspace-ui-form-row">
              <Checkbox id={inputId('true-solar-time')} checked={Boolean(person.useTrueSolarTime)}
                label="真太阳时校正" onChange={(event) => toggleSolarTime(event.target.checked)} />
            </div>}
            {rangeActions.filter(({ show }) => show).map(({ id, title, label, action }) => (
              <div key={id} className="workspace-ui-form-row person-unknown-time-row -mt-0.5">
                <Button {...button} data-testid={`${role}-${id}`} onClick={action}
                  className="person-unknown-time-trigger flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-lg border border-dashed border-border-contrast bg-muted px-3 py-2 text-left transition-colors hover:border-solid hover:border-primary-strong hover:bg-accent max-[679px]:min-h-8.5 max-[679px]:px-2.5 max-[679px]:py-1.5">
                  <strong className="whitespace-nowrap text-[13px] font-bold text-primary-strong">{title}</strong>
                  <span className="text-xs text-content-secondary">{label}</span>
                </Button>
              </div>
            ))}
          </>}
        {person.reverseSource && <div className={hintClass}>
          {reverseSummary(person.reverseSource, preciseTime)}
        </div>}
        {showSaveToCaseOption && <div className="workspace-ui-form-row">
          <Checkbox id={`${role}-save-case-checkbox`} checked={form.saveToCase} label="排盘时同步保存到命例档案"
            onChange={(event) => commitPerson(personRef.current, form.inputModeRef.current, event.target.checked)} />
        </div>}
      </div>
      {footerHint && <div className="workspace-ui-form-case-hint border-t border-border pt-2.5 text-xs text-content-secondary">{footerHint}</div>}
      <PersonBirthWheel {...form} />
    </section>;
  },
);

function reverseSummary({ pillars, intervalStart, intervalEnd }: NonNullable<PersonalCase['reverseSource']>, time: string) {
  return `已选日期（四柱输入）：${pillars.year} ${pillars.month} ${pillars.day} ${pillars.hour}；候选区间 ${intervalStart} 至 ${intervalEnd}（起点含、终点不含）。采用区间起点 ${time || '代表时刻'}（北京时间）。`;
}
