import { StudioButton } from './StudioButton';
import { Input } from '../../../components/ui/index';
import * as React from 'react';
import { randomContext } from '../../../systems/random';
import { ChartField } from './ChartTimeControls';
import { MEIHUA_DIRECTIONS, MEIHUA_OBJECTS } from './divination-shared';
import { RitualStageShell } from './RitualStageShell';
import { RitualNumberFields } from './RitualNumberFields';
import { useFolkPreview } from './useFolkPreview';
import { ritualSingleFieldClass, ritualMiniBtnClass } from './studio-classes';

export const MEIHUA_MODES = { time: '时间', number: '报数', character: '测字', sound: '声音', direction: '物象' };

interface MeihuaPreviewData {
  originalName: string; interName: string; changedName: string;
  mainHexagram: { name: string; symbol: string; upper: string; lower: string };
  interHexagram: { name: string; symbol: string }; changedHexagram: { name: string; symbol: string };
  movingYao: { position: number; description: string }; tiGua: { name: string; element: string };
  yongGua: { name: string; element: string }; analysis: { tiYongRelation: string };
}

const COMPASS_ORDER = ['southeast', 'south', 'southwest', 'east', 'center', 'west', 'northeast', 'north', 'northwest'];

export function MeihuaStudio({ mode, numberValue, charText, soundCount, direction, objectType,
  previewPayload, timeControl, showSubmitButton = false, onChangeMode, onChangeNumber, onChangeCharText,
  onChangeSoundCount, onChangeDirection, onChangeObjectType,
}: {
  mode: 'time' | 'number' | 'character' | 'sound' | 'direction'; numberValue: string; charText: string;
  soundCount: string; direction: string; objectType: string;
  previewPayload: Record<string, unknown> | null; timeControl: React.ReactNode;
  showSubmitButton?: boolean;
  onChangeMode: (next: 'time' | 'number' | 'character' | 'sound' | 'direction') => void;
  onChangeNumber: (next: string) => void;
  onChangeCharText: (next: string) => void;
  onChangeSoundCount: (next: string) => void;
  onChangeDirection: (next: string) => void;
  onChangeObjectType: (next: string) => void;
}) {
  const liveData = useFolkPreview<MeihuaPreviewData>('meihua', previewPayload);
  const [gongPulseKey, setGongPulseKey] = React.useState(0);
  const activeDir = MEIHUA_DIRECTIONS.find((d) => d.value === direction) ?? MEIHUA_DIRECTIONS[1]!;
  const activeObj = MEIHUA_OBJECTS.find((o) => o.value === objectType) ?? MEIHUA_OBJECTS[2]!;
  const charCount = [...charText.trim()].length;
  const parsedSoundCount = Math.max(0, Number.parseInt(soundCount || '0', 10) || 0);
  return <RitualStageShell showSubmitButton={showSubmitButton} submitLabel="梅花起卦" isComplete={Boolean(liveData)}
    headerRight={<ChartField value={mode} labels={MEIHUA_MODES} onChange={onChangeMode} />}>
    {mode !== 'direction' && liveData && <MeihuaCastPreview data={liveData} />}
    {mode === 'time' && timeControl}
    {mode === 'number' && <RitualNumberFields fields={[{
      label: '起卦数字', placeholder: '输入起卦正整数', value: numberValue, onChange: onChangeNumber,
    }]} onRandom={() => onChangeNumber(String(randomContext().integer(999) + 1))} />}
    {mode === 'sound' ? <div className="ritual-center-block mh-sound-block flex flex-col items-center gap-3 w-[min(100%,_480px)] gap-3">
      <StudioButton className="mh-sound-gong relative grid size-23 cursor-pointer place-content-center gap-1 rounded-full border border-primary/40 bg-ring-soft sm:size-28" aria-label="轻击青铜磬计声"
        onClick={() => {
          setGongPulseKey((k) => k + 1);
          onChangeSoundCount(String(parsedSoundCount + 1));
        }}>
        {gongPulseKey > 0 ? <span key={gongPulseKey} className="mh-sound-ripple absolute inset-[-4px] pointer-events-none rounded-full border-[2px] border-primary-strong animate-[gongRippleWave_0.6s_ease-out_forwards]" aria-hidden="true" /> : null}
        <strong className="mh-sound-gong-count font-serif text-[28px] font-bold leading-[1.05] text-primary-strong max-[680px]:text-[24px]">{parsedSoundCount > 0 ? parsedSoundCount : '磬'}</strong>
        <small>{parsedSoundCount > 0 ? `已闻 ${parsedSoundCount} 声 · 续击` : '轻击闻声计数'}</small>
      </StudioButton>
      <div className="mh-sound-inline-controls flex items-center justify-center gap-2">
        <Input type="text" inputMode="numeric" aria-label="声响次数"
          className="workspace-ui-control ritual-serif-input mh-sound-input font-serif text-[17px] font-bold text-center tracking-[0.06em] w-21 min-h-8.5"
          placeholder="声数" value={soundCount}
          onChange={(e) => onChangeSoundCount(e.target.value.replace(/[^\d]/g, ''))} />
        {parsedSoundCount > 0 ? <StudioButton className={ritualMiniBtnClass} onClick={() => onChangeSoundCount('')}>清零</StudioButton> : null}
        <StudioButton className={ritualMiniBtnClass}
          onClick={() => {
            onChangeSoundCount(String(randomContext().integer(12) + 1));
          }}>
          随机
        </StudioButton>
      </div>
    </div> : null}
    {mode === 'character' && <label className={`${ritualSingleFieldClass} is-wide`}>
      <span>{charCount ? `起卦汉字（${charCount}字）` : '起卦汉字或短语'}</span>
      <Input className="w-full text-center font-serif font-bold" placeholder="如：春、明月、山河" value={charText}
        onChange={(event) => onChangeCharText(event.target.value)} />
    </label>}
    {mode === 'direction' ? <div className="mh-direction-split w-full grid grid-cols-[minmax(250px,_0.9fr)_minmax(0,_1.1fr)] items-center gap-5.5 max-[680px]:grid-cols-[minmax(0,_1fr)] max-[680px]:gap-3.5">
      <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="梅花八方取象罗盘">
        {COMPASS_ORDER.map((id) => {
          const item = MEIHUA_DIRECTIONS.find(({ value }) => value === id);
          return item ? <Choice key={id} {...item} selected={direction} onChange={onChangeDirection} /> :
            <div key={id} className="grid place-content-center rounded-lg bg-ring-soft text-center text-primary-strong">
              <strong>{activeObj.glyph}{activeDir.glyph}</strong>
              <small>{activeObj.label.split('·')[1]} / {activeDir.label.split('·')[0]}</small>
            </div>;
        })}
      </div>
      <div className="grid min-w-0 gap-3">
        {liveData && <MeihuaCastPreview data={liveData} />}
        <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="所见物类">
          {MEIHUA_OBJECTS.map((item) => <Choice key={item.value} {...item} selected={objectType} onChange={onChangeObjectType} />)}
        </div>
      </div>
    </div> : null}
  </RitualStageShell>;
}

