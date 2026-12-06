import { createClientId } from '../../../lib/client-id';
import * as React from 'react';
import { Download, MapPin, Trash2 } from 'lucide-react';
import { Badge, Button, Card, CopyButton, Input } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import { ExternalAiShareButtons } from '../shared/ExternalAiShareButtons';
import { CompassOverlaySvg } from './CompassOverlaySvg';
import {
  buildComprehensiveFengShuiPrompt, computeAnnualFengShuiSha, evaluateFloorPlanMarkers,
  type WorkbenchSnapshot,
} from './fengshui-engine';
import {
  FLOOR_MARKER_META, MAX_FLOOR_PLAN_MARKERS, addFloorPlanMarker, clampNumber,
  floorPlanImageId, loadFloorPlanImageBlob, type FloorMarkerKind, type FloorPlanMarker,
  type HouseProfile,
} from './fengshui-store';

import { floorPlanCompassDiameter, floorPlanCompassRotation, floorPlanPointerHandlers, hasFloorPlanCompass, type DragTarget } from './floor-plan-layout';
import { profileChip } from './fengshui-styles';
import { FloorPlanCalibration, FloorPlanGrid, FloorPlanToolbar, FloorPlanUpload } from './FloorPlanControls';
import { loadHtmlImage, saveFloorPlanImage, showFloorPlanImage, type UpdateHouseProfile } from './floor-plan-images';

const fsMarkerPinClass = `fs-marker-pin absolute z-20 inline-flex -translate-1/2 cursor-grab touch-none select-none items-center gap-1 rounded-full border border-white px-2 py-0.5 text-xs font-bold text-white shadow-md`;

