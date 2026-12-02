import * as React from 'react';
import type { DivinationFormMethod } from '../../../v2-ui/chart-tabs';
import type { GrandTableauLayout } from '../../../systems/lenormand';
import type { ZiweiCardDeckScope, ZiweiCardSpread, ZiweiCardThreeMode } from '../../../systems/ziwei-cards-meta';
import type { YapaiSpread } from '../../../systems/yapai-meta';
import { UiSegmentedControl } from '../shared/UiSegmentedControl';
import type { LiveChartMethod } from './LiveChartWorkbench';
import type { useInteractiveLiuyaoParts } from './ManualCastStudio';
import { RitualStageShell } from './RitualStageShell';
import type {
  generateRandomSanshanCast,
  SanshanRecastItem,
  SanshanShengbeiStudioProps,
} from './SanshanShengbeiStudio';
import type { ShengbeiKind } from './ritual-rng';
import { LIVE_CHART_METHODS } from './divination-form-helpers';
import type { DrawnCardItem } from './divination-shared';

type LiuyaoCastOptions = Parameters<typeof useInteractiveLiuyaoParts>[0];
type LiuyaoParts = ReturnType<typeof useInteractiveLiuyaoParts>;

const CardDrawStudio = React.lazy(() =>
  import('./CardDrawStudio').then((module) => ({ default: module.CardDrawStudio })),
);
const JinkoujueStudio = React.lazy(() =>
  import('./FolkDivinationStudios').then((module) => ({ default: module.JinkoujueStudio })),
);
const MeihuaStudio = React.lazy(() =>
  import('./FolkDivinationStudios').then((module) => ({ default: module.MeihuaStudio })),
);
const XiaoliurenStudio = React.lazy(() =>
  import('./FolkDivinationStudios').then((module) => ({ default: module.XiaoliurenStudio })),
);
const ZhugeStudio = React.lazy(() =>
  import('./FolkDivinationStudios').then((module) => ({ default: module.ZhugeStudio })),
);
const LiveChartWorkbench = React.lazy(() =>
  import('./LiveChartWorkbench').then((module) => ({ default: module.LiveChartWorkbench })),
);
const SsgwRitualStudio = React.lazy(() =>
  import('./SsgwRitualStudio').then((module) => ({ default: module.SsgwRitualStudio })),
);

const ManualCastStudio = React.lazy(async () => {
  const { useInteractiveLiuyaoParts } = await import('./ManualCastStudio');
  return {
    default: function ManualCastStudio({ cast, children }: {
      cast: LiuyaoCastOptions;
      children: (parts: LiuyaoParts) => React.ReactNode;
    }) {
      const parts = useInteractiveLiuyaoParts(cast);
      return children(parts);
    },
  };
});

const SanshanShengbeiStudio = React.lazy(async () => {
  const module = await import('./SanshanShengbeiStudio');
  return {
    default: function SanshanShengbeiStudio({
      onRandomizeAll,
      ...props
    }: Omit<SanshanShengbeiStudioProps, 'onRandomizeAll'> & {
      onRandomizeAll: (generate: typeof generateRandomSanshanCast) => void;
    }) {
      return (
        <module.SanshanShengbeiStudio
          {...props}
          onRandomizeAll={() => onRandomizeAll(module.generateRandomSanshanCast)}
        />
      );
    },
  };
});

export function DivinationStudioFallback({ question }: { question?: string }) {
  return (
    <div role="status" className="px-4 py-3 text-sm text-[var(--text-muted)]">
      正在加载占卜工作台…
      {question && <p>{question}</p>}
    </div>
  );
}

