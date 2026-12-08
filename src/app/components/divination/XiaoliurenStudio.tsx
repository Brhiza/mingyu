import { ritualPrimaryButton } from './studio-classes';
import { StudioButton } from './StudioButton';
import * as React from 'react';
import { randomContext } from '../../../systems/random';
import { PageSchoolSettingsButton } from '../shared/PageSchoolSettingsButton';
import { ChartField } from './ChartTimeControls';
import { RitualStageShell } from './RitualStageShell';
import { useFolkPreview } from './useFolkPreview';
import { RitualNumberFields, tripleNumberFields } from './RitualNumberFields';

export const XIAOLIUREN_MODES = { time: '时间', numbers: '报数' };
const PALACES = [
  [1, '留连', '玄武 · 土'], [2, '速喜', '朱雀 · 火'], [3, '赤口', '白虎 · 金'],
  [0, '大安', '青龙 · 木'], [5, '空亡', '勾陈 · 土'], [4, '小吉', '六合 · 水'],
] as const;

interface XiaoliurenPreviewData {
  lunarMonth: number; lunarDay: number; isLeapMonth: boolean; hourLabel: string;
  ganzhi: { day: string; hour: string };
  calculation: { monthPalaceIndex: number; dayPalaceIndex: number; hourPalaceIndex: number; };
  primary: { index: number; name: string; verse: string };
  sequence: { month: { name: string }; day: { name: string }; hour: { name: string } };
}

