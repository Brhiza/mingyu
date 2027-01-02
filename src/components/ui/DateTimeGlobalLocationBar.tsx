import * as React from 'react';
import { MapPin } from 'lucide-react';
import {
  formatBeijingEquivalent,
  formatUtcOffsetTag,
  isOverseasZone,
  resolveGlobalZoneOffset,
  type TimeRegionScope,
} from '../../web/global-time';
import { SegmentedControl } from './segmented-control';

export interface DateTimeGlobalLocationValue {
  region: TimeRegionScope;
  placeDisplayName: string;
  placeLongitude: number;
  placeLatitude: number;
  placeTimezone: number;
  placeTimeZoneId: string;
  useTrueSolar: boolean;
}

export interface DateTimeGlobalLocationConfig extends DateTimeGlobalLocationValue {
  showTrueSolarToggle?: boolean;
  onChange: (next: DateTimeGlobalLocationValue) => void;
  onOpenPlacePicker?: (
    region: TimeRegionScope,
    current: DateTimeGlobalLocationValue,
    apply: (next: DateTimeGlobalLocationValue) => void,
  ) => void;
}

interface Props {
  dateStr: string;
  timeStr: string;
  value: DateTimeGlobalLocationValue;
  showTrueSolarToggle?: boolean;
  onChange: (next: DateTimeGlobalLocationValue) => void;
  onOpenPlacePicker?: DateTimeGlobalLocationConfig['onOpenPlacePicker'];
}

type PlaceSnapshot = Pick<
  DateTimeGlobalLocationValue,
  'placeDisplayName' | 'placeLongitude' | 'placeLatitude' | 'placeTimezone' | 'placeTimeZoneId'
>;

const DEFAULT_DOMESTIC_PLACE: PlaceSnapshot = {
  placeDisplayName: '北京市',
  placeLongitude: 116.4,
  placeLatitude: 39.9,
  placeTimezone: 8,
  placeTimeZoneId: '',
};

const DEFAULT_OVERSEAS_PLACE: PlaceSnapshot = {
  placeDisplayName: '日本 东京',
  placeLongitude: 139.6917,
  placeLatitude: 35.6895,
  placeTimezone: 9,
  placeTimeZoneId: 'Asia/Tokyo',
};

/** 切换国内/国外时区模式（只更新地区与默认/记忆地点，不自动弹出二级模态窗） */
export function switchGlobalLocationRegion(
  current: DateTimeGlobalLocationValue,
  nextRegion: TimeRegionScope,
  rememberedPlace?: PlaceSnapshot,
): DateTimeGlobalLocationValue {
  if (nextRegion === current.region) return current;
  const currentIsOverseas = isOverseasZone({
    timeZoneId: current.placeTimeZoneId,
    timezone: current.placeTimezone,
  });
  const keepCurrent = nextRegion === 'overseas' ? currentIsOverseas : !currentIsOverseas;
  if (keepCurrent) {
    return { ...current, region: nextRegion };
  }
  const fallback = nextRegion === 'overseas' ? DEFAULT_OVERSEAS_PLACE : DEFAULT_DOMESTIC_PLACE;
  return {
    ...current,
    region: nextRegion,
    ...(rememberedPlace ?? fallback),
  };
}