export interface DivinationMethodRendererProps {
  method: DivinationFormMethod;
  showSubmit: boolean;
  buildPayload: () => Record<string, unknown>;
  clearRitualTimer: () => void;
  setFormError: (err: string | null) => void;
  renderUnifiedTime: (
    fieldLabel?: string,
    actionLabel?: string,
    wrapped?: boolean,
    stepUnit?: 'shichen' | 'day' | 'month' | 'year',
  ) => React.ReactNode;
  renderCompactTimeStepper: (
    stepUnit?: 'shichen' | 'day' | 'month' | 'year',
  ) => React.ReactNode;
  renderInlineYearStepper: (
    value: string,
    minYear: number,
    maxYear: number,
    onChangeYear: (next: string) => void,
  ) => React.ReactNode;
  liuyaoCastMode: 'coins' | 'manual' | 'yarrow' | 'time';
  onChangeLiuyaoCastMode: (next: 'coins' | 'manual' | 'yarrow' | 'time') => void;
  onStopLiuyaoShaking: () => void;
  liuyaoCast: LiuyaoCastOptions;
  meihuaCastMode: 'time' | 'number' | 'character' | 'sound' | 'direction';
  meihuaNumber: string;
  meihuaCharText: string;
  meihuaSoundCount: string;
  meihuaDirection: string;
  meihuaObjectType: string;
  onChangeMeihuaCastMode: (next: 'time' | 'number' | 'character' | 'sound' | 'direction') => void;
  onChangeMeihuaNumber: (next: string) => void;
  onChangeMeihuaCharText: (next: string) => void;
  onChangeMeihuaSoundCount: (next: string) => void;
  onChangeMeihuaDirection: (next: string) => void;
  onChangeMeihuaObjectType: (next: string) => void;
  xiaoliurenMode: 'time' | 'numbers';
  xiaoliurenNumbers: [string, string, string];
  onChangeXiaoliurenMode: (next: 'time' | 'numbers') => void;
  onChangeXiaoliurenNumbers: (next: [string, string, string]) => void;
  jinkoujueMode: 'time' | 'branch' | 'number' | 'random';
  jinkoujueBranch: string;
  jinkoujueNumber: string;
  onChangeJinkoujueMode: (next: 'time' | 'branch' | 'number' | 'random') => void;
  onChangeJinkoujueBranch: (next: string) => void;
  onChangeJinkoujueNumber: (next: string) => void;
  qimenMethod: 'zhuanpan' | 'feipan';
  qimenScope: 'hour' | 'day' | 'month' | 'year';
  liurenGuiRenTable: 'jia-wu-geng-chou-wei' | 'jia-yang-wu-geng-niu';
  liveQuestion: string;
  onChangeQimenMethod: (next: 'zhuanpan' | 'feipan') => void;
  onChangeQimenScope: (next: 'hour' | 'day' | 'month' | 'year') => void;
  onChangeLiurenGuiRenTable: (next: 'jia-wu-geng-chou-wei' | 'jia-yang-wu-geng-niu') => void;
  onChangeLiveQuestion: (next: string) => void;
  onOpenConnect?: () => void;
  taiyiScope: 'year' | 'month' | 'day' | 'hour';
  taiyiYear: string;
  onChangeTaiyiScope: (next: 'year' | 'month' | 'day' | 'hour') => void;
  onChangeTaiyiYear: (next: string) => void;
  huangjiMode: 'year' | 'datetime' | 'six-day';
  huangjiYear: string;
  onChangeHuangjiMode: (next: 'year' | 'datetime' | 'six-day') => void;
  onChangeHuangjiYear: (next: string) => void;
  wuyunYear: string;
  onChangeWuyunYear: (next: string) => void;
  tarotSpreadId: string;
  tarotDeckScope: 'all' | 'major';
  tarotDrawMode: 'interactive' | 'random' | 'manual';
  tarotReversalMode: 'realistic' | 'balanced' | 'upright-only';
  tarotDrawnCards: DrawnCardItem[];
  onChangeTarotSpreadId: (next: string) => void;
  onChangeTarotDeckScope: (next: 'all' | 'major') => void;
  onChangeTarotDrawMode: (next: 'interactive' | 'random' | 'manual') => void;
  onChangeTarotReversalMode: (next: 'realistic' | 'balanced' | 'upright-only') => void;
  onChangeTarotDrawnCards: (next: DrawnCardItem[]) => void;
  lenormandSpreadId: string;
  lenormandGrandTableauLayout: GrandTableauLayout;
  lenormandDrawMode: 'interactive' | 'random' | 'manual';
  lenormandDrawnCards: DrawnCardItem[];
  onChangeLenormandSpreadId: (next: string) => void;
  onChangeLenormandGrandTableauLayout: (next: GrandTableauLayout) => void;
  onChangeLenormandDrawMode: (next: 'interactive' | 'random' | 'manual') => void;
  onChangeLenormandDrawnCards: (next: DrawnCardItem[]) => void;
  zhugeCastMode: 'text' | 'numbers' | 'coins';
  kongmingCoins: Array<'●' | '○'>;
  zhugeCharRawInputs: [string, string, string];
  zhugeNumbers: [string, string, string];
  onChangeZhugeCastMode: (next: 'text' | 'numbers' | 'coins') => void;
  onChangeKongmingCoins: (next: Array<'●' | '○'>) => void;
  onChangeZhugeCharAt: (idx: number, raw: string) => void;
  onBlurZhugeCharAt: (idx: number) => void;
  onChangeZhugeNumbers: (next: [string, string, string]) => void;
  ssgwMode: 'interactive' | 'manual' | 'random';
  ssgwNumber: string;
  ssgwConfirmed: boolean;
  ssgwBeiMessage: string;
  ssgwBeiPair: readonly ['yang' | 'yin', 'yang' | 'yin'] | undefined;
  ssgwBeiHistory: Array<{ short: string; ok: boolean; kind: ShengbeiKind }>;
  ssgwShaking: boolean;
  ssgwThrowing: boolean;
  onChangeSsgwMode: (next: 'interactive' | 'manual' | 'random') => void;
  onChangeSsgwNumber: (next: string) => void;
  onRequestSsgwShake: () => void;
  onCompleteSsgwShake: () => void;
  onRequestSsgwThrow: () => void;
  onRandomDrawSsgw: () => void;
  onResetSsgwRandom: () => void;
  sssbMode: 'interactive' | 'manual' | 'random';
  sssbCasts: Array<ShengbeiKind | null>;
  sssbRecasts: SanshanRecastItem[];
  sssbLastPair: readonly ['yang' | 'yin', 'yang' | 'yin'] | undefined;
  sssbThrowing: boolean;
  onChangeSssbMode: (next: 'interactive' | 'manual' | 'random') => void;
  onChangeSssbCasts: (next: Array<ShengbeiKind | null>) => void;
  onChangeSssbRecasts: (next: SanshanRecastItem[]) => void;
  onRequestSssbThrow: () => void;
  onRandomizeSssb: (generate: typeof generateRandomSanshanCast) => void;
  onResetSssb: () => void;
  runesSpread: 'single' | 'three' | 'five' | 'nine';
  runesThreeMode: 'time' | 'situation';
  runesAllowReversed: boolean;
  runesDrawMode: 'interactive' | 'random' | 'manual';
  runesDrawnCards: DrawnCardItem[];
  onChangeRunesSpread: (next: 'single' | 'three' | 'five' | 'nine') => void;
  onChangeRunesThreeMode: (next: 'time' | 'situation') => void;
  onChangeRunesAllowReversed: (next: boolean) => void;
  onChangeRunesDrawMode: (next: 'interactive' | 'random' | 'manual') => void;
  onChangeRunesDrawnCards: (next: DrawnCardItem[]) => void;
  ziweiCardsSpread: ZiweiCardSpread;
  ziweiCardsThreeMode: ZiweiCardThreeMode;
  ziweiCardsDeckScope: ZiweiCardDeckScope;
  ziweiCardsEnableSihua: boolean;
  ziweiCardsDrawMode: 'interactive' | 'random' | 'manual';
  ziweiCardsDrawnCards: DrawnCardItem[];
  yapaiSpread: YapaiSpread;
  yapaiDrawMode: 'interactive' | 'random' | 'manual';
  yapaiDrawnCards: DrawnCardItem[];
  onChangeZiweiCardsSpread: (next: ZiweiCardSpread) => void;
  onChangeZiweiCardsThreeMode: (next: ZiweiCardThreeMode) => void;
  onChangeZiweiCardsDeckScope: (next: ZiweiCardDeckScope) => void;
  onChangeZiweiCardsEnableSihua: (next: boolean) => void;
  onChangeZiweiCardsDrawMode: (next: 'interactive' | 'random' | 'manual') => void;
  onChangeZiweiCardsDrawnCards: (next: DrawnCardItem[]) => void;
  onChangeYapaiSpread: (next: YapaiSpread) => void;
  onChangeYapaiDrawMode: (next: 'interactive' | 'random' | 'manual') => void;
  onChangeYapaiDrawnCards: (next: DrawnCardItem[]) => void;
  horaryQuesitedHouse: number;
  horaryHouseSystem: 'regiomontanus' | 'alcabitius' | 'whole_sign';
  onChangeHoraryQuesitedHouse: (next: number) => void;
  onChangeHoraryHouseSystem: (next: 'regiomontanus' | 'alcabitius' | 'whole_sign') => void;
}

