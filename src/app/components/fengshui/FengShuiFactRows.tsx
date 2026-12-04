import { cn } from '../../../lib/utils';

type FactRow = readonly [
  label: string,
  value: string,
  emphasis?: 'strong' | 'good' | 'warn',
];

const EMPHASIS_CLASS = {
  strong: 'font-bold text-foreground',
  good: 'font-bold text-[var(--success-text)]',
  warn: 'font-bold text-destructive',
};

export function FengShuiFactRows({ rows, layout }: { rows: readonly FactRow[]; layout: 'palace' | 'annual'; }) {
  return rows.map(([label, value, emphasis]) => <div key={label} className={cn('flex justify-between', layout === 'palace' && 'gap-2')}>
    <span className={layout === 'palace' ? 'text-muted-foreground' : undefined}>{label}</span>
    {layout === 'palace' ? <span className={emphasis ? EMPHASIS_CLASS[emphasis] : 'font-semibold text-foreground'}>{value}</span> : <strong>{value}</strong>}
  </div>);
}
