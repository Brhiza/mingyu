import { applyGlobalRulesToPayload, loadGlobalRules } from '../../web-settings';
import * as React from 'react';
import { ChevronLeft, Compass, MapPin, Play, Square } from 'lucide-react';
import type { BirthPlaceModalController } from '../../v2-ui/birth-place-modal';
import { listRepeatedCivilTimeOffsets, selectRepeatedCivilTimeOffset, toV2BirthPayload, validatePersonalCase } from '../../v2-ui/case-birth';
import { formatFixedTimezoneOffset, resolveCivilTime, type CivilTimeZoneInput } from '../../systems/huangji/civil-time';
import { enrichPlaceCoordinates, ensureCaseLocationResolverLoaded, type PersonalCase } from '../../v2-ui/cases-store';
import { hasInvalidCaseTimeZone } from '../../v2-ui/history-codec';
import { runRangeScanInBackground } from '../../workers/range-runner';
import { Button, Card, DateField, Input, SegmentedTabs, TimeField } from '../../components/ui';

export interface BirthRangeScanPanelProps {
  birthPlaceModal: BirthPlaceModalController;
  initialMethod?: 'astrolabe-range' | 'qizheng-range';
  initialPerson?: Partial<PersonalCase>;
  onBack?: () => void;
  onScanComplete: (
    method: 'astrolabe-range' | 'qizheng-range',
    payload: Record<string, unknown>,
    result: unknown,
  ) => void;
}

function scanLocation(person?: Partial<PersonalCase>) {
  if (hasInvalidCaseTimeZone(person)) return null;
  if (!person?.birthPlace?.trim()) {
    return { longitude: person?.longitude ?? 116.4074, latitude: person?.latitude ?? 39.9042,
      zone: person?.timeZoneId ? { timeZoneId: person.timeZoneId } : { timezone: person?.timezone ?? 8 } };
  }
  const { longitude, latitude, timezone, timeZoneId } = enrichPlaceCoordinates(person);
  return longitude !== undefined && latitude !== undefined && (timeZoneId || timezone !== undefined)
    ? { longitude, latitude, zone: timeZoneId ? { timeZoneId } : { timezone } }
    : null;
}

export async function resolveRangeScanLocation(person?: Partial<PersonalCase>) {
  const location = scanLocation(person);
  if (location) return location;
  await ensureCaseLocationResolverLoaded();
  return scanLocation(person);
}

function buildRangeBirth(person: Partial<PersonalCase>) {
  return toV2BirthPayload(person, { method: 'astrolabe-range' });
}

export function buildInitialRangeSeed(person?: Partial<PersonalCase>) {
  const defaults = { year: '1990', month: '05', day: '15' };
  const seed = { ...defaults, ...person, useTrueSolarTime: false };
  let birth: ReturnType<typeof buildRangeBirth>;
  let dateError: string | undefined;
  try {
    const validation = validatePersonalCase(seed);
    if (!validation.ok) throw new Error(validation.message);
    birth = buildRangeBirth(seed);
  } catch (err) {
    birth = buildRangeBirth({ ...seed, ...defaults, calendar: 'solar', dateType: 'solar', isLeapMonth: false, timeReverseBirthRange: undefined, timeZoneId: undefined });
    dateError = err instanceof Error ? err.message : '请重新选择出生日期。';
  }
  const { year, month, day, hour: hhNum, minute: mmNum } = birth;
  const preferredOffset = birth.timeZoneId ? birth.timezone : undefined;
  const location = scanLocation(person);
  if (location && preferredOffset !== undefined) location.zone.timezone = preferredOffset;
  const endTotalMinutes = Math.min(23 * 60 + 59, hhNum * 60 + mmNum + 5);
  const endH = Math.floor(endTotalMinutes / 60);
  const endM = endTotalMinutes % 60;
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return {
    dateError,
    birthDate: dateError ? '' : `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`,
    startTime: `${pad2(hhNum)}:${pad2(mmNum)}:${pad2(birth.second)}`,
    endTime: `${pad2(endH)}:${pad2(endM)}:${pad2(endTotalMinutes === 1439 ? 59 : birth.second)}`,
    preferredOffset,
    placeDisplay: person?.birthPlace?.trim() || '北京市 东城区',
    location,
  };
}

