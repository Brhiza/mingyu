import * as React from 'react';
import { createClientId } from '../../../lib/client-id';
import {
  MAX_VECTOR_OPENINGS,
  MAX_VECTOR_ROOMS,
  getVectorRoomMeta,
  type FloorPlanVectorPlan,
  type VectorPoint,
} from './fengshui-store';
import type { FloorPlanGeometryReport } from './floor-plan-geometry';
import {
  buildRoomFromFreehand,
  clamp,
  openingLabel,
  snapHalf,
  snapOpeningToNearestWall,
  type VectorEditTool,
} from './floor-plan-vector-snap';

export type { VectorEditTool };

export interface FloorPlanVectorLayerProps {
  plan: FloorPlanVectorPlan;
  geometry: FloorPlanGeometryReport | null;
  tool: VectorEditTool;
  selectedId: string | null;
  disabled?: boolean;
  onSelectId: (id: string | null) => void;
  onChangePlan: (next: FloorPlanVectorPlan) => void;
  onToolDone?: () => void;
  onLimitReached?: (message: string) => void;
}

type DragAction =
  | { kind: 'moveRoom'; pointerId: number; id: string; startX: number; startY: number; origX: number; origY: number }
  | { kind: 'resizeRoom'; pointerId: number; id: string; startX: number; startY: number; origW: number; origH: number }
  | { kind: 'moveOpening'; pointerId: number; id: string; startX: number; startY: number; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'freehand'; pointerId: number; points: VectorPoint[] };