export function XiaoliurenStudio({ mode, numbers, previewPayload, timeControl, showSubmitButton = false,
  onChangeMode, onChangeNumbers,
}: {
  mode: 'time' | 'numbers'; numbers: [string, string, string];
  previewPayload: Record<string, unknown> | null; timeControl: React.ReactNode;
  showSubmitButton?: boolean;
  onChangeMode: (next: 'time' | 'numbers') => void;
  onChangeNumbers: (next: [string, string, string]) => void;
}) {
  const liveData = useFolkPreview<XiaoliurenPreviewData>(
    'xiaoliuren',
    previewPayload,
  );
  const [steppingIdx, setSteppingIdx] = React.useState<number | null>(null);
  const [stepLabel, setStepLabel] = React.useState<string>('');
  const stepTimerRef = React.useRef<number | null>(null);

  const stopStepping = React.useCallback(() => {
    if (stepTimerRef.current !== null) {
      window.clearInterval(stepTimerRef.current);
      stepTimerRef.current = null;
    }
    setSteppingIdx(null);
    setStepLabel('');
  }, []);

  React.useEffect(() => stopStepping, [stopStepping]);

  const monthIdx = liveData?.calculation.monthPalaceIndex ?? -1;
  const dayIdx = liveData?.calculation.dayPalaceIndex ?? -1;
  const hourIdx = liveData?.calculation.hourPalaceIndex ?? -1;

  const triggerPalmStepping = (targetM?: number, targetD?: number, targetH?: number) => {
    stopStepping();
    const mStop = targetM ?? (monthIdx >= 0 ? monthIdx : 0);
    const dStop = targetD ?? (dayIdx >= 0 ? dayIdx : 2);
    const hStop = targetH ?? (hourIdx >= 0 ? hourIdx : 4);

    const phase = (start: number, count: number, label: string) =>
      Array.from({ length: count }, (_, index) => ({ index: (start + index) % 6, label }));
    const sequence = [
      ...phase(0, (mStop || 6) + 1, '起月'),
      ...phase(mStop + 1, (dStop - mStop + 6) % 6 || 3, '移日'),
      ...phase(dStop + 1, (hStop - dStop + 6) % 6 || 2, '定主占'),
    ];
    let cursor = 0;
    const advance = () => {
      const next = sequence[cursor++];
      if (!next) return stopStepping();
      setSteppingIdx(next.index);
      setStepLabel(next.label);
    };
    advance();
    stepTimerRef.current = window.setInterval(advance, 68);
  };

  const xlrActions = (
    <>
      {showSubmitButton ? <StudioButton type="submit" className={ritualPrimaryButton}>掐指起课</StudioButton> : null}
      <StudioButton disabled={steppingIdx !== null} className="workspace-ui-button is-secondary" onClick={() => triggerPalmStepping()}>
        {steppingIdx !== null ? `${stepLabel}中…` : '掐指演课'}
      </StudioButton>
    </>
  );

  return <RitualStageShell showSubmitButton={showSubmitButton} submitLabel="掐指起课" actions={xlrActions}
    isComplete={Boolean(liveData)}
    headerRight={<div className="flex w-full items-center justify-between gap-2 sm:w-auto">
      <ChartField labels={XIAOLIUREN_MODES} value={mode} onChange={(next) => {
        stopStepping();
        onChangeMode(next);
      }} />
      <PageSchoolSettingsButton method="xiaoliuren" compact />
    </div>}>
    <div className="xlr-workbench w-full grid grid-cols-[minmax(0,_1.08fr)_minmax(260px,_0.92fr)] items-center gap-6 max-[680px]:grid-cols-[minmax(0,_1fr)] max-[680px]:gap-3.5">
      <div className="xlr-palm-altar grid grid-cols-3 gap-2.5 w-full" aria-label="小六壬掌中六宫">
        {PALACES.map(([index, name, detail]) => {
          const tags: string[] = [];
          if (index === monthIdx) tags.push('月');
          if (index === dayIdx) tags.push('日');
          if (index === hourIdx) tags.push('时');
          const isPrimary = index === hourIdx;
          const isStepping = steppingIdx === index;
          return <div key={name}
            className={`xlr-palm-node relative flex flex-col items-center justify-center gap-1 min-h-20.5 px-2 py-3 rounded-[12px] border text-center transition-colors${tags.length > 0 ? ' is-hit' : ''}${isPrimary ? ' is-primary' : ''
              }${isStepping ? ' is-stepping' : ''}`}>
            {tags.length > 0 ? <span className="xlr-palm-markers absolute top-[5px] right-1.5 px-1.5 py-[1px] rounded-full bg-primary-strong text-primary-foreground text-[10px] font-bold leading-[1.25]">{tags.join('·')}</span> : null}
            <strong>{name}</strong>
            <small>{`${detail}`}</small>
          </div>;
        })}
      </div>
      <div className="xlr-detail-pane flex flex-col gap-3.5 min-w-0">
        {liveData ? <div className="xlr-live-result grid gap-2 pb-3 border-b border-b-border text-left max-[680px]:text-center max-[680px]:pb-2.5" aria-live="polite">
          <div className="xlr-live-head flex flex-wrap items-center gap-2 text-xs max-[680px]:justify-center">
            <span className="xlr-live-badge px-2.5 py-0.5 rounded-full bg-primary-strong text-primary-foreground font-bold">{`主占 ${liveData.primary.name}`}</span>
            <span className="xlr-live-trace font-serif font-bold text-foreground">
              {`${liveData.sequence.month.name} → ${liveData.sequence.day.name} → ${liveData.primary.name}`}
            </span>
            <span className="xlr-live-basis text-muted-foreground">
              {mode === 'time'
                ? `农历${liveData.isLeapMonth ? '闰' : ''}${liveData.lunarMonth}月${liveData.lunarDay}日 ${liveData.hourLabel}`
                : `${numbers.join(' · ')} 取课`}
            </span>
          </div>
          <p className="xlr-live-verse m-0 font-serif text-[13px] leading-[1.65] text-content-secondary">{liveData.primary.verse}</p>
        </div> : null}
        <div className="xlr-control-pane flex flex-col items-start gap-2.5 max-[680px]:items-center max-[680px]:justify-items-center">
          {mode === 'time' ? (
            timeControl
          ) : <RitualNumberFields maxLength={4} fields={tripleNumberFields(numbers,
            ['初数（月）', '次数（日）', '末数（时）'], ['1', '2', '3'], onChangeNumbers)}
            onRandom={() => {
              const random = randomContext();
              const month = random.integer(12) + 1;
              const day = random.integer(30) + 1;
              const hour = random.integer(12) + 1;
              onChangeNumbers([String(month), String(day), String(hour)]);
              const monthPalace = (month - 1) % 6;
              const dayPalace = (monthPalace + day - 1) % 6;
              triggerPalmStepping(monthPalace, dayPalace, (dayPalace + hour - 1) % 6);
            }} />}
        </div>
      </div>
    </div>
  </RitualStageShell>;
}
