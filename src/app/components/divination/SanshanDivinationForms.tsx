import * as React from 'react';
import { randomContext } from '../../../systems/random';
import { rollShengbeiResult, type ShengbeiFace, type ShengbeiKind } from './ritual-rng';
import type { SanshanRecastItem } from './SanshanShengbeiStudio';
import { getPendingSanshanRecastSlot, replaceSanshanRecasts } from './divination-form-helpers';
import { DivinationFormLayout } from './DivinationFormLayout';
import { useDivinationFormFields, useDivinationSubmission, type DivinationFormOptions } from './useDivinationFormFields';
import { SanshanShengbeiStudio } from './DivinationMethodRenderer';
import { SsgwRitualStudio } from './SsgwRitualStudio';
import type { AltarMode } from './RitualStage';
import { useRitualTimeout } from './useRitualTimeout';

type Pair = readonly [ShengbeiFace, ShengbeiFace];
type BeiResult = ReturnType<typeof rollShengbeiResult>;

const randomLot = () => String(randomContext().integer(92) + 1);

interface LotteryState {
  number: string; phase: 'idle' | 'shaking' | 'throwing'; confirmed: boolean; throws: BeiResult[];
}

const emptyLottery: LotteryState = { number: '', phase: 'idle', confirmed: false, throws: [] };

export function SsgwDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const [ssgwMode, setMode] = React.useState<AltarMode>(fields.globalPrefs.casting.ssgwDefaultMode);
  const [lottery, setLottery] = React.useState(emptyLottery);
  const { number: ssgwNumber, confirmed: ssgwConfirmed } = lottery;
  const method = 'ssgw' as const;
  const state = React.useMemo(() => ({ method, ssgwNumber, ssgwMode, ssgwConfirmed }), [ssgwNumber, ssgwMode, ssgwConfirmed]);
  const { buildPayload, onOpenConnect, handleSubmit, showSubmit } = useDivinationSubmission(fields, options, state);
  const { ritualTimerRef, clearRitualTimer, schedule } = useRitualTimeout();
  const latest = lottery.throws.at(-1);

  const reset = () => {
    clearRitualTimer();
    fields.setFormError(null);
    setLottery(emptyLottery);
  };

  const shake = () => {
    if (lottery.phase !== 'idle' || ritualTimerRef.current !== null) return;
    reset();
    setLottery({ ...emptyLottery, number: lottery.number, phase: 'shaking' });
  };

  const throwCups = () => {
    if (!ssgwNumber || lottery.phase !== 'idle' || ssgwConfirmed || latest?.kind === 'yin' || ritualTimerRef.current !== null) return;
    fields.setFormError(null);
    setLottery((previous) => ({ ...previous, phase: 'throwing' }));
    schedule(() => {
      const result = rollShengbeiResult();
      setLottery((previous) => ({
        ...previous, phase: 'idle', confirmed: result.ok, throws: [...previous.throws, result],
      }));
    }, 420);
  };

  return <DivinationFormLayout method={method} formError={fields.formError} onSubmit={handleSubmit} showSubmit={showSubmit}>
    <div className="mx-auto w-full max-w-[860px] mb-2">{fields.renderUnifiedTime('求签时间', '求签')}</div>
    <SsgwRitualStudio mode={ssgwMode} candidateNumber={ssgwNumber} confirmed={ssgwConfirmed}
      beiMessage={latest ? `${latest.label} · ${latest.ok ? '圣杯已定' : latest.desc}` : ''} beiPair={latest?.pair} beiHistory={lottery.throws} isShaking={lottery.phase === 'shaking'} isThrowingCups={lottery.phase === 'throwing'}
      showSubmitButton={showSubmit} buildPayload={buildPayload} question={fields.liveQuestion} onChangeQuestion={fields.setLiveQuestion}
      onOpenConnect={onOpenConnect}
      onChangeMode={(mode) => { reset(); setMode(mode); }}
      onChangeManualNumber={(number) => {
        fields.setFormError(null);
        setLottery((previous) => ({ ...previous, number }));
      }} onRequestShake={shake}
      onShakeComplete={() => {
        const number = randomLot();
        setLottery((previous) => previous.phase === 'shaking' ? { ...emptyLottery, number } : previous);
      }} onRequestThrow={throwCups}
      onRandomDraw={() => {
        reset();
        setLottery({ ...emptyLottery, number: randomLot(), confirmed: true });
      }} />
  </DivinationFormLayout>;
}

interface CupState {
  casts: Array<ShengbeiKind | null>; recasts: SanshanRecastItem[]; lastPair?: Pair; throwing: boolean;
}

const emptyCups: CupState = { casts: [null, null, null, null], recasts: [], throwing: false };

export function ShengbeiDivinationForm(options: DivinationFormOptions) {
  const method = 'sanshan-shengbei' as const;
  const fields = useDivinationFormFields(options);
  const [sssbMode, setMode] = React.useState<AltarMode>('interactive');
  const [{ casts, recasts, lastPair, throwing }, setCups] = React.useState(emptyCups);
  const state = React.useMemo(() => ({ method, sssbCasts: casts, sssbRecasts: recasts, sssbMode }), [casts, recasts, sssbMode]);
  const { buildPayload, onOpenConnect, handleSubmit, showSubmit } = useDivinationSubmission(fields, options, state);
  const { ritualTimerRef, clearRitualTimer, schedule } = useRitualTimeout();

  const reset = () => {
    clearRitualTimer();
    fields.setFormError(null);
    setCups(emptyCups);
  };

  const throwCups = () => {
    if (throwing || ritualTimerRef.current !== null) return;
    const base = casts.findIndex((cast) => cast === null);
    const recast = base === -1 ? getPendingSanshanRecastSlot(casts, recasts) : null;
    if (base === -1 && recast === null) return;

    fields.setFormError(null);
    setCups((previous) => ({ ...previous, throwing: true }));
    schedule(() => {
      const result = rollShengbeiResult();
      setCups((previous) => {
        const update = { ...previous, throwing: false, lastPair: result.pair };
        if (recast === null) {
          return { ...update, casts: previous.casts.map((cast, index) => index === base ? result.kind : cast) };
        }
        const prior = previous.recasts.find((item) => item.slot === recast)?.throws ?? [];
        return { ...update, recasts: replaceSanshanRecasts(previous.recasts, recast, [...prior, result.kind]) };
      });
    }, 380);
  };

  return <DivinationFormLayout method={method} formError={fields.formError} onSubmit={handleSubmit} showSubmit={showSubmit}>
    <div className="mx-auto w-full max-w-[860px] mb-2">{fields.renderUnifiedTime('掷筶时间', '掷筶')}</div>
    <SanshanShengbeiStudio mode={sssbMode} casts={casts} recasts={recasts} lastPair={lastPair} isThrowing={throwing}
      showSubmitButton={showSubmit} buildPayload={buildPayload} question={fields.liveQuestion}
      onChangeQuestion={fields.setLiveQuestion} onOpenConnect={onOpenConnect} onChangeMode={(mode) => { reset(); setMode(mode); }}
      onChangeCasts={(casts) => {
        fields.setFormError(null);
        setCups((previous) => ({ ...previous, casts }));
      }}
      onChangeRecasts={(recasts) => {
        fields.setFormError(null);
        setCups((previous) => ({ ...previous, recasts }));
      }} onRequestInteractiveThrow={throwCups} onResetAll={reset}
      onRandomizeAll={(generate) => {
        reset();
        setCups({ ...generate(), throwing: false });
      }} />
  </DivinationFormLayout>;
}
