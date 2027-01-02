import { mountainAt, mountainTrigram } from '../../../systems/compass';
import { EARTH_BY_LUOSHU_DIR } from '../../../systems/xuankong/rules';
import type { PalaceViewModel, ResidentAnalysis, WorkbenchSnapshot } from './fengshui-engine';
import type { FloorMarkerDiagnosis } from './fengshui-report';
import { diagnoseMarkerInPalace } from './fengshui-diagnosis';
import { floorPlanCompassRotation } from './floor-plan-layout';
import {
  getVectorRoomMeta,
  type FloorPlanMarker,
  type FloorPlanVectorPlan,
  type HouseProfile,
  type VectorRoom,
} from './fengshui-store';
import {
  CORNER_GUA_GUIDE,
  GRID_RES,
  aspectDist,
  buildOccupancyGrid,
  detectFloorPlanHazards,
  openingMidpoint,
  type SightlineHazard,
} from './floor-plan-geometry-primitives';
import { bearingToEightDirection } from './house-direction';

export type { SightlineHazard };
export type MissingCornerSeverity = 'complete' | 'mild' | 'severe';

export interface MissingCornerReport {
  direction: string;
  trigram: string;
  gridCol: number;
  gridRow: number;
  missingPct: number;
  severity: MissingCornerSeverity;
  highlightRect: { x: number; y: number; width: number; height: number };
  impact: string;
  remedy: string;
}

export interface VectorRoomDiagnosis {
  room: VectorRoom;
  kindLabel: string;
  direction: string;
  mountain: string;
  trigram: string;
  areaPct: number;
  status: '宜' | '平' | '慎';
  summary: string;
  assignedResidentName?: string;
  residentMatchLabel?: string;
  recommendedResidentName?: string;
}

export interface FloorPlanGeometryReport {
  centroidX: number;
  centroidY: number;
  taijiOffsetPct: number;
  taijiAligned: boolean;
  occupancyPct: number;
  completenessPct: number;
  bounds: { x: number; y: number; width: number; height: number };
  missingCorners: MissingCornerReport[];
  severeOrMildMissing: MissingCornerReport[];
  hazards: SightlineHazard[];
  roomDiagnoses: VectorRoomDiagnosis[];
}

function evaluateBedroomForResident(
  room: VectorRoom,
  direction: string,
  palace: PalaceViewModel,
  residentAnalyses: readonly ResidentAnalysis[],
): { assignedResidentName?: string; residentMatchLabel?: string; recommendedResidentName?: string; note: string } {
  const isSleepRoom = room.kind === 'masterBed' || room.kind === 'bedroom';
  if (!isSleepRoom || !residentAnalyses.length) return { note: '' };

  const assigned = room.residentId
    ? residentAnalyses.find((r) => r.member.id === room.residentId)
    : undefined;
  const best = [...residentAnalyses].sort((a, b) => {
    const score = (res: ResidentAnalysis) => {
      const match = res.luckyDirections.find((d) => d.direction === direction);
      if (match?.label === '生气') return 4;
      if (match?.label === '延年') return 3;
      if (match?.label === '天医') return 2;
      if (match?.label === '伏位') return 1;
      return 0;
    };
    return score(b) - score(a);
  })[0];

  const luckySet = new Set(['生气', '延年', '天医', '伏位']);
  if (assigned) {
    const lucky = assigned.luckyDirections.find((d) => d.direction === direction);
    const matchLabel = lucky && luckySet.has(lucky.label) ? `合${assigned.member.name}·${lucky.label}` : `与${assigned.member.name}命卦相冲`;
    return {
      assignedResidentName: assigned.member.name,
      residentMatchLabel: matchLabel,
      ...(best ? { recommendedResidentName: best.member.name } : {}),
      note: lucky
        ? `已分配给${assigned.member.name}，正值本人${lucky.label}吉位。`
        : `已分配给${assigned.member.name}，此方与本人命卦不合，建议换房或床头朝${assigned.bestSleepDir}。`,
    };
  }

  const bestDirMatch = best?.luckyDirections.find((d) => d.direction === direction);
  return {
    ...(best && bestDirMatch ? { recommendedResidentName: best.member.name } : {}),
    note: best && bestDirMatch
      ? `推荐${best.member.name}居住（${bestDirMatch.label}吉位）。`
      : palace.bazhai?.mingLabel
        ? `适合作为次卧或按床头吉方微调。`
        : '',
  };
}

