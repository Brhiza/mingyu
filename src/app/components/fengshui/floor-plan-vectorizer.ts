import {
  MAX_VECTOR_OPENINGS,
  MAX_VECTOR_ROOMS,
  type FloorPlanVectorPlan,
  type FloorPlanVectorSource,
  type VectorOpening,
  type VectorOpeningKind,
  type VectorPoint,
  type VectorRoom,
  type VectorRoomKind,
} from './fengshui-store';
import {
  findConnectedComponents,
  gridToPct,
  traceOuterOutline,
  type Component,
  type CropBox,
} from './floor-plan-mask-geometry';

export type { CropBox };

export interface VectorizeResult {
  plan: FloorPlanVectorPlan | null;
  source: FloorPlanVectorSource;
  roomCount: number;
  openingCount: number;
  warning?: string;
}

const S_OUTSIDE = 0;
const S_INTERIOR = 1;
const S_DOOR = 3;
const S_WINDOW = 4;

const R_LIVING = 1;
const R_BEDROOM = 2;
const R_KITCHEN = 3;
const R_BATH = 4;
const R_BALCONY = 5;

function classifyRoomKind(
  comp: Component,
  roomMask: Uint8Array,
  aspectRatio: number,
  houseBounds: { minX: number; maxX: number; minY: number; maxY: number },
): VectorRoomKind {
  const counts = new Int32Array(6);
  for (const idx of comp.pixels) {
    const rc = roomMask[idx]!;
    if (rc >= 1 && rc <= 5) counts[rc]++;
  }
  let bestCls = 0;
  let bestCnt = 0;
  for (let c = 1; c <= 5; c++) {
    if (counts[c]! > bestCnt) {
      bestCnt = counts[c]!;
      bestCls = c;
    }
  }

  const rw = comp.maxX - comp.minX + 1;
  const rh = comp.maxY - comp.minY + 1;
  const relW = rw / Math.max(1, houseBounds.maxX - houseBounds.minX + 1);
  const relH = rh / Math.max(1, houseBounds.maxY - houseBounds.minY + 1);
  const ratio = Math.max((rw * aspectRatio) / Math.max(1, rh), rh / Math.max(1, rw * aspectRatio));

  if (bestCnt >= comp.pixels.length * 0.25) {
    if (bestCls === R_BALCONY || (ratio > 2.8 && Math.min(relW, relH) < 0.24)) return 'balcony';
    if (bestCls === R_BATH) return 'bath';
    if (bestCls === R_KITCHEN) return 'kitchen';
    if (bestCls === R_BEDROOM) return 'bedroom';
    if (bestCls === R_LIVING) return 'living';
  }

  // Fallback geometric heuristic when sketch has empty unlabelled boxes
  if (ratio > 2.8 && Math.min(relW, relH) < 0.24) return 'balcony';
  if (relW * relH < 0.12) return 'bath';
  if (relW * relH > 0.25) return 'living';
  return 'bedroom';
}