export function DateTimeGlobalLocationBar({
  dateStr,
  timeStr,
  value,
  showTrueSolarToggle = true,
  onChange,
  onOpenPlacePicker,
}: Props) {
  const zoneMeta = React.useMemo(
    () => resolveGlobalZoneOffset(dateStr, timeStr, { timeZoneId: value.placeTimeZoneId, timezone: value.placeTimezone }, value.placeTimezone),
    [dateStr, timeStr, value.placeTimeZoneId, value.placeTimezone],
  );
  const beijingEq = !value.useTrueSolar ? formatBeijingEquivalent(dateStr, timeStr, zoneMeta.offsetHours) : undefined;
  const lastPlaceByRegionRef = React.useRef<Partial<Record<TimeRegionScope, PlaceSnapshot>>>({});

  React.useEffect(() => {
    const scope: TimeRegionScope = isOverseasZone({
      timeZoneId: value.placeTimeZoneId,
      timezone: value.placeTimezone,
    }) ? 'overseas' : 'domestic';
    lastPlaceByRegionRef.current[scope] = {
      placeDisplayName: value.placeDisplayName,
      placeLongitude: value.placeLongitude,
      placeLatitude: value.placeLatitude,
      placeTimezone: value.placeTimezone,
      placeTimeZoneId: value.placeTimeZoneId,
    };
  }, [value.placeDisplayName, value.placeLongitude, value.placeLatitude, value.placeTimezone, value.placeTimeZoneId]);

  const handleRegionChange = (nextRegion: TimeRegionScope) => {
    if (nextRegion === value.region) return;
    onChange(switchGlobalLocationRegion(value, nextRegion, lastPlaceByRegionRef.current[nextRegion]));
  };

  return (
    <div className="mt-1.5 grid gap-1.5 rounded-xl border border-[var(--border-soft)] bg-card px-2.5 py-2 text-[11.5px]">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <SegmentedControl<TimeRegionScope>
            size="sm"
            value={value.region}
            options={[
              { value: 'domestic', label: '国内' },
              { value: 'overseas', label: '国外' },
            ]}
            onChange={handleRegionChange}
          />
          {onOpenPlacePicker ? (
            <button
              type="button"
              onClick={() => onOpenPlacePicker(value.region, value, onChange)}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-muted px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-hover cursor-pointer"
              title="选择地区、时区或自动定位"
            >
              <MapPin className="h-3 w-3 shrink-0 text-primary-strong" aria-hidden="true" />
              <span className="max-w-[140px] truncate">{value.placeDisplayName || '地区 / 定位'}</span>
              <span className="text-[10px] text-muted-foreground tabular-nums">{formatUtcOffsetTag(zoneMeta.offsetHours)}</span>
            </button>
          ) : (
            <span className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-muted px-2 text-[11px] text-muted-foreground">
              {value.placeDisplayName} · {formatUtcOffsetTag(zoneMeta.offsetHours)}
            </span>
          )}
        </div>

        {showTrueSolarToggle ? (
          <button
            type="button"
            aria-pressed={value.useTrueSolar}
            onClick={() => onChange({ ...value, useTrueSolar: !value.useTrueSolar })}
            className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors cursor-pointer ${
              value.useTrueSolar
                ? 'border-primary-strong bg-accent text-primary-strong'
                : 'border-border bg-muted text-muted-foreground hover:text-foreground'
            }`}
          >
            <span>真太阳时</span>
            <span>{value.useTrueSolar ? '开' : '关'}</span>
          </button>
        ) : null}
      </div>

      {zoneMeta.error ? (
        <p role="alert" className="text-xs text-destructive">{zoneMeta.error}</p>
      ) : zoneMeta.isDstRepeated || beijingEq ? (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-soft)] pt-1.5">
          {zoneMeta.isDstRepeated ? (
            <select
              aria-label="夏令时回拨偏移"
              value={String(zoneMeta.offsetHours)}
              onChange={(e) => onChange({ ...value, placeTimezone: Number(e.target.value) })}
              className="h-7 rounded-md border border-amber-500/40 bg-amber-500/10 px-1.5 text-[11px] text-foreground"
            >
              {zoneMeta.candidates.map((offset, idx) => (
                <option key={offset} value={String(offset)}>
                  {idx === 0 ? `回拨前 ${formatUtcOffsetTag(offset)}` : `回拨后 ${formatUtcOffsetTag(offset)}`}
                </option>
              ))}
            </select>
          ) : null}
          {beijingEq ? (
            <span className="ml-auto text-[10.5px] font-medium text-muted-foreground tabular-nums">
              等价北京时间 {beijingEq}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
