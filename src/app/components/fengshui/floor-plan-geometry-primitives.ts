import type { FloorPlanVectorPlan, VectorOpening, VectorPoint, VectorRoom } from './fengshui-store';

export interface SightlineHazard {
  id: string;
  kind: 'chuantang' | 'door_clash' | 'center_wet';
  title: string;
  severity: 'warn' | 'mild';
  advice: string;
  from: VectorPoint;
  to?: VectorPoint;
}

export const GRID_RES = 100;

export const CORNER_GUA_GUIDE: Record<string, { trigram: string; impact: string; remedy: string }> = {
  西北: { trigram: '乾', impact: '主男主人/长辈运、事业决断与头部呼吸', remedy: '此方位宜整洁明亮，可摆金属/圆润陶瓷摆件或暖色落地灯补气。' },
  西南: { trigram: '坤', impact: '主女主人/母亲运、家宅和顺与脾胃健康', remedy: '可在邻近西南侧放陶瓷花瓶、黄玉或暖黄灯光稳固土气。' },
  正东: { trigram: '震', impact: '主长子运、行动力与肝胆筋骨', remedy: '宜在东侧墙边点缀长青绿植或木质书架生发木气。' },
  东: { trigram: '震', impact: '主长子运、行动力与肝胆筋骨', remedy: '宜在东侧墙边点缀长青绿植或木质书架生发木气。' },
  东南: { trigram: '巽', impact: '主长女运、文昌学业与人缘财运', remedy: '可用阔叶绿植、文昌竹或淡绿色装饰补足柔木气场。' },
  正北: { trigram: '坎', impact: '主中男运、偏财贵人与肾泌尿系统', remedy: '适合保持北侧通道清透，放置小型鱼缸、水景画或蓝灰软装。' },
  北: { trigram: '坎', impact: '主中男运、偏财贵人与肾泌尿系统', remedy: '适合保持北侧通道清透，放置小型鱼缸、水景画或蓝灰软装。' },
  正南: { trigram: '离', impact: '主中女运、名望喜庆与心眼精力', remedy: '可在靠南墙面用暖光照明、红棕色挂画或木制饰品助旺火气。' },
  南: { trigram: '离', impact: '主中女运、名望喜庆与心眼精力', remedy: '可在靠南墙面用暖光照明、红棕色挂画或木制饰品助旺火气。' },
  东北: { trigram: '艮', impact: '主少男/幼子运、蓄财置业与肠胃', remedy: '适合在东北方摆设泰山石/陶罐或整洁收纳柜以聚实土气。' },
  正西: { trigram: '兑', impact: '主少女/幼女运、口才人际与肺呼吸道', remedy: '可点缀白/银色金属相框或圆润玉石摆件，保持清爽。' },
  西: { trigram: '兑', impact: '主少女/幼女运、口才人际与肺呼吸道', remedy: '可点缀白/银色金属相框或圆润玉石摆件，保持清爽。' },
};

export function pointInPolygon(x: number, y: number, poly: readonly VectorPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]!.x;
    const yi = poly[i]!.y;
    const xj = poly[j]!.x;
    const yj = poly[j]!.y;
    const intersect = (yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function buildOccupancyGrid(plan: FloorPlanVectorPlan): { grid: Uint8Array; count: number } {
  const grid = new Uint8Array(GRID_RES * GRID_RES);
  const hasOutline = plan.outline.length >= 3;
  let count = 0;

  for (let gy = 0; gy < GRID_RES; gy++) {
    const py = gy + 0.5;
    for (let gx = 0; gx < GRID_RES; gx++) {
      const px = gx + 0.5;
      let occupied = hasOutline && pointInPolygon(px, py, plan.outline);
      if (!occupied && plan.rooms.length > 0) {
        for (const room of plan.rooms) {
          if (px >= room.x && px <= room.x + room.width && py >= room.y && py <= room.y + room.height) {
            occupied = true;
            break;
          }
        }
      }
      if (occupied) {
        grid[gy * GRID_RES + gx] = 1;
        count++;
      }
    }
  }
  return { grid, count };
}

export function aspectDist(a: VectorPoint, b: VectorPoint, aspectRatio: number): number {
  const dx = a.x - b.x;
  const dy = (a.y - b.y) / aspectRatio;
  return Math.hypot(dx, dy);
}

export function openingMidpoint(opening: VectorOpening): VectorPoint {
  return { x: (opening.x1 + opening.x2) / 2, y: (opening.y1 + opening.y2) / 2 };
}

export function distancePointToSegment(p: VectorPoint, a: VectorPoint, b: VectorPoint): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-6) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq));
  return Math.hypot(p.x - (a.x + t * abx), p.y - (a.y + t * aby));
}

