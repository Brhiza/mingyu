import { toast } from '../../../components/ui/toast';
import * as React from 'react';
import { CalendarDays, FolderOpen } from 'lucide-react';
import { type BirthPlaceModalController } from '../../contexts/WorkspaceModalContext';
import { getTimeIndexFromClock, normalizeTimeIndex, type PersonalCase } from '../../../web/workspace/cases-store';
import { formatFixedTimezoneOffset } from '../../../systems/shared/civil-time';
import { formatUtcOffsetTag, isOverseasZone } from '../../../web/global-time';
import { patchGlobalTimeRules } from '../../../web/web-settings';
import { validatePersonalCase } from '../../../web/workspace/case-birth';
import { cn } from '../../../lib/utils';
import { Checkbox, Select, TimeField, Button, Input } from '../../../components/ui/index';
import { SegmentedControl } from '../../../components/ui/segmented-control';
import { BaziReversePanel } from './BaziReversePanel';
import { emptyBirthClock, makeBirthClockPatch, resolveClockFromTimeIndex, type PersonFormCardHandle, type PersonInputMode, type PersonRole } from './person-form-helpers';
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
const hintClass = 'workspace-ui-field-hint text-[11px] leading-normal text-muted-foreground';

function FormField({ label, htmlFor, action, children }: {
  label: string; htmlFor?: string; action?: React.ReactNode; children: React.ReactNode;
}) {
  const title = <label htmlFor={htmlFor}>{label}</label>;
  return <div className="workspace-ui-field content-start">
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
    const { person, inputMode, personRef, stripReverse, commitPerson } = form;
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

    function togglePreciseMode(enabled: boolean) {
      form.setPreciseMode(enabled);
      const current = personRef.current;
      if (enabled) {
        if (current.birthHour === '' || current.birthMinute === '') {
          const { hour, minute } = resolveClockFromTimeIndex(current.timeIndex);
          patchBirth({ ...makeBirthClockPatch(hour, minute), useTrueSolarTime: true });
        } else {
          patchBirth({ useTrueSolarTime: true });
        }
        return;
      }
      const resolvedIndex = current.birthHour !== '' && current.birthMinute !== ''
        ? getTimeIndexFromClock(Number(current.birthHour), Number(current.birthMinute))
        : -1;
      patchBirth({
        ...emptyBirthClock,
        timeIndex: resolvedIndex >= 0 ? resolvedIndex : current.timeIndex,
        useTrueSolarTime: false,
        applyChinaDst: undefined,
        birthPlace: '',
        provinceId: '',
        provinceName: '',
        cityId: '',
        cityName: '',
        districtId: '',
        districtName: '',
        longitude: undefined,
        latitude: undefined,
        timezone: undefined,
        timeZoneId: undefined,
      });
    }

    function toggleSolarTime(useTrueSolarTime: boolean) {
      if (typeof localStorage !== 'undefined') {
        void patchGlobalTimeRules({
          defaultBirthUseTrueSolar: useTrueSolarTime,
          defaultTimeStandard: useTrueSolarTime ? 'true-solar' : 'beijing',
        });
      }
      const { birthHour, birthMinute, timeIndex } = personRef.current;
      const needsDefault = useTrueSolarTime && (birthHour === '' || birthMinute === '');
      if (needsDefault) {
        const { hour, minute } = resolveClockFromTimeIndex(timeIndex);
        patchBirth({ useTrueSolarTime, ...makeBirthClockPatch(hour, minute) });
        return;
      }
      patchBirth({ useTrueSolarTime });
    }

    const rangeActions = [
      {
        show: onOpenTimeReverse && allowUnknownTime, id: 'unknown-time-reverse-btn',
        title: '我不知道时辰', label: '按过往经历逆推 →', action: () => onOpenTimeReverse?.(form.getDraft(), role),
      },
      {
        show: onOpenRangeScan && form.preciseMode, id: 'unknown-minute-range-btn', title: '我不知道具体分秒', label: '按时间段排查边界 →',
        action: () => {
          const current = personRef.current;
          const validation = validatePersonalCase({ ...current, useTrueSolarTime: false });
          if (!validation.ok) return void toast.error(validation.message);
          onOpenRangeScan?.({ ...current }, role);
        },
      },
    ];

    const visibleRangeActions = rangeActions.filter(({ show }) => show);
    const birthDateField = (
      <div className="workspace-ui-form-row">
        <FormField label="出生日期">
          <Button {...button} data-testid={`${role}-wheel-picker-trigger`}
            className="workspace-ui-control address-trigger justify-between text-left text-[13px] font-normal" onClick={form.openBirthWheelPicker}>
            <span className="inline-flex items-center gap-1.5 truncate font-normal text-foreground">
              <CalendarDays className="size-3.5 shrink-0 text-primary-strong" aria-hidden="true" />
              <span className="truncate">{form.birthDateDisplay}</span>
            </span>
            <span className="address-trigger-arrow">选择</span>
          </Button>
        </FormField>
      </div>
    );

    return <section className={cn('@container', form.surfaceClasses)}>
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
            timeReverseBirthRange: undefined, birthTimeKind: 'candidate-midpoint',
            timezone: 8, timeZoneId: undefined, useTrueSolarTime: false, applyChinaDst: false,
          })} />
          : <>
            {form.isLunar && <div className="workspace-ui-form-row">
              <FormField label="月别">
                <SegmentedControl<boolean> value={Boolean(person.isLeapMonth)} onChange={(isLeapMonth) => patchBirth({ isLeapMonth })}
                  options={[{ label: '平月', value: false }, { label: '闰月', value: true }]} />
              </FormField>
            </div>}
            {!form.preciseMode ? (
              <>
                <div className="grid grid-cols-1 items-start gap-3 @[560px]:grid-cols-2">
                  {birthDateField}
                  <div className="workspace-ui-form-row">
                    <FormField label="出生时辰" htmlFor={inputId('time-index')}>
                      <Select id={inputId('time-index')} ariaLabel="选择出生时辰" value={form.currentTimeSelectValue} onValueChange={setTimeIndex}>
                        {form.dropdownOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                      </Select>
                    </FormField>
                  </div>
                </div>
                {!form.forcePrecise && <div className="workspace-ui-form-row">
                  <Checkbox id={inputId('precise-birth-mode')} checked={false}
                    label="精准时间与出生地" onChange={(event) => togglePreciseMode(event.target.checked)} />
                </div>}
              </>
            ) : (
              <>
                {birthDateField}
                <div className="grid grid-cols-1 items-start gap-3 @[560px]:grid-cols-2">
                  <div className="workspace-ui-form-row">
                    <FormField label={form.birthTimeLabel} htmlFor={inputId('birth-time')}>
                      <TimeField id={inputId('birth-time')} title="选择精准出生时分"
                        ariaLabel={form.candidateMidpoint ? '候选区间中点（估算）' : '精准时分'}
                        placeholder="如 14:30" clearable value={preciseTime} onChange={updateClock} />
                      {form.trueSolarHint && <div className={hintClass}>{form.trueSolarHint}</div>}
                    </FormField>
                  </div>
                  <div className="workspace-ui-form-row">
                    <FormField label={form.useTrueSolarTime ? '出生地（必填）' : '出生地（选填）'} htmlFor={inputId('birth-place')} action={!form.useTrueSolarTime && person.birthPlace && (
                      <Button {...button} className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground" onClick={clearPlace}>清除</Button>
                    )}>
                      <Button {...button} id={inputId('birth-place')} className="workspace-ui-control address-trigger justify-between text-left text-[13px] font-normal" onClick={form.handleOpenPlaceModal}>
                        <span className={person.birthPlace ? 'truncate text-foreground' : 'truncate text-subtle-foreground'}>
                          {person.birthPlace
                            ? (isOverseasZone({ timeZoneId: person.timeZoneId, timezone: person.timezone }) && typeof person.timezone === 'number'
                              ? `${person.birthPlace} (${formatUtcOffsetTag(person.timezone)})`
                              : person.birthPlace)
                            : (form.useTrueSolarTime ? '请选择城市' : '选择城市')}
                        </span>
                        <span className="address-trigger-arrow">{person.birthPlace ? '更换' : '选择'}</span>
                      </Button>
                    </FormField>
                  </div>
                </div>
                {(!form.forcePrecise || form.canApplyChinaDst) && <div className="workspace-ui-form-row flex flex-wrap items-center gap-x-5 gap-y-2">
                  {!form.forcePrecise && <>
                    <Checkbox id={inputId('precise-birth-mode')} checked
                      label="精准时间与出生地" onChange={(event) => togglePreciseMode(event.target.checked)} />
                    <Checkbox id={inputId('true-solar-time')} checked={Boolean(person.useTrueSolarTime)}
                      label="真太阳时校正" onChange={(event) => toggleSolarTime(event.target.checked)} />
                  </>}
                  {form.canApplyChinaDst ? (
                    <Checkbox id={inputId('china-dst')} checked={Boolean(person.applyChinaDst)}
                      label="1986–1991中国夏令时校正" onChange={(event) => patch({ applyChinaDst: event.target.checked })} />
                  ) : null}
                </div>}
                {form.repeatedOffsets.length > 0 && <div className="workspace-ui-form-row">
                  <FormField label="出生时间夏令时回拨偏移" htmlFor={inputId('dst-offset')}>
                    <Select id={inputId('dst-offset')} value={form.selectedRepeatedOffset ?? ''}
                      onChange={(event) => patch({ timezone: event.target.value ? Number(event.target.value) : undefined })}>
                      <option value="">选择回拨前或回拨后</option>
                      {form.repeatedOffsets.map((offset, index) => (
                        <option key={offset} value={offset}>
                          {index === 0 ? '回拨前' : '回拨后'} UTC{formatFixedTimezoneOffset(offset)}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                </div>}
              </>
            )}
            {visibleRangeActions.length > 0 && (
              <div className={cn('grid grid-cols-1 gap-2', visibleRangeActions.length > 1 && '@[560px]:grid-cols-2')}>
                {visibleRangeActions.map(({ id, title, label, action }) => (
                  <div key={id} className="workspace-ui-form-row person-unknown-time-row -mt-0.5">
                    <Button {...button} data-testid={`${role}-${id}`} onClick={action}
                      className="person-unknown-time-trigger flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-lg border border-dashed border-border-contrast bg-muted px-3 py-2 text-left transition-colors hover:border-solid hover:border-primary-strong hover:bg-accent max-[679px]:min-h-8.5 max-[679px]:px-2.5 max-[679px]:py-1.5">
                      <strong className="whitespace-nowrap text-[13px] font-bold text-primary-strong">{title}</strong>
                      <span className="text-xs text-content-secondary">{label}</span>
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </>}
        {person.reverseSource && <div className={hintClass}>
          {reverseSummary(person.reverseSource)}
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

function reverseSummary({ pillars, intervalStart, intervalEnd }: NonNullable<PersonalCase['reverseSource']>) {
  return `四柱 ${pillars.year} ${pillars.month} ${pillars.day} ${pillars.hour}。北京时间 ${intervalStart} 至 ${intervalEnd}（不含终点）。支持区间的项目保留完整候选，其余按区间中点估算。`;
}
