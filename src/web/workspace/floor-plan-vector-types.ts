import type { FloorMarkerKind, FloorPlanMarker } from './fengshui-store';

export type VectorRoomKind =
  | 'living'
  | 'masterBed'
  | 'bedroom'
  | 'kitchen'
  | 'bath'
  | 'study'
  | 'balcony';

export type VectorOpeningKind = 'mainDoor' | 'roomDoor' | 'window' | 'balconyDoor';

export type FloorPlanVectorSource = 'sketch' | 'template' | 'ai_photo' | 'ai_sketch';

export type VectorPoint = {
  x: number; // 0-100 (%)
  y: number; // 0-100 (%)
};

export interface VectorRoom {
  id: string;
  kind: VectorRoomKind;
  label: string;
  x: number; // top-left X in 0-100 (%)
  y: number; // top-left Y in 0-100 (%)
  width: number; // width in 0-100 (%)
  height: number; // height in 0-100 (%)
  residentId?: string;
  bedHead?: 'top' | 'bottom' | 'left' | 'right';
}

export interface VectorOpening {
  id: string;
  kind: VectorOpeningKind;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface FloorPlanVectorPlan {
  version: 1;
  source: FloorPlanVectorSource;
  aspectRatio: number; // width / height, e.g. 4 / 3
  outline: VectorPoint[];
  rooms: VectorRoom[];
  openings: VectorOpening[];
}

export interface VectorRoomMetaItem {
  kind: VectorRoomKind;
  label: string;
  short: string;
  markerKind: FloorMarkerKind;
  fill: string;
  stroke: string;
}

export const VECTOR_ROOM_META: readonly VectorRoomMetaItem[] = [
  {
    kind: 'living',
    label: '客厅',
    short: '厅',
    markerKind: 'living',
    fill: 'rgba(217, 155, 67, 0.18)',
    stroke: '#b8761c',
  },
  {
    kind: 'masterBed',
    label: '主卧',
    short: '主',
    markerKind: 'masterBed',
    fill: 'rgba(139, 92, 246, 0.16)',
    stroke: '#6d28d9',
  },
  {
    kind: 'bedroom',
    label: '次卧',
    short: '卧',
    markerKind: 'masterBed',
    fill: 'rgba(99, 102, 241, 0.15)',
    stroke: '#4338ca',
  },
  {
    kind: 'kitchen',
    label: '厨房',
    short: '厨',
    markerKind: 'kitchen',
    fill: 'rgba(239, 68, 68, 0.15)',
    stroke: '#dc2626',
  },
  {
    kind: 'bath',
    label: '卫生间',
    short: '卫',
    markerKind: 'bath',
    fill: 'rgba(14, 165, 233, 0.17)',
    stroke: '#0284c7',
  },
  {
    kind: 'study',
    label: '书房',
    short: '书',
    markerKind: 'study',
    fill: 'rgba(16, 185, 129, 0.16)',
    stroke: '#059669',
  },
  {
    kind: 'balcony',
    label: '阳台',
    short: '阳',
    markerKind: 'living',
    fill: 'rgba(34, 197, 94, 0.14)',
    stroke: '#16a34a',
  },
] as const;

export const VECTOR_OPENING_META: ReadonlyArray<{
  kind: VectorOpeningKind;
  label: string;
  stroke: string;
}> = [
  { kind: 'mainDoor', label: '入户大门', stroke: '#b91c1c' },
  { kind: 'roomDoor', label: '房门', stroke: '#7c2d12' },
  { kind: 'window', label: '窗户', stroke: '#0284c7' },
  { kind: 'balconyDoor', label: '阳台推拉门', stroke: '#059669' },
] as const;

export const MAX_VECTOR_OUTLINE_POINTS = 48;
export const MAX_VECTOR_ROOMS = 24;
export const MAX_VECTOR_OPENINGS = 32;

const VALID_SOURCES = new Set<FloorPlanVectorSource>(['sketch', 'template', 'ai_photo', 'ai_sketch']);
const VALID_BED_HEADS = new Set(['top', 'bottom', 'left', 'right']);
const ROOM_META_BY_KIND = new Map(VECTOR_ROOM_META.map((item) => [item.kind, item]));
const OPENING_KIND_SET = new Set<VectorOpeningKind>(VECTOR_OPENING_META.map((item) => item.kind));

function clampPct(value: unknown, fallback: number, min = 0, max = 100): number {
  const num = Number(value);
  return Number.isFinite(num) ? Math.min(max, Math.max(min, Math.round(num * 100) / 100)) : fallback;
}

function trimVectorLabel(value: unknown, max: number, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : fallback;
}

export function getVectorRoomMeta(kind: VectorRoomKind): VectorRoomMetaItem {
  return ROOM_META_BY_KIND.get(kind) ?? VECTOR_ROOM_META[0]!;
}

export function sanitizeFloorPlanVectorPlan(raw: unknown): FloorPlanVectorPlan | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const input = raw as Partial<FloorPlanVectorPlan>;
  const source: FloorPlanVectorSource =
    typeof input.source === 'string' && VALID_SOURCES.has(input.source as FloorPlanVectorSource)
      ? (input.source as FloorPlanVectorSource)
      : 'sketch';
  const aspectRaw = Number(input.aspectRatio);
  const aspectRatio = Number.isFinite(aspectRaw) ? Math.min(3, Math.max(0.35, Math.round(aspectRaw * 1000) / 1000)) : 4 / 3;

