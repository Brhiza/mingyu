import type * as React from 'react';
import { createClientId } from '../../../lib/client-id';
import {
  analyzeFloorPlanGeometry,
  vectorPlanToMarkers,
  type FloorPlanGeometryReport,
} from './floor-plan-geometry';
import {
  buildComprehensiveFengShuiPrompt,
  computeAnnualFengShuiSha,
  evaluateFloorPlanMarkers,
  type WorkbenchSnapshot,
} from './fengshui-engine';
import {
  FLOOR_MARKER_META,
  MAX_FLOOR_PLAN_MARKERS,
  MAX_VECTOR_OPENINGS,
  MAX_VECTOR_ROOMS,
  clampNumber,
  createTemplateVectorPlan,
  type FloorMarkerKind,
  type FloorPlanMarker,
  type FloorPlanTemplateKey,
  type FloorPlanVectorPlan,
  type HouseProfile,
} from './fengshui-store';
import { loadHtmlImage } from './floor-plan-images';

const COMPASS_CLONE_MARKER = Symbol.for('mingyu.floorPlan.compassSvgClone');

export type VectorPlanLimitCheck =
  | { allowed: true }
  | { allowed: false; message: string; rejectedId?: string };

export function buildAutoInitVectorPlanPatch(
  fp: HouseProfile['floorPlan'],
): { patch: Partial<HouseProfile['floorPlan']>; message: string } | null {
  if (!fp.vectorPlan) {
    const aspectRatio =
      fp.imageWidth > 0 && fp.imageHeight > 0
        ? Math.min(3, Math.max(0.35, Math.round((fp.imageWidth / fp.imageHeight) * 1000) / 1000))
        : 4 / 3;
    return {
      patch: {
        vectorPlan: { ...createTemplateVectorPlan('blank'), aspectRatio },
        showVectorLayer: true,
        topDirection: fp.topDirection === 'unknown' ? 'north' : fp.topDirection,
      },
      message: '已自动创建空白手绘图层，可在图上框画房间或点击墙面加门窗。',
    };
  }
  if (fp.showVectorLayer === false) {
    return {
      patch: { showVectorLayer: true },
      message: '已开启矢量编辑图层，可继续画房间或加门窗。',
    };
  }
  return null;
}

export function guardVectorPlanLimits(
  prevPlan: FloorPlanVectorPlan | undefined,
  nextPlan: FloorPlanVectorPlan,
): VectorPlanLimitCheck {
  if (!prevPlan) return { allowed: true };
  if (prevPlan.rooms.length >= MAX_VECTOR_ROOMS && nextPlan.rooms.length === MAX_VECTOR_ROOMS) {
    const prevIds = new Set(prevPlan.rooms.map((r) => r.id));
    const nextIds = new Set(nextPlan.rooms.map((r) => r.id));
    const added = nextPlan.rooms.filter((r) => !prevIds.has(r.id));
    const removed = prevPlan.rooms.filter((r) => !nextIds.has(r.id));
    const lastPrev = prevPlan.rooms[MAX_VECTOR_ROOMS - 1];
    if (added.length === 1 && removed.length === 1 && removed[0]?.id === lastPrev?.id) {
      return {
        allowed: false,
        message: `户型图最多可添加 ${MAX_VECTOR_ROOMS} 个房间，请先删除一个房间再继续添加。`,
        rejectedId: added[0]!.id,
      };
    }
  }
  if (prevPlan.openings.length >= MAX_VECTOR_OPENINGS && nextPlan.openings.length === MAX_VECTOR_OPENINGS) {
    const prevIds = new Set(prevPlan.openings.map((o) => o.id));
    const nextIds = new Set(nextPlan.openings.map((o) => o.id));
    const added = nextPlan.openings.filter((o) => !prevIds.has(o.id));
    const removed = prevPlan.openings.filter((o) => !nextIds.has(o.id));
    const lastPrev = prevPlan.openings[MAX_VECTOR_OPENINGS - 1];
    if (added.length === 1 && removed.length === 1 && removed[0]?.id === lastPrev?.id) {
      return {
        allowed: false,
        message: `户型图最多可添加 ${MAX_VECTOR_OPENINGS} 处门窗，请先删除一处门窗再继续添加。`,
        rejectedId: added[0]!.id,
      };
    }
  }
  return { allowed: true };
}