export function FloorPlanOverlayTab({ profile, snapshot, onUpdateProfile }: {
  profile: HouseProfile; snapshot: WorkbenchSnapshot; onUpdateProfile: UpdateHouseProfile;
}) {
  const fp = profile.floorPlan;
  const [imageUrl, setImageUrl] = React.useState('');
  const [stageSize, setStageSize] = React.useState({ width: 0, height: 0 });
  const [activeMarkerTool, setActiveMarkerTool] = React.useState<FloorMarkerKind | null>(null);
  const [showProOptions, setShowProOptions] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [isExporting, setIsExporting] = React.useState(false);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const stageRef = React.useRef<HTMLDivElement | null>(null);
  const compassSvgRef = React.useRef<SVGSVGElement | null>(null);
  const dragging = React.useRef<DragTarget | null>(null);
  const { acceptFile, removeImage, leaseImage } = useFloorPlanImageActions(profile, [imageUrl, setImageUrl], onUpdateProfile, setMessage);

  const hasImage = Boolean(imageUrl && fp.imageWidth > 0 && fp.imageHeight > 0);
  const canGenerate = hasImage && fp.topDirection !== 'unknown';
  const showCompassOverlay = hasFloorPlanCompass(fp);
  const compassRotation = floorPlanCompassRotation(fp);
  const renderedCompassSize = Math.max(80, floorPlanCompassDiameter(stageSize.width, stageSize.height, fp.compassSize));

  const palaceByDir = React.useMemo(() => new Map(snapshot.palaces.map((p) => [p.direction, p])), [snapshot.palaces]);
  const markerReports = React.useMemo(() => evaluateFloorPlanMarkers(profile, snapshot), [profile, snapshot]);
  const markerReportMap = React.useMemo(() => new Map(markerReports.map((r) => [r.marker.id, r])), [markerReports]);
  const flowYear = snapshot.rawResidentialResult.data.xuankong?.flow?.year.year ?? profile.flowYear;
  const annualSha = React.useMemo(() => computeAnnualFengShuiSha(flowYear), [flowYear]);
  const promptText = React.useMemo(() => buildComprehensiveFengShuiPrompt(profile, snapshot, annualSha, markerReports),
    [profile, snapshot, annualSha, markerReports]);

  React.useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const syncSize = () => {
      const rect = el.getBoundingClientRect();
      setStageSize({ width: rect.width, height: rect.height });
    };
    syncSize();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(syncSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasImage, fp.imageWidth, fp.imageHeight]);

  const updateFloorPlan = (patch: Partial<typeof fp> | ((live: typeof fp) => Partial<typeof fp>)) =>
    onUpdateProfile((prev) => ({
      ...prev, floorPlan: {
        ...prev.floorPlan,
        ...(typeof patch === 'function' ? patch(prev.floorPlan) : patch),
      }
    }));

  const updateMarkers = (update: (markers: FloorPlanMarker[]) => FloorPlanMarker[]) =>
    updateFloorPlan(({ markers }) => ({ markers: update(markers) }));
  const patchMarker = (id: string, patch: Partial<Pick<FloorPlanMarker, 'x' | 'y' | 'label'>>) =>
    updateMarkers((markers) => markers.map((marker) => marker.id === id ? { ...marker, ...patch } : marker));

  const stagePoint = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect?.width || !rect.height) return undefined;
    return {
      x: ((clientX - rect.left) / rect.width) * 100,
      y: ((clientY - rect.top) / rect.height) * 100,
      width: rect.width,
      height: rect.height,
    };
  };

  const movePin = (clientX: number, clientY: number, markerId?: string) => {
    const point = stagePoint(clientX, clientY);
    if (!point) return;
    if (markerId) return patchMarker(markerId, {
      x: clampNumber(point.x, 50, 2, 98), y: clampNumber(point.y, 50, 2, 98),
    });
    const halfX = renderedCompassSize / point.width * 50;
    const halfY = renderedCompassSize / point.height * 50;
    return updateFloorPlan({
      compassCenterX: clampNumber(point.x, 50, halfX, 100 - halfX),
      compassCenterY: clampNumber(point.y, 50, halfY, 100 - halfY),
    });
  };

  const handleStageClickForMarker = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (!activeMarkerTool) return;
    const point = stagePoint(e.clientX, e.clientY);
    if (!point) return;
    const { label } = FLOOR_MARKER_META.find((item) => item.kind === activeMarkerTool)!;
    const nextMarker: FloorPlanMarker = {
      id: createClientId('mk'), kind: activeMarkerTool, label,
      x: clampNumber(point.x, 50, 3, 97),
      y: clampNumber(point.y, 50, 3, 97),
    };
    setActiveMarkerTool(null);
    let full = false;
    const saved = await onUpdateProfile((live) => {
      const next = addFloorPlanMarker(live, nextMarker);
      full = next === live;
      return next;
    });
    if (saved) setMessage(full ? `户型图最多可添加 ${MAX_FLOOR_PLAN_MARKERS} 个标记，请先删除一个标记。` : '');
  };

  const handleExport = async () => {
    if (isExporting) return;
    const compassSvg = showCompassOverlay ? compassSvgRef.current : null;
    const release = canGenerate && (!showCompassOverlay || compassSvg) ? leaseImage() : undefined;
    if (!release) {
      setMessage('请先确认图纸上方朝向。');
      return;
    }
    setIsExporting(true);
    try {
      const compassSvgSnapshot = compassSvg?.cloneNode(true) as SVGSVGElement | undefined;
      const { exportFloorPlanCanvas } = await import('./exportFloorPlanCanvas');
      await exportFloorPlanCanvas({
        imageUrl, profileName: profile.name, floorPlan: fp, compassSvg: compassSvgSnapshot ?? null,
        compassRotation, markerReportMap, loadImage: loadHtmlImage,
      });
      setMessage('带标注户型图已下载。');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '导出失败');
    } finally {
      release();
      setIsExporting(false);
    }
  };

  const chooseFile = () => fileInputRef.current?.click();
  return <div className="grid gap-3">
    <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp" hidden
      onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void acceptFile(file);
      }} />

    {!hasImage ? <FloorPlanUpload onChoose={chooseFile} onFile={acceptFile} /> : <Card className="grid gap-3 p-3.5 text-xs">
      <FloorPlanToolbar direction={fp.topDirection} onChoose={chooseFile} onRemove={removeImage}
        onDirection={(topDirection) => updateFloorPlan({ topDirection })} />
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="flex items-center gap-1 font-bold text-muted-foreground">
          <MapPin className="size-3.5" /> 标出房间：
        </span>
        {FLOOR_MARKER_META.map(({ kind, label }) => {
          const active = activeMarkerTool === kind;
          return <button key={kind} type="button" className={cn(profileChip, active && 'is-active')}
            onClick={() => setActiveMarkerTool(active ? null : kind)}>
            <span>{active ? `点图放置「${label}」` : `+ ${label}`}</span>
          </button>;
        })}
      </div>
      <div ref={stageRef} onClick={handleStageClickForMarker}
        className={cn(
          'fs-floor-stage relative w-full touch-none overflow-hidden rounded-[12px] border border-border bg-muted',
          activeMarkerTool && 'cursor-crosshair ring-2 ring-primary',
        )} style={{ aspectRatio: `${fp.imageWidth} / ${fp.imageHeight}` }}>
        <img src={imageUrl} alt="户型图" draggable={false}
          className="pointer-events-none block h-full w-full select-none object-contain" />
        {fp.showNineGrid && <FloorPlanGrid />}
        {showCompassOverlay ? <CompassOverlaySvg ref={compassSvgRef} layers={fp} palaceByDir={palaceByDir}
          {...floorPlanPointerHandlers<SVGSVGElement>(dragging, null, movePin, Boolean(activeMarkerTool))}
          className={cn(
            'absolute z-10 select-none touch-none',
            activeMarkerTool
              ? 'pointer-events-none' : 'cursor-grab active:cursor-grabbing',
          )}
          style={{
            left: `${fp.compassCenterX}%`,
            top: `${fp.compassCenterY}%`,
            width: `${renderedCompassSize}px`,
            opacity: fp.compassOpacity / 100,
            transform: `translate(-50%, -50%) rotate(${compassRotation}deg)`,
          }} /> : null}
        {fp.showMarkers && fp.markers.map((marker) => {
          const report = markerReportMap.get(marker.id);
          const tone = report?.status === '宜' ? 'is-good' : report?.status === '慎' ? 'is-warn' : 'is-flat';
          return <button key={marker.id} type="button" className={cn(fsMarkerPinClass, tone)}
            style={{ left: `${marker.x}%`, top: `${marker.y}%` }} title={report?.summary}
            onClick={(event) => event.stopPropagation()}
            {...floorPlanPointerHandlers<HTMLButtonElement>(dragging, marker.id, (x, y) => movePin(x, y, marker.id))}>
            <span>{marker.label}</span>
            {report && report.direction !== '待定' && <span className="opacity-85">{report.direction}</span>}
          </button>;
        })}
      </div>
      <FloorPlanCalibration plan={fp} open={showProOptions} onToggle={() => setShowProOptions((open) => !open)} onChange={updateFloorPlan} />
    </Card>}
    {markerReports.length > 0 && <Card className="grid gap-2 p-3.5 text-xs">
      <strong className="text-foreground">已标出房间的建议</strong>
      {markerReports.map(({ marker, status, direction, mountain, summary }) => <div key={marker.id} className="flex justify-between gap-2 rounded-lg border border-border bg-muted p-2.5">
        <div className="grid gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Input className="h-7 w-28 text-xs font-bold" value={marker.label}
              onChange={(event) => patchMarker(marker.id, { label: event.target.value.slice(0, 20) })} />
            <Badge variant={status === '宜' ? 'good' : status === '慎' ? 'warn' : 'default'}>{status === '慎' ? '需注意' : status}</Badge>
            <span className="font-semibold text-foreground">
              {direction === '待定' ? '待选上方朝向' : mountain === '中' ? '房子中心' : `${direction}方`}
            </span>
          </div>
          <p className="text-content-secondary">{summary}</p>
        </div>
        <Button type="button" variant="ghost" size="xs" aria-label={`删除标点 ${marker.label}`}
          onClick={() => updateMarkers((markers) => markers.filter(({ id }) => id !== marker.id))}>
          <Trash2 className="size-3.5" />
        </Button>
      </div>)}
    </Card>}
    <Card className="grid gap-2.5 p-3.5 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" size="sm" disabled={!canGenerate || isExporting} onClick={() => void handleExport()}>
          <Download className="h-3.5 w-3.5" />
          <span>{isExporting ? '导出中…' : '导出标注图'}</span>
        </Button>
        <CopyButton variant="primary" size="sm" text={promptText} label="复制提示词"
          onCopied={() => setMessage('提示词已复制，可与户型图一并发给 AI 看图分析。')} />
        <ExternalAiShareButtons promptText={promptText} size="sm" />
      </div>
      {message ? <p className="m-0 text-content-secondary">{message}</p> : null}
    </Card>
  </div>;
}


