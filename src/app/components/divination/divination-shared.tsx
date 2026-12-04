import { StudioButton } from './StudioButton';
import * as React from 'react';
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, RefreshCw, Sparkles } from 'lucide-react';
import { openPlacePickerModal } from '../../contexts/WorkspaceModalContext';
import { SegmentedControl } from '../../../components/ui/segmented-control';
import { DateField, Select, TimeField, Input } from '../../../components/ui/index';

import { studioStepButton } from './studio-classes';

const clockChip = 'utb-now-chip inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-border bg-muted px-2.5 text-xs font-semibold whitespace-nowrap text-content-secondary tabular-nums';

export * from './divination-catalog';

export function CardOptionGrid<T extends string>({ value, options, onSelect, columns, className = '' }: {
  value: T;
  options: ReadonlyArray<{
    id: T; label: string; icon?: React.ComponentType<{ className?: string }>; instant?: boolean;
  }>;
  onSelect: (next: T) => void;
  columns?: 2 | 3 | 4; className?: string;
}) {
  const count = options.length;
  const colClass = columns ? `is-cols-${columns}` : count >= 5 ? 'is-cols-auto' : `is-cols-${count}`;
  return <div className={`divination-card-selector-grid grid grid-cols-2 gap-2 w-full min-w-0 min-[640px]:gap-3 ${colClass}${className ? ` ${className}` : ''}`}>
    {options.map((opt) => {
      const isActive = value === opt.id;
      const Icon = opt.icon ?? Sparkles;
      return <StudioButton key={opt.id}
        className="divination-card-option flex min-w-0 cursor-pointer items-center gap-2 rounded-xl border border-border bg-popover p-2
          text-left hover:border-primary aria-pressed:border-primary aria-pressed:bg-accent sm:p-3" aria-pressed={isActive}
        onClick={() => {
          if (!opt.instant && isActive) return;
          onSelect(opt.id);
        }}>
        <Icon className="size-4 shrink-0 text-primary-strong" />
        <strong className="truncate text-sm">{opt.label}</strong>
        {opt.instant ? <ArrowUpRight className="ml-auto size-3.5 shrink-0" aria-hidden="true" /> :
          isActive && <Check className="ml-auto size-3.5 shrink-0" aria-hidden="true" />}
      </StudioButton>;
    })}
  </div>;
}

export function DateTimeInputs({ actionLabel, customDate, customTime, defaultDate, defaultTime,
  onChangeDate, onChangeTime,
}: {
  actionLabel: string; customDate: string; customTime: string; defaultDate: string; defaultTime: string;
  onChangeDate: (next: string) => void;
  onChangeTime: (next: string) => void;
}) {
  return <div className="divination-extra-panel divination-time-panel grid gap-3 p-3 border border-border rounded-[14px] bg-[var(--surface-muted)] -mt-1">
    <div className="workspace-ui-form-row is-two-column">
      <div className="workspace-ui-field">
        <span>{`${actionLabel}日期`}</span>
        <DateField title={`选择${actionLabel}日期`} ariaLabel={`${actionLabel}日期`} showTodayAction value={customDate}
          onChange={(next) => onChangeDate(next || defaultDate)} />
      </div>
      <div className="workspace-ui-field">
        <span>{`${actionLabel}时间（北京时间）`}</span>
        <TimeField title={`选择${actionLabel}时间`} ariaLabel={`${actionLabel}时间（北京时间）`} showNowAction value={customTime} onChange={(next) => onChangeTime(next || defaultTime)} />
      </div>
    </div>
  </div>;
}

const UNIFIED_STEP_LABELS: Record<'shichen' | 'day' | 'month' | 'year', readonly [string, string]> = {
  shichen: ['上一时辰', '下一时辰'],
  day: ['上一日', '下一日'],
  month: ['上一月', '下一月'],
  year: ['上一年', '下一年'],
};

export interface UnifiedTimeProps {
  fieldLabel?: string; actionLabel?: string; supportTrueSolar?: boolean; timeMode: 'current' | 'custom';
  customDate: string; customTime: string; nowDateStr: string; nowTimeStr: string; useTrueSolar: boolean;
  placeDisplayName: string; placeLongitude: number; stepUnit?: 'shichen' | 'day' | 'month' | 'year';
  onChangeTimeMode: (mode: 'current' | 'custom') => void;
  onChangeCustomDate: (next: string) => void;
  onChangeCustomTime: (next: string) => void;
  onChangeUseTrueSolar: (checked: boolean) => void;
  onChangePlace: (displayName: string, longitude: number, latitude?: number) => void;
  onRefreshCurrent?: () => void;
  onStepTime?: (delta: -1 | 1) => void;
}

