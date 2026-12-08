import { StudioButton } from './StudioButton';
import * as React from 'react';
import { randomContext } from '../../../systems/random';
import { PageSchoolSettingsButton } from '../shared/PageSchoolSettingsButton';
import { ChartField } from './ChartTimeControls';
import { RitualNumberFields } from './RitualNumberFields';
import { RitualStageShell } from './RitualStageShell';
import { useFolkPreview } from './useFolkPreview';
import { ritualMiniBtnClass } from './studio-classes';

export const JINKOUJUE_MODES = { time: '时间', branch: '地分', number: '报数', random: '随机' };

const COMPASS_BRANCHES = ['午', '未', '申', '酉', '戌', '亥', '子', '丑', '寅', '卯', '辰', '巳'] as const;
const POSITION_ORDER = ['renYuan', 'guiShen', 'jiangShen', 'diFen'] as const;

interface JinkoujuePositionPreview {
  name: string; stem?: string; branch: string; god?: string; element: string; isVoid?: boolean;
}

interface JinkoujuePreviewData {
  ganzhi: { day: string; hour: string }; monthLeader: string;
  positions: {
    renYuan: JinkoujuePositionPreview; guiShen: JinkoujuePositionPreview;
    jiangShen: JinkoujuePositionPreview; diFen: JinkoujuePositionPreview;
  };
  yinYangUse: { rule: string; usePosition: string }; movements: Array<{ name: string }>;
}

export function JinkoujueStudio({ mode, branch, numberValue, previewPayload, timeControl,
  showSubmitButton = false, onChangeMode, onChangeBranch, onChangeNumber,
}: {
  mode: 'time' | 'branch' | 'number' | 'random'; branch: string; numberValue: string;
  previewPayload: Record<string, unknown> | null; timeControl: React.ReactNode;
  showSubmitButton?: boolean;
  onChangeMode: (next: 'time' | 'branch' | 'number' | 'random') => void;
  onChangeBranch: (next: string) => void;
  onChangeNumber: (next: string) => void;
}) {
  const liveData = useFolkPreview<JinkoujuePreviewData>('jinkoujue', mode === 'random' ? null : previewPayload);
  const pillars = liveData && <div className="grid w-full max-w-120 gap-2" aria-live="polite">
    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 sm:gap-2">
      {POSITION_ORDER.map((key) => {
        const { name, stem = '', branch, god, element, isVoid } = liveData.positions[key];
        const used = liveData.yinYangUse.usePosition === name;
        return <div key={name} className={`jkj-live-card grid gap-1 rounded-lg border p-2 text-center ${used ? 'border-primary bg-ring-soft is-yong' : 'border-border bg-muted'}`}>
          <small>{name}{used && ' · 用'}</small><strong>{stem}{branch}</strong>
          <small>{god && `${god} · `}{element}{isVoid && ' · 空'}</small>
        </div>;
      })}
    </div>
    <div className="flex flex-wrap justify-center gap-2 text-xs text-content-secondary">
      <span>{`${liveData.ganzhi.day}日 ${liveData.ganzhi.hour}时 · 月将${liveData.monthLeader}`}</span>
      <span>{liveData.yinYangUse.rule}</span><strong>{liveData.movements.map(({ name }) => name).join(' · ')}</strong>
    </div>
  </div>;
  const controls = <>
    {pillars}
    {mode === 'number' && <RitualNumberFields fields={[{
      label: '起课数字', placeholder: '输入正整数', value: numberValue, onChange: onChangeNumber,
    }]} onRandom={() => onChangeNumber(String(randomContext().integer(12) + 1))} />}
    {mode === 'random' && <StudioButton className={ritualMiniBtnClass} onClick={() => {
      onChangeBranch(COMPASS_BRANCHES[randomContext().integer(COMPASS_BRANCHES.length)]!);
      onChangeMode('branch');
    }}>随机地分</StudioButton>}
    {timeControl}
  </>;
  return <RitualStageShell showSubmitButton={showSubmitButton} submitLabel="起金口课" isComplete={Boolean(liveData) || mode === 'random'}
    headerRight={<div className="flex w-full items-center justify-between gap-2 sm:w-auto">
      <ChartField value={mode} labels={JINKOUJUE_MODES} onChange={onChangeMode} />
      <PageSchoolSettingsButton method="jinkoujue" compact />
    </div>}>
    {mode === 'branch' ? <div className="jkj-branch-split w-full grid grid-cols-[236px_minmax(0,_1fr)] items-center gap-6 max-[680px]:grid-cols-[minmax(0,_1fr)] max-[680px]:gap-3.5">
      <div className="jkj-branch-wheel relative mx-auto w-59 h-59 rounded-[50%] border border-dashed border-[color-mix(in_srgb,_var(--secondary)_44%,_transparent)] max-[680px]:w-56 max-[680px]:h-56" role="group" aria-label="十二地支选地分">
        <div className={`jkj-wheel-center inset-1/3 grid place-content-center rounded-full border border-border bg-popover text-center absolute`}>
          <strong>{`${branch}位`}</strong>
          <small>地分</small>
        </div>
        {COMPASS_BRANCHES.map((b, idx) => {
          const rad = ((idx * 30 - 90) * Math.PI) / 180;
          const leftPct = 50 + Math.cos(rad) * 39;
          const topPct = 50 + Math.sin(rad) * 39;
          const active = branch === b;
          return <StudioButton key={b} style={{ left: `${leftPct.toFixed(2)}%`, top: `${topPct.toFixed(2)}%` }}
            className={`jkj-branch-node absolute size-8 -translate-1/2 cursor-pointer rounded-full border font-serif text-sm font-bold ${active ? 'border-primary bg-accent text-accent-foreground is-active' : 'border-border bg-popover hover:border-primary'}`}
            aria-pressed={active} onClick={() => onChangeBranch(b)}>
            {b}
          </StudioButton>;
        })}
      </div>
      <div className="jkj-branch-right grid min-w-0 gap-3">{controls}</div>
    </div> : controls}
  </RitualStageShell>;
}
