import { Crosshair, DoorOpen, MapPinned, MousePointer, PenTool, Sparkles, SquarePlus, Trash2 } from 'lucide-react';
import { Button, Input, Select } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import {
  FLOOR_PLAN_TEMPLATES,
  MAX_VECTOR_OPENINGS,
  MAX_VECTOR_ROOMS,
  VECTOR_OPENING_META,
  VECTOR_ROOM_META,
  type FloorPlanTemplateKey,
  type FloorPlanVectorPlan,
  type ResidentMember,
  type VectorOpeningKind,
  type VectorRoomKind,
} from './fengshui-store';
import { profileChip } from './fengshui-styles';
import { rotateOpening90 } from './floor-plan-vector-snap';
import type { VectorEditTool } from './FloorPlanVectorLayer';

export interface FloorPlanSketchToolbarProps {
  hasImage: boolean;
  recognizing: boolean;
  vectorPlan?: FloorPlanVectorPlan;
  tool: VectorEditTool;
  selectedId: string | null;
  taijiAligned: boolean;
  residents: readonly ResidentMember[];
  onToolChange: (tool: VectorEditTool) => void;
  onRunVision: () => void;
  onApplyTemplate: (key: FloorPlanTemplateKey) => void;
  onChangePlan: (next: FloorPlanVectorPlan) => void;
  onSelectId: (id: string | null) => void;
  onAlignTaiji: () => void;
  onSyncMarkers: () => void;
  onNotify?: (message: string) => void;
}

const TOOLS: ReadonlyArray<{ tool: VectorEditTool; label: string; Icon: typeof MousePointer }> = [
  { tool: 'select', label: '微调', Icon: MousePointer },
  { tool: 'drawRoom', label: '画房间', Icon: PenTool },
  { tool: 'mainDoor', label: '加门', Icon: DoorOpen },
  { tool: 'roomDoor', label: '内门', Icon: SquarePlus },
  { tool: 'window', label: '加窗', Icon: SquarePlus },
];

