import type { FloorMarkerDiagnosis } from './fengshui-engine';
import type { HouseProfile } from './fengshui-store';
import { floorPlanCompassDiameter, hasFloorPlanCompass } from './floor-plan-layout';

const EXPORT_MAX_EDGE = 4096;
const EXPORT_MAX_PIXELS = 16_000_000;

interface FloorPlanCanvasOptions {
  imageUrl: string; profileName: string; floorPlan: HouseProfile['floorPlan'];
  compassSvg: SVGSVGElement | null; compassRotation: number;
  markerReportMap: ReadonlyMap<string, FloorMarkerDiagnosis>;
  loadImage: (url: string) => Promise<HTMLImageElement>;
}

export async function exportFloorPlanCanvas({ imageUrl, profileName, floorPlan: fp, compassSvg,
  compassRotation, markerReportMap, loadImage,
}: FloorPlanCanvasOptions): Promise<void> {
  const svgClone = compassSvg && hasFloorPlanCompass(fp)
    ? compassSvg.cloneNode(true) as SVGSVGElement
    : null;
  const source = await loadImage(imageUrl);
  const { naturalWidth, naturalHeight } = source;
  const scale = Math.min(
    1,
    EXPORT_MAX_EDGE / Math.max(naturalWidth, naturalHeight),
    Math.sqrt(EXPORT_MAX_PIXELS / (naturalWidth * naturalHeight)),
  );
  const width = Math.max(1, Math.floor(naturalWidth * scale));
  const height = Math.max(1, Math.floor(naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器不支持导出');
  ctx.drawImage(source, 0, 0, width, height);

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
  const outUrl = URL.createObjectURL(outBlob);
  const a = document.createElement('a');
  const base = (
    profileName.trim() ||
    fp.imageName.replace(/\.[^.]+$/, '') ||
    '户型图'
  ).replace(/[\\/:*?"<>|]+/g, '-');
  a.href = outUrl;
  a.download = `${base}-户型吉凶图.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(outUrl), 30_000);
}