  const outline: VectorPoint[] = Array.isArray(input.outline)
    ? input.outline
        .filter((pt): pt is VectorPoint => Boolean(pt && typeof pt === 'object' && !Array.isArray(pt)))
        .slice(0, MAX_VECTOR_OUTLINE_POINTS)
        .map((pt) => ({ x: clampPct(pt.x, 10), y: clampPct(pt.y, 10) }))
    : [];

  const rooms: VectorRoom[] = Array.isArray(input.rooms)
    ? input.rooms
        .filter((row): row is VectorRoom => Boolean(row && typeof row === 'object' && !Array.isArray(row)))
        .slice(0, MAX_VECTOR_ROOMS)
        .map((row, index) => {
          const kind = ROOM_META_BY_KIND.has(row.kind) ? row.kind : 'living';
          const meta = getVectorRoomMeta(kind);
          const x = clampPct(row.x, 10, 0, 96);
          const y = clampPct(row.y, 10, 0, 96);
          const width = clampPct(row.width, 20, 4, 100 - x);
          const height = clampPct(row.height, 20, 4, 100 - y);
          const residentId = typeof row.residentId === 'string' && row.residentId.trim()
            ? row.residentId.trim().slice(0, 64)
            : undefined;
          const bedHead =
            typeof row.bedHead === 'string' && VALID_BED_HEADS.has(row.bedHead)
              ? (row.bedHead as VectorRoom['bedHead'])
              : undefined;
          return {
            id: typeof row.id === 'string' && row.id.trim() ? row.id.trim().slice(0, 48) : `vr_${index + 1}`,
            kind,
            label: trimVectorLabel(row.label, 20, meta.label),
            x,
            y,
            width,
            height,
            ...(residentId ? { residentId } : {}),
            ...(bedHead ? { bedHead } : {}),
          };
        })
    : [];

  const openings: VectorOpening[] = Array.isArray(input.openings)
    ? input.openings
        .filter((row): row is VectorOpening => Boolean(row && typeof row === 'object' && !Array.isArray(row)))
        .slice(0, MAX_VECTOR_OPENINGS)
        .map((row, index) => ({
          id: typeof row.id === 'string' && row.id.trim() ? row.id.trim().slice(0, 48) : `vo_${index + 1}`,
          kind: OPENING_KIND_SET.has(row.kind) ? row.kind : 'roomDoor',
          x1: clampPct(row.x1, 50),
          y1: clampPct(row.y1, 50),
          x2: clampPct(row.x2, 56),
          y2: clampPct(row.y2, 50),
        }))
    : [];

  return {
    version: 1,
    source,
    aspectRatio,
    outline,
    rooms,
    openings,
  };
}

export type FloorPlanTemplateKey = 'studio' | 'one_bed' | 'two_bed' | 'l_missing' | 'blank';

