import type { DOMAttributes, PointerEvent, RefObject } from 'react';
import { PLAN_DIRECTION_OPTIONS, type FloorPlanConfig } from './fengshui-store';

export function floorPlanCompassRotation(plan: Pick<FloorPlanConfig, 'topDirection' | 'fineAngle'>): number {
  const direction = PLAN_DIRECTION_OPTIONS.find(({ value }) => value === plan.topDirection);
  return (direction?.rotation ?? 0) + plan.fineAngle;
}

export function floorPlanCompassDiameter(width: number, height: number, size: number): number {
  return Math.min(width, height) * size / 100;
}

export function hasFloorPlanCompass(plan: Pick<FloorPlanConfig, 'showCompass' | 'showBazhaiLayer' | 'showXuankongLayer'>): boolean {
  return plan.showCompass || plan.showBazhaiLayer || plan.showXuankongLayer;
}

export type DragTarget = { target: string | null; pointerId: number };

export function floorPlanPointerHandlers<Element extends HTMLElement | SVGElement>(
  dragging: RefObject<DragTarget | null>,
  target: string | null,
  move: (x: number, y: number) => void,
  placingMarker = false,
  onCommit?: (x: number, y: number) => void,
): Pick<DOMAttributes<Element>, 'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onLostPointerCapture'> {
  const ownsPointer = ({ pointerId }: PointerEvent<Element>) =>
    dragging.current?.pointerId === pointerId && dragging.current.target === target;
  const clearPointer = (event: PointerEvent<Element>) => {
    if (ownsPointer(event)) {
      dragging.current = null;
      onCommit?.(event.clientX, event.clientY);
    }
  };
  return {
    onPointerDown: (event) => {
      if (target === null && placingMarker) return;
      if (dragging.current) return;
      event.preventDefault();
      if (target !== null) event.stopPropagation();
      dragging.current = { target, pointerId: event.pointerId };
      try {
        event.currentTarget.setPointerCapture?.(event.pointerId);
      } catch {
        // Touch pointer may already be cancelled before capture attaches.
      }
      if (target === null) move(event.clientX, event.clientY);
    },
    onPointerMove: (event) => { if (ownsPointer(event)) move(event.clientX, event.clientY); },
    onPointerUp: (event) => {
      if (!ownsPointer(event)) return;
      if (onCommit) onCommit(event.clientX, event.clientY);
      else move(event.clientX, event.clientY);
      dragging.current = null;
    },
    onPointerCancel: clearPointer,
    onLostPointerCapture: clearPointer,
  };
}