export function analyzeFloorPlanGeometry(
  profile: HouseProfile,
  snapshot: WorkbenchSnapshot,
): FloorPlanGeometryReport | null {
  const fp = profile.floorPlan;
  const plan = fp.vectorPlan;
  if (!plan) return null;

  const { grid, count } = buildOccupancyGrid(plan);
  if (count < 4) return null;

  const aspectRatio = plan.aspectRatio > 0 ? plan.aspectRatio : 4 / 3;
  let sumX = 0;
  let sumY = 0;
  let minGx = GRID_RES;
  let maxGx = -1;
  let minGy = GRID_RES;
  let maxGy = -1;

  for (let gy = 0; gy < GRID_RES; gy++) {
    for (let gx = 0; gx < GRID_RES; gx++) {
      if (!grid[gy * GRID_RES + gx]) continue;
      sumX += gx + 0.5;
      sumY += gy + 0.5;
      if (gx < minGx) minGx = gx;
      if (gx > maxGx) maxGx = gx;
      if (gy < minGy) minGy = gy;
      if (gy > maxGy) maxGy = gy;
    }
  }

  const centroidX = Math.round((sumX / count) * 10) / 10;
  const centroidY = Math.round((sumY / count) * 10) / 10;
  const taijiOffsetPct = Math.round(aspectDist({ x: centroidX, y: centroidY }, { x: fp.compassCenterX, y: fp.compassCenterY }, aspectRatio) * 10) / 10;
  const taijiAligned = taijiOffsetPct <= 3.5;

  const boxW = Math.max(1, maxGx - minGx + 1);
  const boxH = Math.max(1, maxGy - minGy + 1);
  const bounds = { x: minGx, y: minGy, width: boxW, height: boxH };
  const completenessPct = Math.round((count / (boxW * boxH)) * 1000) / 10;

  const rotation = floorPlanCompassRotation(fp);
  const missingCorners: MissingCornerReport[] = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      if (row === 1 && col === 1) continue;
      const rx0 = minGx + (col * boxW) / 3;
      const rx1 = minGx + ((col + 1) * boxW) / 3;
      const ry0 = minGy + (row * boxH) / 3;
      const ry1 = minGy + ((row + 1) * boxH) / 3;

      const xStart = Math.max(0, Math.floor(rx0));
      const xEnd = Math.min(GRID_RES, Math.ceil(rx1));
      const yStart = Math.max(0, Math.floor(ry0));
      const yEnd = Math.min(GRID_RES, Math.ceil(ry1));

      let cellTotal = 0;
      let cellOcc = 0;
      for (let gy = yStart; gy < yEnd; gy++) {
        const cy = gy + 0.5;
        if (cy < ry0 || cy > ry1) continue;
        for (let gx = xStart; gx < xEnd; gx++) {
          const cx = gx + 0.5;
          if (cx < rx0 || cx > rx1) continue;
          cellTotal++;
          if (grid[gy * GRID_RES + gx]) cellOcc++;
        }
      }

      const missingPct = cellTotal > 0 ? Math.round(((cellTotal - cellOcc) / cellTotal) * 1000) / 10 : 0;
      // 直接按规范 3×3 九宫格偏移映射到八方基础角，避免细长户型外接框长宽比挤压导致四隅丢失/方位重复。
      const angle = (Math.atan2(col - 1, -(row - 1)) * 180) / Math.PI;
      const bearing = (((angle - rotation) % 360) + 360) % 360;
      const direction = fp.topDirection === 'unknown' ? '待定' : bearingToEightDirection(bearing);
      const guide = CORNER_GUA_GUIDE[direction] ?? { trigram: '—', impact: '对应方位气场弱', remedy: '请先选择图纸上方朝向后查看化解建议。' };
      const severity: MissingCornerSeverity = missingPct >= 33 ? 'severe' : missingPct >= 15 ? 'mild' : 'complete';

      missingCorners.push({
        direction,
        trigram: guide.trigram,
        gridCol: col,
        gridRow: row,
        missingPct,
        severity,
        highlightRect: {
          x: Math.round(rx0 * 10) / 10,
          y: Math.round(ry0 * 10) / 10,
          width: Math.round((rx1 - rx0) * 10) / 10,
          height: Math.round((ry1 - ry0) * 10) / 10,
        },
        impact: guide.impact,
        remedy: guide.remedy,
      });
    }
  }

  missingCorners.sort((a, b) => b.missingPct - a.missingPct);
  const severeOrMildMissing = missingCorners.filter((item) => item.severity !== 'complete');

  const hazards = detectFloorPlanHazards(plan, grid, centroidX, centroidY, bounds, aspectRatio);
  const houseDiag = Math.hypot(boxW, boxH / aspectRatio);

  // Room diagnoses mapped around compass center when calibrated (aligned with marker evaluations)
  const originX = Number.isFinite(fp.compassCenterX) ? fp.compassCenterX : centroidX;
  const originY = Number.isFinite(fp.compassCenterY) ? fp.compassCenterY : centroidY;
  const palaces = new Map(snapshot.palaces.map((palace) => [palace.earth, palace]));
  const totalRoomArea = plan.rooms.reduce((sum, r) => sum + r.width * r.height, 0) || count;
  const centerR = Math.max(8, houseDiag * 0.13);

  const roomDiagnoses: VectorRoomDiagnosis[] = plan.rooms.map((room) => {
    const meta = getVectorRoomMeta(room.kind);
    const rx = room.x + room.width / 2;
    const ry = room.y + room.height / 2;
    const areaPct = Math.round(((room.width * room.height) / Math.max(totalRoomArea, count)) * 1000) / 10;

    if (fp.topDirection === 'unknown') {
      return {
        room,
        kindLabel: meta.label,
        direction: '待定',
        mountain: '—',
        trigram: '—',
        areaPct,
        status: '平',
        summary: '请先选择「图纸上方朝向」以计算房间落宫与吉凶。',
      };
    }

    const dx = rx - originX;
    const dy = (ry - originY) / aspectRatio;
    const dist = Math.hypot(dx, dy);

    if (dist <= centerR && room.kind !== 'balcony') {
      const diag = diagnoseMarkerInPalace(meta.markerKind, palaces.get(5)!, true);
      return {
        room,
        kindLabel: meta.label,
        direction: '中宫',
        mountain: '中',
        trigram: '中',
        areaPct,
        ...diag,
      };
    }

    const angle = (Math.atan2(dx, -dy) * 180) / Math.PI;
    const bearing = (((angle - rotation) % 360) + 360) % 360;
    const mountain = mountainAt(bearing).mountain!;
    const direction = bearingToEightDirection(bearing);
    const palace = palaces.get(EARTH_BY_LUOSHU_DIR[direction] ?? 5) ?? snapshot.palaces[4]!;
    const diag = diagnoseMarkerInPalace(meta.markerKind, palace, false);
    const residentExtra = evaluateBedroomForResident(room, direction, palace, snapshot.residentAnalyses);

    return {
      room,
      kindLabel: meta.label,
      direction,
      mountain,
      trigram: mountainTrigram(mountain)!,
      areaPct,
      status: diag.status,
      summary: residentExtra.note ? `${diag.summary} ${residentExtra.note}` : diag.summary,
      ...(residentExtra.assignedResidentName ? { assignedResidentName: residentExtra.assignedResidentName } : {}),
      ...(residentExtra.residentMatchLabel ? { residentMatchLabel: residentExtra.residentMatchLabel } : {}),
      ...(residentExtra.recommendedResidentName ? { recommendedResidentName: residentExtra.recommendedResidentName } : {}),
    };
  });

  return {
    centroidX,
    centroidY,
    taijiOffsetPct,
    taijiAligned,
    occupancyPct: Math.round((count / (GRID_RES * GRID_RES)) * 1000) / 10,
    completenessPct,
    bounds,
    missingCorners,
    severeOrMildMissing,
    hazards,
    roomDiagnoses,
  };
}

