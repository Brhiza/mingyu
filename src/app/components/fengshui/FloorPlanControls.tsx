import { IconLabelButton } from '../shared/IconLabelButton';
import { Check, ChevronDown, ChevronUp, ImageUp, Move, PenTool, RotateCcw, SlidersHorizontal, Trash2, Upload } from 'lucide-react';
import { Button, Card, Select, Slider } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import { FLOOR_PLAN_TEMPLATES, PLAN_DIRECTION_OPTIONS, type FloorPlanConfig, type FloorPlanTemplateKey, type PlanDirection } from './fengshui-store';
import { profileChip } from './fengshui-styles';

const COMPASS_SLIDERS = [
  { key: 'fineAngle', label: '角度微调', suffix: '°', min: -22.5, max: 22.5, step: 0.5 },
  { key: 'compassSize', label: '罗盘大小', suffix: '%', min: 18, max: 95, step: 1 },
  { key: 'compassOpacity', label: '透明度', suffix: '%', min: 20, max: 100, step: 1 },
] as const;

const COMPASS_LAYERS = [
  ['showCompass', '二十四山'], ['showBazhaiLayer', '八宅吉凶'], ['showXuankongLayer', '玄空飞星'],
  ['showNineGrid', '九宫格线'], ['showMarkers', '房间标点'],
] as const;

export function FloorPlanUpload({
  onChoose,
  onFile,
  onStartSketch,
}: {
  onChoose: () => void;
  onFile: (file: File) => void;
  onStartSketch?: (template: FloorPlanTemplateKey) => void;
}) {
  return <Card className="grid gap-3 p-5">
    <button type="button" onClick={onChoose}
      className="flex min-h-44 cursor-pointer flex-col items-center justify-center gap-2.5 w-full rounded-xl border border-dashed border-border-contrast bg-muted p-5 text-center hover:border-primary"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        const file = event.dataTransfer.files[0];
        if (file) onFile(file);
      }}>
      <ImageUp className="size-7 text-primary-strong" />
      <strong className="text-sm text-foreground">上传户型图 / 纸上手绘照片</strong>
      <span className="text-xs text-muted-foreground">PNG / JPEG / WebP，最大 50MB</span>
      <span className="rounded-lg border border-border bg-popover px-3 py-1 text-xs font-semibold">选择图片</span>
    </button>
    {onStartSketch && (
      <div className="grid gap-2 border-t border-border pt-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-bold text-foreground">
            <PenTool className="size-3.5 text-primary-strong" /> 无户型图？直接画或选模板
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {FLOOR_PLAN_TEMPLATES.map((tpl) => (
            <Button
              key={tpl.key}
              type="button"
              variant={tpl.key === 'blank' ? 'secondary' : 'ghost'}
              size="xs"
              onClick={() => onStartSketch(tpl.key)}
            >
              {tpl.label}
            </Button>
          ))}
        </div>
      </div>
    )}
  </Card>;
}

export function FloorPlanToolbar({
  direction,
  hasImage,
  onDirection,
  onChoose,
  onRemove,
}: {
  direction: PlanDirection;
  hasImage: boolean;
  onDirection: (direction: PlanDirection) => void;
  onChoose: () => void;
  onRemove: () => void;
}) {
  return <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
    <label className="flex items-center gap-2 font-bold text-foreground">
      图纸上方是
      <Select className="min-h-8 w-36 py-1 text-xs" aria-label="图纸上方朝向" value={direction}
        onChange={(event) => onDirection(event.target.value as PlanDirection)}>
        {PLAN_DIRECTION_OPTIONS.filter(({ value }) => value !== 'unknown').map(({ value, label }) => <option key={value} value={value}>{value === 'north' ? '北（上北下南）' : label}</option>)}
      </Select>
    </label>
    <div className="flex items-center gap-2">
      <Button variant="secondary" size="xs" onClick={onChoose}><Upload className="size-3.5" /> {hasImage ? '换图' : '传底图'}</Button>
      <Button variant="destructive" size="xs" onClick={onRemove}><Trash2 className="size-3.5" /> {hasImage ? '移除' : '清空'}</Button>
    </div>
  </div>;
}

export function FloorPlanCalibration({ plan, open, onToggle, onChange }: {
  plan: FloorPlanConfig; open: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<FloorPlanConfig>) => void;
}) {
  const Chevron = open ? ChevronUp : ChevronDown;
  return <>
    <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-muted-foreground">
      <span className="flex items-center gap-1.5"><Move className="size-3.5" /> 拖动圆心与标点定位</span>
      <button type="button" aria-expanded={open} onClick={onToggle}
        className="inline-flex cursor-pointer items-center gap-1 font-semibold hover:text-primary-strong">
        <SlidersHorizontal className="size-3" /> {open ? '收起设置' : '图层设置'} <Chevron className="size-3" />
      </button>
    </div>
    {open && <div className="grid gap-3 rounded-xl border border-border bg-muted p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {COMPASS_LAYERS.map(([key, label]) => <button key={key} type="button" className={cn(profileChip, plan[key] && 'is-active')}
            aria-pressed={plan[key]} onClick={() => onChange({ [key]: !plan[key] })}>
            {plan[key] && <Check className="size-3" />} <span>{label}</span>
          </button>)}
          {plan.vectorPlan && (
            <button
              type="button"
              className={cn(profileChip, plan.showVectorLayer !== false && 'is-active')}
              aria-pressed={plan.showVectorLayer !== false}
              onClick={() => onChange({ showVectorLayer: plan.showVectorLayer === false })}
            >
              {plan.showVectorLayer !== false && <Check className="size-3" />} <span>矢量形峦</span>
            </button>
          )}
        </div>
        <IconLabelButton icon={RotateCcw} iconClassName="size-3" variant="ghost" size="xs"
          onClick={() => onChange({
          compassCenterX: 50, compassCenterY: 50, compassSize: 58, compassOpacity: 78, fineAngle: 0,
        })}>
          复位
        </IconLabelButton>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {COMPASS_SLIDERS.map(({ key, label, suffix, min, max, step }) => <label key={key} className="grid gap-1 font-semibold text-content-secondary">
          <span className="flex justify-between">{label}<b>{plan[key]}{suffix}</b></span>
          <Slider min={min} max={max} step={step} value={plan[key]}
            onChange={(event) => onChange({ [key]: Number(event.target.value) })} />
        </label>)}
      </div>
    </div>}
  </>;
}

export function FloorPlanGrid() {
  return <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 grid grid-cols-3 grid-rows-3">
    {Array.from({ length: 9 }, (_, index) => <div key={index} className="border border-dashed border-[color-mix(in_srgb,var(--accent-strong)_45%,transparent)]" />)}
  </div>;
}
