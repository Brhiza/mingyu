import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../../../lib/utils';
import { DataTable, DetailSection, KvGrid } from '../shared/BoardLayout';

export const PANEL = 'grid min-w-0 content-start gap-2 rounded-lg border border-border bg-card p-3';
export const SPLIT = 'grid min-w-0 items-start gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))]';
export const CHOICE = 'cursor-pointer rounded-md border border-border bg-muted px-2 py-1 text-xs hover:bg-hover aria-pressed:border-border-contrast aria-pressed:bg-ring-soft aria-pressed:text-primary-strong';
export const STRIP = 'flex min-w-0 gap-1 overflow-x-auto overscroll-x-contain py-0.5 scrollbar-none';
export const STRIP_BUTTON = `${CHOICE} board-astro-strip-choice grid shrink-0 justify-items-center gap-0.5 min-w-16 tabular-nums`;

type Choice<T> = { value: T; label: ReactNode; controls?: string; data?: Record<`data-${string}`, string> };

export function AstroChoices<T extends string | number>({ label, options, active, onSelect, className }: {
  label: string; options: readonly Choice<T>[]; active: T; onSelect: (value: T) => void; className?: string;
}) {
  return <div className={cn('flex flex-wrap gap-1', className)} role="group" aria-label={label}>
    {options.map(({ value, label: text, controls, data }) => (
      <button {...data} key={value} type="button" className={CHOICE} aria-controls={controls}
        aria-pressed={active === value} onClick={() => onSelect(value)}>{text}</button>
    ))}
  </div>;
}

export function AstroSection({ className, ...props }: ComponentProps<typeof DetailSection>) {
  return <DetailSection {...props} className={cn(PANEL, className)} />;
}

export function AstroPanel({ heading, badge, headClassName, children, ...props }: ComponentProps<'section'> & {
  heading: ReactNode; badge?: ReactNode; headClassName?: string;
}) {
  return <section {...props} className={PANEL}>
    <div className={cn('flex flex-wrap items-center justify-between gap-2', headClassName)}>
      <strong>{heading}</strong>{badge}
    </div>
    {children}
  </section>;
}

export function CycleStats({ stats }: { stats: ReadonlyArray<readonly [ReactNode, ReactNode, ReactNode?]> }) {
  return <div aria-live="polite">
    <KvGrid className="m-0 grid gap-2 grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))]"
      rowClassName="rounded-md border border-border bg-muted px-2 py-1.5"
      labelClassName="text-xs text-muted-foreground" valueClassName="m-0 grid gap-0.5 text-sm"
      facts={stats.map(([label, value, note]) => ({ label, value: <>
        <strong>{value}</strong>{note && <small className="text-content-secondary">{note}</small>}
      </> }))} />
  </div>;
}

type Column<T> = readonly [heading: string, cell: (row: T, index: number) => ReactNode];

export function AstroTable<T>({ rows, columns, className = '', ...props }: {
  rows: readonly T[]; columns: readonly Column<T>[];
} & Pick<ComponentProps<typeof DataTable<T>>, 'className' | 'aria-label' | 'caption' | 'rowClassName' | 'rowKey'>) {
  return <div className="table-scroll ws-scroll-fade-x ws-scroll-fade-sm min-w-0 overflow-x-auto">
    <DataTable {...props} rows={rows}
      className={`board-astro-table text-xs tabular-nums ${className}`}
      columns={columns.map(([heading, cell], index) => ({ id: String(index), heading: heading || undefined, cell, rowHeader: index === 0 }))} />
  </div>;
}

export function formatUtcZh(raw?: string): string {
  if (!raw) return '—';
  const cleaned = raw.trim().replace(/\.\d+Z$/, 'Z');
  const m = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) return cleaned.replace('T', ' ').replace(/Z$/, '');
  return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}（世界时）`;
}