export function segmentsIntersect(a1: VectorPoint, a2: VectorPoint, b1: VectorPoint, b2: VectorPoint): VectorPoint | null {
  const d1x = a2.x - a1.x;
  const d1y = a2.y - a1.y;
  const d2x = b2.x - b1.x;
  const d2y = b2.y - b1.y;
  const denom = d1x * d2y - d1y * d2x;
  if (Math.abs(denom) < 1e-6) return null;
  const t = ((b1.x - a1.x) * d2y - (b1.y - a1.y) * d2x) / denom;
  const u = ((b1.x - a1.x) * d1y - (b1.y - a1.y) * d1x) / denom;
  if (t > 0.04 && t < 0.96 && u >= 0 && u <= 1) {
    return { x: a1.x + t * d1x, y: a1.y + t * d1y };
  }
  return null;
}

export function roomWallSegments(room: VectorRoom): Array<[VectorPoint, VectorPoint]> {
  const x1 = room.x;
  const y1 = room.y;
  const x2 = room.x + room.width;
  const y2 = room.y + room.height;
  return [
    [{ x: x1, y: y1 }, { x: x2, y: y1 }],
    [{ x: x2, y: y1 }, { x: x2, y: y2 }],
    [{ x: x2, y: y2 }, { x: x1, y: y2 }],
    [{ x: x1, y: y2 }, { x: x1, y: y1 }],
  ];
}

export function isSightlineBlockedBySolidWall(
  from: VectorPoint,
  to: VectorPoint,
  plan: FloorPlanVectorPlan,
  grid: Uint8Array,
): boolean {
  const steps = 18;
  let outsideCount = 0;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = from.x + (to.x - from.x) * t;
    const y = from.y + (to.y - from.y) * t;
    const gx = Math.min(GRID_RES - 1, Math.max(0, Math.floor(x)));
    const gy = Math.min(GRID_RES - 1, Math.max(0, Math.floor(y)));
    if (!grid[gy * GRID_RES + gx]) outsideCount++;
  }
  if (outsideCount > 3) return true;

  const solidRooms = plan.rooms.filter((r) => r.kind !== 'living' && r.kind !== 'balcony');
  for (const room of solidRooms) {
    for (const [wa, wb] of roomWallSegments(room)) {
      const hit = segmentsIntersect(from, to, wa, wb);
      if (!hit) continue;
      const nearEnd = Math.hypot(hit.x - from.x, hit.y - from.y) < 3.2 || Math.hypot(hit.x - to.x, hit.y - to.y) < 3.2;
      if (nearEnd) continue;
      const passesOpening = plan.openings.some(
        (op) => distancePointToSegment(hit, { x: op.x1, y: op.y1 }, { x: op.x2, y: op.y2 }) <= 3.6,
      );
      if (!passesOpening) return true;
    }
  }
  return false;
}

export function perpendicularDistanceToOpeningLine(
  p: VectorPoint,
  opening: VectorOpening,
  aspectRatio = 1,
): number {
  const ar = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1;
  const dx = opening.x2 - opening.x1;
  const dy = (opening.y2 - opening.y1) / ar;
  const px = p.x - opening.x1;
  const py = (p.y - opening.y1) / ar;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return Math.hypot(px, py);
  return Math.abs(dx * py - px * dy) / len;
}

export function findOpeningRooms(opening: VectorOpening, rooms: readonly VectorRoom[]): VectorRoom[] {
  const mid = openingMidpoint(opening);
  const touched: VectorRoom[] = [];
  for (const room of rooms) {
    for (const [wa, wb] of roomWallSegments(room)) {
      if (distancePointToSegment(mid, wa, wb) <= 3.8) {
        touched.push(room);
        break;
      }
    }
  }
  return touched;
}

export function pickEnclosedTargetRoom(rooms: readonly VectorRoom[]): VectorRoom | undefined {
  return rooms.find((r) => r.kind !== 'living' && r.kind !== 'balcony') ?? rooms[0];
}

export function angleMatchesFacing(
  fromOp: VectorOpening,
  targetPt: VectorPoint,
  aspectRatio = 1,
): boolean {
  const ar = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1;
  const mid = openingMidpoint(fromOp);
  const dx = fromOp.x2 - fromOp.x1;
  const dy = (fromOp.y2 - fromOp.y1) / ar;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return true;
  const nx = -dy / len;
  const ny = dx / len;
  const vx = targetPt.x - mid.x;
  const vy = (targetPt.y - mid.y) / ar;
  const vlen = Math.hypot(vx, vy);
  if (vlen < 1e-4) return false;
  return Math.abs((vx * nx + vy * ny) / vlen) >= 0.68;
}

