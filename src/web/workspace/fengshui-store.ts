import { normalizeYear } from '../../core/date-coord-normalize';
import { createClientId } from '../../lib/client-id';
import { warnDev } from '../../lib/dev-log';
import { isChinaDstApplicable } from '../../systems/china-dst';
import { civilShichenHours } from '../../systems/shared/shichen';
import { mountains, mountainTrigram } from '../../systems/compass';
import { onStorageChange, requireBrowserStorage } from '../browser-storage';
import { withSettingsWriteLock } from '../web-settings';
import { deleteFloorPlanImageBlob, loadFloorPlanImageBlob } from './floor-plan-persistence';
import { BACKUP_SETTINGS_RESTORED_EVENT } from './workspace-preferences';
import {
  sanitizeFloorPlanVectorPlan,
  type FloorPlanVectorPlan,
} from './floor-plan-vector-types';

export { openImageDatabase, deleteFloorPlanImageBlob, loadFloorPlanImageBlob, saveFloorPlanImageBlob } from './floor-plan-persistence';
export * from './floor-plan-vector-types';

export type PlanDirection = typeof PLAN_DIRECTION_OPTIONS[number]['value'];
export type FloorMarkerKind = typeof FLOOR_MARKER_META[number]['kind'];

export const MAX_FLOOR_PLAN_MARKERS = 30;

export interface FloorPlanMarker {
  id: string; kind: FloorMarkerKind; label: string; x: number; // 0-100 (%)
  y: number; // 0-100 (%)
}

export interface FloorPlanConfig {
  /** undefined uses the profile ID as the image key, an empty value marks a removed image. */
  imageId?: string; imageName: string; imageWidth: number; imageHeight: number; compassCenterX: number;
  compassCenterY: number; compassSize: number; compassOpacity: number; topDirection: PlanDirection;
  fineAngle: number; showCompass: boolean; showBazhaiLayer: boolean; showXuankongLayer: boolean;
  showNineGrid: boolean; showMarkers: boolean; markers: FloorPlanMarker[];
  vectorPlan?: FloorPlanVectorPlan; showVectorLayer?: boolean;
}

export type ResidentClock =
  | { hour: number; minute: number; second: number }
  | { kind: 'shichen'; index: number };

export interface ResidentMember {
  id: string; name: string; birthYear: number; birthMonth?: number; birthDay?: number;
  clock?: ResidentClock; timezone?: number; timeZoneId?: string; applyChinaDst?: boolean;
  /** 仅在转入择日八字时沿用。命卦年界直接比较出生瞬时。 */
  trueSolarLongitude?: number;
  gender: 'male' | 'female'; role?: string; caseId?: string;
}

export interface HouseProfile {
  id: string; name: string; location: string; floor: string; notes: string;
  orientationKind: 'mountain' | 'degree'; sitMountain: string; degree: number;
  degreeReading: 'sit' | 'facing'; measurementTarget: 'balcony' | 'door';
  northReference: 'true' | 'magnetic' | 'unspecified'; magneticDeclination: number;
  uncertaintyDegrees: number; constructionYear: number; moveInYear?: number; xuankongMode: '下卦' | '替卦';
  flowGranularity: 'year' | 'date'; flowYear: number; flowDate: string; // YYYY-MM-DD
  flowHour?: number;
  flowMinute?: number;
  flowSecond?: number;
  residents: ResidentMember[]; primaryResidentId: string;
  roomPlacements: Partial<Record<FloorMarkerKind, string>>; hasCompletedWizard?: boolean;
  floorPlan: FloorPlanConfig; updatedAt: string;
}

export interface HouseProfilesStore {
  version: 1; readFailed?: true; activeId: string; profiles: HouseProfile[];
}

export const FLOOR_MARKER_META = ([
  ['door', '大门入户', '门'], ['masterBed', '主卧床位', '卧'], ['kitchen', '厨房灶位', '灶'],
  ['study', '书房办公', '书'], ['living', '客厅中堂', '厅'], ['bath', '卫生间', '卫'],
] as const).map(([kind, label, short]) => ({ kind, label, short }));