export function vectorPlanToMarkers(plan: FloorPlanVectorPlan): FloorPlanMarker[] {
  const markers: FloorPlanMarker[] = [];
  const mainDoor = plan.openings.find((op) => op.kind === 'mainDoor');
  if (mainDoor) {
    const mid = openingMidpoint(mainDoor);
    markers.push({
      id: `mk_vec_${mainDoor.id}`,
      kind: 'door',
      label: '大门入户',
      x: Math.min(97, Math.max(3, Math.round(mid.x * 100) / 100)),
      y: Math.min(97, Math.max(3, Math.round(mid.y * 100) / 100)),
    });
  }
  for (const room of plan.rooms) {
    if (room.kind === 'balcony') continue;
    const meta = getVectorRoomMeta(room.kind);
    markers.push({
      id: `mk_vec_${room.id}`,
      kind: meta.markerKind,
      label: room.label,
      x: Math.min(97, Math.max(3, Math.round((room.x + room.width / 2) * 100) / 100)),
      y: Math.min(97, Math.max(3, Math.round((room.y + room.height / 2) * 100) / 100)),
    });
  }
  return markers;
}

export function formatGeometryPromptLines(report: FloorPlanGeometryReport): string[] {
  const lines: string[] = [
    '【户型形峦几何体检】',
    `- 几何太极点：(${report.centroidX.toFixed(1)}%, ${report.centroidY.toFixed(1)}%)｜方正完整度 ${report.completenessPct.toFixed(1)}%｜罗盘中心偏差 ${report.taijiOffsetPct.toFixed(1)}%${report.taijiAligned ? '（已对齐）' : '（建议校准对齐）'}`,
  ];
  if (report.severeOrMildMissing.length > 0) {
    for (const item of report.severeOrMildMissing) {
      const level = item.severity === 'severe' ? '明显缺角' : '轻微凹缺';
      lines.push(`- ${item.direction}（${item.trigram}宫）${level}约 ${item.missingPct.toFixed(0)}%：影响「${item.impact}」；建议：${item.remedy}`);
    }
  } else {
    lines.push('- 八方轮廓：户型整体方正饱满，未检出明显缺角。');
  }
  if (report.hazards.length > 0) {
    for (const hz of report.hazards) {
      lines.push(`- 动线冲煞【${hz.title}】：${hz.advice}`);
    }
  } else {
    lines.push('- 动线与门窗：未检出直穿穿堂煞、厨卫压中或门冲。');
  }
  for (const r of report.roomDiagnoses) {
    const loc = r.mountain === '中' ? '房子中心' : `${r.direction}（${r.mountain}山）`;
    const who = r.assignedResidentName
      ? `｜已指派 ${r.assignedResidentName}（${r.residentMatchLabel ?? ''}）`
      : r.recommendedResidentName
        ? `｜建议 ${r.recommendedResidentName}`
        : '';
    lines.push(`- 空间「${r.room.label}」（${r.kindLabel}·约占${r.areaPct.toFixed(0)}%）：落${loc}${who} → ［${r.status}］${r.summary}`);
  }
  return lines;
}

export type { FloorMarkerDiagnosis };
