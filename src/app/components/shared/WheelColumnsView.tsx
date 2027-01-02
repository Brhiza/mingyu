import * as React from 'react';
import { cn } from '../../../lib/utils';

export interface WheelPickerOption {
  value: string;
  label: string;
  badge?: string;
  disabled?: boolean;
}

export interface WheelPickerColumn {
  key: string;
  label: string;
  options: ReadonlyArray<WheelPickerOption>;
  flex?: number;
  /** 是否开启上下无限循环滚动（默认选项 >= 3 时自动开启）。 */
  loop?: boolean;
}

export interface WheelColumnsViewProps {
  active?: boolean;
  columns: ReadonlyArray<WheelPickerColumn>;
  value: string[];
  showColumnHeaders?: boolean;
  align?: 'center' | 'start';
  className?: string;
  onChange?: (values: string[]) => void;
}

const ROW_HEIGHT = 44;

export function normalizeWheelDraft(columns: ReadonlyArray<WheelPickerColumn>, raw: string[]): string[] {
  return columns.map((col, idx) => {
    const wanted = raw[idx];
    if (wanted !== undefined && col.options.some((o) => o.value === wanted && !o.disabled)) {
      return wanted;
    }
    return col.options.find((o) => !o.disabled)?.value ?? col.options[0]?.value ?? '';
  });
}

function isLoopColumn(col: WheelPickerColumn): boolean {
  return col.loop !== false && col.options.length >= 3;
}

