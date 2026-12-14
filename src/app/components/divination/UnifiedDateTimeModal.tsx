import * as React from 'react';
import {
  DateTimePickerModal,
  type DateTimeGlobalLocationValue,
  type DateTimeShichenSelection,
} from '../../../components/ui/DateTimePickerModal';
import {
  formatUtcOffsetTag, shiftZonedClock,
  isOverseasZone,
  resolveGlobalZoneOffset,
  type TimeRegionScope,
} from '../../../web/global-time';
import { openPlacePickerModal } from '../../contexts/WorkspaceModalContext';

export interface TrueSolarPlaceChangeMeta {
  timezone?: number;
  timeZoneId?: string;
  isOverseas?: boolean;
}

export interface UnifiedTimeProps {
  fieldLabel?: string; actionLabel?: string; supportTrueSolar?: boolean; supportRange?: boolean;
  timeMode: 'current' | 'custom' | 'range';
  customDate: string; customTime: string; rangeEndDate?: string; rangeEndTime?: string;
  nowDateStr: string; nowTimeStr: string; useTrueSolar: boolean;
  placeDisplayName: string; placeLongitude: number; placeLatitude?: number;
  placeTimezone?: number; placeTimeZoneId?: string; placeRegion?: TimeRegionScope;
  stepUnit?: 'shichen' | 'day' | 'month' | 'year';
  layout?: 'inline' | 'sheet';
  onChangeTimeMode: (mode: 'current' | 'custom' | 'range') => void;
  onChangeCustomDate?: (next: string) => void;
  onChangeCustomTime?: (next: string) => void;
  rangeEndOffset?: number;
  onChangeRangeEndOffset?: (offset?: number) => void;
  onChangeRangeEndDate?: (next: string) => void;
  onChangeRangeEndTime?: (next: string) => void;
  onSelectCustomMoment?: (nextDate: string, nextTime: string) => void;
  onSelectRangeWindow?: (startDate: string, startTime: string, endDate: string, endTime: string) => void;
  onChangeUseTrueSolar: (checked: boolean) => void;
  onChangePlace: (displayName: string, longitude: number, latitude?: number, zone?: TrueSolarPlaceChangeMeta) => void;
  onRefreshCurrent?: () => void;
  onStepTime?: (delta: -1 | 1) => void;
}

export function openUnifiedPlacePicker(
  region: TimeRegionScope,
  currentDisplayName: string,
  onPicked: (next: { displayName: string; longitude: number; latitude?: number; timezone: number; timeZoneId: string; isOverseas: boolean }) => void,
) {
  openPlacePickerModal({
    initialRegion: region,
    currentDisplayName,
    onSelect: (entry) => {
      const timezone = entry.timezone ?? 8;
      const timeZoneId = entry.timeZoneId ?? '';
      const isOverseas = entry.level === 'overseas' || isOverseasZone({ timezone, timeZoneId });
      onPicked({
        displayName: entry.displayName,
        longitude: entry.longitude,
        latitude: entry.latitude,
        timezone,
        timeZoneId,
        isOverseas,
      });
    },
  });
}

interface UnifiedModalControllerProps {
  open: boolean;
  onClose: () => void;
  actionLabel: string;
  isRange: boolean;
  supportRange: boolean;
  pickerTarget: 'start' | 'end';
  activeDate: string;
  activeTime: string;
  endDate: string;
  endTime: string;
  props: Pick<
    UnifiedTimeProps,
    | 'useTrueSolar'
    | 'placeDisplayName'
    | 'placeLongitude'
    | 'placeLatitude'
    | 'placeTimezone'
    | 'placeTimeZoneId'
    | 'placeRegion'
    | 'onRefreshCurrent'
    | 'onChangeTimeMode'
    | 'onChangeCustomDate'
    | 'onChangeCustomTime'
    | 'rangeEndOffset'
    | 'onChangeRangeEndOffset'
    | 'onChangeRangeEndDate'
    | 'onChangeRangeEndTime'
    | 'onSelectCustomMoment'
    | 'onSelectRangeWindow'
    | 'onChangeUseTrueSolar'
    | 'onChangePlace'
  >;
}

export function buildPickedGlobalLocation(
  picked: {
    isOverseas?: boolean;
    displayName: string;
    longitude: number;
    latitude?: number;
    timezone: number;
    timeZoneId: string;
  },
  current: DateTimeGlobalLocationValue,
): DateTimeGlobalLocationValue {
  return {
    region: picked.isOverseas ? 'overseas' : 'domestic',
    placeDisplayName: picked.displayName,
    placeLongitude: picked.longitude,
    placeLatitude: picked.latitude ?? current.placeLatitude,
    placeTimezone: picked.timezone,
    placeTimeZoneId: picked.timeZoneId,
    useTrueSolar: true,
  };
}