export function FloorPlanSketchToolbar({
  hasImage,
  recognizing,
  vectorPlan,
  tool,
  selectedId,
  taijiAligned,
  residents,
  onToolChange,
  onRunVision,
  onApplyTemplate,
  onChangePlan,
  onSelectId,
  onAlignTaiji,
  onSyncMarkers,
  onNotify,
}: FloorPlanSketchToolbarProps) {
  const selectedRoom = vectorPlan?.rooms.find((r) => r.id === selectedId);
  const selectedOpening = vectorPlan?.openings.find((o) => o.id === selectedId);

  return (
    <div className="grid gap-2 border-b border-border pb-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {hasImage && (
            <Button type="button" variant="primary" size="xs" disabled={recognizing} onClick={onRunVision}>
              <Sparkles className="size-3.5" />
              <span>{recognizing ? '识别中…' : 'AI 识别户型/手绘'}</span>
            </Button>
          )}
          {TOOLS.map(({ tool: itemTool, label, Icon }) => (
            <button
              key={itemTool}
              type="button"
              className={cn(profileChip, tool === itemTool && 'is-active')}
              onClick={() => {
                if (itemTool === 'drawRoom' && (vectorPlan?.rooms.length ?? 0) >= MAX_VECTOR_ROOMS) {
                  onNotify?.(`户型图最多可添加 ${MAX_VECTOR_ROOMS} 个房间，请先删除一个房间再继续添加。`);
                  return;
                }
                if (
                  (itemTool === 'mainDoor' || itemTool === 'roomDoor' || itemTool === 'window') &&
                  (vectorPlan?.openings.length ?? 0) >= MAX_VECTOR_OPENINGS
                ) {
                  onNotify?.(`户型图最多可添加 ${MAX_VECTOR_OPENINGS} 处门窗，请先删除一处门窗再继续添加。`);
                  return;
                }
                onToolChange(itemTool);
              }}
            >
              <Icon className="size-3" />
              <span>{label}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Select
            aria-label="套用户型模板"
            className="min-h-7 w-32 py-0.5 text-xs"
            value=""
            onChange={(event) => {
              const val = event.target.value as FloorPlanTemplateKey | '';
              if (val) onApplyTemplate(val);
            }}
          >
            <option value="">套用速画模板…</option>
            {FLOOR_PLAN_TEMPLATES.map((tpl) => (
              <option key={tpl.key} value={tpl.key}>
                {tpl.label}
              </option>
            ))}
          </Select>
          {vectorPlan && !taijiAligned && (
            <Button type="button" variant="secondary" size="xs" onClick={onAlignTaiji}>
              <Crosshair className="size-3.5" />
              <span>对齐太极点</span>
            </Button>
          )}
          {vectorPlan && vectorPlan.rooms.length > 0 && (
            <Button type="button" variant="ghost" size="xs" onClick={onSyncMarkers}>
              <MapPinned className="size-3.5" />
              <span>同步标点</span>
            </Button>
          )}
        </div>
      </div>

      {vectorPlan && selectedRoom && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted px-2.5 py-1.5">
          <strong className="text-foreground">选中空间</strong>
          <Select
            aria-label="空间类型"
            className="min-h-7 w-24 py-0.5 text-xs"
            value={selectedRoom.kind}
            onChange={(event) => {
              const kind = event.target.value as VectorRoomKind;
              const meta = VECTOR_ROOM_META.find((m) => m.kind === kind)!;
              onChangePlan({
                ...vectorPlan,
                rooms: vectorPlan.rooms.map((r) =>
                  r.id === selectedRoom.id ? { ...r, kind, label: meta.label } : r,
                ),
              });
            }}
          >
            {VECTOR_ROOM_META.map((m) => (
              <option key={m.kind} value={m.kind}>
                {m.label}
              </option>
            ))}
          </Select>
          <Input
            aria-label="空间名称"
            className="h-7 w-24 text-xs font-bold"
            value={selectedRoom.label}
            onChange={(event) =>
              onChangePlan({
                ...vectorPlan,
                rooms: vectorPlan.rooms.map((r) =>
                  r.id === selectedRoom.id ? { ...r, label: event.target.value.slice(0, 20) } : r,
                ),
              })
            }
          />
          {residents.length > 1 && (selectedRoom.kind === 'masterBed' || selectedRoom.kind === 'bedroom') && (
            <Select
              aria-label="居住人分配"
              className="min-h-7 w-28 py-0.5 text-xs"
              value={selectedRoom.residentId ?? ''}
              onChange={(event) => {
                const residentId = event.target.value || undefined;
                onChangePlan({
                  ...vectorPlan,
                  rooms: vectorPlan.rooms.map((r) =>
                    r.id === selectedRoom.id ? { ...r, residentId } : r,
                  ),
                });
              }}
            >
              <option value="">自动匹配家人</option>
              {residents.map((res) => (
                <option key={res.id} value={res.id}>
                  {res.name}
                </option>
              ))}
            </Select>
          )}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={`删除空间 ${selectedRoom.label}`}
            onClick={() => {
              onChangePlan({
                ...vectorPlan,
                rooms: vectorPlan.rooms.filter((r) => r.id !== selectedRoom.id),
              });
              onSelectId(null);
            }}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      )}

      {vectorPlan && selectedOpening && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted px-2.5 py-1.5">
          <strong className="text-foreground">选中门窗</strong>
          <Select
            aria-label="门窗类型"
            className="min-h-7 w-28 py-0.5 text-xs"
            value={selectedOpening.kind}
            onChange={(event) =>
              onChangePlan({
                ...vectorPlan,
                openings: vectorPlan.openings.map((o) =>
                  o.id === selectedOpening.id ? { ...o, kind: event.target.value as VectorOpeningKind } : o,
                ),
              })
            }
          >
            {VECTOR_OPENING_META.map((m) => (
              <option key={m.kind} value={m.kind}>
                {m.label}
              </option>
            ))}
          </Select>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={() => {
              const rotated = rotateOpening90(selectedOpening, vectorPlan.aspectRatio);
              onChangePlan({
                ...vectorPlan,
                openings: vectorPlan.openings.map((o) =>
                  o.id === selectedOpening.id ? rotated : o,
                ),
              });
            }}
          >
            旋转 90°
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label="删除门窗"
            onClick={() => {
              onChangePlan({
                ...vectorPlan,
                openings: vectorPlan.openings.filter((o) => o.id !== selectedOpening.id),
              });
              onSelectId(null);
            }}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      )}
    </div>
  );
}