export function WheelColumnsView({
  active = true,
  columns,
  value,
  showColumnHeaders = false,
  align = 'center',
  className,
  onChange,
}: WheelColumnsViewProps) {
  const [draft, setDraft] = React.useState<string[]>(() => normalizeWheelDraft(columns, value));
  const draftRef = React.useRef(draft);
  draftRef.current = draft;

  const colRefs = React.useRef<Array<HTMLDivElement | null>>([]);
  const scrollTimers = React.useRef<Map<number, number>>(new Map());
  const recenterTimers = React.useRef<Map<number, number>>(new Map());
  const programmaticScrollUntil = React.useRef<Map<number, number>>(new Map());
  const wheelLastAt = React.useRef<Map<number, number>>(new Map());
  const wheelHandlerRef = React.useRef<(colIdx: number, event: WheelEvent) => void>(() => {});
  const wheelListenersRef = React.useRef<Map<HTMLDivElement, (event: WheelEvent) => void>>(new Map());
  const activeRef = React.useRef(active);
  activeRef.current = active;
  const virtualSlotRef = React.useRef<Map<number, number>>(new Map());
  const wasActiveRef = React.useRef(false);
  const colKeysSignature = columns.map((col) => col.key).join('\u0000');

  const detachWheelListener = React.useCallback((el: HTMLDivElement) => {
    const listener = wheelListenersRef.current.get(el);
    if (!listener) return;
    el.removeEventListener('wheel', listener);
    wheelListenersRef.current.delete(el);
  }, []);

  const attachWheelListener = React.useCallback((el: HTMLDivElement) => {
    if (wheelListenersRef.current.has(el)) return;
    const listener = (event: WheelEvent) => {
      const colIdx = colRefs.current.indexOf(el);
      if (colIdx >= 0) wheelHandlerRef.current(colIdx, event);
    };
    el.addEventListener('wheel', listener, { passive: false });
    wheelListenersRef.current.set(el, listener);
  }, []);

  const reconcileWheelListeners = React.useCallback(() => {
    const activeNodes = new Set<HTMLDivElement>();
    if (activeRef.current) {
      for (const el of colRefs.current) {
        if (el) activeNodes.add(el);
      }
    }
    for (const el of Array.from(wheelListenersRef.current.keys())) {
      if (!activeNodes.has(el)) detachWheelListener(el);
    }
    for (const el of activeNodes) {
      attachWheelListener(el);
    }
  }, [attachWheelListener, detachWheelListener]);

  const clearColumnTimers = React.useCallback((colIdx: number) => {
    const t1 = scrollTimers.current.get(colIdx);
    if (t1 !== undefined) window.clearTimeout(t1);
    scrollTimers.current.delete(colIdx);
    const t2 = recenterTimers.current.get(colIdx);
    if (t2 !== undefined) window.clearTimeout(t2);
    recenterTimers.current.delete(colIdx);
  }, []);

  const jumpInstant = React.useCallback((colIdx: number, slot: number) => {
    const el = colRefs.current[colIdx];
    if (!el) return;
    programmaticScrollUntil.current.set(colIdx, Date.now() + 90);
    virtualSlotRef.current.set(colIdx, slot);
    el.scrollTop = slot * ROW_HEIGHT;
  }, []);

  const scrollColumnToSlot = React.useCallback(
    (colIdx: number, slotIdx: number, modIdx: number, isLoop: boolean, count: number, behavior: ScrollBehavior = 'auto') => {
      const el = colRefs.current[colIdx];
      if (!el || count <= 0) return;
      const oldRecenter = recenterTimers.current.get(colIdx);
      if (oldRecenter !== undefined) window.clearTimeout(oldRecenter);
      recenterTimers.current.delete(colIdx);

      const midSlot = isLoop ? count + modIdx : modIdx;
      if (behavior === 'auto') {
        jumpInstant(colIdx, midSlot);
        return;
      }
      programmaticScrollUntil.current.set(colIdx, Date.now() + 260);
      virtualSlotRef.current.set(colIdx, slotIdx);
      el.scrollTo({ top: slotIdx * ROW_HEIGHT, behavior: 'smooth' });
      if (isLoop && (slotIdx < count || slotIdx >= count * 2)) {
        const t = window.setTimeout(() => {
          recenterTimers.current.delete(colIdx);
          jumpInstant(colIdx, midSlot);
        }, 250);
        recenterTimers.current.set(colIdx, t);
      }
    },
    [jumpInstant],
  );

  React.useEffect(() => {
    if (!active) {
      wasActiveRef.current = false;
      return;
    }
    const justOpened = !wasActiveRef.current;
    wasActiveRef.current = true;
    const next = normalizeWheelDraft(columns, value);
    setDraft(next);
    draftRef.current = next;

    const raf = window.requestAnimationFrame(() => {
      next.forEach((val, colIdx) => {
        const col = columns[colIdx];
        const el = colRefs.current[colIdx];
        if (!col || !el || !col.options.length) return;
        const n = col.options.length;
        const loop = isLoopColumn(col);
        const optIdx = Math.max(0, col.options.findIndex((o) => o.value === val));
        const curRawSlot = Math.round(el.scrollTop / ROW_HEIGHT);
        const curModIdx = loop ? ((curRawSlot % n) + n) % n : Math.min(n - 1, Math.max(0, curRawSlot));
        const curDisplayedVal = col.options[curModIdx]?.value;
        const outOfLoopBand = loop && (curRawSlot < n || curRawSlot >= n * 2);
        if (justOpened || curDisplayedVal !== val || outOfLoopBand || curRawSlot >= (loop ? n * 3 : n)) {
          jumpInstant(colIdx, loop ? n + optIdx : optIdx);
        }
      });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [active, columns, value, jumpInstant]);

  React.useEffect(() => {
    colRefs.current.length = columns.length;
    reconcileWheelListeners();
  }, [active, colKeysSignature, columns.length, reconcileWheelListeners]);

  React.useEffect(() => {
    const sTimers = scrollTimers.current;
    const rTimers = recenterTimers.current;
    const wListeners = wheelListenersRef.current;
    return () => {
      sTimers.forEach((timer) => window.clearTimeout(timer));
      sTimers.clear();
      rTimers.forEach((timer) => window.clearTimeout(timer));
      rTimers.clear();
      wListeners.forEach((listener, el) => el.removeEventListener('wheel', listener));
      wListeners.clear();
    };
  }, []);

  const commitSlot = (colIdx: number, slotIdx: number, behavior: ScrollBehavior = 'smooth') => {
    const col = columns[colIdx];
    if (!col?.options.length) return;
    const n = col.options.length;
    const loop = isLoopColumn(col);
    const modIdx = loop ? ((slotIdx % n) + n) % n : Math.max(0, Math.min(n - 1, slotIdx));
    const opt = col.options[modIdx];
    if (!opt || opt.disabled) return;
    const next = normalizeWheelDraft(columns, draftRef.current);
    next[colIdx] = opt.value;
    setDraft(next);
    draftRef.current = next;
    scrollColumnToSlot(colIdx, loop ? slotIdx : modIdx, modIdx, loop, n, behavior);
    onChange?.(next);
  };

  const columnsRef = React.useRef(columns);
  const onChangeRef = React.useRef(onChange);
  columnsRef.current = columns;
  onChangeRef.current = onChange;

  const handleScroll = (colIdx: number, event: React.UIEvent<HTMLDivElement>) => {
    const now = Date.now();
    const lockUntil = programmaticScrollUntil.current.get(colIdx) ?? 0;
    if (now < lockUntil) return;

    const target = event.currentTarget;
    clearColumnTimers(colIdx);

    const timer = window.setTimeout(() => {
      const latestColumns = columnsRef.current;
      const col = latestColumns[colIdx];
      if (!col?.options.length) return;
      const n = col.options.length;
      const loop = isLoopColumn(col);
      const total = loop ? n * 3 : n;
      const rawSlot = Math.max(0, Math.min(total - 1, Math.round(target.scrollTop / ROW_HEIGHT)));
      const modIdx = loop ? ((rawSlot % n) + n) % n : rawSlot;
      const picked = col.options[modIdx];
      if (!picked || picked.disabled) return;

      const next = normalizeWheelDraft(latestColumns, draftRef.current);
      if (next[colIdx] !== picked.value) {
        next[colIdx] = picked.value;
        setDraft(next);
        draftRef.current = next;
        onChangeRef.current?.(next);
      }

      const alignedDelta = Math.abs(target.scrollTop - rawSlot * ROW_HEIGHT);
      const midSlot = loop ? n + modIdx : modIdx;
      if (alignedDelta <= 1.5) {
        if (loop && (rawSlot < n || rawSlot >= n * 2)) jumpInstant(colIdx, midSlot);
        else virtualSlotRef.current.set(colIdx, rawSlot);
      } else {
        scrollColumnToSlot(colIdx, rawSlot, modIdx, loop, n, 'smooth');
      }
    }, 90);
    scrollTimers.current.set(colIdx, timer);
  };

  const handleColKeyDown = (colIdx: number, event: React.KeyboardEvent<HTMLDivElement>) => {
    const col = columns[colIdx];
    if (!col?.options.length) return;
    const n = col.options.length;
    const loop = isLoopColumn(col);
    const curIdx = Math.max(0, col.options.findIndex((o) => o.value === draftRef.current[colIdx]));
    let step = 0;
    if (event.key === 'ArrowUp') step = -1;
    else if (event.key === 'ArrowDown') step = 1;
    else return;
    event.preventDefault();

    for (let i = 1; i <= n; i++) {
      const candidate = loop
        ? ((curIdx + step * i) % n + n) % n
        : Math.max(0, Math.min(n - 1, curIdx + step * i));
      const option = col.options[candidate];
      if (option && !option.disabled) {
        const slot = loop ? n + curIdx + step * i : candidate;
        commitSlot(colIdx, slot, 'smooth');
        return;
      }
      if (!loop && (curIdx + step * i < 0 || curIdx + step * i >= n)) return;
    }
  };

  const handleColWheel = (colIdx: number, event: WheelEvent) => {
    if (Math.abs(event.deltaY) < 4) return;
    const now = Date.now();
    const last = wheelLastAt.current.get(colIdx) ?? 0;
    event.preventDefault();
    if (now - last < 70) return;
    wheelLastAt.current.set(colIdx, now);

    const col = columns[colIdx];
    const el = colRefs.current[colIdx];
    if (!col?.options.length || !el) return;
    const n = col.options.length;
    const loop = isLoopColumn(col);
    const curOptIdx = Math.max(0, col.options.findIndex((o) => o.value === draftRef.current[colIdx]));
    const fallbackSlot = loop ? n + curOptIdx : curOptIdx;
    let startSlot = virtualSlotRef.current.get(colIdx) ?? Math.round(el.scrollTop / ROW_HEIGHT);
    if (loop && (startSlot < 1 || startSlot >= n * 3 - 1)) {
      startSlot = fallbackSlot;
      jumpInstant(colIdx, startSlot);
    }

    const step = event.deltaY > 0 ? 1 : -1;
    for (let offset = 1; offset <= n; offset++) {
      const nextSlot = startSlot + step * offset;
      if (!loop && (nextSlot < 0 || nextSlot >= n)) return;
      const modIdx = loop ? ((nextSlot % n) + n) % n : nextSlot;
      const opt = col.options[modIdx];
      if (opt && !opt.disabled) {
        commitSlot(colIdx, nextSlot, 'smooth');
        return;
      }
    }
  };
  wheelHandlerRef.current = handleColWheel;

  return (
    <div className={cn('grid min-w-0', className)}>
      {showColumnHeaders ? (
        <div className="flex border-b border-border bg-card">
          {columns.map((column) => (
            <div
              key={column.key}
              style={{ flex: column.flex ?? 1 }}
              className="min-w-0 truncate px-2 py-1.5 text-center text-[11px] font-bold text-muted-foreground"
            >
              {column.label}
            </div>
          ))}
        </div>
      ) : null}
      <div className="ui-picker-wheel relative flex h-55 overflow-hidden">
        <div
          className={`ui-picker-selection absolute top-22 rounded-[10px] border-t
            border-t-[color-mix(in_srgb,_var(--accent)_26%,_transparent)] border-b
            border-b-[color-mix(in_srgb,_var(--accent)_26%,_transparent)] bg-[color-mix(in_srgb,_var(--accent)_9%,_transparent)]
            z-2 inset-x-2 h-11 pointer-events-none`}
          aria-hidden="true"
        />
        {columns.map((column, colIdx) => {
          const loop = isLoopColumn(column);
          const copies = loop ? [0, 1, 2] : [0];
          const n = column.options.length;
          return (
            <div
              key={column.key}
              ref={(el) => {
                const prev = colRefs.current[colIdx];
                colRefs.current[colIdx] = el;
                if (prev && prev !== el) detachWheelListener(prev);
                if (el && activeRef.current) attachWheelListener(el);
              }}
              className="ui-picker-column min-w-0 h-55 overflow-y-auto overflow-x-hidden [overscroll-behavior:contain] [scroll-snap-type:y_proximity] scrollbar-none [touch-action:pan-y]"
              style={{ flex: column.flex ?? 1 }}
              role="listbox"
              aria-label={column.label}
              tabIndex={0}
              onScroll={(e) => handleScroll(colIdx, e)}
              onKeyDown={(e) => handleColKeyDown(colIdx, e)}
            >
              <div className="ui-picker-spacer h-22 [scroll-snap-align:none]" aria-hidden="true" />
              {copies.flatMap((copyIdx) =>
                column.options.map((option, optIdx) => {
                  const slotIdx = copyIdx * n + optIdx;
                  const isSelected = draft[colIdx] === option.value && (!loop || copyIdx === 1);
                  const isHighlighted = draft[colIdx] === option.value;
                  return (
                    <button
                      key={`${copyIdx}:${option.value}`}
                      type="button"
                      role={(!loop || copyIdx === 1) ? 'option' : undefined}
                      aria-hidden={loop && copyIdx !== 1 ? true : undefined}
                      aria-selected={(!loop || copyIdx === 1) ? isSelected : undefined}
                      tabIndex={loop && copyIdx !== 1 ? -1 : undefined}
                      disabled={option.disabled}
                      className={cn(
                        `ui-picker-option flex items-center w-full h-11 py-0 px-2 border-0 bg-transparent text-[13px] text-muted-foreground whitespace-nowrap overflow-hidden [scroll-snap-align:center] cursor-pointer [transition:color_140ms_ease,_font-size_140ms_ease] disabled:opacity-30 disabled:cursor-default`,
                        align === 'start' ? 'justify-between gap-1.5 text-left' : 'justify-center gap-1 text-center',
                        isHighlighted && 'selected text-foreground text-[14.5px] font-bold',
                      )}
                      onClick={() => commitSlot(colIdx, slotIdx)}
                    >
                      <span className="truncate">{option.label}</span>
                      {option.badge ? (
                        <span className="shrink-0 text-[10.5px] font-normal text-muted-foreground tabular-nums">
                          {option.badge}
                        </span>
                      ) : null}
                    </button>
                  );
                }),
              )}
              <div className="ui-picker-spacer h-22 [scroll-snap-align:none]" aria-hidden="true" />
            </div>
          );
        })}
      </div>
    </div>
  );
}