export function UnifiedDateTimeModal({
  open,
  onClose,
  actionLabel,
  isRange,
  supportRange,
  pickerTarget,
  activeDate,
  activeTime,
  endDate,
  endTime,
  props,
}: UnifiedModalControllerProps) {
  const {
    useTrueSolar, placeDisplayName, placeLongitude, placeLatitude = 39.9042,
    placeTimezone = 8, placeTimeZoneId = '', placeRegion,
    onRefreshCurrent, onChangeTimeMode, onChangeCustomDate, onChangeCustomTime,
    onChangeRangeEndDate, onChangeRangeEndTime, onSelectCustomMoment, onSelectRangeWindow,
    onChangeUseTrueSolar, onChangePlace,
  } = props;

  const editingEnd = pickerTarget === 'end';
  const zone = { timeZoneId: placeTimeZoneId, timezone: placeTimezone };
  const zoneMeta = resolveGlobalZoneOffset(editingEnd ? endDate : activeDate, editingEnd ? endTime : activeTime,
    zone, editingEnd ? props.rangeEndOffset ?? placeTimezone : placeTimezone);
  const overseas = placeRegion === 'overseas' || isOverseasZone({ timezone: zoneMeta.offsetHours, timeZoneId: placeTimeZoneId });
  const zoneTag = overseas ? `当地时间 · ${formatUtcOffsetTag(zoneMeta.offsetHours)}` : '北京时间';

  const applyLocation = (next?: DateTimeGlobalLocationValue) => {
    if (!next) return;
    if (next.useTrueSolar !== useTrueSolar) onChangeUseTrueSolar(next.useTrueSolar);
    const sameZone = next.placeTimeZoneId === placeTimeZoneId && Boolean(placeTimeZoneId);
    if (editingEnd) props.onChangeRangeEndOffset?.(next.placeTimezone);
    else if (!sameZone) props.onChangeRangeEndOffset?.(undefined);
    onChangePlace(next.placeDisplayName, next.placeLongitude, next.placeLatitude, {
      timezone: editingEnd && sameZone ? placeTimezone : next.placeTimezone,
      timeZoneId: next.placeTimeZoneId,
      isOverseas: next.region === 'overseas',
    });
  };

  const commitSingle = (nextDate: string, nextTime: string) => {
    if (isRange && onSelectRangeWindow) {
      onSelectRangeWindow(nextDate, nextTime, endDate, endTime);
      return;
    }
    if (onSelectCustomMoment) {
      onSelectCustomMoment(nextDate, nextTime);
      return;
    }
    onChangeCustomDate?.(nextDate);
    onChangeCustomTime?.(nextTime);
    onChangeTimeMode('custom');
  };

  const handleConfirmShichen = (sel: DateTimeShichenSelection) => {
    props.onChangeRangeEndOffset?.(undefined);
    if (supportRange && onSelectRangeWindow) {
      onSelectRangeWindow(sel.date, sel.startTime, sel.endDate, sel.endTime);
    } else if (supportRange && onChangeRangeEndDate && onChangeRangeEndTime) {
      onChangeCustomDate?.(sel.date);
      onChangeCustomTime?.(sel.startTime);
      onChangeRangeEndDate(sel.endDate);
      onChangeRangeEndTime(sel.endTime);
      onChangeTimeMode('range');
    } else {
      commitSingle(sel.date, sel.midpointTime);
    }
    onClose();
  };

  return (
    <DateTimePickerModal
      open={open}
      title={isRange
        ? `选择${pickerTarget === 'end' ? '结束' : '起始'}${actionLabel}时间（${zoneTag}）`
        : `选择${actionLabel}时间（${zoneTag}）`}
      date={pickerTarget === 'end' ? endDate : activeDate}
      time={pickerTarget === 'end' ? endTime : activeTime}
      minDate={isRange && pickerTarget === 'end' ? activeDate : undefined}
      maxDate={isRange && pickerTarget === 'end' ? shiftZonedClock(activeDate, activeTime, 120, zone).date : undefined}
      showNowAction={pickerTarget === 'start' && Boolean(onRefreshCurrent)}
      allowShichen={pickerTarget === 'start'}
      initialPrecision="minute"
      quickActions={isRange && pickerTarget === 'end' ? [
        { label: '+30分', onSelect: () => shiftZonedClock(activeDate, activeTime, 30, zone) },
        { label: '+1小时', onSelect: () => shiftZonedClock(activeDate, activeTime, 60, zone) },
        { label: '+2小时', onSelect: () => shiftZonedClock(activeDate, activeTime, 120, zone) },
      ] : undefined}
      globalLocation={{
        region: overseas ? 'overseas' : 'domestic',
        placeDisplayName,
        placeLongitude,
        placeLatitude,
        placeTimezone: zoneMeta.offsetHours,
        placeTimeZoneId,
        useTrueSolar,
        showTrueSolarToggle: true,
        onChange: applyLocation,
        onOpenPlacePicker: (region, current, apply) => {
          openUnifiedPlacePicker(region, current.placeDisplayName, (picked) => {
            apply(buildPickedGlobalLocation(picked, current));
          });
        },
      }}
      onSelectNow={() => {
        onChangeTimeMode('current');
        onRefreshCurrent?.();
        onClose();
      }}
      onCancel={onClose}
      onConfirm={(nextDate, nextTime) => {
        if (pickerTarget === 'end') {
          onChangeRangeEndDate?.(nextDate);
          onChangeRangeEndTime?.(nextTime);
          if (!isRange) onChangeTimeMode('range');
        } else {
          commitSingle(nextDate, nextTime);
        }
        onClose();
      }}
      onConfirmShichen={handleConfirmShichen}
    />
  );
}