function scanCivilParts(birthDate: string, time: string) {
  const [year, month, day] = birthDate.split('-').map(Number);
  const [hour, minute, second = 0] = time.split(':').map(Number);
  return { year, month, day, hour, minute, second };
}

function scanOffsetOptions(birthDate: string, time: string, timeZoneId?: string): number[] {
  return birthDate && timeZoneId ? listRepeatedCivilTimeOffsets(scanCivilParts(birthDate, time), timeZoneId) : [];
}

export function resolveScanEndpoints(
  birthDate: string, startTime: string, endTime: string, zone: CivilTimeZoneInput,
  offsets: { start?: number | null; end?: number | null } = {},
) {
  const resolveEndpoint = (time: string, choice?: number | null) => {
    const parts = scanCivilParts(birthDate, time);
    if (!zone.timeZoneId) return resolveCivilTime({ ...parts, ...zone });
    const preferred = choice === undefined ? zone.timezone : choice;
    const timezone = selectRepeatedCivilTimeOffset(scanOffsetOptions(birthDate, time, zone.timeZoneId), preferred);
    return resolveCivilTime({ ...parts, timeZoneId: zone.timeZoneId, timezone });
  };
  return { start: resolveEndpoint(startTime, offsets.start), end: resolveEndpoint(endTime, offsets.end) };
}

export function prepareRangeScanPayload(
  method: 'astrolabe-range' | 'qizheng-range',
  payload: Record<string, unknown>,
  rules = loadGlobalRules(),
): Record<string, unknown> {
  return applyGlobalRulesToPayload(method, payload, true, rules) as Record<string, unknown>;
}