function useFloorPlanImageActions(
  profile: HouseProfile, [imageUrl, setImageUrl]: [string, (url: string) => void],
  updateProfile: UpdateHouseProfile, report: (message: string) => void,
) {
  const imageId = profile.floorPlan.imageId;
  const active = React.useRef('');
  const leased = React.useRef('');
  const upload = React.useRef<AbortController | null>(null);
  const generation = React.useRef(0);
  const releaseActive = React.useCallback(() => {
    const url = active.current;
    active.current = '';
    if (url && url !== leased.current) URL.revokeObjectURL(url);
  }, []);

  React.useLayoutEffect(() => () => {
    generation.current++;
    upload.current?.abort();
    releaseActive();
  }, [profile.id, releaseActive]);

  React.useEffect(() => {
    const revision = generation.current;
    const controller = new AbortController();
    const isCurrent = () => revision === generation.current && !controller.signal.aborted;
    releaseActive();
    setImageUrl('');
    if (imageId === '') return;
    void loadFloorPlanImageBlob(imageId ?? profile.id, controller.signal).then((blob) => {
      if (!isCurrent() || !blob) return;
      return showFloorPlanImage(blob, imageId, isCurrent, (url) => {
        releaseActive();
        active.current = url;
        setImageUrl(url);
      }, updateProfile);
    }).catch(() => {
      if (isCurrent()) report('无法读取户型图，请检查浏览器存储。');
    });
    return () => controller.abort();
    // A profile write can recreate the update callback without changing the image.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.id, imageId, releaseActive]);

  async function acceptFile(file: File) {
    const revision = ++generation.current;
    upload.current?.abort();
    const controller = new AbortController();
    upload.current = controller;
    report('');
    const isCurrent = () => revision === generation.current;
    try {
      const message = await saveFloorPlanImage(file, controller.signal, isCurrent, updateProfile);
      if (isCurrent()) report(message);
    } finally {
      if (upload.current === controller) upload.current = null;
    }
  }

  async function removeImage() {
    const revision = ++generation.current;
    upload.current?.abort();
    const saved = await updateProfile((live) => floorPlanImageId(live) !== floorPlanImageId(profile) ? live : {
      ...live, floorPlan: { ...live.floorPlan, imageId: '', imageName: '', imageWidth: 0, imageHeight: 0 },
    });
    if (saved && revision === generation.current) report('户型图已移除。');
  }

  function leaseImage() {
    if (!imageUrl || imageUrl !== active.current || leased.current) return;
    leased.current = imageUrl;
    return () => {
      leased.current = '';
      if (active.current !== imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }

  return { acceptFile, removeImage, leaseImage };
}