export const SIMPLE_HOUSE_DIRECTIONS = ([
  ['北', '南', '坎', '子', 0], ['南', '北', '离', '午', 180],
  ['东', '西', '震', '卯', 90], ['西', '东', '兑', '酉', 270],
  ['东南', '西北', '巽', '巽', 135], ['西南', '东北', '坤', '坤', 225],
  ['西北', '东南', '乾', '乾', 315], ['东北', '西南', '艮', '艮', 45],
] as const).map(([sit, face, trigram, sitMountain, degree]) => {
  const label = `坐${sit}朝${face}`;
  return { label, facingLabel: `朝${face}（${label}）`, trigram, sitMountain, degree, facingDegree: (degree + 180) % 360 };
});

export function getSimpleDirectionLabel(sitMountain: string): string {
  const trigram = mountains.includes(sitMountain) ? mountainTrigram(sitMountain) : '坎';
  return SIMPLE_HOUSE_DIRECTIONS.find((direction) => direction.trigram === trigram)?.label ?? '坐北朝南';
}

/** 'unknown' 仅作为内存态未校准哨兵（供报告/几何计算输出“待定”），持久化与下拉框统一收敛为 'north'（上北下南）。 */
export const PLAN_DIRECTION_OPTIONS = ([
  ['unknown', '请选择图纸上方朝向', 0], ['north', '北', 0], ['northeast', '东北', -45],
  ['east', '东', -90], ['southeast', '东南', -135], ['south', '南', 180],
  ['southwest', '西南', 135], ['west', '西', 90], ['northwest', '西北', 45],
] as const).map(([value, label, rotation]) => ({ value, label, rotation }));

export const PROFILES_STORAGE_KEY = 'mingyu.v2.fengshui.profiles.v1';
const DEFAULT_HOUSE_PROFILE_ID = 'house_default';

function localDate(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function parseHouseYear(value: unknown): number | undefined {
  return typeof value === 'number' || typeof value === 'string'
    ? normalizeYear(value, 'residential')
    : undefined;
}

export function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const num = Number(value);
  return Number.isFinite(num) ? Math.min(max, Math.max(min, num)) : fallback;
}

const floorPlanDefaults = {
  imageName: '', imageWidth: 0, imageHeight: 0,
  compassCenterX: 50, compassCenterY: 50, compassSize: 58, compassOpacity: 78,
  topDirection: 'north', fineAngle: 0, showCompass: true, showBazhaiLayer: true,
  showXuankongLayer: true, showNineGrid: false, showMarkers: true,
} satisfies Omit<FloorPlanConfig, 'markers'>;

export function createDefaultFloorPlan(): FloorPlanConfig {
  return { ...floorPlanDefaults, markers: [] };
}

export function createDefaultHouseProfile(overrides?: Partial<HouseProfile>): HouseProfile {
  const now = new Date();
  const id = overrides?.id || createClientId('house');
  const primaryResidentId = overrides?.primaryResidentId || `res_${id}_1`;
  return {
    id, name: '主宅方案', location: '', floor: '', notes: '',
    orientationKind: 'degree', sitMountain: '子', degree: 180, degreeReading: 'facing',
    measurementTarget: 'balcony', northReference: 'true', magneticDeclination: 0, uncertaintyDegrees: 1,
    constructionYear: 2024, xuankongMode: '下卦', flowGranularity: 'year',
    flowYear: now.getFullYear(), flowDate: localDate(now),
    residents: [{ id: primaryResidentId, name: '宅主', birthYear: 1990, gender: 'male', role: '宅主' }],
    primaryResidentId, roomPlacements: {}, hasCompletedWizard: false,
    floorPlan: createDefaultFloorPlan(), updatedAt: now.toISOString(),
    ...overrides,
  };
}

const VALID_ROOM_DIRS = new Set(['北', '东北', '东', '东南', '南', '西南', '西', '西北', '中']);

function sanitizeRoomPlacements(raw: unknown): HouseProfile['roomPlacements'] {
  if (!raw || typeof raw !== 'object') return {};
  const placements = raw as Record<string, unknown>;
  return Object.fromEntries(FLOOR_MARKER_META.flatMap(({ kind }) => {
    const direction = placements[kind];
    return typeof direction === 'string' && VALID_ROOM_DIRS.has(direction) ? [[kind, direction]] : [];
  }));
}

function trimText(value: unknown, max: number, fallback = ''): string {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : fallback;
}

function roundedInRange(value: unknown, min: number, max: number): number | undefined {
  return typeof value === 'number' && value >= min && value <= max ? Math.round(value) : undefined;
}

const clipText = (value: unknown, limit: number) => typeof value === 'string' ? value.slice(0, limit) : '';