export interface FloorPlanTemplateSpec {
  key: FloorPlanTemplateKey;
  label: string;
  hint: string;
  plan: () => FloorPlanVectorPlan;
}

const clonePlan = (plan: FloorPlanVectorPlan): FloorPlanVectorPlan => ({
  ...plan,
  outline: plan.outline.map((p) => ({ ...p })),
  rooms: plan.rooms.map((r) => ({ ...r })),
  openings: plan.openings.map((o) => ({ ...o })),
});

export const FLOOR_PLAN_TEMPLATES: readonly FloorPlanTemplateSpec[] = [
  {
    key: 'studio',
    label: '租房单间',
    hint: '开间公寓 / 合租主卧自带独卫',
    plan: () =>
      clonePlan({
        version: 1,
        source: 'template',
        aspectRatio: 4 / 3,
        outline: [
          { x: 14, y: 12 },
          { x: 86, y: 12 },
          { x: 86, y: 88 },
          { x: 14, y: 88 },
        ],
        rooms: [
          { id: 'r_bath', kind: 'bath', label: '卫生间', x: 14, y: 58, width: 24, height: 30 },
          { id: 'r_kitchen', kind: 'kitchen', label: '厨区', x: 14, y: 12, width: 24, height: 22 },
          { id: 'r_bed', kind: 'masterBed', label: '起居卧区', x: 38, y: 12, width: 48, height: 60, bedHead: 'top' },
          { id: 'r_balcony', kind: 'balcony', label: '采光阳台', x: 38, y: 72, width: 48, height: 16 },
        ],
        openings: [
          { id: 'o_main', kind: 'mainDoor', x1: 20, y1: 12, x2: 30, y2: 12 },
          { id: 'o_bath', kind: 'roomDoor', x1: 38, y1: 64, x2: 38, y2: 74 },
          { id: 'o_win', kind: 'balconyDoor', x1: 50, y1: 88, x2: 74, y2: 88 },
        ],
      }),
  },
  {
    key: 'one_bed',
    label: '一室一厅',
    hint: '典型长租一居室（上北下南参考）',
    plan: () =>
      clonePlan({
        version: 1,
        source: 'template',
        aspectRatio: 4 / 3,
        outline: [
          { x: 12, y: 12 },
          { x: 88, y: 12 },
          { x: 88, y: 88 },
          { x: 12, y: 88 },
        ],
        rooms: [
          { id: 'r_kitchen', kind: 'kitchen', label: '厨房', x: 12, y: 12, width: 26, height: 32 },
          { id: 'r_bath', kind: 'bath', label: '卫生间', x: 12, y: 44, width: 26, height: 28 },
          { id: 'r_living', kind: 'living', label: '客厅', x: 38, y: 12, width: 28, height: 60 },
          { id: 'r_master', kind: 'masterBed', label: '主卧', x: 66, y: 12, width: 22, height: 60, bedHead: 'top' },
          { id: 'r_balcony', kind: 'balcony', label: '南阳台', x: 38, y: 72, width: 50, height: 16 },
        ],
        openings: [
          { id: 'o_main', kind: 'mainDoor', x1: 42, y1: 12, x2: 52, y2: 12 },
          { id: 'o_bath', kind: 'roomDoor', x1: 38, y1: 52, x2: 38, y2: 60 },
          { id: 'o_master', kind: 'roomDoor', x1: 66, y1: 28, x2: 66, y2: 38 },
          { id: 'o_win', kind: 'balconyDoor', x1: 44, y1: 88, x2: 62, y2: 88 },
          { id: 'o_bedwin', kind: 'window', x1: 70, y1: 88, x2: 84, y2: 88 },
        ],
      }),
  },
  {
    key: 'two_bed',
    label: '两室一厅',
    hint: '南北通透标准两居',
    plan: () =>
      clonePlan({
        version: 1,
        source: 'template',
        aspectRatio: 4 / 3,
        outline: [
          { x: 10, y: 10 },
          { x: 90, y: 10 },
          { x: 90, y: 90 },
          { x: 10, y: 90 },
        ],
        rooms: [
          { id: 'r_kitchen', kind: 'kitchen', label: '厨房', x: 10, y: 10, width: 24, height: 28 },
          { id: 'r_bath', kind: 'bath', label: '卫生间', x: 10, y: 38, width: 24, height: 24 },
          { id: 'r_sec', kind: 'bedroom', label: '次卧', x: 10, y: 62, width: 28, height: 28, bedHead: 'left' },
          { id: 'r_living', kind: 'living', label: '客餐厅', x: 34, y: 10, width: 32, height: 64 },
          { id: 'r_balcony', kind: 'balcony', label: '客厅阳台', x: 38, y: 74, width: 28, height: 16 },
          { id: 'r_master', kind: 'masterBed', label: '主卧', x: 66, y: 10, width: 24, height: 80, bedHead: 'right' },
        ],
        openings: [
          { id: 'o_main', kind: 'mainDoor', x1: 46, y1: 10, x2: 56, y2: 10 },
          { id: 'o_kitchen', kind: 'roomDoor', x1: 34, y1: 18, x2: 34, y2: 28 },
          { id: 'o_bath', kind: 'roomDoor', x1: 34, y1: 45, x2: 34, y2: 54 },
          { id: 'o_sec', kind: 'roomDoor', x1: 38, y1: 68, x2: 38, y2: 74 },
          { id: 'o_master', kind: 'roomDoor', x1: 66, y1: 40, x2: 66, y2: 50 },
          { id: 'o_balc', kind: 'balconyDoor', x1: 42, y1: 90, x2: 62, y2: 90 },
          { id: 'o_win1', kind: 'window', x1: 70, y1: 90, x2: 86, y2: 90 },
          { id: 'o_win2', kind: 'window', x1: 14, y1: 90, x2: 32, y2: 90 },
        ],
      }),
  },
  {
    key: 'l_missing',
    label: 'L型缺角户型',
    hint: '带凹缺演示（自动测缺角%）',
    plan: () =>
      clonePlan({
        version: 1,
        source: 'template',
        aspectRatio: 4 / 3,
        outline: [
          { x: 10, y: 12 },
          { x: 56, y: 12 },
          { x: 56, y: 42 },
          { x: 90, y: 42 },
          { x: 90, y: 88 },
          { x: 10, y: 88 },
        ],
        rooms: [
          { id: 'r_kitchen', kind: 'kitchen', label: '厨房', x: 10, y: 12, width: 22, height: 30 },
          { id: 'r_bath', kind: 'bath', label: '卫生间', x: 32, y: 12, width: 24, height: 30 },
          { id: 'r_living', kind: 'living', label: '客厅', x: 10, y: 42, width: 46, height: 46 },
          { id: 'r_master', kind: 'masterBed', label: '主卧', x: 56, y: 42, width: 34, height: 46, bedHead: 'right' },
        ],
        openings: [
          { id: 'o_main', kind: 'mainDoor', x1: 24, y1: 88, x2: 34, y2: 88 },
          { id: 'o_bath', kind: 'roomDoor', x1: 40, y1: 42, x2: 48, y2: 42 },
          { id: 'o_master', kind: 'roomDoor', x1: 56, y1: 56, x2: 56, y2: 66 },
          { id: 'o_win', kind: 'window', x1: 64, y1: 88, x2: 82, y2: 88 },
        ],
      }),
  },
  {
    key: 'blank',
    label: '空白自由手绘',
    hint: '自己画外框与房间',
    plan: () =>
      clonePlan({
        version: 1,
        source: 'sketch',
        aspectRatio: 4 / 3,
        outline: [],
        rooms: [],
        openings: [],
      }),
  },
] as const;

export function createTemplateVectorPlan(key: FloorPlanTemplateKey): FloorPlanVectorPlan {
  const found = FLOOR_PLAN_TEMPLATES.find((item) => item.key === key);
  return (found ?? FLOOR_PLAN_TEMPLATES[0]!).plan();
}

export function createMarkerFromVectorRoom(room: VectorRoom, id: string): FloorPlanMarker {
  const meta = getVectorRoomMeta(room.kind);
  return {
    id,
    kind: meta.markerKind,
    label: room.label,
    x: Math.round((room.x + room.width / 2) * 100) / 100,
    y: Math.round((room.y + room.height / 2) * 100) / 100,
  };
}
