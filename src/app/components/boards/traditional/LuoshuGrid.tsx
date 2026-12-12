import type { ReactNode } from 'react';
import { cn } from '../../../../lib/utils';
import { LUOSHU_GRID_ORDER } from '../../../../systems/xuankong/rules';
import { PalaceGrid } from '../shared/BoardLayout';
import { MobileDetailSheet, useDetailSelection } from '../shared/BoardPrimitives';

export const PALACE_SYMBOLS = ['', '☵', '☷', '☳', '☴', '☯', '☰', '☱', '☶', '☲'];
export const cellRow = 'flex min-w-0 flex-wrap items-center justify-between gap-x-1';

export function indexed<T, K extends number | string>(items: readonly T[], key: (item: T) => K | undefined) {
  return new Map(items.flatMap((item) => {
    const id = key(item);
    return id === undefined ? [] : [[id, item] as const];
  }));
}

export function LuoshuGrid<T>({ palaces, initial, label, detailLabel, cell, detail }: {
  palaces: ReadonlyMap<number, T>; initial: number; label: string; detailLabel: string;
  cell: (item: T, gong: number) => { content: ReactNode; className?: string }; detail: (item: T, gong: number) => ReactNode;
}) {
  const { selected, select, open, close } = useDetailSelection<number>();
  const active = selected !== undefined && palaces.has(selected) ? selected : initial;
  const current = palaces.get(active);
  return <>
    <PalaceGrid className="qm-grid grid w-full grid-cols-3 gap-1.5" aria-label={label}
      slots={LUOSHU_GRID_ORDER} slotKey={(gong) => gong} active={active} onSelect={select} describe={(gong) => {
        const item = palaces.get(gong);
        const view = item === undefined ? { content: `${gong}宫` } : cell(item, gong);
        return { disabled: item === undefined, content: view.content, className: cn(
          'qm-palace flex min-h-24 min-w-0 flex-col justify-between gap-1 rounded-lg border border-border bg-muted p-1.5 text-left text-xs wrap-anywhere @[500px]:p-2.5 @max-[500px]:min-h-20 @max-[500px]:gap-0.5 @max-[500px]:p-1 @max-[500px]:text-[11px]',
          'enabled:cursor-pointer enabled:hover:border-primary aria-pressed:border-primary aria-pressed:bg-ring-soft aria-pressed:ring-1 aria-pressed:ring-primary',
          gong === 5 && 'bg-ring-soft/50', view.className,
        ) };
      }} />
    {current !== undefined && <MobileDetailSheet open={open} onClose={close} label={detailLabel}>
      <div className="qm-detail-card grid gap-2 rounded-xl border border-border bg-muted p-3">{detail(current, active)}</div>
    </MobileDetailSheet>}
  </>;
}
