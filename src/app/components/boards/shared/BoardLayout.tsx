import type { ComponentPropsWithoutRef, Key, ReactNode } from 'react';
import { cn } from '../../../../lib/utils';

interface Fact {
  label: ReactNode;
  value: ReactNode;
  key?: Key;
  className?: string;
  labelClassName?: string;
}

export function KvGrid({ facts, className, rowClassName, labelClassName, valueClassName }: {
  facts: readonly Fact[];
  className?: string;
  rowClassName?: string;
  labelClassName?: string;
  valueClassName?: string;
}) {
  return (
    <dl className={className}>
      {facts.map((fact, index) => (
        <div key={fact.key ?? index} className={cn(rowClassName, fact.className)}>
          <dt className={cn(labelClassName, fact.labelClassName) || undefined}>{fact.label}</dt>
          <dd className={valueClassName}>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

interface TableColumn<T> {
  id: string;
  heading?: ReactNode;
  headerClassName?: string;
  cell: (row: T, index: number) => ReactNode;
  className?: string | ((row: T) => string | undefined);
  rowHeader?: boolean;
}

export function DataTable<T>({ rows, columns, rowKey, rowClassName, caption, ...tableProps }: {
  rows: readonly T[];
  columns: readonly TableColumn<T>[];
  rowKey?: (row: T, index: number) => Key;
  rowClassName?: string | ((row: T, index: number) => string | undefined);
  caption?: ReactNode;
} & Omit<ComponentPropsWithoutRef<'table'>, 'children'>) {
  return (
    <table {...tableProps} className={cn('w-full border-collapse', tableProps.className)}>
      {caption}
      {columns.some(({ heading }) => heading !== undefined) && (
        <thead>
          <tr>{columns.map(({ id, heading, headerClassName }) => <th key={id} scope="col" className={headerClassName}>{heading}</th>)}</tr>
        </thead>
      )}
      <tbody>
        {rows.map((row, index) => (
          <tr key={rowKey?.(row, index) ?? index}
            className={typeof rowClassName === 'function' ? rowClassName(row, index) : rowClassName}>
            {columns.map(({ id, cell, className, rowHeader }) => {
              const Cell = rowHeader ? 'th' : 'td';
              return (
                <Cell key={id} className={typeof className === 'function' ? className(row) : className}
                  scope={rowHeader ? 'row' : undefined}>
                  {cell(row, index)}
                </Cell>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function PalaceGrid<T>({ slots, slotKey, describe, active, onSelect, ...gridProps }: {
  slots: readonly T[];
  slotKey: (slot: T) => Key;
  describe: (slot: T) => { className: string; content: ReactNode; disabled?: boolean };
  active: Key;
  onSelect: (slot: T) => void;
} & Omit<ComponentPropsWithoutRef<'div'>, 'children' | 'onSelect'>) {
  return (
    <div role="group" {...gridProps}>
      {slots.map((slot) => {
        const key = slotKey(slot);
        const { className, content, disabled } = describe(slot);
        const selected = active === key;
        return (
          <button key={key} type="button" className={cn(className, selected && !disabled && 'is-selected')}
            disabled={disabled} aria-pressed={disabled ? undefined : selected} onClick={() => onSelect(slot)}>
            {content}
          </button>
        );
      })}
    </div>
  );
}

export interface BoardTag {
  text: ReactNode;
  className?: string;
  title?: string;
  key?: Key;
}

export function TagList({ tags, tagClassName, ...listProps }: {
  tags: readonly (BoardTag | string)[];
  tagClassName?: string;
} & Omit<ComponentPropsWithoutRef<'div'>, 'children'>) {
  return (
    <div {...listProps}>
      {tags.map((tag, index) => {
        const { text, className, title, key } = typeof tag === 'string' ? { text: tag } : tag;
        return <span key={key ?? index} className={cn(tagClassName, className) || undefined} title={title}>{text}</span>;
      })}
    </div>
  );
}

export function BadgeList({ className, tagClassName, ...props }: ComponentPropsWithoutRef<typeof TagList>) {
  return <TagList {...props} className={cn('wb-chip-wrap', className)} tagClassName={cn('wb-badge', tagClassName)} />;
}

export function BoardTabs<T extends string | number>({ options, active, onSelect, label, className, tabList = false }: {
  options: ReadonlyArray<{ value: T; label: ReactNode }>;
  active: T;
  onSelect: (value: T) => void;
  label: string;
  className?: string;
  tabList?: boolean;
}) {
  return (
    <div className={cn('wb-tabs flex flex-wrap', className)} role={tabList ? 'tablist' : 'group'} aria-label={label}>
      {options.map(({ value, label: text }) => (
        <button
          key={value}
          type="button"
          className={cn(
            'wb-tab cursor-pointer appearance-none rounded-full border border-border bg-muted font-semibold text-content-secondary',
            'transition-[background-color,border-color,color] duration-150',
            'hover:border-border-strong hover:bg-hover focus-visible:border-border-strong focus-visible:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-strong',
            value === active && 'is-active',
          )}
          role={tabList ? 'tab' : undefined}
          aria-selected={tabList ? value === active : undefined}
          aria-pressed={tabList ? undefined : value === active}
          onClick={() => onSelect(value)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function DetailSection({ title, className, children, items }: {
  title: ReactNode;
  className?: string;
  children?: ReactNode;
  items?: readonly DetailItem[];
}) {
  if (items?.length === 0) return null;
  return (
    <div className={cn('lr-section', className)}>
      <h4 className="lr-section-title">{title}</h4>
      {items ? <DetailList items={items} /> : children}
    </div>
  );
}

export interface DetailItem {
  key?: Key;
  title?: ReactNode;
  description?: ReactNode;
  quote?: ReactNode;
  tone?: 'good' | 'bad';
}

export function DetailSections({ groups }: { groups: ReadonlyArray<readonly [ReactNode, readonly DetailItem[]]> }) {
  return groups.map(([title, items], index) => <DetailSection key={index} title={title} items={items} />);
}

export function DetailList({ items }: { items: readonly DetailItem[] }) {
  return (
    <div className="wb-computed-list grid gap-[7px]">
      {items.map(({ key, title, description, quote, tone }, index) => (
        <div key={key ?? index} className={cn(
          'wb-computed-item grid gap-[3px] rounded-[9px] border border-border bg-(--surface-elevated) px-2.5 py-2',
          'max-[679px]:px-[9px] max-[679px]:py-[7px]',
          tone === 'good' && 'is-good border-[rgba(22,163,74,0.35)] bg-[rgba(240,253,244,0.55)]',
          tone === 'bad' && 'is-bad border-[rgba(220,38,38,0.32)] bg-[rgba(254,242,242,0.55)]',
          tone && 'in-[.wb-info-modal-body]:border-l-[3px]',
          tone === 'good' && 'in-[.wb-info-modal-body]:border-l-[#2b7a53]',
          tone === 'bad' && 'in-[.wb-info-modal-body]:border-l-primary-strong',
        )}>
          {title != null && (
            <strong className={cn(
              'wb-computed-title text-[12.5px] font-extrabold',
              tone === 'good' ? 'text-[#2b7a53]' : 'text-primary-strong',
            )}>
              {title}
            </strong>
          )}
          {description && <p className="wb-computed-desc m-0 text-xs/[1.5] text-content-secondary">{description}</p>}
          {quote && <small className="wb-computed-quote text-[11.5px] text-muted-foreground">{quote}</small>}
        </div>
      ))}
    </div>
  );
}