export function DivinationMethodRenderer(props: DivinationMethodRendererProps) {
  const { method } = props;
  React.useEffect(() => {
    if (method === 'liuyao') void import('./ManualCastStudio');
    if (method === 'sanshan-shengbei') void import('./SanshanShengbeiStudio');
  }, [method]);

  return (
    <React.Suspense fallback={<DivinationStudioFallback question={props.liveQuestion} />}>
      <DivinationMethodContent {...props} />
    </React.Suspense>
  );
}

function DivinationMethodContent(p: DivinationMethodRendererProps) {
  if (p.method === 'liuyao') {
    if (p.liuyaoCastMode === 'time') {
      return (
        <LiveChartWorkbench
          key={p.method}
          method="liuyao"
          payload={p.buildPayload()}
          mobilePrimary={p.renderCompactTimeStepper('shichen')}
          mobileSummary="时间起卦"
          question={p.liveQuestion}
          onChangeQuestion={p.onChangeLiveQuestion}
          onOpenConnect={p.onOpenConnect}
          showSubmitButton={p.showSubmit}
          controls={
            <>
              <div className="live-chart-mode-row">
                <UiSegmentedControl<'time' | 'coins' | 'yarrow' | 'manual'>
                  value={p.liuyaoCastMode}
                  options={[
                    { value: 'time', label: '时间起卦' },
                    { value: 'coins', label: '三钱摇卦' },
                    { value: 'yarrow', label: '蓍草十八变' },
                    { value: 'manual', label: '手动录爻' },
                  ]}
                  onChange={(val) => {
                    p.clearRitualTimer();
                    p.setFormError(null);
                    p.onStopLiuyaoShaking();
                    p.onChangeLiuyaoCastMode(val);
                  }}
                />
              </div>
              <span className="live-chart-divider" aria-hidden="true" />
              {p.renderUnifiedTime('起卦时间', '起卦', false, 'shichen')}
            </>
          }
        />
      );
    }
    return (
      <ManualCastStudio cast={p.liuyaoCast}>
        {(parts) => (
          <RitualStageShell
            showSubmitButton={p.showSubmit}
            submitLabel="开始占卜"
            stepBar={parts.stepBar}
            actions={parts.actions}
            isComplete={parts.isComplete}
            headerRight={
              <div className="live-chart-mode-row">
                <UiSegmentedControl<'time' | 'coins' | 'yarrow' | 'manual'>
                  value={p.liuyaoCastMode}
                  options={[
                    { value: 'time', label: '时间起卦' },
                    { value: 'coins', label: '三钱摇卦' },
                    { value: 'yarrow', label: '蓍草十八变' },
                    { value: 'manual', label: '手动录爻' },
                  ]}
                  onChange={(val) => {
                    if (val !== p.liuyaoCastMode) parts.cancelPendingYarrowCast();
                    p.clearRitualTimer();
                    p.setFormError(null);
                    p.onStopLiuyaoShaking();
                    p.onChangeLiuyaoCastMode(val);
                  }}
                />
              </div>
            }
          >
            {p.liuyaoCastMode === 'manual' ? (
              <div className="liuyao-ritual-single">{parts.rightContent}</div>
            ) : (
              <div className="liuyao-ritual-split">
                <div className="liuyao-ritual-pane">{parts.leftExtra}</div>
                <div className="liuyao-ritual-pane">{parts.rightContent}</div>
              </div>
            )}
          </RitualStageShell>
        )}
      </ManualCastStudio>
    );
  }

  if (p.method === 'meihua') {
    if (p.meihuaCastMode === 'time') {
      return (
        <LiveChartWorkbench
          key={p.method}
          method="meihua"
          payload={p.buildPayload()}
          mobilePrimary={p.renderCompactTimeStepper('shichen')}
          mobileSummary="时间起卦"
          question={p.liveQuestion}
          onChangeQuestion={p.onChangeLiveQuestion}
          onOpenConnect={p.onOpenConnect}
          showSubmitButton={p.showSubmit}
          controls={
            <>
              <div className="live-chart-mode-row">
                <UiSegmentedControl<'time' | 'number' | 'character' | 'sound' | 'direction'>
                  value={p.meihuaCastMode}
                  options={[
                    { value: 'time', label: '时间起卦' },
                    { value: 'number', label: '报数' },
                    { value: 'character', label: '测字' },
                    { value: 'sound', label: '声音' },
                    { value: 'direction', label: '物象' },
                  ]}
                  onChange={(next) => {
                    p.setFormError(null);
                    p.onChangeMeihuaCastMode(next);
                  }}
                />
              </div>
              <span className="live-chart-divider" aria-hidden="true" />
              {p.renderUnifiedTime('起卦时间', '起卦', false, 'shichen')}
            </>
          }
        />
      );
    }
    const canPreview =
      p.meihuaCastMode === 'direction' ||
      (p.meihuaCastMode === 'number' && Number.parseInt(p.meihuaNumber, 10) > 0) ||
      (p.meihuaCastMode === 'sound' && Number.parseInt(p.meihuaSoundCount, 10) > 0) ||
      (p.meihuaCastMode === 'character' && p.meihuaCharText.trim().length > 0);
    return (
      <MeihuaStudio
        mode={p.meihuaCastMode}
        numberValue={p.meihuaNumber}
        charText={p.meihuaCharText}
        soundCount={p.meihuaSoundCount}
        direction={p.meihuaDirection}
        objectType={p.meihuaObjectType}
        previewPayload={canPreview ? p.buildPayload() : null}
        timeControl={p.renderUnifiedTime('起卦时间', '起卦')}
        showSubmitButton={p.showSubmit}
        onChangeMode={(next) => {
          p.setFormError(null);
          p.onChangeMeihuaCastMode(next);
        }}
        onChangeNumber={(val) => {
          p.setFormError(null);
          p.onChangeMeihuaNumber(val);
        }}
        onChangeCharText={(val) => {
          p.setFormError(null);
          p.onChangeMeihuaCharText(val);
        }}
        onChangeSoundCount={(val) => {
          p.setFormError(null);
          p.onChangeMeihuaSoundCount(val);
        }}
        onChangeDirection={p.onChangeMeihuaDirection}
        onChangeObjectType={p.onChangeMeihuaObjectType}
      />
    );
  }

  if (p.method === 'xiaoliuren') {
    if (p.xiaoliurenMode === 'time') {
      return (
        <LiveChartWorkbench
          key={p.method}
          method="xiaoliuren"
          payload={p.buildPayload()}
          mobilePrimary={p.renderCompactTimeStepper('shichen')}
          mobileSummary="时间起课"
          question={p.liveQuestion}
          onChangeQuestion={p.onChangeLiveQuestion}
          onOpenConnect={p.onOpenConnect}
          showSubmitButton={p.showSubmit}
          controls={
            <>
              <div className="live-chart-mode-row">
                <UiSegmentedControl<'time' | 'numbers'>
                  value={p.xiaoliurenMode}
                  options={[
                    { value: 'time', label: '时间起课' },
                    { value: 'numbers', label: '报数起课' },
                  ]}
                  onChange={(next) => {
                    p.setFormError(null);
                    p.onChangeXiaoliurenMode(next);
                  }}
                />
              </div>
              <span className="live-chart-divider" aria-hidden="true" />
              {p.renderUnifiedTime('起课时间', '起课', false, 'shichen')}
            </>
          }
        />
      );
    }
    const numsReady = p.xiaoliurenNumbers.every((raw) => Number.parseInt(raw, 10) >= 1);
    return (
      <XiaoliurenStudio
        mode={p.xiaoliurenMode}
        numbers={p.xiaoliurenNumbers}
        previewPayload={numsReady ? p.buildPayload() : null}
        timeControl={p.renderUnifiedTime('起课时间', '起课')}
        showSubmitButton={p.showSubmit}
        onChangeMode={(next) => {
          p.setFormError(null);
          p.onChangeXiaoliurenMode(next);
        }}
        onChangeNumbers={(next) => {
          p.setFormError(null);
          p.onChangeXiaoliurenNumbers(next);
        }}
      />
    );
  }

  if (p.method === 'jinkoujue') {
    if (p.jinkoujueMode === 'time') {
      return (
        <LiveChartWorkbench
          key={p.method}
          method="jinkoujue"
          payload={p.buildPayload()}
          mobilePrimary={p.renderCompactTimeStepper('shichen')}
          mobileSummary="时间起课"
          question={p.liveQuestion}
          onChangeQuestion={p.onChangeLiveQuestion}
          onOpenConnect={p.onOpenConnect}
          showSubmitButton={p.showSubmit}
          controls={
            <>
              <div className="live-chart-mode-row">
                <UiSegmentedControl<'time' | 'branch' | 'number' | 'random'>
                  value={p.jinkoujueMode}
                  options={[
                    { value: 'time', label: '时间起课' },
                    { value: 'branch', label: '地分' },
                    { value: 'number', label: '报数' },
                    { value: 'random', label: '随机' },
                  ]}
                  onChange={(next) => {
                    p.setFormError(null);
                    p.onChangeJinkoujueMode(next);
                    p.clearRitualTimer();
                  }}
                />
              </div>
              <span className="live-chart-divider" aria-hidden="true" />
              {p.renderUnifiedTime('起课时间', '起课', false, 'shichen')}
            </>
          }
        />
      );
    }
    const canPreview =
      p.jinkoujueMode === 'branch' ||
      (p.jinkoujueMode === 'number' && Number.parseInt(p.jinkoujueNumber, 10) >= 1);
    return (
      <JinkoujueStudio
        mode={p.jinkoujueMode}
        branch={p.jinkoujueBranch}
        numberValue={p.jinkoujueNumber}
        previewPayload={canPreview ? p.buildPayload() : null}
        timeControl={p.renderUnifiedTime('起课时间', '起课')}
        showSubmitButton={p.showSubmit}
        onChangeMode={(next) => {
          p.setFormError(null);
          p.onChangeJinkoujueMode(next);
          p.clearRitualTimer();
        }}
        onChangeBranch={p.onChangeJinkoujueBranch}
        onChangeNumber={(v) => {
          p.setFormError(null);
          p.onChangeJinkoujueNumber(v);
        }}
      />
    );
  }

  if (LIVE_CHART_METHODS.has(p.method)) {
    const liveMethod = p.method as LiveChartMethod;
    const { controls, mobilePrimary, mobileSummary } = (() => {
      if (liveMethod === 'qimen') {
        const qimenStepUnit =
          p.qimenScope === 'hour'
            ? 'shichen'
            : p.qimenScope === 'day'
              ? 'day'
              : p.qimenScope === 'month'
                ? 'month'
                : 'year';
        const scopeLabel =
          p.qimenScope === 'hour'
            ? '时家'
            : p.qimenScope === 'day'
              ? '日家'
              : p.qimenScope === 'month'
                ? '月家'
                : '年家';
        return {
          mobilePrimary: p.renderCompactTimeStepper(qimenStepUnit),
          mobileSummary: `${scopeLabel}·${p.qimenMethod === 'zhuanpan' ? '转盘' : '飞盘'}`,
          controls: (
            <>
              <div className="live-chart-mode-row">
                <UiSegmentedControl<'hour' | 'day' | 'month' | 'year'>
                  value={p.qimenScope}
                  options={[
                    { value: 'hour', label: '时家' },
                    { value: 'day', label: '日家' },
                    { value: 'month', label: '月家' },
                    { value: 'year', label: '年家' },
                  ]}
                  onChange={p.onChangeQimenScope}
                />
                <span className="live-chart-divider" aria-hidden="true" />
                <UiSegmentedControl<'zhuanpan' | 'feipan'>
                  value={p.qimenMethod}
                  options={[
                    { value: 'zhuanpan', label: '转盘' },
                    { value: 'feipan', label: '飞盘' },
                  ]}
                  onChange={p.onChangeQimenMethod}
                />
              </div>
              <span className="live-chart-divider" aria-hidden="true" />
              {p.renderUnifiedTime('起局时间', '排盘', false, qimenStepUnit)}
            </>
          ),
        };
      }
      if (liveMethod === 'liuren') {
        return {
          mobilePrimary: p.renderCompactTimeStepper('shichen'),
          mobileSummary: p.liurenGuiRenTable === 'jia-wu-geng-chou-wei' ? '牛羊' : '羊牛',
          controls: (
            <>
              <UiSegmentedControl<'jia-wu-geng-chou-wei' | 'jia-yang-wu-geng-niu'>
                value={p.liurenGuiRenTable}
                options={[
                  { value: 'jia-wu-geng-chou-wei', label: '甲戊庚牛羊' },
                  { value: 'jia-yang-wu-geng-niu', label: '甲羊戊庚牛' },
                ]}
                onChange={p.onChangeLiurenGuiRenTable}
              />
              <span className="live-chart-divider" aria-hidden="true" />
              {p.renderUnifiedTime('起课时间', '起课', false, 'shichen')}
            </>
          ),
        };
      }
      if (liveMethod === 'taiyi') {
        const taiyiStepUnit =
          p.taiyiScope === 'hour'
            ? 'shichen'
            : p.taiyiScope === 'day'
              ? 'day'
              : 'month';
        const scopeLabel =
          p.taiyiScope === 'year'
            ? '年计'
            : p.taiyiScope === 'month'
              ? '月计'
              : p.taiyiScope === 'day'
                ? '日计'
                : '时计';
        return {
          mobilePrimary:
            p.taiyiScope === 'year'
              ? p.renderInlineYearStepper(p.taiyiYear, 1900, 2200, p.onChangeTaiyiYear)
              : p.renderCompactTimeStepper(taiyiStepUnit),
          mobileSummary: scopeLabel,
          controls: (
            <>
              <UiSegmentedControl<'year' | 'month' | 'day' | 'hour'>
                value={p.taiyiScope}
                options={[
                  { value: 'year', label: '年计' },
                  { value: 'month', label: '月计' },
                  { value: 'day', label: '日计' },
                  { value: 'hour', label: '时计' },
                ]}
                onChange={p.onChangeTaiyiScope}
              />
              <span className="live-chart-divider" aria-hidden="true" />
              {p.taiyiScope === 'year'
                ? p.renderInlineYearStepper(p.taiyiYear, 1900, 2200, p.onChangeTaiyiYear)
                : p.renderUnifiedTime('起局时间', '排盘', false, taiyiStepUnit)}
            </>
          ),
        };
      }
      if (liveMethod === 'huangji-jingshi') {
        const modeLabel =
          p.huangjiMode === 'year'
            ? '值年'
            : p.huangjiMode === 'datetime'
              ? '年月日时'
              : '六日逐爻';
        return {
          mobilePrimary:
            p.huangjiMode === 'year'
              ? p.renderInlineYearStepper(p.huangjiYear, -3000, 9999, p.onChangeHuangjiYear)
              : p.renderCompactTimeStepper('shichen'),
          mobileSummary: modeLabel,
          controls: (
            <>
              <UiSegmentedControl<'year' | 'datetime' | 'six-day'>
                value={p.huangjiMode}
                options={[
                  { value: 'year', label: '值年' },
                  { value: 'datetime', label: '年月日时' },
                  { value: 'six-day', label: '六日逐爻' },
                ]}
                onChange={p.onChangeHuangjiMode}
              />
              <span className="live-chart-divider" aria-hidden="true" />
              {p.huangjiMode === 'year'
                ? p.renderInlineYearStepper(p.huangjiYear, -3000, 9999, p.onChangeHuangjiYear)
                : p.renderUnifiedTime('推演时间', '推演', false, 'shichen')}
            </>
          ),
        };
      }
      if (liveMethod === 'horary') {
        const houseLabels: ReadonlyArray<{ house: number; label: string }> = [
          { house: 1, label: '1宫 · 自身处境' },
          { house: 2, label: '2宫 · 钱财资产' },
          { house: 3, label: '3宫 · 沟通学业' },
          { house: 4, label: '4宫 · 家宅父母' },
          { house: 5, label: '5宫 · 恋爱创意' },
          { house: 6, label: '6宫 · 事务健康' },
          { house: 7, label: '7宫 · 伴侣合作' },
          { house: 8, label: '8宫 · 共有财务' },
          { house: 9, label: '9宫 · 远行考学' },
          { house: 10, label: '10宫 · 事业名望' },
          { house: 11, label: '11宫 · 社群愿景' },
          { house: 12, label: '12宫 · 隐秘暗耗' },
        ];
        return {
          mobilePrimary: p.renderCompactTimeStepper('shichen'),
          mobileSummary: `${p.horaryQuesitedHouse}宫`,
          controls: (
            <>
              <div className="live-chart-mode-row">
                <select
                  aria-label="事体宫位"
                  className="workspace-ui-control"
                  value={p.horaryQuesitedHouse}
                  onChange={(e) => p.onChangeHoraryQuesitedHouse(Number(e.target.value) || 7)}
                >
                  {houseLabels.map((item) => (
                    <option key={item.house} value={item.house}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <span className="live-chart-divider" aria-hidden="true" />
                <UiSegmentedControl<'regiomontanus' | 'alcabitius' | 'whole_sign'>
                  value={p.horaryHouseSystem}
                  options={[
                    { value: 'regiomontanus', label: '雷格蒙塔努斯' },
                    { value: 'alcabitius', label: '阿尔卡比图斯' },
                    { value: 'whole_sign', label: '整宫制' },
                  ]}
                  onChange={p.onChangeHoraryHouseSystem}
                />
              </div>
              <span className="live-chart-divider" aria-hidden="true" />
              {p.renderUnifiedTime('起卦时间', '排盘', false, 'shichen')}
            </>
          ),
        };
      }
      return {
        mobilePrimary: undefined,
        mobileSummary: undefined,
        controls: p.renderInlineYearStepper(p.wuyunYear, 1, 9999, p.onChangeWuyunYear),
      };
    })();

    return (
      <LiveChartWorkbench
        key={p.method}
        method={liveMethod}
        payload={p.buildPayload()}
        controls={controls}
        mobilePrimary={mobilePrimary}
        mobileSummary={mobileSummary}
        question={p.liveQuestion}
        onChangeQuestion={p.onChangeLiveQuestion}
        onOpenConnect={p.onOpenConnect}
        showSubmitButton={p.showSubmit}
      />
    );
  }

  if (
    p.method === 'tarot' || p.method === 'lenormand' || p.method === 'runes' ||
    p.method === 'ziwei-cards' || p.method === 'yapai'
  ) {
    return (
      <CardDrawStudio
        key={p.method}
        method={p.method}
        showSubmitButton={p.showSubmit}
        buildPayload={p.buildPayload}
        question={p.liveQuestion}
        onChangeQuestion={p.onChangeLiveQuestion}
        tarotSpreadId={p.tarotSpreadId}
        tarotDeckScope={p.tarotDeckScope}
        tarotDrawMode={p.tarotDrawMode}
        tarotReversalMode={p.tarotReversalMode}
        tarotDrawnCards={p.tarotDrawnCards}
        lenormandSpreadId={p.lenormandSpreadId}
        lenormandGrandTableauLayout={p.lenormandGrandTableauLayout}
        lenormandDrawMode={p.lenormandDrawMode}
        lenormandDrawnCards={p.lenormandDrawnCards}
        runesSpread={p.runesSpread}
        runesThreeMode={p.runesThreeMode}
        runesAllowReversed={p.runesAllowReversed}
        runesDrawMode={p.runesDrawMode}
        runesDrawnCards={p.runesDrawnCards}
        ziweiCardsSpread={p.ziweiCardsSpread}
        onChangeZiweiCardsSpread={p.onChangeZiweiCardsSpread}
        ziweiCardsThreeMode={p.ziweiCardsThreeMode}
        onChangeZiweiCardsThreeMode={p.onChangeZiweiCardsThreeMode}
        ziweiCardsDeckScope={p.ziweiCardsDeckScope}
        onChangeZiweiCardsDeckScope={p.onChangeZiweiCardsDeckScope}
        ziweiCardsEnableSihua={p.ziweiCardsEnableSihua}
        onChangeZiweiCardsEnableSihua={p.onChangeZiweiCardsEnableSihua}
        ziweiCardsDrawMode={p.ziweiCardsDrawMode}
        onChangeZiweiCardsDrawMode={p.onChangeZiweiCardsDrawMode}
        ziweiCardsDrawnCards={p.ziweiCardsDrawnCards}
        onChangeZiweiCardsDrawnCards={p.onChangeZiweiCardsDrawnCards}
        yapaiSpread={p.yapaiSpread}
        onChangeYapaiSpread={p.onChangeYapaiSpread}
        yapaiDrawMode={p.yapaiDrawMode}
        onChangeYapaiDrawMode={p.onChangeYapaiDrawMode}
        yapaiDrawnCards={p.yapaiDrawnCards}
        onChangeYapaiDrawnCards={p.onChangeYapaiDrawnCards}
        onChangeTarotSpreadId={(val) => {
          p.setFormError(null);
          p.onChangeTarotSpreadId(val);
        }}
        onChangeTarotDeckScope={(val) => {
          p.setFormError(null);
          p.onChangeTarotDeckScope(val);
        }}
        onChangeTarotDrawMode={(val) => {
          p.setFormError(null);
          p.onChangeTarotDrawMode(val);
        }}
        onChangeTarotReversalMode={(val) => {
          p.setFormError(null);
          p.onChangeTarotReversalMode(val);
        }}
        onChangeTarotDrawnCards={(cards) => {
          p.setFormError(null);
          p.onChangeTarotDrawnCards(cards);
        }}
        onChangeLenormandSpreadId={(val) => {
          p.setFormError(null);
          p.onChangeLenormandSpreadId(val);
        }}
        onChangeLenormandGrandTableauLayout={(val) => {
          p.setFormError(null);
          p.onChangeLenormandGrandTableauLayout(val);
        }}
        onChangeLenormandDrawMode={(val) => {
          p.setFormError(null);
          p.onChangeLenormandDrawMode(val);
        }}
        onChangeLenormandDrawnCards={(cards) => {
          p.setFormError(null);
          p.onChangeLenormandDrawnCards(cards);
        }}
        onChangeRunesSpread={(val) => {
          p.setFormError(null);
          p.onChangeRunesSpread(val);
        }}
        onChangeRunesThreeMode={(val) => {
          p.setFormError(null);
          p.onChangeRunesThreeMode(val);
        }}
        onChangeRunesAllowReversed={(val) => {
          p.setFormError(null);
          p.onChangeRunesAllowReversed(val);
        }}
        onChangeRunesDrawMode={(val) => {
          p.setFormError(null);
          p.onChangeRunesDrawMode(val);
        }}
        onChangeRunesDrawnCards={(cards) => {
          p.setFormError(null);
          p.onChangeRunesDrawnCards(cards);
        }}
      />
    );
  }

  if (p.method === 'zhuge') {
    return (
      <ZhugeStudio
        mode={p.zhugeCastMode}
        coins={p.kongmingCoins}
        charRawInputs={p.zhugeCharRawInputs}
        numbers={p.zhugeNumbers}
        showSubmitButton={p.showSubmit}
        onChangeMode={(next) => {
          p.setFormError(null);
          p.onChangeZhugeCastMode(next);
        }}
        onChangeCoins={(next) => {
          p.clearRitualTimer();
          p.onChangeKongmingCoins(next);
        }}
        onChangeCharAt={p.onChangeZhugeCharAt}
        onBlurCharAt={p.onBlurZhugeCharAt}
        onChangeNumbers={(next) => {
          p.setFormError(null);
          p.onChangeZhugeNumbers(next);
        }}
      />
    );
  }

  if (p.method === 'ssgw') {
    return (
      <SsgwRitualStudio
        mode={p.ssgwMode}
        candidateNumber={p.ssgwNumber}
        confirmed={p.ssgwConfirmed}
        beiMessage={p.ssgwBeiMessage}
        beiPair={p.ssgwBeiPair}
        beiHistory={p.ssgwBeiHistory}
        isShaking={p.ssgwShaking}
        isThrowingCups={p.ssgwThrowing}
        showSubmitButton={p.showSubmit}
        buildPayload={p.buildPayload}
        question={p.liveQuestion}
        onChangeQuestion={p.onChangeLiveQuestion}
        onChangeMode={(next) => {
          p.clearRitualTimer();
          p.onChangeSsgwMode(next);
        }}
        onChangeManualNumber={(val) => {
          p.setFormError(null);
          p.onChangeSsgwNumber(val);
        }}
        onRequestShake={p.onRequestSsgwShake}
        onShakeComplete={p.onCompleteSsgwShake}
        onRequestThrow={p.onRequestSsgwThrow}
        onRandomDraw={p.onRandomDrawSsgw}
        onResetRandom={p.onResetSsgwRandom}
      />
    );
  }

  if (p.method === 'sanshan-shengbei') {
    return (
      <SanshanShengbeiStudio
        mode={p.sssbMode}
        casts={p.sssbCasts}
        recasts={p.sssbRecasts}
        lastPair={p.sssbLastPair}
        isThrowing={p.sssbThrowing}
        showSubmitButton={p.showSubmit}
        buildPayload={p.buildPayload}
        question={p.liveQuestion}
        onChangeQuestion={p.onChangeLiveQuestion}
        onChangeMode={(next) => {
          p.clearRitualTimer();
          p.onChangeSssbMode(next);
        }}
        onChangeCasts={(next) => {
          p.setFormError(null);
          p.onChangeSssbCasts(next);
        }}
        onChangeRecasts={(next) => {
          p.setFormError(null);
          p.onChangeSssbRecasts(next);
        }}
        onRequestInteractiveThrow={p.onRequestSssbThrow}
        onRandomizeAll={p.onRandomizeSssb}
        onResetAll={p.onResetSssb}
      />
    );
  }

  return null;
}