function sanitizeResidents(raw: unknown, base: HouseProfile): ResidentMember[] {
  if (!Array.isArray(raw)) return base.residents;
  const residents = raw.filter((row): row is ResidentMember => Boolean(row && typeof row === 'object'))
    .map((row, index): ResidentMember => {
      const birthMonth = roundedInRange(row.birthMonth, 1, 12), birthDay = roundedInRange(row.birthDay, 1, 31);
      const role = trimText(row.role, 20);
      const timeZoneId = trimText(row.timeZoneId, Infinity), caseId = trimText(row.caseId, Infinity);
      const birthYear = Math.round(clampNumber(row.birthYear, 1990, 1900, 2100));
      const timezone = typeof row.timezone === 'number' && Number.isFinite(row.timezone) ? row.timezone : undefined;
      const rawClock = row.clock && typeof row.clock === 'object' ? row.clock as Record<string, unknown> : undefined;
      const clock = (() => {
        if (!rawClock) return undefined;
        if (rawClock.kind === 'shichen') {
          return typeof rawClock.index === 'number' && Number.isInteger(rawClock.index) && rawClock.index >= 0 && rawClock.index <= 12
            ? { kind: 'shichen' as const, index: rawClock.index }
            : undefined;
        }
        if ('hour' in rawClock && typeof rawClock.hour === 'number' && Number.isInteger(rawClock.hour) && rawClock.hour >= 0 && rawClock.hour <= 23) {
          const minute = typeof rawClock.minute === 'number' && Number.isInteger(rawClock.minute) && rawClock.minute >= 0 && rawClock.minute <= 59 ? rawClock.minute : 0;
          const second = typeof rawClock.second === 'number' && Number.isInteger(rawClock.second) && rawClock.second >= 0 && rawClock.second <= 59 ? rawClock.second : 0;
          return { hour: rawClock.hour, minute, second };
        }
        return undefined;
      })();
      const keepChinaDst = row.applyChinaDst === true && birthMonth !== undefined && birthDay !== undefined
        && isChinaDstApplicable({
          year: birthYear,
          month: birthMonth,
          day: birthDay,
          timezone,
          timeZoneId: timeZoneId || undefined,
          ...(clock && 'hour' in clock
            ? { hour: clock.hour, minute: clock.minute }
            : clock && 'kind' in clock && clock.kind === 'shichen'
              ? { shichen: civilShichenHours(clock.index) }
              : {}),
        });
      return {
        id: typeof row.id === 'string' && row.id ? row.id : `res_${base.id}_${index + 1}`,
        name: trimText(row.name, 40, `成员${index + 1}`),
        birthYear,
        gender: row.gender === 'female' ? 'female' : 'male',
        ...(birthMonth !== undefined && { birthMonth }), ...(birthDay !== undefined && { birthDay }),
        ...(clock && { clock }),
        ...(timezone !== undefined && { timezone }),
        ...(keepChinaDst && { applyChinaDst: true }),
        ...(typeof row.trueSolarLongitude === 'number' && Math.abs(row.trueSolarLongitude) <= 180 && { trueSolarLongitude: row.trueSolarLongitude }),
        ...(timeZoneId && { timeZoneId }), ...(role && { role }), ...(caseId && { caseId }),
      };
    });
  return residents.length ? residents : base.residents;
}

const planLimits = {
  imageWidth: [0, 100_000], imageHeight: [0, 100_000], compassCenterX: [0, 100], compassCenterY: [0, 100],
  compassSize: [18, 95], compassOpacity: [20, 100], fineAngle: [-22.5, 22.5],
} as const;

