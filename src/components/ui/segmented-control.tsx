import * as React from 'react';

export interface SegmentedOption<T extends string | number | boolean> {
  label: string;
  value: T;
}

/**
 * 复用 `.workspace-ui-segmented` 视觉滑动样式的轻量纯 React 分段选择器。
 */
export function SegmentedControl<T extends string | number | boolean>({
  value,
  options,
  onChange,
  className,
  size = 'default',
  ariaLabel,
}: {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  className?: string;
  size?: 'default' | 'sm';
  ariaLabel?: string;
}) {
  const activeIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const count = Math.max(1, options.length);
  const fallbackWidth = `${100 / count}%`;
  const fallbackLeft = `${(100 / count) * activeIndex}%`;

  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const itemRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const [indicatorRect, setIndicatorRect] = React.useState<{
    left: number;
    width: number;
  } | null>(null);

  const labelsKey = options.map((option) => option.label).join('\u0000');

  React.useLayoutEffect(() => {
    const measure = () => {
      const activeBtn = itemRefs.current[activeIndex];
      if (!activeBtn || activeBtn.offsetWidth <= 0) return;
      const nextLeft = activeBtn.offsetLeft;
      const nextWidth = activeBtn.offsetWidth;
      setIndicatorRect((prev) =>
        prev && prev.left === nextLeft && prev.width === nextWidth
          ? prev
          : { left: nextLeft, width: nextWidth },
      );
    };

    measure();

    const container = containerRef.current;
    let observer: ResizeObserver | null = null;
    if (container && typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(measure);
      observer.observe(container);
    }

    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) measure();
      });
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [activeIndex, count, labelsKey, size]);

  const indicatorStyle: React.CSSProperties = indicatorRect
    ? { left: `${indicatorRect.left}px`, width: `${indicatorRect.width}px` }
    : { width: fallbackWidth, left: fallbackLeft };

  const baseClass = size === 'sm' ? 'workspace-ui-segmented is-compact' : 'workspace-ui-segmented';
  return (
    <div
      ref={containerRef}
      role={ariaLabel ? 'group' : undefined}
      aria-label={ariaLabel}
      className={className ? `${baseClass} ${className}` : baseClass}
    >
      <div className="workspace-ui-segmented-indicator" style={indicatorStyle} aria-hidden="true" />
      {options.map((option, idx) => {
        const isActive = option.value === value;
        return (
          <button
            key={String(option.value)}
            ref={(el) => {
              itemRefs.current[idx] = el;
            }}
            type="button"
            aria-pressed={isActive}
            className={`workspace-ui-segmented-item workspace-ui-segmented-option${isActive ? ' is-active' : ''}`}
            onClick={() => {
              if (!isActive) onChange(option.value);
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
