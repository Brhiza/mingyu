import type {
  FloorPlanVectorPlan,
  VectorOpening,
  VectorOpeningKind,
  VectorPoint,
  VectorRoom,
} from './fengshui-store';

export type VectorEditTool = 'select' | 'drawRoom' | 'mainDoor' | 'roomDoor' | 'window';

export const snapHalf = (v: number) => Math.round(v * 2) / 2;
export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export function openingLabel(kind: VectorOpeningKind): string {
  if (kind === 'mainDoor') return '大门';
  if (kind === 'balconyDoor') return '阳台门';
  if (kind === 'window') return '窗';
  return '门';
}

export function snapOpeningToNearestWall(
  pt: VectorPoint,
  plan: FloorPlanVectorPlan,
  kind: VectorOpeningKind,
  id: string,
): VectorOpening {
  const halfSpan = kind === 'window' ? 7 : 5;
  let bestDist = Infinity;
  let snapped: { orientation: 'h' | 'v'; coord: number; along: number } | null = null;

  const checkSeg = (x1: number, y1: number, x2: number, y2: number) => {
    const horizontal = Math.abs(y1 - y2) <= Math.abs(x1 - x2);
    if (horizontal) {
      const minX = Math.min(x1, x2);
      const maxX = Math.max(x1, x2);
      const cx = clamp(pt.x, minX, maxX);
      const dist = Math.hypot(pt.x - cx, pt.y - y1);
      if (dist < bestDist) {
        bestDist = dist;
        snapped = { orientation: 'h', coord: y1, along: clamp(pt.x, minX + 2, Math.max(minX + 2, maxX - 2)) };
      }
    } else {
      const minY = Math.min(y1, y2);
      const maxY = Math.max(y1, y2);
      const cy = clamp(pt.y, minY, maxY);
      const dist = Math.hypot(pt.x - x1, pt.y - cy);
      if (dist < bestDist) {
        bestDist = dist;
        snapped = { orientation: 'v', coord: x1, along: clamp(pt.y, minY + 2, Math.max(minY + 2, maxY - 2)) };
      }
    }
  };

  for (const r of plan.rooms) {
    checkSeg(r.x, r.y, r.x + r.width, r.y);
    checkSeg(r.x + r.width, r.y, r.x + r.width, r.y + r.height);
    checkSeg(r.x, r.y + r.height, r.x + r.width, r.y + r.height);
    checkSeg(r.x, r.y, r.x, r.y + r.height);
  }
  for (let i = 0; i < plan.outline.length; i++) {
    const a = plan.outline[i]!;
    const b = plan.outline[(i + 1) % plan.outline.length]!;
    checkSeg(a.x, a.y, b.x, b.y);
  }

  if (snapped && bestDist <= 9) {
    const { orientation, coord, along } = snapped as { orientation: 'h' | 'v'; coord: number; along: number };
    if (orientation === 'h') {
      return {
        id,
        kind,
        x1: snapHalf(clamp(along - halfSpan, 1, 95)),
        y1: snapHalf(coord),
        x2: snapHalf(clamp(along + halfSpan, 5, 99)),
        y2: snapHalf(coord),
      };
    }
    return {
      id,
      kind,
      x1: snapHalf(coord),
      y1: snapHalf(clamp(along - halfSpan, 1, 95)),
      x2: snapHalf(coord),
      y2: snapHalf(clamp(along + halfSpan, 5, 99)),
    };
  }

  return {
    id,
    kind,
    x1: snapHalf(clamp(pt.x - halfSpan, 1, 93)),
    y1: snapHalf(pt.y),
    x2: snapHalf(clamp(pt.x + halfSpan, 7, 99)),
    y2: snapHalf(pt.y),
  };
}

export function buildRoomFromFreehand(
  pts: readonly VectorPoint[],
  existingCount: number,
  id = `vr_${Date.now().toString(36)}`,
): VectorRoom | null {
  if (pts.length < 2) return null;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = snapHalf(clamp(Math.min(...xs), 2, 92));
  const minY = snapHalf(clamp(Math.min(...ys), 2, 92));
  const w = snapHalf(clamp(Math.max(...xs) - minX, 0, 98 - minX));
  const h = snapHalf(clamp(Math.max(...ys) - minY, 0, 98 - minY));
  if (w < 6 || h < 6) return null;
  return {
    id,
    kind: existingCount === 0 ? 'living' : 'bedroom',
    label: existingCount === 0 ? '客厅' : `房间${existingCount + 1}`,
    x: minX,
    y: minY,
    width: w,
    height: h,
  };
}