function sanitizeFloorPlan(raw: Partial<FloorPlanConfig> | undefined): FloorPlanConfig {
  const input = raw && typeof raw === 'object' ? raw : {};
  const plan = createDefaultFloorPlan();
  for (const key of Object.keys(planLimits) as Array<keyof typeof planLimits>) {
    const [min, max] = planLimits[key];
    plan[key] = clampNumber(input[key], plan[key], min, max);
  }
  const markers = Array.isArray(input.markers) ? input.markers
    .filter((row) => Boolean(row && typeof row === 'object')).map((row, index): FloorPlanMarker => {
      const meta = FLOOR_MARKER_META.find(({ kind }) => kind === row.kind);
      return {
        id: typeof row.id === 'string' && row.id ? row.id : `mk_${index}_${Date.now()}`,
        kind: meta?.kind ?? 'door', label: trimText(row.label, 24, meta?.label ?? '标记'),
        x: clampNumber(row.x, 50, 2, 98), y: clampNumber(row.y, 50, 2, 98),
      };
    }).slice(0, MAX_FLOOR_PLAN_MARKERS) : [];
  const vectorPlan = sanitizeFloorPlanVectorPlan(input.vectorPlan);
  return {
    ...plan, ...(typeof input.imageId === 'string' && { imageId: input.imageId }),
    imageName: clipText(input.imageName, 180),
    // 持久化阶段过滤未校准哨兵 'unknown'，与 FloorPlanControls 下拉选项及默认 'north' 保持一致。
    topDirection: PLAN_DIRECTION_OPTIONS.find(({ value }) => value !== 'unknown' && value === input.topDirection)?.value ?? 'north',
    showCompass: input.showCompass !== false, showBazhaiLayer: input.showBazhaiLayer !== false,
    showXuankongLayer: input.showXuankongLayer !== false, showNineGrid: Boolean(input.showNineGrid),
    showMarkers: input.showMarkers !== false, markers,
    ...(vectorPlan !== undefined && { vectorPlan }),
    ...(input.showVectorLayer === false && { showVectorLayer: false }),
  };
}

function sanitizeProfile(raw: Partial<HouseProfile>, fallbackIndex: number): HouseProfile {
  const base = createDefaultHouseProfile({
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `house_mig_${fallbackIndex}`,
  });
  const residents = sanitizeResidents(raw.residents, base);
  const primaryResidentId = residents.find(({ id }) => id === raw.primaryResidentId)?.id ?? residents[0]!.id;
  const flowHour = roundedInRange(raw.flowHour, 0, 23);
  const flowMinute = flowHour === undefined ? undefined : roundedInRange(raw.flowMinute, 0, 59);
  const flowSecond = flowMinute === undefined ? undefined : roundedInRange(raw.flowSecond, 0, 59);
  return {
    ...base,
    name: trimText(raw.name, 60, base.name),
    location: clipText(raw.location, 80), floor: clipText(raw.floor, 100), notes: clipText(raw.notes, 1600),
    orientationKind: raw.orientationKind === 'mountain' ? 'mountain' : 'degree',
    sitMountain: typeof raw.sitMountain === 'string' && raw.sitMountain.length === 1 ? raw.sitMountain : '子',
    degree: clampNumber(raw.degree, 180, 0, 360),
    degreeReading: raw.degreeReading === 'sit' ? 'sit' : 'facing',
    measurementTarget: raw.measurementTarget === 'door' ? 'door' : 'balcony',
    northReference: raw.northReference === 'magnetic' || raw.northReference === 'unspecified'
      ? raw.northReference : 'true',
    magneticDeclination: clampNumber(raw.magneticDeclination, 0, -30, 30),
    uncertaintyDegrees: clampNumber(raw.uncertaintyDegrees, 1, 0, 15),
    constructionYear: parseHouseYear(raw.constructionYear) ?? 2024,
    moveInYear: parseHouseYear(raw.moveInYear),
    xuankongMode: raw.xuankongMode === '替卦' ? '替卦' : '下卦',
    flowGranularity: raw.flowGranularity === 'date' ? 'date' : 'year',
    flowYear: Math.round(clampNumber(raw.flowYear, new Date().getFullYear(), 1900, 2100)),
    flowDate: typeof raw.flowDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.flowDate)
      ? raw.flowDate : base.flowDate,
    ...(flowHour !== undefined && { flowHour }),
    ...(flowMinute !== undefined && { flowMinute }),
    ...(flowSecond !== undefined && { flowSecond }),
    residents, primaryResidentId, roomPlacements: sanitizeRoomPlacements(raw.roomPlacements),
    hasCompletedWizard: Boolean(raw.hasCompletedWizard), floorPlan: sanitizeFloorPlan(raw.floorPlan),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };
}

