import * as React from 'react';
import { Download, MapPin } from 'lucide-react';
import { Button, Card, CopyButton } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import { ExternalAiShareButtons } from '../shared/ExternalAiShareButtons';
import { CompassOverlaySvg } from './CompassOverlaySvg';
import { FloorPlanGeometryPanel } from './FloorPlanGeometryPanel';
import { FloorPlanSketchToolbar } from './FloorPlanSketchToolbar';
import { FloorPlanVectorLayer, type VectorEditTool } from './FloorPlanVectorLayer';
import { type WorkbenchSnapshot } from './fengshui-engine';
import {
  FLOOR_MARKER_META, MAX_FLOOR_PLAN_MARKERS, addFloorPlanMarker, clampNumber,
  floorPlanImageId, loadFloorPlanImageBlob, type FloorMarkerKind, type FloorPlanMarker,
  type FloorPlanTemplateKey, type FloorPlanVectorPlan, type HouseProfile,
} from './fengshui-store';
import { floorPlanCompassDiameter, floorPlanCompassRotation, floorPlanPointerHandlers, hasFloorPlanCompass, releaseFloorPlanDrag, type DragTarget } from './floor-plan-layout';
import { profileChip } from './fengshui-styles';
import { FloorPlanCalibration, FloorPlanGrid, FloorPlanToolbar, FloorPlanUpload } from './FloorPlanControls';
import { renderFloorPlanMarkerList } from './floor-plan-marker-list';
import { saveFloorPlanImage, showFloorPlanImage, type UpdateHouseProfile } from './floor-plan-images';
import {
  buildAlignTaijiResult, buildAutoInitVectorPlanPatch, buildCompassMovePatch, buildCompassOverlayStyle,
  buildExportFloorPlanOptions, buildFloorPlanStageStyle, buildPlacedFloorMarker, buildTemplateApplyResult,
  buildVectorSyncMarkersResult, computeFloorPlanOverlayDerived, getStagePointPct, guardVectorPlanLimits,
  runFloorPlanVisionRecognition,
} from './floor-plan-overlay-actions';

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
  const [vectorTool, setVectorTool] = React.useState<VectorEditTool>('select');
  const [selectedVectorId, setSelectedVectorId] = React.useState<string | null>(null);
  const [isRecognizing, setIsRecognizing] = React.useState(false);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const stageRef = React.useRef<HTMLDivElement | null>(null);
  const compassSvgRef = React.useRef<SVGSVGElement | null>(null);
  const dragging = React.useRef<DragTarget | null>(null);
  const { acceptFile, removeImage, leaseImage } = useFloorPlanImageActions(profile, [imageUrl, setImageUrl], onUpdateProfile, setMessage);

  const hasImage = Boolean(imageUrl && fp.imageWidth > 0 && fp.imageHeight > 0);
  const hasVectorPlan = Boolean(fp.vectorPlan);
  const hasStage = hasImage || hasVectorPlan;
  const canGenerate = hasStage && fp.topDirection !== 'unknown';
  const showCompassOverlay = hasFloorPlanCompass(fp);
  const compassRotation = floorPlanCompassRotation(fp);
  const renderedCompassSize = Math.max(80, floorPlanCompassDiameter(stageSize.width, stageSize.height, fp.compassSize));

  const {
    palaceByDir,
    markerReports,
    markerReportMap,
    geometryReport,
    promptText,
  } = React.useMemo(() => computeFloorPlanOverlayDerived(profile, snapshot), [profile, snapshot]);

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
  }, [hasStage, fp.imageWidth, fp.imageHeight, fp.vectorPlan?.aspectRatio]);

  const updateFloorPlan = (patch: Partial<typeof fp> | ((live: typeof fp) => Partial<typeof fp>)) =>
    onUpdateProfile((prev) => {
      const nextPatch = typeof patch === 'function' ? patch(prev.floorPlan) : patch;
      if (Object.keys(nextPatch).length === 0) return prev;
      return { ...prev, floorPlan: { ...prev.floorPlan, ...nextPatch } };
    });

  const updateMarkers = (update: (markers: FloorPlanMarker[]) => FloorPlanMarker[]) =>
    updateFloorPlan(({ markers }) => ({ markers: update(markers) }));
  const patchMarker = (id: string, patch: Partial<Pick<FloorPlanMarker, 'x' | 'y' | 'label'>>) =>
    updateMarkers((markers) => markers.map((marker) => marker.id === id ? { ...marker, ...patch } : marker));

  const [pinPreview, setPinPreview] = React.useState<{
    compass?: { x: number; y: number };
    marker?: { id: string; x: number; y: number };
  } | null>(null);
  const effectiveFp = React.useMemo(() => {
    if (!pinPreview) return fp;
    return {
      ...fp,
      ...(pinPreview.compass ? { compassCenterX: pinPreview.compass.x, compassCenterY: pinPreview.compass.y } : {}),
      ...(pinPreview.marker
        ? {
            markers: fp.markers.map((marker) =>
              marker.id === pinPreview.marker!.id ? { ...marker, x: pinPreview.marker!.x, y: pinPreview.marker!.y } : marker,
            ),
          }
        : {}),
    };
  }, [fp, pinPreview]);

  const movePin = (clientX: number, clientY: number, markerId?: string) => {
    const point = getStagePointPct(stageRef.current, clientX, clientY);
    if (!point) return;
    if (markerId) {
      setPinPreview({ marker: { id: markerId, x: clampNumber(point.x, 50, 2, 98), y: clampNumber(point.y, 50, 2, 98) } });
      return;
    }
    const patch = buildCompassMovePatch(point, renderedCompassSize);
    setPinPreview({
      compass: {
        x: patch.compassCenterX ?? fp.compassCenterX,
        y: patch.compassCenterY ?? fp.compassCenterY,
      },
    });
  };

  const cancelPin = React.useCallback(() => {
    setPinPreview(null);
  }, []);

  const resetPinDrag = React.useCallback(() => {
    releaseFloorPlanDrag(dragging);
    setPinPreview(null);
  }, []);

  React.useEffect(() => () => releaseFloorPlanDrag(dragging), []);

  React.useEffect(() => {
    const active = dragging.current;
    if (!active) return;
    if (active.target === null) {
      if (!hasStage || !showCompassOverlay || activeMarkerTool || vectorTool !== 'select') resetPinDrag();
      return;
    }
    if (!hasStage || !fp.showMarkers || !fp.markers.some((marker) => marker.id === active.target)) {
      resetPinDrag();
    }
  }, [hasStage, showCompassOverlay, activeMarkerTool, vectorTool, fp.showMarkers, fp.markers, resetPinDrag]);

  const commitPin = (clientX: number, clientY: number, markerId?: string) => {
    const point = getStagePointPct(stageRef.current, clientX, clientY);
    setPinPreview(null);
    if (!point) return;
    if (markerId) {
      return patchMarker(markerId, { x: clampNumber(point.x, 50, 2, 98), y: clampNumber(point.y, 50, 2, 98) });
    }
    return updateFloorPlan(buildCompassMovePatch(point, renderedCompassSize));
  };

  const placeActiveMarkerAt = async (x: number, y: number) => {
    if (!activeMarkerTool) return;
    const nextMarker = buildPlacedFloorMarker(activeMarkerTool, x, y);
    setActiveMarkerTool(null);
    let full = false;
    const saved = await onUpdateProfile((live) => {
      const next = addFloorPlanMarker(live, nextMarker);
      full = next === live;
      return next;
    });
    if (saved) setMessage(full ? `户型图最多可添加 ${MAX_FLOOR_PLAN_MARKERS} 个标记，请先删除一个标记。` : '');
  };

  const handleStageClickForMarker = async (e: React.MouseEvent<HTMLDivElement>) => {
    const point = activeMarkerTool ? getStagePointPct(stageRef.current, e.clientX, e.clientY) : undefined;
    if (!activeMarkerTool || !point) return;
    await placeActiveMarkerAt(point.x, point.y);
  };

  const handleStageKeyDownForMarker = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!activeMarkerTool) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setActiveMarkerTool(null);
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      void placeActiveMarkerAt(50, 50);
    }
  };

  const rejectedVectorIdRef = React.useRef<string | null>(null);
  const handleSelectVectorId = (id: string | null) => {
    if (id && rejectedVectorIdRef.current === id) {
      rejectedVectorIdRef.current = null;
      return;
    }
    setSelectedVectorId(id);
  };

  const handleVectorChange = (nextPlan: FloorPlanVectorPlan) => {
    const syncCheck = guardVectorPlanLimits(fp.vectorPlan, nextPlan);
    if (!syncCheck.allowed) {
      if (syncCheck.rejectedId) rejectedVectorIdRef.current = syncCheck.rejectedId;
      setMessage(syncCheck.message);
      return;
    }
    let liveLimitMessage = '';
    void updateFloorPlan((live) => {
      const liveCheck = guardVectorPlanLimits(live.vectorPlan, nextPlan);
      if (!liveCheck.allowed) {
        liveLimitMessage = liveCheck.message;
        if (liveCheck.rejectedId) rejectedVectorIdRef.current = liveCheck.rejectedId;
        return {};
      }
      return { vectorPlan: nextPlan, showVectorLayer: true };
    }).then((saved) => {
      if (saved && liveLimitMessage) setMessage(liveLimitMessage);
    });
  };

  const handleApplyTemplate = (key: FloorPlanTemplateKey) => {
    setSelectedVectorId(null);
    setVectorTool(key === 'blank' ? 'drawRoom' : 'select');
    const next = buildTemplateApplyResult(key, fp.topDirection);
    void updateFloorPlan(next.patch);
    setMessage(next.message);
  };

  const handleAlignTaiji = () => {
    if (!geometryReport) return;
    const next = buildAlignTaijiResult(geometryReport);
    void updateFloorPlan(next.patch);
    setMessage(next.message);
  };

  const handleSyncMarkers = () => {
    if (!fp.vectorPlan) return;
    const synced = buildVectorSyncMarkersResult(fp.vectorPlan);
    void updateFloorPlan(synced.patch);
    setMessage(synced.message);
  };

  const mountedRef = React.useRef(true);
  const visionGenRef = React.useRef(0);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      visionGenRef.current += 1;
    };
  }, []);
  React.useEffect(() => {
    visionGenRef.current += 1;
    setIsRecognizing(false);
  }, [imageUrl, profile.id]);

  const handleRunVision = async () => {
    if (!imageUrl || isRecognizing) return;
    const release = leaseImage();
    const generation = ++visionGenRef.current;
    setIsRecognizing(true);
    setMessage('正在端侧加载并识别户型轮廓与门窗…');
    try {
      const result = await runFloorPlanVisionRecognition(imageUrl, profile, snapshot, {
        shouldAbort: () => !mountedRef.current || visionGenRef.current !== generation,
      });
      if (!result || !mountedRef.current || visionGenRef.current !== generation) return;
      if (result.patch) {
        setSelectedVectorId(null);
        setVectorTool('select');
        await updateFloorPlan(result.patch);
      }
      if (mountedRef.current && visionGenRef.current === generation) {
        setMessage(result.message);
      }
    } catch (error) {
      if (mountedRef.current && visionGenRef.current === generation) {
        setMessage(error instanceof Error ? error.message : '端侧户型识别失败，请重试。');
      }
    } finally {
      release?.();
      if (mountedRef.current && visionGenRef.current === generation) {
        setIsRecognizing(false);
      }
    }
  };

  const handleClearOrRemove = async () => {
    if (hasImage) return void (await removeImage());
    setSelectedVectorId(null);
    await updateFloorPlan({ vectorPlan: undefined });
    setMessage('手绘户型已清空。');
  };

  const handleExport = async () => {
    if (isExporting) return;
    const compassSvg = showCompassOverlay ? compassSvgRef.current : null;
    const release = canGenerate && (!showCompassOverlay || compassSvg) ? (hasImage ? leaseImage() : () => {}) : undefined;
    if (!release) return void setMessage('请先确认图纸上方朝向。');
    setIsExporting(true);
    try {
      const options = buildExportFloorPlanOptions({
        hasImage, imageUrl, profileName: profile.name, floorPlan: fp,
        compassSvg, compassRotation, markerReportMap, geometryReport,
      });
      const { exportFloorPlanCanvas } = await import('./exportFloorPlanCanvas');
      await exportFloorPlanCanvas(options);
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

    {!hasStage ? <FloorPlanUpload onChoose={chooseFile} onFile={acceptFile} onStartSketch={handleApplyTemplate} /> : <Card className="grid gap-3 p-3.5 text-xs">
      <FloorPlanToolbar direction={fp.topDirection} hasImage={hasImage} onChoose={chooseFile} onRemove={handleClearOrRemove}
        onDirection={(topDirection) => updateFloorPlan({ topDirection })} />
      <FloorPlanSketchToolbar hasImage={hasImage} recognizing={isRecognizing} vectorPlan={fp.vectorPlan}
        tool={vectorTool} selectedId={selectedVectorId} taijiAligned={geometryReport?.taijiAligned ?? true}
        residents={profile.residents} onRunVision={() => void handleRunVision()} onApplyTemplate={handleApplyTemplate}
        onChangePlan={handleVectorChange} onSelectId={handleSelectVectorId} onAlignTaiji={handleAlignTaiji}
        onSyncMarkers={handleSyncMarkers} onNotify={setMessage}
        onToolChange={(nextTool) => {
          if (nextTool !== 'select') {
            setActiveMarkerTool(null);
            const autoInit = buildAutoInitVectorPlanPatch(fp);
            if (autoInit) {
              void updateFloorPlan((live) => buildAutoInitVectorPlanPatch(live)?.patch ?? {});
              setMessage(autoInit.message);
            }
          }
          setVectorTool(nextTool);
        }} />
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="flex items-center gap-1 font-bold text-muted-foreground">
          <MapPin className="size-3.5" /> 标出房间：
        </span>
        {FLOOR_MARKER_META.map(({ kind, label }) => {
          const active = activeMarkerTool === kind;
          return <button key={kind} type="button" className={cn(profileChip, active && 'is-active')}
            onClick={() => {
              const next = active ? null : kind;
              setActiveMarkerTool(next);
              if (next) setVectorTool('select');
            }}>
            <span>{active ? `点图放置「${label}」` : `+ ${label}`}</span>
          </button>;
        })}
      </div>
      <div ref={stageRef} onClick={handleStageClickForMarker} onKeyDown={handleStageKeyDownForMarker}
        role={activeMarkerTool ? 'application' : 'region'}
        tabIndex={activeMarkerTool ? 0 : undefined}
        aria-label={activeMarkerTool
          ? `户型图标注画布：点击位置或按回车在画布中央放置「${FLOOR_MARKER_META.find((item) => item.kind === activeMarkerTool)?.label ?? activeMarkerTool}」，按 Esc 取消`
          : '户型图与罗盘叠加预览'}
        className={cn(
          'fs-floor-stage relative mx-auto min-h-[260px] max-h-[58dvh] w-full touch-none overflow-hidden rounded-[12px] border border-border bg-muted',
          !hasImage && 'bg-[var(--surface-soft)]',
          activeMarkerTool && 'cursor-crosshair ring-2 ring-primary',
        )} style={buildFloorPlanStageStyle(hasImage, fp)}>
        {hasImage ? <img src={imageUrl} alt="户型图" draggable={false}
          className="pointer-events-none block h-full w-full select-none object-contain" /> : null}
        {fp.vectorPlan && fp.showVectorLayer !== false && (
          <FloorPlanVectorLayer plan={fp.vectorPlan} geometry={geometryReport} tool={vectorTool}
            selectedId={selectedVectorId} disabled={Boolean(activeMarkerTool)} onSelectId={handleSelectVectorId}
            onChangePlan={handleVectorChange} onToolDone={() => setVectorTool('select')}
            onLimitReached={setMessage} />
        )}
        {fp.showNineGrid && <FloorPlanGrid />}
        {showCompassOverlay ? <CompassOverlaySvg ref={compassSvgRef} layers={fp} palaceByDir={palaceByDir}
          {...floorPlanPointerHandlers<SVGSVGElement>(dragging, null, movePin, Boolean(activeMarkerTool) || vectorTool !== 'select', commitPin, cancelPin)}
          className={cn(
            'absolute z-10 select-none touch-none',
            activeMarkerTool || vectorTool !== 'select'
              ? 'pointer-events-none' : 'cursor-grab active:cursor-grabbing',
          )}
          style={buildCompassOverlayStyle(effectiveFp, renderedCompassSize, compassRotation)} /> : null}
        {effectiveFp.showMarkers && effectiveFp.markers.map((marker) => {
          const report = markerReportMap.get(marker.id);
          const tone = report?.status === '宜' ? 'is-good' : report?.status === '慎' ? 'is-warn' : 'is-flat';
          return <button key={marker.id} type="button" className={cn(fsMarkerPinClass, tone)}
            style={{ left: `${marker.x}%`, top: `${marker.y}%` }} title={report?.summary}
            onClick={(event) => event.stopPropagation()}
            {...floorPlanPointerHandlers<HTMLButtonElement>(
              dragging,
              marker.id,
              (x, y) => movePin(x, y, marker.id),
              false,
              (x, y) => commitPin(x, y, marker.id),
              cancelPin,
            )}>
            <span>{marker.label}</span>
            {report && report.direction !== '待定' && <span className="opacity-85">{report.direction}</span>}
          </button>;
        })}
      </div>
      <FloorPlanCalibration plan={fp} open={showProOptions} onToggle={() => setShowProOptions((open) => !open)} onChange={updateFloorPlan} />
    </Card>}
    {geometryReport && (
      <FloorPlanGeometryPanel
        report={geometryReport}
        onAlignTaiji={handleAlignTaiji}
        onSelectRoom={(id) => {
          setVectorTool('select');
          setSelectedVectorId(id);
        }}
      />
    )}
    {renderFloorPlanMarkerList({
      markerReports,
      onPatchLabel: (id, label) => patchMarker(id, { label }),
      onDeleteMarker: (id) => updateMarkers((markers) => markers.filter((m) => m.id !== id)),
    })}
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
  const leases = React.useRef(new Map<string, number>());
  const upload = React.useRef<AbortController | null>(null);
  const generation = React.useRef(0);
  const releaseActive = React.useCallback(() => {
    const url = active.current;
    active.current = '';
    if (url && !(leases.current.get(url) ?? 0)) URL.revokeObjectURL(url);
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
    if (!imageUrl || imageUrl !== active.current) return;
    const url = imageUrl;
    leases.current.set(url, (leases.current.get(url) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const nextCount = Math.max(0, (leases.current.get(url) ?? 0) - 1);
      if (nextCount > 0) leases.current.set(url, nextCount);
      else {
        leases.current.delete(url);
        if (active.current !== url) URL.revokeObjectURL(url);
      }
    };
  }

  return { acceptFile, removeImage, leaseImage };
}