export function UnifiedTimeBlock({ fieldLabel = '起卦时间', actionLabel = '起卦', timeMode, customDate,
  customTime, nowDateStr, nowTimeStr, useTrueSolar, placeDisplayName, placeLongitude,
  stepUnit = 'shichen', onChangeTimeMode, onChangeCustomDate, onChangeCustomTime, onChangeUseTrueSolar,
  onChangePlace, onRefreshCurrent, onStepTime,
}: UnifiedTimeProps) {
  const isCurrent = timeMode === 'current';
  const moment = isCurrent ? `${nowDateStr.slice(5)} ${nowTimeStr}` : `${customDate.slice(5)} ${customTime}`;
  const [prevStepLabel, nextStepLabel] = UNIFIED_STEP_LABELS[stepUnit];

  const step = (delta: -1 | 1, label: string, Icon: typeof ChevronLeft) => onStepTime && <StudioButton className={studioStepButton} title={label} aria-label={label} onClick={() => onStepTime(delta)}>
    <Icon className="size-3.5" aria-hidden="true" />
  </StudioButton>;

  return <div className="unified-time-block grid w-full justify-items-center gap-2" aria-label={fieldLabel}>
    <div className="unified-time-controls flex min-w-0 flex-wrap items-center justify-center gap-2">
      <div className="utb-clock-group inline-flex items-center gap-1.5">
        <SegmentedControl<'current' | 'custom'> value={timeMode} onChange={onChangeTimeMode}
          options={[{ value: 'current', label: '此刻' }, { value: 'custom', label: '自定' }]} />
        {step(-1, prevStepLabel, ChevronLeft)}
        {isCurrent && onRefreshCurrent ? <StudioButton className={clockChip} title="刷新此刻时间" aria-label="刷新此刻" onClick={onRefreshCurrent}>
          <span>{moment}</span>
          <RefreshCw className="size-3 shrink-0 opacity-70" aria-hidden="true" />
        </StudioButton> : <span className={`${clockChip} is-static`}>{moment}</span>}
        {step(1, nextStepLabel, ChevronRight)}
      </div>
      <SegmentedControl<'beijing' | 'true-solar'>
        value={useTrueSolar ? 'true-solar' : 'beijing'}
        options={[{ value: 'beijing', label: '北京时间' }, { value: 'true-solar', label: '真太阳时' }]} onChange={(val) => onChangeUseTrueSolar(val === 'true-solar')} />
      {useTrueSolar ? <StudioButton className="unified-place-pill inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-muted px-2.5 text-xs font-semibold text-content-secondary hover:border-primary"
        onClick={() => {
          openPlacePickerModal({
            currentDisplayName: placeDisplayName,
            onSelect: (entry) => {
              onChangePlace(entry.displayName, entry.longitude, entry.latitude);
            },
          });
        }}>
        <span>{`${placeDisplayName} · ${placeLongitude.toFixed(1)}°E`}</span>
        <em>更换</em>
      </StudioButton> : null}
    </div>
    {timeMode === 'custom' ? <DateTimeInputs actionLabel={actionLabel} customDate={customDate} customTime={customTime} defaultDate={nowDateStr} defaultTime={nowTimeStr} onChangeDate={onChangeCustomDate}
      onChangeTime={onChangeCustomTime} /> : null}
  </div>;
}

export function LabeledInput({ label, value, placeholder, onChange }: { label: string; value: string; placeholder: string; onChange: (val: string) => void; }) {
  return <label className="workspace-ui-field form-item">
    <span>{label}</span>
    <Input type="text" className="workspace-ui-control form-input" value={value} placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)} />
  </label>;
}

export function LabeledSelect<T extends string>({ label, options, value, onChange }: {
  label: string; options: ReadonlyArray<{ value: T; label: string }>; value: T;
  onChange: (val: T) => void;
}) {
  if (options.length <= 6) {
    return <div className="workspace-ui-field form-item">
      <span>{label}</span>
      <SegmentedControl<T>
        value={value} options={options} onChange={onChange} />
    </div>;
  }
  return <label className="workspace-ui-field form-item">
    <span>{label}</span>
    <Select className="form-input" value={value} onValueChange={(next) => onChange(next as T)}>
      {options.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
    </Select>
  </label>;
}
