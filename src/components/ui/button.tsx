import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

export const buttonVariants = cva(
  'inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap font-medium transition-[color,background-color,border-color,box-shadow,scale,opacity] duration-(--motion-fast) ease-(--ease-standard) active:scale-[0.985] disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-card motion-reduce:transition-none',
  {
    variants: {
      variant: {
        primary:
          'border border-primary-strong bg-primary-strong text-primary-foreground font-semibold hover:bg-primary-hover shadow-xs',
        secondary:
          'border border-border bg-popover text-popover-foreground hover:border-border-strong hover:bg-muted',
        outline:
          'border border-border bg-transparent text-content-secondary hover:border-border-contrast hover:bg-card hover:text-foreground',
        ghost:
          'border border-transparent bg-transparent text-content-secondary hover:bg-hover hover:text-foreground',
        destructive:
          'border border-destructive/28 bg-transparent text-destructive hover:bg-destructive/8',
        pill:
          'border border-border bg-card text-content-secondary hover:border-border-strong hover:text-foreground',
        pillActive:
          'border border-ring bg-accent text-accent-foreground font-semibold',
      },
      size: {
        xs: 'h-7 px-2.5 text-xs rounded-[8px]',
        sm: 'h-8 px-3 text-xs rounded-[8px]',
        md: 'h-9 px-3.5 text-[13px] rounded-[9px]',
        lg: 'h-10 px-5 text-sm rounded-[10px] font-semibold',
        icon: 'h-8 w-8 shrink-0 p-0 rounded-[8px]',
      },
    },
    compoundVariants: [{ variant: ['pill', 'pillActive'], className: 'rounded-full' }],
    defaultVariants: {
      variant: 'secondary',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  ),
);
Button.displayName = 'Button';