export function detectFloorPlanHazards(
  plan: FloorPlanVectorPlan,
  grid: Uint8Array,
  centroidX: number,
  centroidY: number,
  bounds: { width: number; height: number },
  aspectRatio: number,
): SightlineHazard[] {
  const hazards: SightlineHazard[] = [];
  const mainDoors = plan.openings.filter((op) => op.kind === 'mainDoor');
  const exteriorLights = plan.openings.filter((op) => op.kind === 'window' || op.kind === 'balconyDoor');

  for (const door of mainDoors) {
    const p1 = openingMidpoint(door);
    for (const light of exteriorLights) {
      const p2 = openingMidpoint(light);
      if (aspectDist(p1, p2, aspectRatio) < 22) continue;
      if (perpendicularDistanceToOpeningLine(p2, door, aspectRatio) < 18) continue;
      if (!angleMatchesFacing(door, p2, aspectRatio)) continue;
      if (!isSightlineBlockedBySolidWall(p1, p2, plan, grid)) {
        hazards.push({
          id: `hz_ct_${door.id}_${light.id}`,
          kind: 'chuantang',
          title: `穿堂直通（入户大门 → ${light.kind === 'balconyDoor' ? '阳台门' : '外窗'}）`,
          severity: 'warn',
          advice: '进门气流直穿出户不利聚气，建议在玄关设屏风、镂空柜或加厚窗帘缓冲。',
          from: p1,
          to: p2,
        });
        break;
      }
    }
  }

  const houseDiag = Math.hypot(bounds.width, bounds.height / aspectRatio);
  const centerRadius = Math.max(9, houseDiag * 0.13);
  for (const room of plan.rooms) {
    if (room.kind !== 'bath' && room.kind !== 'kitchen') continue;
    const insideRoom =
      centroidX >= room.x &&
      centroidX <= room.x + room.width &&
      centroidY >= room.y &&
      centroidY <= room.y + room.height;
    const roomCenter = { x: room.x + room.width / 2, y: room.y + room.height / 2 };
    const nearCenter = aspectDist({ x: centroidX, y: centroidY }, roomCenter, aspectRatio) <= centerRadius;
    if (insideRoom || nearCenter) {
      hazards.push({
        id: `hz_mid_${room.id}`,
        kind: 'center_wet',
        title: `${room.label}压太极中宫`,
        severity: 'warn',
        advice: '厨卫落在宅心容易扰动中气，平时务必保持排风干燥、随手关门并减少堆杂。',
        from: roomCenter,
      });
    }
  }

  const doorsWithRoom = plan.openings
    .filter((op) => op.kind === 'roomDoor' || op.kind === 'mainDoor')
    .map((op) => ({ op, mid: openingMidpoint(op), room: pickEnclosedTargetRoom(findOpeningRooms(op, plan.rooms)) }));

  for (const main of mainDoors) {
    const p1 = openingMidpoint(main);
    for (const item of doorsWithRoom) {
      if (item.op.id === main.id || !item.room) continue;
      if (item.room.kind !== 'bath' && item.room.kind !== 'kitchen' && item.room.kind !== 'masterBed') continue;
      const dist = aspectDist(p1, item.mid, aspectRatio);
      if (dist < 10 || dist > 55) continue;
      if (!angleMatchesFacing(main, item.mid, aspectRatio)) continue;
      if (isSightlineBlockedBySolidWall(p1, item.mid, plan, grid)) continue;
      const label =
        item.room.kind === 'bath'
          ? '大门直冲卫生间门'
          : item.room.kind === 'kitchen'
            ? '开门直见厨房门/灶区'
            : '大门直冲卧室门';
      hazards.push({
        id: `hz_dc_${main.id}_${item.op.id}`,
        kind: 'door_clash',
        title: label,
        severity: item.room.kind === 'bath' ? 'warn' : 'mild',
        advice: '建议常关内门，或加挂门帘、摆设玄关绿植/软隔断缓冲直线对冲。',
        from: p1,
        to: item.mid,
      });
    }
  }

  const roomDoorItems = doorsWithRoom.filter((d) => d.op.kind === 'roomDoor' && d.room);
  for (let i = 0; i < roomDoorItems.length; i++) {
    for (let j = i + 1; j < roomDoorItems.length; j++) {
      const a = roomDoorItems[i]!;
      const b = roomDoorItems[j]!;
      if (a.room!.id === b.room!.id) continue;
      const kinds = new Set([a.room!.kind, b.room!.kind]);
      const isWaterFire = kinds.has('bath') && kinds.has('kitchen');
      const isBedClash =
        (a.room!.kind === 'masterBed' || a.room!.kind === 'bedroom') &&
        (b.room!.kind === 'masterBed' || b.room!.kind === 'bedroom');
      if (!isWaterFire && !isBedClash) continue;
      if (aspectDist(a.mid, b.mid, aspectRatio) > 26) continue;
      if (!angleMatchesFacing(a.op, b.mid, aspectRatio) || !angleMatchesFacing(b.op, a.mid, aspectRatio)) continue;
      if (isSightlineBlockedBySolidWall(a.mid, b.mid, plan, grid)) continue;
      hazards.push({
        id: `hz_rr_${a.op.id}_${b.op.id}`,
        kind: 'door_clash',
        title: isWaterFire ? '厨卫门正对（水火相冲）' : `${a.room!.label}与${b.room!.label}门对门`,
        severity: isWaterFire ? 'warn' : 'mild',
        advice: isWaterFire ? '两门错开使用或挂半帘，卫生间常关门并保持干爽。' : '卧室门正对易口角分心，可在门上挂过膝布帘或摆小绿植化解。',
        from: a.mid,
        to: b.mid,
      });
    }
  }

  return hazards;
}
