import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from '../../../../lib/utils';

interface CycleChoice<T> {
  value: T;
  current?: boolean;
  tooltip?: string;
  content: ReactNode;
}

export function CycleStrip<T extends string | number>({ label, className, buttonClassName, choices, active, onSelect,
  layoutKey, selectionKey }: {
  label: string;
  className: string;
  buttonClassName: string;
  choices: readonly CycleChoice<T>[];
  active: T;
  onSelect: (value: T) => void;
  layoutKey?: unknown;
  selectionKey?: unknown;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const selectedButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const container = strip.current;
    const item = selectedButton.current;
    if (!container || !item) return;
    const offset = item.getBoundingClientRect().left - container.getBoundingClientRect().left;
    container.scrollLeft += offset - (container.clientWidth - item.offsetWidth) / 2;
  }, [active, layoutKey, selectionKey]);

  return (
    <div className={cn('ws-scroll-fade-x ws-scroll-fade-sm', className)} role="group" aria-label={label} ref={strip}>
      {choices.map(({ value, current, tooltip, content }) => (
        <button type="button" key={value} ref={value === active ? selectedButton : null} aria-pressed={value === active}
          title={tooltip}
          className={cn(buttonClassName, current && 'is-today', value === active && 'is-selected')}
          onClick={() => onSelect(value)}>
          {content}
        </button>
      ))}
    </div>
  );
}
