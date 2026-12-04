import * as React from 'react';
import { cn } from '../../../../lib/utils';
import { DetailSection, KvGrid, TagList } from './BoardLayout';

export { DetailSection as BoardSection } from './BoardLayout';

export interface BoardShellProps {
  ariaLabel?: string;
  className?: string;
  children: React.ReactNode;
}

export function BoardShell({ ariaLabel, className, children }: BoardShellProps) {
  return (
    <section
      className={cn(
        'wb-shell flex flex-col gap-[14px] rounded-lg border border-border bg-(--surface-elevated) p-4 shadow-(--shadow-card)',
        'max-[1024px]:w-full max-[1024px]:min-w-0 max-[1024px]:max-w-full',
        'max-[680px]:gap-2 max-[680px]:rounded-none max-[680px]:border-0 max-[680px]:border-b',
        'max-[680px]:bg-transparent max-[680px]:px-0 max-[680px]:pt-2 max-[680px]:pb-3 max-[680px]:shadow-none',
        'max-[680px]:last:border-b-0 max-[680px]:last:pb-1',
        className,
      )}
      aria-label={ariaLabel}
    >
      {children}
    </section>
  );
}

export interface BoardBadgeItem {
  text: string;
  tone?: 'accent' | 'neutral' | 'good' | 'warn';
}

export function BoardBadge({ tone = 'neutral', children, className }: {
  tone?: BoardBadgeItem['tone']; children: React.ReactNode; className?: string;
}) {
  return <span className={cn('wb-badge', `wb-badge-${tone}`, className)}>{children}</span>;
}

export function BoardHeader({
  title,
  subtitle,
  badges,
}: {
  title: string;
  subtitle?: string;
  badges?: readonly BoardBadgeItem[];
}) {
  const visibleBadges = badges?.filter((b) => Boolean(b.text)) ?? [];
  return (
    <div className={cn(
      'wb-header flex flex-wrap items-start justify-between gap-x-3 gap-y-2 border-b border-border pb-[10px]',
      'max-[1024px]:min-w-0 max-[1024px]:max-w-full max-[1024px]:flex-col max-[1024px]:items-stretch max-[1024px]:gap-1.5',
      'max-[680px]:gap-1 max-[680px]:pb-1.5',
    )}>
      <div className="wb-header-main flex min-w-0 flex-col gap-0.5">
        <h3 className="wb-title max-[680px]:text-[1.02rem]/[1.3]">{title}</h3>
        {subtitle && <p className="wb-subtitle m-0">{subtitle}</p>}
      </div>
      {visibleBadges.length > 0 && (
        <TagList
          className="wb-badges"
          tagClassName={cn(
            'wb-badge rounded-none border-0 bg-transparent p-0 text-[0.8125rem]/[1.45]',
            'max-[680px]:px-1.5 max-[680px]:py-px max-[680px]:text-[0.68rem]',
          )}
          tags={visibleBadges.map(({ text, tone = 'neutral' }, index) => ({
            key: `${text}-${index}`,
            text,
            className: cn(`wb-badge-${tone}`, tone !== 'neutral' && 'font-bold'),
          }))}
        />
      )}
    </div>
  );
}

export type BoardFacts = readonly (readonly [string, string | undefined])[];

export function BoardMetaGrid({ items }: { items: BoardFacts }) {
  const valid = items.filter((item): item is [string, string] => Boolean(item[1]));
  if (valid.length === 0) return null;

  const entries = valid.map(([label, value]) => ({
    label,
    value,
    isWide: value.length > 28 || value.includes('\n'),
  }));
  const wide = entries.some(({ isWide }) => isWide);
  const runLengths = [0];
  for (const { isWide } of entries) {
    if (isWide) runLengths.push(0);
    else runLengths[runLengths.length - 1] += 1;
  }
  const runs = runLengths.filter((length) => length > 1);
  const paired = wide ? runs.length > 0 && runs.every((length) => length === 2 || length === 4) : entries.length === 2;
  const layout = entries.length === 1 ? 'is-single' : !wide && entries.length === 4 ? 'is-quad' : paired && 'is-pair';

  return (
    <KvGrid
      className={cn('wb-meta-grid m-0 grid items-stretch max-[680px]:items-start in-[.wb-info-modal-body]:items-start', layout)}
      rowClassName={cn(
        'wb-meta-item min-w-0 bg-[color-mix(in_srgb,var(--surface-soft)_72%,transparent)]',
        'in-[.wb-info-modal-body]:bg-muted',
      )}
      labelClassName="wb-meta-label mb-0.5 text-muted-foreground in-[.wb-info-modal-body]:mb-[3px]"
      valueClassName={cn(
        'wb-meta-value m-0 tabular-nums wrap-break-word text-popover-foreground',
        'in-[.wb-info-modal-body]:wrap-anywhere',
      )}
      facts={entries.map(({ label, value, isWide }) => ({ label, value, className: isWide ? 'is-wide' : undefined }))}
    />
  );
}

export interface MiniCardDescriptor {
  title: string;
  tone?: 'good' | 'warn' | 'bad';
  badge?: React.ReactNode;
  range?: string;
  note?: string;
  compact?: boolean;
}

export function BoardMiniCardGrid<T>({ items, describe, title }: {
  items: readonly T[];
  describe: (item: T, index: number) => MiniCardDescriptor;
  title?: React.ReactNode;
}) {
  if (title !== undefined && !items.length) return null;
  const grid = (
    <div className={cn(
      'al-hours-grid grid grid-cols-3 gap-2 max-[761px]:grid-cols-2 max-[481px]:grid-cols-1',
      'in-[.wb-info-modal-body]:grid-cols-2 max-[680px]:in-[.wb-info-modal-body]:grid-cols-1',
    )}>
      {items.map((item, idx) => {
        const { title, tone, badge, range, note, compact } = describe(item, idx);
        return (
          <div key={idx} className={cn(
            'al-hour-card flex min-w-0 flex-col gap-[3px] rounded-md border bg-muted px-2.5 py-2',
            'in-[.wb-info-modal-body]:rounded-[10px] in-[.wb-info-modal-body]:px-3 in-[.wb-info-modal-body]:py-2.5',
            tone && `is-${tone}`,
            tone === 'good' && 'in-[.wb-info-modal-body]:border-l-[3px] in-[.wb-info-modal-body]:border-l-[#2b7a53]',
          )}>
            {compact ? (
              <strong className="al-hour-name">{title}</strong>
            ) : (
              <div className="al-hour-top">
                <strong className="al-hour-name">{title}</strong>
                {badge}
              </div>
            )}
            {range !== undefined ? <div className="al-hour-range">{range}</div> : null}
            {note !== undefined && <div className="al-hour-yi wrap-anywhere text-[0.73rem] text-muted-foreground">{note}</div>}
          </div>
        );
      })}
    </div>
  );
  return title === undefined ? grid : <DetailSection title={title}>{grid}</DetailSection>;
}
