import * as React from 'react';
import { cn } from '../../lib/utils';

const fieldClass = 'w-full min-w-0 rounded-[9px] border border-border bg-popover px-3 text-[13px] text-foreground placeholder:text-subtle-foreground focus:border-ring focus:outline-hidden focus:ring-2 focus:ring-ring-soft aria-invalid:border-destructive aria-invalid:focus:ring-destructive/20 disabled:cursor-not-allowed disabled:opacity-50';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(fieldClass, 'h-9', className)}
      {...props}
    />
  ),
);
Input.displayName = 'Input';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(fieldClass, 'min-h-[84px] resize-y py-2 leading-[1.45]', className)}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

export const Label = React.forwardRef<HTMLLabelElement, React.LabelHTMLAttributes<HTMLLabelElement>>(
  ({ className, ...props }, ref) => (
    <label
      ref={ref}
      className={cn('text-xs font-medium leading-snug text-content-secondary', className)}
      {...props}
    />
  ),
);
Label.displayName = 'Label';