export function FloorPlanVectorLayer({
  plan,
  geometry,
  tool,
  selectedId,
  disabled = false,
  onSelectId,
  onChangePlan,
  onToolDone,
  onLimitReached,
}: FloorPlanVectorLayerProps) {
  const hazardArrowId = React.useId();
  const svgRef = React.useRef<SVGSVGElement | null>(null);
  const [drag, setDrag] = React.useState<DragAction | null>(null);
  const [draftPlan, setDraftPlan] = React.useState<FloorPlanVectorPlan | null>(null);
  const draftPlanRef = React.useRef<FloorPlanVectorPlan | null>(null);
  const activePlan = draftPlan ?? plan;

  const setDraft = (next: FloorPlanVectorPlan | null) => {
    draftPlanRef.current = next;
    setDraftPlan(next);
  };

  const commitDraftAndReset = () => {
    const latest = draftPlanRef.current;
    setDraft(null);
    setDrag(null);
    if (latest) onChangePlan(latest);
  };

  const toPct = (clientX: number, clientY: number): VectorPoint | null => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect?.width || !rect?.height) return null;
    return {
      x: clamp(((clientX - rect.left) / rect.width) * 100, 0, 100),
      y: clamp(((clientY - rect.top) / rect.height) * 100, 0, 100),
    };
  };

  const capturePointer = (pointerId: number) => {
    try {
      svgRef.current?.setPointerCapture(pointerId);
    } catch {
      // Touch pointer may already be cancelled before capture attaches.
    }
  };

  const handleBackgroundDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (disabled || drag) return;
    const pt = toPct(event.clientX, event.clientY);
    if (!pt) return;

    if (tool === 'drawRoom') {
      event.preventDefault();
      event.stopPropagation();
      capturePointer(event.pointerId);
      setDrag({ kind: 'freehand', pointerId: event.pointerId, points: [pt] });
      return;
    }

    if (tool === 'mainDoor' || tool === 'roomDoor' || tool === 'window') {
      event.preventDefault();
      event.stopPropagation();
      if (plan.openings.length >= MAX_VECTOR_OPENINGS) {
        onLimitReached?.(`户型图最多可添加 ${MAX_VECTOR_OPENINGS} 处门窗，请先删除一处门窗再继续添加。`);
        onToolDone?.();
        return;
      }
      const id = createClientId('vo');
      const opening = snapOpeningToNearestWall(pt, plan, tool, id);
      onChangePlan({
        ...plan,
        openings: [...plan.openings, opening],
      });
      onSelectId(id);
      onToolDone?.();
      return;
    }

    onSelectId(null);
  };

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!drag || disabled || event.pointerId !== drag.pointerId) return;
    const pt = toPct(event.clientX, event.clientY);
    if (!pt) return;

    if (drag.kind === 'freehand') {
      setDrag((prev) => (prev?.kind === 'freehand' && prev.pointerId === event.pointerId ? { ...prev, points: [...prev.points, pt] } : prev));
      return;
    }

    const dx = pt.x - drag.startX;
    const dy = pt.y - drag.startY;
    if (drag.kind === 'moveRoom') {
      setDraft({
        ...plan,
        rooms: plan.rooms.map((r) =>
          r.id === drag.id
            ? {
                ...r,
                x: snapHalf(clamp(drag.origX + dx, 1, 99 - r.width)),
                y: snapHalf(clamp(drag.origY + dy, 1, 99 - r.height)),
              }
            : r,
        ),
      });
    } else if (drag.kind === 'resizeRoom') {
      setDraft({
        ...plan,
        rooms: plan.rooms.map((r) =>
          r.id === drag.id
            ? {
                ...r,
                width: snapHalf(clamp(drag.origW + dx, 6, 99 - r.x)),
                height: snapHalf(clamp(drag.origH + dy, 6, 99 - r.y)),
              }
            : r,
        ),
      });
    } else if (drag.kind === 'moveOpening') {
      const minDx = -Math.min(drag.x1, drag.x2);
      const maxDx = 100 - Math.max(drag.x1, drag.x2);
      const minDy = -Math.min(drag.y1, drag.y2);
      const maxDy = 100 - Math.max(drag.y1, drag.y2);
      const cdx = clamp(dx, minDx, maxDx);
      const cdy = clamp(dy, minDy, maxDy);
      setDraft({
        ...plan,
        openings: plan.openings.map((o) =>
          o.id === drag.id
            ? {
                ...o,
                x1: snapHalf(drag.x1 + cdx),
                y1: snapHalf(drag.y1 + cdy),
                x2: snapHalf(drag.x2 + cdx),
                y2: snapHalf(drag.y2 + cdy),
              }
            : o,
        ),
      });
    }
  };

  const handlePointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (drag.kind === 'freehand') {
      const nextRoom = buildRoomFromFreehand(drag.points, plan.rooms.length);
      if (nextRoom) {
        if (plan.rooms.length >= MAX_VECTOR_ROOMS) {
          onLimitReached?.(`户型图最多可添加 ${MAX_VECTOR_ROOMS} 个房间，请先删除一个房间再继续添加。`);
          onToolDone?.();
        } else {
          onChangePlan({
            ...plan,
            source: 'sketch',
            rooms: [...plan.rooms, nextRoom],
          });
          onSelectId(nextRoom.id);
          onToolDone?.();
        }
      }
      setDraft(null);
      setDrag(null);
      return;
    }
    commitDraftAndReset();
  };

  const handlePointerCancel = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    commitDraftAndReset();
  };

  const outlinePoints = activePlan.outline.map((p) => `${p.x},${p.y}`).join(' ');
  const isDrawingMode = tool !== 'select';

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className={[
        'fs-vector-layer absolute inset-0 z-[6] h-full w-full touch-none select-none',
        disabled ? 'pointer-events-none' : isDrawingMode ? 'cursor-crosshair' : 'cursor-default',
      ].join(' ')}
      aria-label="户型图矢量编辑画布"
      onPointerDown={handleBackgroundDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onLostPointerCapture={handlePointerCancel}
    >
      <defs>
        <marker id={hazardArrowId} viewBox="0 0 6 6" refX="4.5" refY="3" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
          <path d="M 0 1 L 5 3 L 0 5 z" fill="#dc2626" />
        </marker>
      </defs>

      {/* Outer house footprint */}
      {activePlan.outline.length >= 3 && (
        <polygon
          points={outlinePoints}
          fill="rgba(255, 255, 255, 0.12)"
          stroke="rgba(55, 65, 81, 0.72)"
          strokeWidth="0.7"
          strokeLinejoin="round"
        />
      )}

      {/* Missing corner red dashed overlays */}
      {geometry?.severeOrMildMissing.map((item) => (
        <g key={`miss_${item.gridCol}_${item.gridRow}`} className="pointer-events-none">
          <rect
            x={item.highlightRect.x}
            y={item.highlightRect.y}
            width={item.highlightRect.width}
            height={item.highlightRect.height}
            fill="rgba(220, 38, 38, 0.12)"
            stroke="#dc2626"
            strokeWidth="0.45"
            strokeDasharray="1.8 1.2"
          />
          <text
            x={item.highlightRect.x + item.highlightRect.width / 2}
            y={item.highlightRect.y + item.highlightRect.height / 2}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize="2.7"
            fontWeight="700"
            fill="#b91c1c"
          >
            {`${item.direction === '待定' ? '' : item.direction}缺${Math.round(item.missingPct)}%`}
          </text>
        </g>
      ))}

      {/* Editable rooms */}
      {activePlan.rooms.map((room) => {
        const meta = getVectorRoomMeta(room.kind);
        const isSelected = room.id === selectedId;
        return (
          <g
            key={room.id}
            className={!disabled && tool === 'select' ? 'cursor-move' : undefined}
            onPointerDown={(event) => {
              if (disabled || tool !== 'select' || drag) return;
              const pt = toPct(event.clientX, event.clientY);
              if (!pt) return;
              event.stopPropagation();
              onSelectId(room.id);
              capturePointer(event.pointerId);
              setDrag({ kind: 'moveRoom', pointerId: event.pointerId, id: room.id, startX: pt.x, startY: pt.y, origX: room.x, origY: room.y });
            }}
          >
            <rect
              x={room.x}
              y={room.y}
              width={room.width}
              height={room.height}
              fill={meta.fill}
              stroke={isSelected ? '#7b3148' : meta.stroke}
              strokeWidth={isSelected ? '0.85' : '0.45'}
              rx="0.6"
            />
            <text
              x={room.x + room.width / 2}
              y={room.y + room.height / 2}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize="2.9"
              fontWeight="700"
              fill={meta.stroke}
              className="pointer-events-none"
            >
              {room.label}
            </text>
            {isSelected && !disabled && tool === 'select' && (
              <rect
                x={room.x + room.width - 2.6}
                y={room.y + room.height - 2.6}
                width="3"
                height="3"
                fill="#7b3148"
                stroke="#ffffff"
                strokeWidth="0.4"
                className="cursor-nwse-resize"
                onPointerDown={(event) => {
                  if (drag) return;
                  const pt = toPct(event.clientX, event.clientY);
                  if (!pt) return;
                  event.stopPropagation();
                  capturePointer(event.pointerId);
                  setDrag({ kind: 'resizeRoom', pointerId: event.pointerId, id: room.id, startX: pt.x, startY: pt.y, origW: room.width, origH: room.height });
                }}
              />
            )}
          </g>
        );
      })}

      {/* Openings: mainDoor / roomDoor / balconyDoor / window */}
      {activePlan.openings.map((op) => {
        const isSelected = op.id === selectedId;
        const color =
          op.kind === 'mainDoor'
            ? '#dc2626'
            : op.kind === 'window'
              ? '#0284c7'
              : op.kind === 'balconyDoor'
                ? '#059669'
                : '#7c2d12';
        const mx = (op.x1 + op.x2) / 2;
        const my = (op.y1 + op.y2) / 2;
        return (
          <g
            key={op.id}
            className={!disabled && tool === 'select' ? 'cursor-grab' : undefined}
            onPointerDown={(event) => {
              if (disabled || tool !== 'select' || drag) return;
              const pt = toPct(event.clientX, event.clientY);
              if (!pt) return;
              event.stopPropagation();
              onSelectId(op.id);
              capturePointer(event.pointerId);
              setDrag({ kind: 'moveOpening', pointerId: event.pointerId, id: op.id, startX: pt.x, startY: pt.y, x1: op.x1, y1: op.y1, x2: op.x2, y2: op.y2 });
            }}
          >
            <line
              x1={op.x1}
              y1={op.y1}
              x2={op.x2}
              y2={op.y2}
              stroke="#ffffff"
              strokeWidth="2.1"
              strokeLinecap="round"
            />
            <line
              x1={op.x1}
              y1={op.y1}
              x2={op.x2}
              y2={op.y2}
              stroke={isSelected ? '#7b3148' : color}
              strokeWidth={op.kind === 'mainDoor' ? '1.35' : '1.05'}
              strokeLinecap="round"
            />
            <text
              x={mx}
              y={Math.max(3, my - 1.5)}
              textAnchor="middle"
              fontSize="2.2"
              fontWeight="700"
              fill={color}
              className="pointer-events-none"
            >
              {openingLabel(op.kind)}
            </text>
          </g>
        );
      })}

      {/* ChuanTangSha & Door Clash sightline rays */}
      {geometry?.hazards.map((hz) =>
        hz.to ? (
          <g key={hz.id} className="pointer-events-none">
            <line
              x1={hz.from.x}
              y1={hz.from.y}
              x2={hz.to.x}
              y2={hz.to.y}
              stroke="#dc2626"
              strokeWidth="0.6"
              strokeDasharray="1.8 1.2"
              markerEnd={`url(#${hazardArrowId})`}
            />
          </g>
        ) : (
          <circle
            key={hz.id}
            cx={hz.from.x}
            cy={hz.from.y}
            r="3.2"
            fill="rgba(220, 38, 38, 0.22)"
            stroke="#dc2626"
            strokeWidth="0.5"
            className="pointer-events-none"
          />
        ),
      )}

      {/* True geometric Taiji centroid crosshair */}
      {geometry && (
        <g className="pointer-events-none">
          <circle cx={geometry.centroidX} cy={geometry.centroidY} r="2.2" fill="rgba(123, 49, 72, 0.16)" stroke="#7b3148" strokeWidth="0.45" />
          <line x1={geometry.centroidX - 3} y1={geometry.centroidY} x2={geometry.centroidX + 3} y2={geometry.centroidY} stroke="#7b3148" strokeWidth="0.4" />
          <line x1={geometry.centroidX} y1={geometry.centroidY - 3} x2={geometry.centroidX} y2={geometry.centroidY + 3} stroke="#7b3148" strokeWidth="0.4" />
        </g>
      )}

      {/* Freehand sketch stroke preview */}
      {drag?.kind === 'freehand' && drag.points.length >= 2 && (
        <polyline
          points={drag.points.map((p) => `${p.x},${p.y}`).join(' ')}
          fill="none"
          stroke="#7b3148"
          strokeWidth="0.9"
          strokeDasharray="1.4 1.0"
        />
      )}
    </svg>
  );
}
