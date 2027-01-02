import type { DOMAttributes, RefObject } from 'react';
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

export type DragTarget = {
  target: string | null;
  pointerId: number;
  cleanupWindow?: () => void;
};

export function releaseFloorPlanDrag(dragging: RefObject<DragTarget | null>): void {
  const active = dragging.current;
  dragging.current = null;
  active?.cleanupWindow?.();
}

export function floorPlanPointerHandlers<Element extends HTMLElement | SVGElement>(
  dragging: RefObject<DragTarget | null>,
  target: string | null,
  move: (x: number, y: number) => void,
  placingMarker = false,
  onCommit?: (x: number, y: number) => void,
  onCancel?: () => void,
): Pick<DOMAttributes<Element>, 'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onLostPointerCapture'> {
  const ownsPointer = (pointerId: number) =>
    dragging.current?.pointerId === pointerId && dragging.current.target === target;
  const cancelPointer = (pointerId: number) => {
    if (!ownsPointer(pointerId)) return;
    releaseFloorPlanDrag(dragging);
    onCancel?.();
  };
  const commitPointer = (pointerId: number, x: number, y: number) => {
    if (!ownsPointer(pointerId)) return;
    releaseFloorPlanDrag(dragging);
    if (onCommit) onCommit(x, y);
    else move(x, y);
  };
  return {
    onPointerDown: (event) => {
      if (target === null && placingMarker) return;
      if (dragging.current) return;
      event.preventDefault();
      if (target !== null) event.stopPropagation();
      const entry: DragTarget = { target, pointerId: event.pointerId };
      dragging.current = entry;
      let captured = false;
      try {
        if (typeof event.currentTarget.setPointerCapture === 'function') {
          event.currentTarget.setPointerCapture(event.pointerId);
          captured = true;
        }
      } catch {
        captured = false;
      }
      if (!captured && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        const onWinMove = (ev: globalThis.PointerEvent) => {
          if (ownsPointer(ev.pointerId)) move(ev.clientX, ev.clientY);
        };
        const onWinUp = (ev: globalThis.PointerEvent) => {
          commitPointer(ev.pointerId, ev.clientX, ev.clientY);
        };
        const onWinCancel = (ev: globalThis.PointerEvent) => {
          cancelPointer(ev.pointerId);
        };
        entry.cleanupWindow = () => {
          window.removeEventListener('pointermove', onWinMove);
          window.removeEventListener('pointerup', onWinUp);
          window.removeEventListener('pointercancel', onWinCancel);
        };
        window.addEventListener('pointermove', onWinMove);
        window.addEventListener('pointerup', onWinUp);
        window.addEventListener('pointercancel', onWinCancel);
      }
      if (target === null) move(event.clientX, event.clientY);
    },
    onPointerMove: (event) => { if (ownsPointer(event.pointerId)) move(event.clientX, event.clientY); },
    onPointerUp: (event) => commitPointer(event.pointerId, event.clientX, event.clientY),
    onPointerCancel: (event) => cancelPointer(event.pointerId),
    onLostPointerCapture: (event) => cancelPointer(event.pointerId),
  };
}
