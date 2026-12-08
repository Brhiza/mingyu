import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

export const badgeVariants = cva(
  'inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-full px-2 py-0.5 text-[11px] leading-[1.35] font-medium transition-colors',
  {
    variants: {
      variant: {
        default: 'bg-[var(--surface-muted)] text-[var(--text-secondary)]',
        accent:
          'bg-[var(--state-selected-surface)] text-[var(--state-selected-text)] font-semibold',
        good: 'bg-[color-mix(in_srgb,var(--success-text)_11%,var(--surface-base))] text-[var(--success-text)]',
        warn: 'bg-[color-mix(in_srgb,var(--danger-text)_10%,var(--surface-base))] text-[var(--danger-text)]',
        outline:
          'border border-[var(--border-soft)] bg-[var(--surface-soft)] text-[var(--text-secondary)]',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
