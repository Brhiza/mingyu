import * as React from 'react';
import { ChevronLeft, Compass, MapPin, Play, Square } from 'lucide-react';
import type { BirthPlaceModalController } from '../contexts/WorkspaceModalContext';
import { formatFixedTimezoneOffset } from '../../systems/shared/civil-time';
import type { PersonalCase } from '../../web/workspace/cases-store';
import {
  scanLocation, scanOffsetOptions, buildInitialRangeSeed, buildRangeScanRequest, resolveRangeScanLocation,
} from './person/range-scan-input';
import { runRangeScanInBackground } from '../../workers/range-runner';
import { Button, Card, DateField, Input, SegmentedTabs, TimeField, Select } from '../../components/ui/index';

export { buildInitialRangeSeed, prepareRangeScanPayload, resolveRangeScanLocation, resolveScanEndpoints } from './person/range-scan-input';

type ScanMethod = 'astrolabe-range' | 'qizheng-range';
const fields = [{ key: 'start', label: '起始时刻' }, { key: 'end', label: '结束时刻' }] as const;
const fieldClass = 'grid gap-1.5 text-xs font-bold text-foreground';

export interface BirthRangeScanPanelProps {
  birthPlaceModal: BirthPlaceModalController;
  initialMethod?: ScanMethod;
  initialPerson?: Partial<PersonalCase>;
  onBack?: () => void;
  onScanComplete: (method: ScanMethod, payload: Record<string, unknown>, result: unknown) => void;
}