export function decodeHouseProfilesStore(value: unknown): HouseProfilesStore | null {
  if (!value || typeof value !== 'object' || !('profiles' in value) || !Array.isArray(value.profiles)) return null;
  const profiles: HouseProfile[] = [];
  const ids = new Set<string>();
  for (const [index, row] of value.profiles.entries()) {
    if (!row || typeof row !== 'object' || Array.isArray(row) || typeof row.id !== 'string' || !row.id.trim()) continue;
    try {
      const profile = sanitizeProfile(row, index);
      if (ids.has(profile.id)) continue;
      ids.add(profile.id);
      profiles.push(profile);
    } catch (error) {
      warnDev('fengshui-store', `第 ${index + 1} 条风水方案无法解析`, error);
    }
  }
  if (!profiles.length) return null;
  const activeId = 'activeId' in value && typeof value.activeId === 'string' && ids.has(value.activeId)
    ? value.activeId : profiles[0]!.id;
  return { version: 1, profiles, activeId, ...(profiles.length < value.profiles.length ? { readFailed: true } : {}) };
}

export function loadHouseProfilesStore(): HouseProfilesStore {
  let readFailed = false;
  try {
    const raw = typeof window !== 'undefined' ? requireBrowserStorage().getItem(PROFILES_STORAGE_KEY) : undefined;
    if (raw != null) {
      const decoded = decodeHouseProfilesStore(JSON.parse(raw));
      if (decoded) return decoded;
      throw new Error('风水方案数据格式无效。');
    }
  } catch (error) {
    warnDev('fengshui-store', '读取本地风水方案失败，已使用只供显示的默认方案', error);
    readFailed = true;
  }
  const initial = createDefaultHouseProfile({ id: DEFAULT_HOUSE_PROFILE_ID });
  return { version: 1, activeId: initial.id, profiles: [initial], ...(readFailed ? { readFailed: true } : {}) };
}

export function subscribeHouseProfilesStore(onChange: (store: HouseProfilesStore) => void): () => void {
  const sync = () => onChange(loadHouseProfilesStore());
  const onRestore = (event: Event) => {
    if ((event as CustomEvent<Set<string>>).detail?.has(PROFILES_STORAGE_KEY)) sync();
  };
  const unsubscribe = onStorageChange([PROFILES_STORAGE_KEY], [], sync);
  window.addEventListener(BACKUP_SETTINGS_RESTORED_EVENT, onRestore);
  return () => {
    unsubscribe();
    window.removeEventListener(BACKUP_SETTINGS_RESTORED_EVENT, onRestore);
  };
}

export function saveHouseProfilesStore(store: HouseProfilesStore): boolean {
  if (store.readFailed) return false;
  try {
    requireBrowserStorage().setItem(PROFILES_STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch (error) {
    warnDev('fengshui-store', '保存风水方案失败', error);
    return false;
  }
}

export function floorPlanImageId({ id, floorPlan }: HouseProfile): string {
  return floorPlan.imageId ?? id;
}

export async function readFloorPlanImageForBackup(profile: HouseProfile): Promise<Blob | undefined> {
  const imageId = floorPlanImageId(profile);
  return imageId ? loadFloorPlanImageBlob(imageId) : undefined;
}

export async function commitHouseProfilesStore(
  update: (live: HouseProfilesStore) => HouseProfilesStore | null,
): Promise<HouseProfilesStore | null> {
  return withSettingsWriteLock(async () => {
    const live = loadHouseProfilesStore();
    if (live.readFailed) return null;
    const next = update(live);
    if (!next || (next !== live && !saveHouseProfilesStore(next))) return null;
    if (next === live) return next;
    const retained = new Set(next.profiles.map(floorPlanImageId));
    for (const id of new Set(live.profiles.map(floorPlanImageId))) {
      if (!id || retained.has(id)) continue;
      try {
        await deleteFloorPlanImageBlob(id);
      } catch (error) {
        warnDev('fengshui-store', '方案已保存，但清理未引用的户型图失败', error);
      }
    }
    return next;
  });
}

export function addFloorPlanMarker(profile: HouseProfile, marker: FloorPlanMarker): HouseProfile {
  const { floorPlan } = profile;
  if (floorPlan.markers.length >= MAX_FLOOR_PLAN_MARKERS) return profile;
  return { ...profile, floorPlan: { ...floorPlan, markers: [...floorPlan.markers, marker], showMarkers: true } };
}

export function updateHouseProfile(
  store: HouseProfilesStore, id: string, update: (profile: HouseProfile) => HouseProfile,
): HouseProfilesStore | null {
  const profile = store.profiles.find((item) => item.id === id);
  if (!profile) return null;
  const next = update(profile);
  if (next === profile) return store;
  return {
    ...store,
    profiles: store.profiles.map((item) => item.id === id
      ? { ...next, updatedAt: new Date().toISOString() } : item),
  };
}
