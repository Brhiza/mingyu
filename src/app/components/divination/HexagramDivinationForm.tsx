import * as React from 'react';
import { useLiveDivinationCalc } from './useLiveDivinationCalc';
import { rollThreeCoins, computeDayangThreeChanges, type CoinThrow, type DayangLineResult } from './ritual-rng';
import type { LiuyaoLivePreview, useInteractiveLiuyaoParts } from './ManualCastStudio';
import { RitualStageShell } from "./RitualStageShell";
import { DivinationFormLayout } from './DivinationFormLayout';
import { useDivinationFormFields, useDivinationSubmission, type DivinationFormOptions } from './useDivinationFormFields';
import { LiveChartWorkbench, ManualCastStudio } from './DivinationMethodRenderer';
import { DivinationSettingsButton } from './DivinationSettingsButton';
import { buildLiveWorkbenchToolbarProps, renderLiveModeControl } from './ChartTimeControls';
import { useRitualTimeout } from './useRitualTimeout';

const LIUYAO_MODE_LABELS = {
  time: '时间',
  coins: '摇钱',
  yarrow: '蓍草',
  manual: '自选',
} as const;

export function HexagramDivinationForm(options: DivinationFormOptions) {
  const method = 'liuyao' as const;
  const fields = useDivinationFormFields(options);
  const { globalPrefs, liveQuestion, setLiveQuestion, setFormError } = fields;
  // 六爻状态
  const [liuyaoCastMode, setLiuyaoCastMode] = React.useState<'coins' | 'manual' | 'yarrow' | 'time'>(globalPrefs.casting.liuyaoDefaultMethod);
  const [liuyaoCoinThrows, setLiuyaoCoinThrows] = React.useState<CoinThrow[]>([]);
  const [phase, setPhase] = React.useState<'idle' | 'holding' | 'shaking' | 'cascade'>('idle');
  const [liuyaoManualYaos, setLiuyaoManualYaos] = React.useState<Array<6 | 7 | 8 | 9>>([7, 8, 7, 8, 7, 8]);
  const [liuyaoYarrowLines, setLiuyaoYarrowLines] = React.useState<DayangLineResult[]>([]);

  const methodState = React.useMemo(() => ({
    method,
    liuyaoCastMode, liuyaoCoinThrows, liuyaoManualYaos, liuyaoYarrowLines,
  }), [method, liuyaoCastMode, liuyaoCoinThrows, liuyaoManualYaos, liuyaoYarrowLines]);
  const { buildPayload, onOpenConnect, handleSubmit, showSubmit } = useDivinationSubmission(fields, options, methodState);
  const { clearRitualTimer, schedule } = useRitualTimeout();
  const holdStart = React.useRef(0);
  const reset = () => {
    clearRitualTimer();
    setPhase('idle');
    setFormError(null);
  };
  const settleCoin = (delay: number) => {
    setPhase('shaking');
    schedule(() => {
      setPhase('idle');
      setLiuyaoCoinThrows((prev) => prev.length < 6 ? [...prev, rollThreeCoins()] : prev);
    }, delay);
  };

  // 六爻满 6 爻时实时算出本卦 / 变卦 / 宫位供「成卦印鉴」展示
  const liuyaoLineCount = liuyaoCastMode === 'coins' ? liuyaoCoinThrows.length
    : liuyaoCastMode === 'manual' ? liuyaoManualYaos.length : liuyaoYarrowLines.length;
  const liuyaoPreviewEnabled = liuyaoCastMode !== 'time' && liuyaoLineCount >= 6;
  const liuyaoCalc = useLiveDivinationCalc({
    method: 'liuyao', enabled: liuyaoPreviewEnabled,
    payload: liuyaoPreviewEnabled ? buildPayload() : {}, preview: 'liuyao',
  });
  const previewData = (liuyaoCalc.result as {
    data?: {
      originalName?: string; changedName?: string; palace?: { name?: string; wuxing?: string };
      palaceStage?: string;
    }
  } | null)?.data;
  const palace = previewData?.palace;
  const liuyaoPreview: LiuyaoLivePreview | null = previewData?.originalName ? {
    originalName: previewData.originalName,
    changedName: previewData.changedName,
    palaceText: palace?.name
      ? `${palace.name}宫${palace.wuxing ?? ''}${previewData.palaceStage ? ` · ${previewData.palaceStage}` : ''}`
      : undefined,
  } : null;

  function cascadeLines<Line>(count: number, generate: () => Line, update: React.Dispatch<React.SetStateAction<Line[]>>) {
    const batch = Array.from({ length: 6 - count }, generate);
    if (!batch.length) return;
    reset();
    setPhase('cascade');
    const advance = () => {
      const line = batch.shift()!;
      update((prev) => prev.length < 6 ? [...prev, line] : prev);
      if (batch.length) schedule(advance, 105);
      else setPhase('idle');
    };
    advance();
  }

  const canShake = phase === 'idle' && liuyaoCoinThrows.length < 6;
  const liuyaoCast: Parameters<typeof useInteractiveLiuyaoParts>[0] = {
    mode: liuyaoCastMode === 'time' ? 'coins' : liuyaoCastMode,
    coinThrows: liuyaoCoinThrows,
    manualYaos: liuyaoManualYaos,
    yarrowLines: liuyaoYarrowLines,
    isShaking: phase === 'shaking' || phase === 'holding',
    isHoldingShell: phase === 'holding', isCascading: phase === 'cascade', showSubmitButton: showSubmit, liuyaoPreview,
    onRequestShakeCoin: () => {
      if (!canShake) return;
      setFormError(null);
      settleCoin(290);
    },
    onHoldShakeStart: () => {
      if (!canShake) return;
      reset();
      holdStart.current = Date.now();
      setPhase('holding');
    },
    onHoldShakeRelease: () => {
      if (phase !== 'holding') return;
      const elapsed = Date.now() - holdStart.current;
      settleCoin(elapsed >= 220 ? 0 : Math.max(80, 260 - elapsed));
    },
    onRequestCascadeCast: () => {
      if (phase !== 'idle') return;
      if (liuyaoCastMode === 'coins') cascadeLines(liuyaoCoinThrows.length, rollThreeCoins, setLiuyaoCoinThrows);
      if (liuyaoCastMode === 'yarrow') cascadeLines(liuyaoYarrowLines.length, computeDayangThreeChanges, setLiuyaoYarrowLines);
    },
    onUpdateCoins: (next) => { reset(); setLiuyaoCoinThrows(next); },
    onUpdateManual: (next) => { setFormError(null); setLiuyaoManualYaos(next); },
    onUpdateYarrow: (next) => { reset(); setLiuyaoYarrowLines(next); },
  };

  const createModeDescriptor = (cancelYarrow?: () => void) => ({
    label: '起卦方式',
    value: liuyaoCastMode,
    labels: LIUYAO_MODE_LABELS,
    onChange: (mode: keyof typeof LIUYAO_MODE_LABELS) => {
      if (mode !== liuyaoCastMode) cancelYarrow?.();
      reset();
      setLiuyaoCastMode(mode);
    },
  });
  const renderContent = () => {
    if (liuyaoCastMode === 'time') {
      const toolbarProps = buildLiveWorkbenchToolbarProps(fields, {
        label: '起卦时间',
        verb: '起卦',
        clock: 'shichen',
        mode: createModeDescriptor(),
        supportRange: true,
      });
      return <LiveChartWorkbench key={method} method="liuyao" payload={buildPayload()}
        question={liveQuestion}
        onChangeQuestion={setLiveQuestion} onOpenConnect={onOpenConnect} showSubmitButton={showSubmit}
        {...toolbarProps} />;
    }
    return <ManualCastStudio cast={liuyaoCast}>
      {(parts) => <RitualStageShell showSubmitButton={showSubmit} submitLabel="开始占卜" stepBar={parts.stepBar} actions={parts.actions} isComplete={parts.isComplete}
        subHeader={<div className="mx-auto w-full max-w-[860px]">{fields.renderUnifiedTime('起卦时间', '起卦', true, undefined, 'inline', true)}</div>}
        headerRight={<div className="flex w-full items-center justify-between gap-2 sm:w-auto">{renderLiveModeControl(createModeDescriptor(parts.cancelPendingYarrowCast), 'toolbar')}<DivinationSettingsButton method="liuyao" /></div>}>
        {liuyaoCastMode === 'manual' ? <div className="liuyao-ritual-single w-[min(100%,_580px)] grid gap-2.5">{parts.rightContent}</div> : <div className="liuyao-ritual-split grid grid-cols-[minmax(0,_1fr)_minmax(0,_1fr)] items-center gap-5 w-full max-[680px]:grid-cols-[minmax(0,_1fr)] max-[680px]:gap-3.5">
          <div className="liuyao-ritual-pane flex flex-col gap-3 min-w-0">{parts.leftExtra}</div>
          <div className="liuyao-ritual-pane flex flex-col gap-3 min-w-0">{parts.rightContent}</div>
        </div>}
      </RitualStageShell>}
    </ManualCastStudio>;
  };

  return <DivinationFormLayout method={method} formError={fields.formError} onSubmit={handleSubmit} showSubmit={showSubmit} liveTime={liuyaoCastMode === 'time'}>
    {renderContent()}
  </DivinationFormLayout>;
}