export function BirthRangeScanPanel({
  birthPlaceModal, initialMethod = 'astrolabe-range', initialPerson, onBack, onScanComplete,
}: BirthRangeScanPanelProps) {
  const initialSeed = React.useMemo(() => buildInitialRangeSeed(initialPerson), [initialPerson]);
  const [targetMethod, setTargetMethod] = React.useState<ScanMethod>(initialMethod);
  function readEndpoints() {
    return {
      start: { time: initialSeed.startTime, offset: initialSeed.preferredOffset },
      end: { time: initialSeed.endTime, offset: initialSeed.preferredOffset },
    };
  }
  const [birthDate, setBirthDate] = React.useState(initialSeed.birthDate);
  const [times, setTimes] = React.useState(readEndpoints);
  const [placeDisplay, setPlaceDisplay] = React.useState(initialSeed.placeDisplay);
  const [location, setLocation] = React.useState(initialSeed.location);
  const [resolvingPlace, setResolvingPlace] = React.useState(!initialSeed.location);
  const placeGeneration = React.useRef(0);

  React.useEffect(() => setTargetMethod(initialMethod), [initialMethod]);
  React.useLayoutEffect(() => {
    const generation = ++placeGeneration.current;
    setBirthDate(initialSeed.birthDate);
    setTimes(readEndpoints());
    setPlaceDisplay(initialSeed.placeDisplay);
    setLocation(initialSeed.location);
    setResolvingPlace(!initialSeed.location);
    if (!initialSeed.location) void resolveRangeScanLocation(initialPerson).then((resolved) => {
      if (generation !== placeGeneration.current) return;
      setLocation(resolved);
      setResolvingPlace(false);
    });
    return () => { placeGeneration.current++; };
  }, [initialPerson, initialSeed]);
  const [question, setQuestion] = React.useState('请比较这段出生时间内不同时间分支的盘面变化。');
  const [running, setRunning] = React.useState(false);
  const [progressText, setProgressText] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  const invalidateScan = React.useCallback(() => {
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
    let scan: ReturnType<typeof buildRangeScanRequest>;
    try {
      scan = buildRangeScanRequest(targetMethod, birthDate, question, { latitude, longitude, zone }, times);
    } catch (error) {
      setError(error instanceof Error
        ? error.message.replace('请同时提供与原始记录一致的 timezone 固定偏移。', '请选择该端点在回拨前或回拨后的 UTC 偏移。')
        : '无法解析扫描时间。');
      return;
    }
    const { payload, totalSec } = scan;

    const controller = new AbortController();
    abortRef.current = controller;
    const isCurrent = () => abortRef.current === controller && !controller.signal.aborted;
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

  function clearOffsets() {
    setTimes(({ start, end }) => ({ start: { ...start, offset: undefined }, end: { ...end, offset: undefined } }));
  }

  function openPlace() {
    const owner = placeGeneration.current;
    birthPlaceModal.open({ purpose: 'birth', initialPlace: placeDisplay, onConfirm: (selection) => {
      if (owner !== placeGeneration.current) return;
      cancelScan();
      setPlaceDisplay(selection.displayName);
      clearOffsets();
      placeGeneration.current++;
      setResolvingPlace(false);
      const { displayName: birthPlace, longitude, latitude, timezone, timeZoneId } = selection;
      setLocation(scanLocation({ birthPlace, longitude, latitude, timezone, timeZoneId }));
    } });
  }

  return <Card className="grid gap-3.5 p-4 sm:p-5">
    <div className="flex items-center justify-between gap-3">
      <h3 className="m-0 flex items-center gap-2 whitespace-nowrap text-base font-bold text-foreground">
        <Compass className="size-4 shrink-0 text-primary" />生时区间边界扫描
      </h3>
      {onBack && <Button type="button" variant="secondary" size="sm" onClick={() => { cancelScan(); onBack(); }}>
        <ChevronLeft className="size-3.5" aria-hidden="true" />返回排盘
      </Button>}
    </div>
    <div className="grid gap-1.5">
      <span className="text-xs font-bold text-foreground">选择扫描术数</span>
      <SegmentedTabs value={targetMethod} onValueChange={(next) => { cancelScan(); setTargetMethod(next); }}
        ariaLabel="选择扫描术数"
        options={[{ id: 'astrolabe-range', label: '西洋星盘范围' }, { id: 'qizheng-range', label: '七政四余范围' }]} />
    </div>
    <div className="grid gap-3 sm:grid-cols-3">
      <div className={fieldClass}>
        <span>出生公历日期</span>
        <DateField title="选择出生公历日期" ariaLabel="出生公历日期" defaultPickerValue="1995-01-01" value={birthDate}
          onChange={(next) => { if (next) { cancelScan(); setBirthDate(next); clearOffsets(); setError(null); } }} />
      </div>
      {fields.map(({ label, key }) => {
        const { time, offset } = times[key];
        const offsets = scanOffsetOptions(birthDate, time, location?.zone.timeZoneId);
        return <div key={key} className={fieldClass}>
          <span>{label}</span>
          <TimeField title={`选择${label}`} ariaLabel={label} value={time.slice(0, 5)} onChange={(next) => {
            if (!next) return;
            cancelScan();
            setTimes((prev) => ({ ...prev, [key]: { ...prev[key], time: `${next}:00` } }));
          }} />
          {offsets.length >= 2 && <label className="grid gap-1">{label} UTC 偏移
            <Select value={offset !== undefined && offsets.includes(offset) ? offset : ''} onChange={(event) => {
              cancelScan();
              setError(null);
              const value = event.target.value === '' ? undefined : Number(event.target.value);
              setTimes((prev) => ({ ...prev, [key]: { ...prev[key], offset: value } }));
            }}>
              <option value="">选择回拨前或回拨后</option>
              {offsets.map((candidate, index) => <option key={candidate} value={candidate}>
                {index === 0 ? '回拨前' : '回拨后'} UTC{formatFixedTimezoneOffset(candidate)}
              </option>)}
            </Select>
          </label>}
        </div>;
      })}
    </div>
    <div className={fieldClass}>
      <span>出生地点</span>
      <Button variant={null} size={null} type="button"
        className="flex h-9 w-full cursor-pointer items-center justify-between rounded-xl border border-border bg-card px-3 text-left text-[13px] font-normal text-foreground"
        onClick={openPlace}>
        <span className="flex items-center gap-1.5 truncate"><MapPin className="size-3.5 shrink-0 text-primary" />
          <span>{placeDisplay}{location && `（${location.longitude.toFixed(2)}°，${location.latitude.toFixed(2)}°）`}</span>
        </span>
        <span className="text-xs text-primary">更换</span>
      </Button>
    </div>
    <label className={fieldClass}>分析问题
      <Input value={question} onChange={(event) => { cancelScan(); setQuestion(event.target.value); }} />
    </label>
    {progressText && <div role="status" aria-live="polite" className="rounded-xl border border-border bg-muted px-3 py-2 text-xs text-content-secondary">{progressText}</div>}
    {!location && <div role="status">{resolvingPlace ? '正在解析出生地点…' : '无法确认出生地点，请重新选择地点后扫描。'}</div>}
    {error && <div role="alert" className="workspace-ui-form-error">{error}</div>}
    <div className="flex flex-wrap gap-2">
      <Button variant="primary" size="lg" onClick={() => void handleScan()} disabled={running || !location || !birthDate}>
        <Play className="size-4" />{running ? '扫描中…' : '开始扫描'}
      </Button>
      {running && <Button variant="secondary" size="lg" onClick={cancelScan}><Square className="size-4" />停止</Button>}
    </div>
  </Card>;
}
