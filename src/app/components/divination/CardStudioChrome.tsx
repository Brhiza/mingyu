import { cardTableSplitClass, cardTableSurfaceClass, hideBoardForMobileAssistant, ritualPrimaryButton } from './studio-classes';
import type { ComponentProps } from 'react';
import { ScrollableCardDeckPanel } from './CardDeckFan';
import { StudioButton } from './StudioButton';
import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Button, Select } from '../../../components/ui/index';
import { SegmentedControl } from '../../../components/ui/segmented-control';
import { CardCastingSteps } from './CastingStepBar';
import { CardStageBanner } from './CardDeckArtwork';
import type { DrawMode } from './card-draw-types';

const DRAW_MODES: readonly { value: DrawMode; label: string }[] = [
  { value: 'random', label: '随机' },
  { value: 'interactive', label: '逐张' },
  { value: 'manual', label: '自选' },
];

export function CardStudioToolbar({ mode, onChangeMode, spreadId, spreadName, spreadLabel, onChangeSpread, children, controls,
}: {
  mode: DrawMode;
  onChangeMode: (next: DrawMode) => void;
  spreadId: string; spreadName: string; spreadLabel: string;
  onChangeSpread: (next: string) => void;
  children: ReactNode;
  controls?: (className: string) => ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const Arrow = mobileOpen ? ChevronUp : ChevronDown;
  const collapsed = mobileOpen ? '' : ' is-mobile-collapsed';
  return <div className="card-table-toolbar mx-auto">
    <div className="card-studio-config-bar flex items-center justify-between gap-2 rounded-xl border border-border bg-popover p-2 max-[680px]:grid">
      <div className="card-studio-config-primary contents max-[680px]:flex max-[680px]:flex-nowrap max-[680px]:items-center max-[680px]:gap-1.5 max-[680px]:w-full max-[680px]:min-w-0">
        <div className="card-studio-config-mode shrink-0 max-[680px]:flex-auto max-[680px]:min-w-0">
          <SegmentedControl size="sm" value={mode} options={DRAW_MODES} onChange={onChangeMode} />
        </div>
        <StudioButton className="card-studio-mobile-toggle hidden max-[680px]:inline-flex h-8 min-h-8 min-w-0 max-w-2/5 items-center gap-1 rounded-[8px] border border-border bg-muted px-2.5 text-xs font-semibold text-primary-strong" aria-expanded={mobileOpen} onClick={() => setMobileOpen((open) => !open)}>
          <span className="truncate">{spreadName}</span>
          <Arrow className="h-3 w-3 shrink-0" aria-hidden="true" />
        </StudioButton>
      </div>
      <div className={`card-studio-config-select min-w-37.5 [flex:1_1_160px] max-[680px]:[flex-basis:auto] max-[680px]:w-full max-[680px]:min-w-0${collapsed}`}>
        <Select size="sm" aria-label={spreadLabel} value={spreadId} onValueChange={onChangeSpread}>{children}</Select>
      </div>
      {controls?.(collapsed)}
    </div>
  </div>;
}

export function CardResultHeader({ name, count, unit, action, disabled, onAction }: {
  name: string; count: number; unit: string; action: string; disabled?: boolean;
  onAction: () => void;
}) {
  return <div className="card-table-surface-head flex w-full min-w-0 flex-wrap items-center justify-between gap-2">
    <div className="card-table-surface-meta inline-flex flex-wrap items-baseline gap-y-1.5 gap-x-2 min-w-0">
      <strong>{name}</strong>
      <span>{`已启 ${count} ${unit}`}</span>
    </div>
    <div className="card-table-surface-btns inline-flex flex-wrap items-center gap-2">
      <StudioButton className="workspace-ui-button is-secondary" disabled={disabled} onClick={onAction}>{action}</StudioButton>
    </div>
  </div>;
}

export function CardDrawActions({ shuffling, drawing, drawn, focus, position, unit, draw, fill, reset }: {
  shuffling: boolean; drawing: boolean; drawn: number; focus: number | null; position: string;
  unit: string;
  draw: () => void;
  fill: () => void;
  reset: () => void;
}) {
  const disabled = drawing || shuffling;
  const nextCard = focus === null ? `抽第 ${drawn + 1}` : `翻开第 ${focus + 1}`;
  return <div className="card-table-actions flex flex-wrap items-center justify-center gap-y-2 gap-x-2.5 w-full">
    <StudioButton disabled={disabled} onClick={draw} className={ritualPrimaryButton}>
      {shuffling ? '洗牌中…' : `${nextCard} ${unit} · ${position}`}
    </StudioButton>
    <StudioButton disabled={disabled} onClick={fill} className="workspace-ui-button is-secondary">{drawing ? '补抽中…' : '一键补抽'}</StudioButton>
    {drawn > 0 && <StudioButton disabled={disabled} onClick={reset}
      className="workspace-ui-button is-secondary manual-reset-inline-btn">
      重洗
    </StudioButton>}
  </div>;
}

export function RandomDrawPreview({ children, count, previewCount, disabled, drawing, onDraw }: {
  children: ReactNode; count: number; previewCount: number; disabled?: boolean; drawing?: boolean;
  onDraw: () => void;
}) {
  return <div className="card-studio-table grid w-full justify-items-center gap-3.5">
    {children}
    {count > previewCount && <p className="card-studio-overflow-note text-center text-xs text-muted-foreground">
      ＋ 共 {count} 个牌位将在启牌后完整展开
    </p>}
    <div className="card-table-actions flex w-full justify-center">
      <Button type="button" variant="primary" size="lg" disabled={disabled} onClick={onDraw}
        className="ritual-primary-btn h-10 min-w-44 rounded-[10px] text-[13px]">
        {drawing ? '抽牌中…' : '一键抽牌'}
      </Button>
    </div>
  </div>;
}

type CardFanProps = Omit<ComponentProps<typeof ScrollableCardDeckPanel>, 'onPickCard'> & {
  onPickCard: (slot?: number) => void;
};

export function InteractiveCardTable({ fan, drawn, unit, fill, reset, focus, children }: {
  fan: CardFanProps; drawn: number; unit: string; fill: () => void; reset: () => void;
  focus: number | null; children: (reveal: () => void) => ReactNode;
}) {
  const reveal = () => fan.onPickCard(focus ?? undefined);
  return <div className="interactive-draw-session card-studio-table grid w-full justify-items-center gap-3.5">
    {children(reveal)}
    <ScrollableCardDeckPanel {...fan} />
    <CardDrawActions shuffling={Boolean(fan.isShuffling)} drawing={Boolean(fan.isBusy)} drawn={drawn} focus={focus} position={fan.nextPositionName ?? ''} unit={unit} draw={reveal} fill={fill} reset={reset} />
  </div>;
}

export function CardTablePreview({ mode, count, previewCount, unit, fan, drawn, focus, reset, fill, random, banner = true, children }: {
  mode: Exclude<DrawMode, 'manual'>; count: number; previewCount: number; unit: string;
  fan: CardFanProps; drawn: number; focus: number | null; reset: () => void;
  fill: () => void; random: () => void; banner?: boolean;
  children: (mode: 'covered' | 'interactive', reveal?: () => void) => ReactNode;
}) {
  return <div className={cardTableSurfaceClass}>
    {banner && <CardStageBanner />}
    {mode === 'random' ? <RandomDrawPreview count={count} previewCount={previewCount} onDraw={random} drawing={fan.isBusy} disabled={fan.isBusy || fan.isShuffling}>
      {children('covered')}
    </RandomDrawPreview> : <>
      <CardCastingSteps shuffling={fan.isShuffling} shuffled={fan.shuffleSeed > 0 || drawn > 0}
        progress={`${drawn}/${count}`} nextPosition={fan.nextPositionName} />
      <InteractiveCardTable {...{ fan, drawn, unit, fill, reset, focus }}>{(reveal) => children('interactive', reveal)}</InteractiveCardTable>
    </>}
  </div>;
}

export function CardTableResult({ children, dock }: { children: ReactNode; dock: ReactNode }) {
  return <div className={`${cardTableSplitClass} ${hideBoardForMobileAssistant} is-complete`}>
    <div className="card-table-main-col grid min-w-0 gap-3">{children}</div>
    {dock}
  </div>;
}
