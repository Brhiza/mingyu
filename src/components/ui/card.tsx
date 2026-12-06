import * as React from 'react';
import { cn } from '../../lib/utils';

export const Card = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'min-w-0 rounded-[14px] border border-[var(--border-soft)] bg-[var(--surface-base)] text-[var(--text-primary)]',
        className,
      )}
      {...props}
    />
  ),
);
Card.displayName = 'Card';