function Choice({ value, label, glyph, selected, onChange }: {
  value: string; label: string; glyph: string; selected: string; onChange: (value: string) => void;
}) {
  return <StudioButton aria-pressed={value === selected} onClick={() => onChange(value)}
    className="grid cursor-pointer place-items-center gap-1 rounded-lg border border-border bg-muted px-1 py-2
      text-xs hover:border-primary aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground">
    <span className="text-base leading-none">{glyph}</span><strong>{label}</strong>
  </StudioButton>;
}

function MeihuaCastPreview({ data }: { data: MeihuaPreviewData }) {
  const trio = [
    ['主卦', data.mainHexagram.symbol, data.originalName],
    ['互卦', data.interHexagram.symbol, data.interName],
    ['变卦', data.changedHexagram.symbol, data.changedName],
  ];
  return <div className="grid w-full max-w-115 gap-2.5" aria-live="polite">
    <div className="mh-live-triad flex items-center justify-between gap-1.5 sm:gap-2.5">
      {trio.map(([label, symbol, name], index) => <React.Fragment key={label}>
        {index > 0 && <span className="text-muted-foreground" aria-hidden="true">→</span>}
        <div className={`mh-live-hex grid place-items-center gap-0.5 rounded-xl border p-2 min-w-0 flex-1 ${index === 0 ? 'border-primary bg-ring-soft is-main' : 'border-border bg-muted'}`}>
          <span className="text-[11px] text-muted-foreground">{label}</span>
          <span className="text-xl text-foreground">{symbol}</span>
          <strong>{name}</strong>
        </div>
      </React.Fragment>)}
    </div>
    <div className="mh-live-meta flex flex-wrap justify-center gap-2 text-xs text-muted-foreground">
      <span>{data.movingYao.description}</span>
      <span>{`体 ${data.tiGua.name}(${data.tiGua.element}) · 用 ${data.yongGua.name}(${data.yongGua.element})`}</span>
      <strong>{data.analysis.tiYongRelation}</strong>
    </div>
  </div>;
}
