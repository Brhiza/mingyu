import { downloadBlob } from '../../../lib/download-blob';
import type { FloorMarkerDiagnosis } from './fengshui-engine';
import type { FloorPlanGeometryReport } from './floor-plan-geometry';
import { getVectorRoomMeta, type HouseProfile } from './fengshui-store';
import { floorPlanCompassDiameter, hasFloorPlanCompass } from './floor-plan-layout';

const EXPORT_MAX_EDGE = 4096;
const EXPORT_MAX_PIXELS = 16_000_000;
const COMPASS_CLONE_MARKER = Symbol.for('mingyu.floorPlan.compassSvgClone');

const isPreClonedCompass = (svg: SVGSVGElement): boolean =>
  Boolean((svg as unknown as Record<symbol, unknown>)[COMPASS_CLONE_MARKER]);

interface FloorPlanCanvasOptions {
  imageUrl?: string; profileName: string; floorPlan: HouseProfile['floorPlan'];
  compassSvg: SVGSVGElement | null; compassRotation: number;
  markerReportMap: ReadonlyMap<string, FloorMarkerDiagnosis>;
  geometryReport?: FloorPlanGeometryReport | null;
  loadImage: (url: string) => Promise<HTMLImageElement>;
}

export async function exportFloorPlanCanvas({ imageUrl, profileName, floorPlan: fp, compassSvg,
  compassRotation, markerReportMap, geometryReport, loadImage,
}: FloorPlanCanvasOptions): Promise<void> {
  const svgClone = compassSvg && hasFloorPlanCompass(fp)
    ? (isPreClonedCompass(compassSvg) ? compassSvg : (compassSvg.cloneNode(true) as SVGSVGElement))
    : null;
  let source: HTMLImageElement | null = null;
  let width = 1200;
  let height = 900;
  if (imageUrl) {
    source = await loadImage(imageUrl);
    const { naturalWidth, naturalHeight } = source;
    const scale = Math.min(
      1,
      EXPORT_MAX_EDGE / Math.max(naturalWidth, naturalHeight),
      Math.sqrt(EXPORT_MAX_PIXELS / (naturalWidth * naturalHeight)),
    );
    width = Math.max(1, Math.floor(naturalWidth * scale));
    height = Math.max(1, Math.floor(naturalHeight * scale));
  } else if (fp.vectorPlan?.aspectRatio) {
    width = 1200;
    height = Math.max(480, Math.min(1800, Math.round(1200 / fp.vectorPlan.aspectRatio)));
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('浏览器不支持导出');
    if (source) {
      ctx.drawImage(source, 0, 0, width, height);
    } else {
      ctx.fillStyle = '#faf8f4';
      ctx.fillRect(0, 0, width, height);
      ctx.save();
      ctx.strokeStyle = 'rgba(120, 113, 108, 0.14)';
      ctx.lineWidth = 1;
      const step = 40;
      for (let x = step; x < width; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      for (let y = step; y < height; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (fp.vectorPlan && fp.showVectorLayer !== false) {
      const vp = fp.vectorPlan;
      const px = (v: number) => (width * v) / 100;
      const py = (v: number) => (height * v) / 100;
      const minDim = Math.min(width, height);
      ctx.save();
      if (vp.outline.length >= 3) {
        ctx.beginPath();
        vp.outline.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(px(pt.x), py(pt.y));
          else ctx.lineTo(px(pt.x), py(pt.y));
        });
        ctx.closePath();
        ctx.strokeStyle = 'rgba(55, 65, 81, 0.8)';
        ctx.lineWidth = Math.max(3, Math.round(minDim * 0.005));
        ctx.stroke();
      }
      if (geometryReport) {
        const missFont = Math.max(12, Math.round(minDim * 0.019));
        for (const item of geometryReport.severeOrMildMissing) {
          const r = item.highlightRect;
          ctx.save();
          ctx.fillStyle = 'rgba(220, 38, 38, 0.12)';
          ctx.fillRect(px(r.x), py(r.y), px(r.width), py(r.height));
          ctx.strokeStyle = '#dc2626';
          ctx.lineWidth = 2;
          ctx.setLineDash([8, 5]);
          ctx.strokeRect(px(r.x), py(r.y), px(r.width), py(r.height));
          ctx.setLineDash([]);
          ctx.font = `700 ${missFont}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#b91c1c';
          const missLabel = `${item.direction === '待定' ? '' : item.direction}缺${Math.round(item.missingPct)}%`;
          ctx.fillText(missLabel, px(r.x + r.width / 2), py(r.y + r.height / 2));
          ctx.restore();
        }
      }
      const labelFont = Math.max(13, Math.round(minDim * 0.02));
      ctx.font = `700 ${labelFont}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const room of vp.rooms) {
        const meta = getVectorRoomMeta(room.kind);
        ctx.fillStyle = meta.fill;
        ctx.fillRect(px(room.x), py(room.y), px(room.width), py(room.height));
        ctx.strokeStyle = meta.stroke;
        ctx.lineWidth = 2;
        ctx.strokeRect(px(room.x), py(room.y), px(room.width), py(room.height));
        ctx.fillStyle = meta.stroke;
        ctx.fillText(room.label, px(room.x + room.width / 2), py(room.y + room.height / 2));
      }
      for (const op of vp.openings) {
        ctx.beginPath();
        ctx.moveTo(px(op.x1), py(op.y1));
        ctx.lineTo(px(op.x2), py(op.y2));
        ctx.strokeStyle =
          op.kind === 'mainDoor'
            ? '#dc2626'
            : op.kind === 'window'
              ? '#0284c7'
              : op.kind === 'balconyDoor'
                ? '#059669'
                : '#7c2d12';
        ctx.lineWidth = op.kind === 'mainDoor' ? 6 : 4;
        ctx.stroke();
      }
      if (geometryReport) {
        for (const hz of geometryReport.hazards) {
          ctx.save();
          if (hz.to) {
            ctx.beginPath();
            ctx.moveTo(px(hz.from.x), py(hz.from.y));
            ctx.lineTo(px(hz.to.x), py(hz.to.y));
            ctx.strokeStyle = '#dc2626';
            ctx.lineWidth = 3;
            ctx.setLineDash([10, 6]);
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.arc(px(hz.from.x), py(hz.from.y), Math.max(10, minDim * 0.032), 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(220, 38, 38, 0.22)';
            ctx.fill();
            ctx.strokeStyle = '#dc2626';
            ctx.lineWidth = Math.max(2, Math.round(minDim * 0.004));
            ctx.stroke();
          }
          ctx.restore();
        }
        // True geometric Taiji centroid crosshair
        const cx = px(geometryReport.centroidX);
        const cy = py(geometryReport.centroidY);
        const r = Math.max(8, minDim * 0.022);
        const arm = Math.max(12, minDim * 0.03);
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(123, 49, 72, 0.16)';
        ctx.fill();
        ctx.strokeStyle = '#7b3148';
        ctx.lineWidth = Math.max(2, Math.round(minDim * 0.0035));
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - arm, cy);
        ctx.lineTo(cx + arm, cy);
        ctx.moveTo(cx, cy - arm);
        ctx.lineTo(cx, cy + arm);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }

    if (fp.showNineGrid) {
      ctx.save();
      ctx.strokeStyle = 'rgba(123, 49, 72, 0.5)';
      ctx.lineWidth = Math.max(2, Math.round(Math.min(width, height) * 0.0025));
      ctx.setLineDash([12, 8]);
      for (const ratio of [1 / 3, 2 / 3]) {
        ctx.beginPath();
        ctx.moveTo(width * ratio, 0);
        ctx.lineTo(width * ratio, height);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, height * ratio);
        ctx.lineTo(width, height * ratio);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (svgClone) {
      svgClone.removeAttribute('style');
      svgClone.removeAttribute('class');
      svgClone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      svgClone.setAttribute('width', '400');
      svgClone.setAttribute('height', '400');
      const svgBlob = new Blob([new XMLSerializer().serializeToString(svgClone)], {
        type: 'image/svg+xml;charset=utf-8',
      });
      const svgUrl = URL.createObjectURL(svgBlob);
      try {
        const compassImg = await loadImage(svgUrl);
        const diameter = floorPlanCompassDiameter(width, height, fp.compassSize);
        const cx = (width * fp.compassCenterX) / 100;
        const cy = (height * fp.compassCenterY) / 100;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate((compassRotation * Math.PI) / 180);
        ctx.globalAlpha = fp.compassOpacity / 100;
        ctx.drawImage(compassImg, -diameter / 2, -diameter / 2, diameter, diameter);
        ctx.restore();
      } finally {
        URL.revokeObjectURL(svgUrl);
      }
    }

    if (fp.showMarkers && fp.markers.length > 0) {
      const fontSize = Math.max(14, Math.round(Math.min(width, height) * 0.022));
      ctx.font = `700 ${fontSize}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const m of fp.markers) {
        const rep = markerReportMap.get(m.id);
        const px = (width * m.x) / 100;
        const py = (height * m.y) / 100;
        const text = `${m.label}${rep && rep.direction !== '待定' ? `·${rep.direction}` : ''}`;
        const tw = ctx.measureText(text).width + fontSize * 1.1;
        const th = fontSize * 1.65;
        ctx.fillStyle =
          rep?.status === '宜' ? '#1b6e4a' : rep?.status === '慎' ? '#a93226' : '#5b5360';
        ctx.beginPath();
        ctx.roundRect(px - tw / 2, py - th / 2, tw, th, th / 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1.5, fontSize * 0.12);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.fillText(text, px, py);
      }
    }

    const outBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('图片导出失败'))), 'image/png');
    });
    const base = (
      profileName.trim() ||
      fp.imageName.replace(/\.[^.]+$/, '') ||
      '户型图'
    ).replace(/[\\/:*?"<>|]+/g, '-');
    downloadBlob(outBlob, `${base}-户型吉凶图.png`, 30_000);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