export function vectorizeFloorPlanMasks(
  structMask: Uint8Array,
  roomMask: Uint8Array,
  box: CropBox,
  size = 128,
  source: FloorPlanVectorSource = 'ai_photo',
): VectorizeResult {
  // 1) Restrict occupancy to inside padded letterbox region
  const occ = new Uint8Array(size * size);
  const xLo = Math.max(0, box.padX);
  const xHi = Math.min(size, box.padX + box.nw);
  const yLo = Math.max(0, box.padY);
  const yHi = Math.min(size, box.padY + box.nh);
  for (let y = yLo; y < yHi; y++) {
    for (let x = xLo; x < xHi; x++) {
      if (structMask[y * size + x] !== S_OUTSIDE) occ[y * size + x] = 1;
    }
  }

  const { components: houseComps } = findConnectedComponents(occ, size, (v) => v === 1, false);
  const mainHouse = houseComps[0];
  const minHousePixels = Math.max(180, Math.floor(box.nw * box.nh * 0.03));
  if (!mainHouse || mainHouse.area < minHousePixels) {
    return {
      plan: null,
      source,
      roomCount: 0,
      openingCount: 0,
      warning: '未识别出清晰的室内外轮廓，建议拍正草图或直接点击下方「屏幕手绘/选模板」快速创建。',
    };
  }

  // Keep only main footprint pixels
  const cleanOcc = new Uint8Array(size * size);
  for (const idx of mainHouse.pixels) cleanOcc[idx] = 1;
  const aspectRatio = box.origHeight > 0 ? Math.round((box.origWidth / box.origHeight) * 1000) / 1000 : 4 / 3;

  // Trace & simplify outer polygon
  let outline = traceOuterOutline(cleanOcc, size, box);
  if (outline.length < 3) {
    const p1 = gridToPct(mainHouse.minX, mainHouse.minY, box);
    const p2 = gridToPct(mainHouse.maxX + 1, mainHouse.maxY + 1, box);
    outline = [p1, { x: p2.x, y: p1.y }, p2, { x: p1.x, y: p2.y }];
  }

  // 2) Extract interior room blocks from S_INTERIOR inside mainHouse
  const interiorMask = new Uint8Array(size * size);
  for (const idx of mainHouse.pixels) {
    if (structMask[idx] === S_INTERIOR) interiorMask[idx] = 1;
  }
  const { components: roomComps } = findConnectedComponents(interiorMask, size, (v) => v === 1, false);
  const minRoomPx = Math.max(24, Math.floor(mainHouse.area * 0.018));

  const validRooms = roomComps.filter((c) => c.area >= minRoomPx).slice(0, MAX_VECTOR_ROOMS);
  const rawKinds = validRooms.map((comp) => classifyRoomKind(comp, roomMask, aspectRatio, mainHouse));

  // Promote largest bedroom to masterBed
  let masterIdx = -1;
  let maxBedArea = -1;
  for (let i = 0; i < validRooms.length; i++) {
    if (rawKinds[i] === 'bedroom' && validRooms[i]!.area > maxBedArea) {
      maxBedArea = validRooms[i]!.area;
      masterIdx = i;
    }
  }
  if (masterIdx >= 0) rawKinds[masterIdx] = 'masterBed';

  // Ensure at least 1 living room if none voted living
  if (!rawKinds.includes('living') && validRooms.length > 1) {
    const largestNonBed = validRooms.findIndex((_, idx) => rawKinds[idx] !== 'masterBed' && rawKinds[idx] !== 'bath' && rawKinds[idx] !== 'kitchen' && rawKinds[idx] !== 'balcony');
    if (largestNonBed >= 0) rawKinds[largestNonBed] = 'living';
  }

  const labelCounter: Partial<Record<VectorRoomKind, number>> = {};
  const rooms: VectorRoom[] = validRooms.map((comp, idx) => {
    const kind = rawKinds[idx]!;
    labelCounter[kind] = (labelCounter[kind] ?? 0) + 1;
    const n = labelCounter[kind]!;
    const baseName: Record<VectorRoomKind, string> = {
      living: '客厅',
      masterBed: '主卧',
      bedroom: '次卧',
      kitchen: '厨房',
      bath: '卫生间',
      study: '书房',
      balcony: '阳台',
    };
    const tl = gridToPct(comp.minX, comp.minY, box);
    const br = gridToPct(comp.maxX + 1, comp.maxY + 1, box);
    return {
      id: `ai_r_${idx + 1}`,
      kind,
      label: n > 1 && kind !== 'masterBed' ? `${baseName[kind]}${n}` : baseName[kind],
      x: tl.x,
      y: tl.y,
      width: Math.max(4, Math.round((br.x - tl.x) * 10) / 10),
      height: Math.max(4, Math.round((br.y - tl.y) * 10) / 10),
    };
  });

  // Sort rooms top-to-bottom, left-to-right for clean panel display
  rooms.sort((a, b) => (Math.abs(a.y - b.y) > 8 ? a.y - b.y : a.x - b.x));

  // 3) Extract openings (doors + windows)
  const isNearOutside = (cx: number, cy: number): boolean => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || nx >= size || ny < 0 || ny >= size) return true;
        if (cleanOcc[ny * size + nx] === 0) return true;
      }
    }
    return false;
  };

  const doorComps = findConnectedComponents(structMask, size, (v) => v === S_DOOR, true)
    .components.filter((c) => c.area >= 4 && c.minX >= xLo && c.maxX < xHi && c.minY >= yLo && c.maxY < yHi);
  const winComps = findConnectedComponents(structMask, size, (v) => v === S_WINDOW, true)
    .components.filter((c) => c.area >= 4 && c.minX >= xLo && c.maxX < xHi && c.minY >= yLo && c.maxY < yHi);

  const openings: VectorOpening[] = [];
  let assignedMainDoor = false;

  const toOpeningSeg = (comp: Component, kind: VectorOpeningKind, idx: number): VectorOpening => {
    const bw = comp.maxX - comp.minX + 1;
    const bh = comp.maxY - comp.minY + 1;
    let p1: VectorPoint;
    let p2: VectorPoint;
    if (bw >= bh) {
      const cy = (comp.minY + comp.maxY + 1) * 0.5;
      p1 = gridToPct(comp.minX, cy, box);
      p2 = gridToPct(comp.maxX + 1, cy, box);
    } else {
      const cx = (comp.minX + comp.maxX + 1) * 0.5;
      p1 = gridToPct(cx, comp.minY, box);
      p2 = gridToPct(cx, comp.maxY + 1, box);
    }
    return {
      id: `ai_op_${idx}`,
      kind,
      x1: p1.x,
      y1: p1.y,
      x2: p2.x,
      y2: p2.y,
    };
  };

  // Prioritize exterior doors to become mainDoor
  for (let i = 0; i < doorComps.length && openings.length < MAX_VECTOR_OPENINGS; i++) {
    const comp = doorComps[i]!;
    const cx = Math.round((comp.minX + comp.maxX) / 2);
    const cy = Math.round((comp.minY + comp.maxY) / 2);
    const span = Math.max(comp.maxX - comp.minX + 1, comp.maxY - comp.minY + 1);
    let kind: VectorOpeningKind = 'roomDoor';
    if (!assignedMainDoor && isNearOutside(cx, cy)) {
      kind = 'mainDoor';
      assignedMainDoor = true;
    } else if (span > Math.max(box.nw, box.nh) * 0.16) {
      kind = 'balconyDoor';
    }
    openings.push(toOpeningSeg(comp, kind, openings.length + 1));
  }

  for (let i = 0; i < winComps.length && openings.length < MAX_VECTOR_OPENINGS; i++) {
    openings.push(toOpeningSeg(winComps[i]!, 'window', openings.length + 1));
  }

  return {
    plan: {
      version: 1,
      source,
      aspectRatio,
      outline,
      rooms,
      openings,
    },
    source,
    roomCount: rooms.length,
    openingCount: openings.length,
  };
}