export function BirthRangeScanPanel({
  birthPlaceModal,
  initialMethod = 'astrolabe-range',
  initialPerson,
  onBack,
  onScanComplete,
}: BirthRangeScanPanelProps) {
  const initialSeed = React.useMemo(() => buildInitialRangeSeed(initialPerson), [initialPerson]);
  const [targetMethod, setTargetMethod] = React.useState<'astrolabe-range' | 'qizheng-range'>(
    initialMethod,
  );
  const [birthDate, setBirthDate] = React.useState(initialSeed.birthDate);
  const [startTime, setStartTime] = React.useState(initialSeed.startTime);
  const [endTime, setEndTime] = React.useState(initialSeed.endTime);
  const [startOffset, setStartOffset] = React.useState(initialSeed.preferredOffset);
  const [endOffset, setEndOffset] = React.useState(initialSeed.preferredOffset);
  const [placeDisplay, setPlaceDisplay] = React.useState(initialSeed.placeDisplay);
  const [location, setLocation] = React.useState(initialSeed.location);
  const [resolvingPlace, setResolvingPlace] = React.useState(!initialSeed.location);
  const placeGeneration = React.useRef(0);

  React.useEffect(() => {
    setTargetMethod(initialMethod);
  }, [initialMethod]);

  React.useLayoutEffect(() => {
    const generation = ++placeGeneration.current;
    setBirthDate(initialSeed.birthDate);
    setStartTime(initialSeed.startTime);
    setEndTime(initialSeed.endTime);
    setStartOffset(initialSeed.preferredOffset);
    setEndOffset(initialSeed.preferredOffset);
    setPlaceDisplay(initialSeed.placeDisplay);
    setLocation(initialSeed.location);
    setResolvingPlace(!initialSeed.location);
    if (!initialSeed.location) {
      void resolveRangeScanLocation(initialPerson).then((resolved) => {
        if (generation !== placeGeneration.current) return;
        setLocation(resolved);
        setResolvingPlace(false);
      });
    }
    return () => { placeGeneration.current++; };
  }, [initialPerson, initialSeed]);
  const [question, setQuestion] = React.useState('请比较这段出生时间内不同时间分支的盘面变化。');
  const [running, setRunning] = React.useState(false);
  const [progressText, setProgressText] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  const generation = React.useRef(0);
  const invalidateScan = React.useCallback(() => {
    generation.current++;
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);
  const cancelScan = () => {
    invalidateScan();
    setRunning(false);
    setProgressText('');
  };
  React.useLayoutEffect(() => {
    setRunning(false);
    setProgressText('');
    setError(initialSeed.dateError ?? null);
    return invalidateScan;
  }, [initialMethod, initialSeed, invalidateScan]);

  const handleScan = async () => {
    if (abortRef.current || !location || !birthDate) return;
    const { latitude, longitude, zone } = location;
    setError(null);
    let endpoints: ReturnType<typeof resolveScanEndpoints>;
    try {
      endpoints = resolveScanEndpoints(birthDate, startTime, endTime, zone, { start: startOffset ?? null, end: endOffset ?? null });
    } catch (err) {
      setError(err instanceof Error
        ? err.message.replace('请同时提供与原始记录一致的 timezone 固定偏移。', '请选择该端点在回拨前或回拨后的 UTC 偏移。')
        : '无法解析扫描时间。');
      return;
    }
    const { start, end } = endpoints;
    const totalSec = (end.utcTimestamp - start.utcTimestamp) / 1000;
    if (!Number.isFinite(totalSec) || totalSec <= 0) {
      setError('结束时间必须晚于开始时间。');
      return;
    }
    if (totalSec > 7200) {
      setError('单次逐秒范围扫描最多支持 2 小时（7200 秒），建议先缩小至 5～30 分钟区间。');
      return;
    }

    const payload = prepareRangeScanPayload(targetMethod, {
      question: question.trim() || '请比较出生时间段内不同分支的盘面变化。',
      birth: {
        ...start.localTime,
        latitude,
        longitude,
        timezone: start.timezone,
        ...(zone.timeZoneId ? { timeZoneId: zone.timeZoneId } : {}),
      },
      range: {
        start: start.utcDateTime,
        end: end.utcDateTime,
        pageSize: targetMethod === 'astrolabe-range' ? 20 : 30,
      },
    });

    const controller = new AbortController();
    const requestId = ++generation.current;
    const isCurrent = () => requestId === generation.current && !controller.signal.aborted;
    abortRef.current = controller;
    setRunning(true);
    setProgressText(`准备扫描，共 ${totalSec} 秒`);
    try {
      const result = await runRangeScanInBackground(targetMethod, payload, {
        signal: controller.signal,
        onProgress: (completed, total) => {
          if (!isCurrent()) return;
          setProgressText(`正在逐秒推算：${completed} / ${total} 秒…`);
        },
      });
      if (isCurrent()) onScanComplete(targetMethod, payload, result);
    } catch (err) {
      if (isCurrent()) setError(err instanceof Error ? err.message : '范围扫描失败。');
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setRunning(false);
      }
    }
  };

  const renderOffset = (label: string, time: string, offset: number | undefined, select: (offset: number | undefined) => void) => {
    const options = scanOffsetOptions(birthDate, time, location?.zone.timeZoneId);
    if (options.length < 2) return null;
    return (
      <label className="grid gap-1">
        {label} UTC 偏移
        <select value={offset !== undefined && options.includes(offset) ? offset : ''}
          onChange={(event) => { cancelScan(); setError(null); select(event.target.value === '' ? undefined : Number(event.target.value)); }}>
          <option value="">选择回拨前或回拨后</option>
          {options.map((candidate, index) => (
            <option key={candidate} value={candidate}>{index === 0 ? '回拨前' : '回拨后'} UTC{formatFixedTimezoneOffset(candidate)}</option>
          ))}
        </select>
      </label>
    );
  };

  return (
    <Card className="grid gap-3.5 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="m-0 flex items-center gap-2 whitespace-nowrap text-base font-bold text-[var(--text-strong)]">
          <Compass className="h-4 w-4 shrink-0 text-[var(--accent)]" />
          <span>生时区间边界扫描</span>
        </h3>
        {onBack ? (
          <Button type="button" variant="secondary" size="sm" onClick={() => { cancelScan(); onBack(); }}>
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>返回排盘</span>
          </Button>
        ) : null}
      </div>

      <div className="grid gap-1.5">
        <span className="text-xs font-bold text-[var(--text-strong)]">选择扫描术数</span>
        <SegmentedTabs
          value={targetMethod}
          onValueChange={(next) => { cancelScan(); setTargetMethod(next); }}
          options={[
            { id: 'astrolabe-range', label: '西洋星盘范围' },
            { id: 'qizheng-range', label: '七政四余范围' },
          ]}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="grid gap-1.5 text-xs font-bold text-[var(--text-strong)]">
          <span>出生公历日期</span>
          <DateField
            title="选择出生公历日期"
            ariaLabel="出生公历日期"
            defaultPickerValue="1995-01-01"
            value={birthDate}
            onChange={(next) => {
              if (next) { cancelScan(); setBirthDate(next); setStartOffset(undefined); setEndOffset(undefined); setError(null); }
            }}
          />
        </div>
        <div className="grid gap-1.5 text-xs font-bold text-[var(--text-strong)]">
          <span>起始时刻</span>
          <TimeField
            title="选择起始时刻"
            ariaLabel="起始时刻"
            value={startTime.slice(0, 5)}
            onChange={(next) => {
              if (next) { cancelScan(); setStartTime(`${next}:00`); }
            }}
          />
          {renderOffset('起始时刻', startTime, startOffset, setStartOffset)}
        </div>
        <div className="grid gap-1.5 text-xs font-bold text-[var(--text-strong)]">
          <span>结束时刻</span>
          <TimeField
            title="选择结束时刻"
            ariaLabel="结束时刻"
            value={endTime.slice(0, 5)}
            onChange={(next) => {
              if (next) { cancelScan(); setEndTime(`${next}:00`); }
            }}
          />
          {renderOffset('结束时刻', endTime, endOffset, setEndOffset)}
        </div>
      </div>

      <div className="grid gap-1.5 text-xs font-bold text-[var(--text-strong)]">
        <span>出生地点</span>
        <button
          type="button"
          className="flex h-10 w-full cursor-pointer items-center justify-between rounded-xl border border-[var(--border-soft)] bg-[var(--surface-input)] px-3 text-left text-sm font-normal text-[var(--text-strong)]"
          onClick={() => {
            const generation = placeGeneration.current;
            birthPlaceModal.open({
              purpose: 'birth',
              initialPlace: placeDisplay,
              onConfirm: (sel) => {
                if (generation !== placeGeneration.current) return;
                cancelScan();
                setPlaceDisplay(sel.displayName);
                setStartOffset(undefined);
                setEndOffset(undefined);
                placeGeneration.current++;
                setResolvingPlace(false);
                setLocation(scanLocation({
                  birthPlace: sel.displayName, longitude: sel.longitude, latitude: sel.latitude,
                  timezone: sel.timezone, timeZoneId: sel.timeZoneId,
                }));
              },
            });
          }}
        >
          <span className="flex items-center gap-1.5 truncate">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            <span>
              {placeDisplay}{location ? `（${location.longitude.toFixed(2)}°，${location.latitude.toFixed(2)}°）` : null}
            </span>
          </span>
          <span className="text-xs text-[var(--accent)]">更换</span>
        </button>
      </div>

      <label className="grid gap-1.5 text-xs font-bold text-[var(--text-strong)]">
        <span>分析问题</span>
        <Input value={question} onChange={(e) => { cancelScan(); setQuestion(e.target.value); }} />
      </label>

      {progressText ? (
        <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] px-3 py-2 text-xs text-[var(--text-secondary)]">
          {progressText}
        </div>
      ) : null}
      {!location ? <div role="status">{resolvingPlace ? '正在解析出生地点…' : '无法确认出生地点，请重新选择地点后扫描。'}</div> : null}
      {error ? <div className="workspace-ui-form-error">{error}</div> : null}

      <div className="flex flex-wrap gap-2">
        <Button variant="primary" size="lg" onClick={() => void handleScan()} disabled={running || !location || !birthDate}>
          <Play className="h-4 w-4" />
          <span>{running ? '扫描中…' : '开始扫描'}</span>
        </Button>
        {running ? (
          <Button variant="secondary" size="lg" onClick={cancelScan}>
            <Square className="h-4 w-4" />
            <span>停止</span>
          </Button>
        ) : null}
      </div>
    </Card>
  );
}
