import { useRef, type PointerEvent } from 'react';

type Drag = {
  id: number; x: number; y: number; value: number; width: number; axis?: 'x' | 'y';
};

export function useHorizontalScrub(value: number | null, onMove: (value: number, steps: number) => void,
  pixelsPerStep: (width: number) => number, options: { threshold: number; onScrub?: (active: boolean) => void }) {
  const drag = useRef<Drag | null>(null);
  const suppressClickUntil = useRef(0);
  const finish = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    if (drag.current.axis === 'x') suppressClickUntil.current = Date.now() + 260;
    drag.current = null;
    options.onScrub?.(false);
  };

  return {
    suppressClick: () => Date.now() < suppressClickUntil.current,
    handlers: {
      onPointerDown(event: PointerEvent<HTMLDivElement>) {
        suppressClickUntil.current = 0;
        if (value === null || (event.pointerType === 'mouse' && event.button !== 0)) return;
        drag.current = {
          id: event.pointerId, x: event.clientX, y: event.clientY,
          value, width: event.currentTarget.getBoundingClientRect().width
        };
      },
      onPointerMove(event: PointerEvent<HTMLDivElement>) {
        const start = drag.current;
        if (start?.id !== event.pointerId) return;
        const dx = event.clientX - start.x;
        const x = Math.abs(dx), y = Math.abs(event.clientY - start.y);
        if (!start.axis) {
          if (y > 8 && y > x) start.axis = 'y';
          if (x <= options.threshold || x < y) return;
          start.axis = 'x';
          options.onScrub?.(true);
          try { event.currentTarget.setPointerCapture(event.pointerId); } catch {
            // Pointer capture can fail when a touch has already been cancelled.
          }
        }
        if (start.axis === 'x') onMove(start.value, Math.round(dx / pixelsPerStep(start.width)));
      },
      onPointerUp: finish,
      onPointerCancel: finish,
      onLostPointerCapture: finish,
    },
  };
}
