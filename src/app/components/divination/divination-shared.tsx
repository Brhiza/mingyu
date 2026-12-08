import { StudioButton } from './StudioButton';
import * as React from 'react';
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, MapPin, RefreshCw, Sparkles } from 'lucide-react';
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
  const targetCols = columns ?? (count >= 5 ? 'auto' : count);
  const colClass = targetCols === 3 ? 'sm:grid-cols-3' : targetCols === 4 ? 'sm:grid-cols-4' : targetCols === 'auto' ? 'sm:grid-cols-[repeat(auto-fit,minmax(124px,1fr))]' : '';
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
  layout?: 'inline' | 'sheet';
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
  stepUnit = 'shichen', layout = 'inline', onChangeTimeMode, onChangeCustomDate, onChangeCustomTime, onChangeUseTrueSolar,
  onChangePlace, onRefreshCurrent, onStepTime,
}: UnifiedTimeProps) {
  const isCurrent = timeMode === 'current';
  const moment = isCurrent ? `${nowDateStr.slice(5)} ${nowTimeStr}` : `${customDate.slice(5)} ${customTime}`;
  const fullMoment = isCurrent ? `${nowDateStr} ${nowTimeStr}` : `${customDate} ${customTime}`;
  const [prevStepLabel, nextStepLabel] = UNIFIED_STEP_LABELS[stepUnit];

  const openPlace = () => openPlacePickerModal({
    currentDisplayName: placeDisplayName,
    onSelect: (entry) => {
      onChangePlace(entry.displayName, entry.longitude, entry.latitude);
    },
  });

  const step = (delta: -1 | 1, label: string, Icon: typeof ChevronLeft, sheet = false) => onStepTime && (
    <StudioButton
      className={sheet
        ? 'inline-grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-lg border border-border bg-card text-foreground hover:border-primary'
        : studioStepButton}
      title={label} aria-label={label} onClick={() => onStepTime(delta)}>
      <Icon className="size-3.5" aria-hidden="true" />
    </StudioButton>
  );

  if (layout === 'sheet') {
    const refreshChip = isCurrent && onRefreshCurrent ? (
      <StudioButton
        className="inline-flex h-9 w-full min-w-0 items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground tabular-nums hover:border-primary"
        title="刷新此刻时间" aria-label="刷新此刻" onClick={onRefreshCurrent}>
        <span className="truncate">{fullMoment}</span>
        <RefreshCw className="size-3 shrink-0 opacity-70" aria-hidden="true" />
      </StudioButton>
    ) : (
      <span className="inline-flex h-9 w-full min-w-0 items-center justify-center rounded-lg border border-border bg-card px-3 text-xs font-semibold text-content-secondary tabular-nums">
        {fullMoment}
      </span>
    );

    return <div className="unified-time-sheet grid w-full justify-items-stretch gap-3 text-left" aria-label={fieldLabel}>
      <div className="grid gap-1.5">
        <span className="text-xs font-semibold text-content-secondary">{fieldLabel}</span>
        <SegmentedControl<'current' | 'custom'> className="w-full" value={timeMode} onChange={onChangeTimeMode}
          options={[{ value: 'current', label: '此刻' }, { value: 'custom', label: '自定' }]} />
      </div>
      {isCurrent ? (
        <div className={onStepTime ? 'grid grid-cols-[36px_minmax(0,1fr)_36px] items-center gap-2' : 'grid'}>
          {step(-1, prevStepLabel, ChevronLeft, true)}
          {refreshChip}
          {step(1, nextStepLabel, ChevronRight, true)}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          <div className="grid gap-1 text-xs font-semibold text-content-secondary">
            <span>日期</span>
            <DateField compact title={`选择${actionLabel}日期`} ariaLabel={`${actionLabel}日期`} showTodayAction value={customDate}
              onChange={(next) => onChangeCustomDate(next || nowDateStr)} />
          </div>
          <div className="grid gap-1 text-xs font-semibold text-content-secondary">
            <span>时间</span>
            <TimeField compact title={`选择${actionLabel}时间`} ariaLabel={`${actionLabel}时间（北京时间）`} showNowAction value={customTime}
              onChange={(next) => onChangeCustomTime(next || nowTimeStr)} />
          </div>
        </div>
      )}
      <div className="grid gap-1.5">
        <span className="text-xs font-semibold text-content-secondary">时间标准</span>
        <SegmentedControl<'beijing' | 'true-solar'> className="w-full"
          value={useTrueSolar ? 'true-solar' : 'beijing'}
          options={[{ value: 'beijing', label: '北京时间' }, { value: 'true-solar', label: '真太阳时' }]}
          onChange={(val) => onChangeUseTrueSolar(val === 'true-solar')} />
      </div>
      {useTrueSolar ? (
        <div className="grid gap-1.5">
          <span className="text-xs font-semibold text-content-secondary">排盘地点</span>
          <StudioButton
            className="flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 text-xs text-foreground hover:border-primary-strong"
            onClick={openPlace}>
            <span className="flex min-w-0 items-center gap-1.5">
              <MapPin className="size-3.5 shrink-0 text-primary-strong" aria-hidden="true" />
              <span className="truncate font-medium tabular-nums">{`${placeDisplayName} · ${placeLongitude.toFixed(1)}°E`}</span>
            </span>
            <span className="shrink-0 font-semibold text-primary-strong">更换</span>
          </StudioButton>
        </div>
      ) : null}
    </div>;
  }

  return <div className="unified-time-block" aria-label={fieldLabel}>
    <div className="unified-time-controls flex min-w-0 flex-wrap items-center justify-center gap-2">
      <div className="utb-clock-group inline-flex items-center gap-1.5">
        <SegmentedControl<'current' | 'custom'> size="sm" value={timeMode} onChange={onChangeTimeMode}
          options={[{ value: 'current', label: '此刻' }, { value: 'custom', label: '自定' }]} />
        {step(-1, prevStepLabel, ChevronLeft)}
        {isCurrent && onRefreshCurrent ? <StudioButton className={clockChip} title="刷新此刻时间" aria-label="刷新此刻" onClick={onRefreshCurrent}>
          <span>{moment}</span>
          <RefreshCw className="size-3 shrink-0 opacity-70" aria-hidden="true" />
        </StudioButton> : <span className={`${clockChip} is-static`}>{moment}</span>}
        {step(1, nextStepLabel, ChevronRight)}
      </div>
      <SegmentedControl<'beijing' | 'true-solar'>
        size="sm"
        value={useTrueSolar ? 'true-solar' : 'beijing'}
        options={[{ value: 'beijing', label: '北京时间' }, { value: 'true-solar', label: '真太阳时' }]} onChange={(val) => onChangeUseTrueSolar(val === 'true-solar')} />
      {useTrueSolar ? <StudioButton className="unified-place-pill inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-muted px-2.5 text-xs font-semibold text-content-secondary hover:border-primary"
        onClick={openPlace}>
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
    <Input type="text" className="workspace-ui-control" value={value} placeholder={placeholder}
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
    <Select value={value} onValueChange={(next) => onChange(next as T)}>
      {options.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
    </Select>
  </label>;
}