export type MarkerEvalEntry = ReturnType<typeof evaluateFloorPlanMarkers>[number];

export interface StagePointPct {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function getStagePointPct(
  stageEl: HTMLDivElement | null,
  clientX: number,
  clientY: number,
): StagePointPct | undefined {
  const rect = stageEl?.getBoundingClientRect();
  if (!rect?.width || !rect.height) return undefined;
  return {
    x: ((clientX - rect.left) / rect.width) * 100,
    y: ((clientY - rect.top) / rect.height) * 100,
    width: rect.width,
    height: rect.height,
  };
}

export function buildPlacedFloorMarker(
  kind: FloorMarkerKind,
  x: number,
  y: number,
): FloorPlanMarker {
  const { label } = FLOOR_MARKER_META.find((item) => item.kind === kind)!;
  return {
    id: createClientId('mk'),
    kind,
    label,
    x: clampNumber(x, 50, 3, 97),
    y: clampNumber(y, 50, 3, 97),
  };
}

export function buildCompassMovePatch(
  point: StagePointPct,
  renderedCompassSize: number,
): Partial<HouseProfile['floorPlan']> {
  const halfX = (renderedCompassSize / point.width) * 50;
  const halfY = (renderedCompassSize / point.height) * 50;
  return {
    compassCenterX: clampNumber(point.x, 50, halfX, 100 - halfX),
    compassCenterY: clampNumber(point.y, 50, halfY, 100 - halfY),
  };
}

export function buildFloorPlanStageStyle(
  hasImage: boolean,
  fp: HouseProfile['floorPlan'],
): React.CSSProperties {
  const aspectRatio = hasImage
    ? `${fp.imageWidth} / ${fp.imageHeight}`
    : `${fp.vectorPlan?.aspectRatio ?? 4 / 3}`;
  return {
    aspectRatio,
    ...(!hasImage
      ? {
          backgroundImage:
            'linear-gradient(to right, rgba(120,113,108,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(120,113,108,0.12) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }
      : {}),
  };
}

export function buildCompassOverlayStyle(
  fp: HouseProfile['floorPlan'],
  renderedCompassSize: number,
  compassRotation: number,
): React.CSSProperties {
  return {
    left: `${fp.compassCenterX}%`,
    top: `${fp.compassCenterY}%`,
    width: `${renderedCompassSize}px`,
    opacity: fp.compassOpacity / 100,
    transform: `translate(-50%, -50%) rotate(${compassRotation}deg)`,
  };
}

export function buildTemplateApplyResult(
  key: FloorPlanTemplateKey,
  topDirection: HouseProfile['floorPlan']['topDirection'],
): { patch: Partial<HouseProfile['floorPlan']>; message: string } {
  return {
    patch: {
      vectorPlan: createTemplateVectorPlan(key),
      showVectorLayer: true,
      topDirection: topDirection === 'unknown' ? 'north' : topDirection,
    },
    message:
      key === 'blank'
        ? '已开启自由手绘模式，请在画布中直接框画房间。'
        : '已载入速画模板，可拖动调整大小、改房型与加门窗。',
  };
}

export function buildAlignTaijiResult(report: FloorPlanGeometryReport): {
  patch: Partial<HouseProfile['floorPlan']>;
  message: string;
} {
  return {
    patch: { compassCenterX: report.centroidX, compassCenterY: report.centroidY },
    message: `罗盘中心已对齐几何太极点 (${report.centroidX.toFixed(1)}%, ${report.centroidY.toFixed(1)}%)。`,
  };
}

export function buildVectorSyncMarkersResult(vectorPlan: FloorPlanVectorPlan): {
  patch: Partial<HouseProfile['floorPlan']>;
  message: string;
} {
  const synced = vectorPlanToMarkers(vectorPlan).slice(0, MAX_FLOOR_PLAN_MARKERS);
  return {
    patch: { markers: synced, showMarkers: true },
    message: `已将 ${synced.length} 处空间与门位同步为罗盘标点。`,
  };
}

export async function runFloorPlanVisionRecognition(
  imageUrl: string,
  profile: HouseProfile,
  snapshot: WorkbenchSnapshot,
  options?: { shouldAbort?: () => boolean },
): Promise<{ patch?: Partial<HouseProfile['floorPlan']>; message: string } | null> {
  const fp = profile.floorPlan;
  const [img, { inferAndVectorizeFromImageSourceAsync }] = await Promise.all([
    loadHtmlImage(imageUrl),
    import('./floorplan-vision-engine'),
  ]);
  if (options?.shouldAbort?.()) return null;
  const result = await inferAndVectorizeFromImageSourceAsync(img, 'ai_photo', options);
  if (!result) return null;
  if (!result.plan) {
    return {
      message: result.warning || '未能从图面识别出清晰户型轮廓，可点击模板直接速画。',
    };
  }
  const draftGeo = analyzeFloorPlanGeometry(
    { ...profile, floorPlan: { ...fp, vectorPlan: result.plan, showVectorLayer: true } },
    snapshot,
  );
  return {
    patch: {
      vectorPlan: result.plan,
      showVectorLayer: true,
      ...(draftGeo ? { compassCenterX: draftGeo.centroidX, compassCenterY: draftGeo.centroidY } : {}),
    },
    message: `识别完成（${result.inferenceMs}ms）：检出 ${result.roomCount} 个区域、${result.openingCount} 处门窗，并已自动对齐太极点。`,
  };
}

export function buildExportFloorPlanOptions(params: {
  hasImage: boolean;
  imageUrl: string;
  profileName: string;
  floorPlan: HouseProfile['floorPlan'];
  compassSvg: SVGSVGElement | null;
  compassRotation: number;
  markerReportMap: Map<string, MarkerEvalEntry>;
  geometryReport: FloorPlanGeometryReport | null;
}) {
  const compassSvgSnapshot = params.compassSvg?.cloneNode(true) as SVGSVGElement | undefined;
  if (compassSvgSnapshot) {
    Object.defineProperty(compassSvgSnapshot, COMPASS_CLONE_MARKER, { value: true });
  }
  return {
    imageUrl: params.hasImage ? params.imageUrl : '',
    profileName: params.profileName,
    floorPlan: params.floorPlan,
    compassSvg: compassSvgSnapshot ?? null,
    compassRotation: params.compassRotation,
    markerReportMap: params.markerReportMap,
    ...(params.geometryReport ? { geometryReport: params.geometryReport } : {}),
    loadImage: loadHtmlImage,
  };
}

export function computeFloorPlanOverlayDerived(profile: HouseProfile, snapshot: WorkbenchSnapshot) {
  const palaceByDir = new Map(snapshot.palaces.map((palace) => [palace.direction, palace]));
  const markerReports = evaluateFloorPlanMarkers(profile, snapshot);
  const markerReportMap = new Map(markerReports.map((report) => [report.marker.id, report]));
  const geometryReport = analyzeFloorPlanGeometry(profile, snapshot);
  const flowYear = snapshot.rawResidentialResult.data.xuankong?.flow?.year.year ?? profile.flowYear;
  const annualSha = computeAnnualFengShuiSha(flowYear);
  const promptText = buildComprehensiveFengShuiPrompt(profile, snapshot, annualSha, markerReports);
  return {
    palaceByDir,
    markerReports,
    markerReportMap,
    geometryReport,
    annualSha,
    promptText,
  };
}
