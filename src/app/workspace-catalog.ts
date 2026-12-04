import { formatCivilDateTime, formatFixedTimezoneOffset } from '../systems/shared/fixed-offset-time';
import { APP_NAME } from '../brand-config';
import {
  METHOD_META, methodIds, type DivinationGroup, type HomeInstantCastGroup, type Method, type MethodMetadata, type ShortcutGroup,
} from '../method-meta';
import { methodsWith, type MethodWith } from '../method-registry';
import type { CultureToolTabId } from './components/culture/culture-types';
import type { DivinationFormMethod } from '../web/workspace/chart-tabs';
import { applyGlobalRulesToPayload, loadGlobalRules } from '../web/web-settings';

export {
  type ColorThemeId, type WorkspaceThemeId, type WorkspacePreferences, COLOR_THEME_DEFINITIONS, WORKSPACE_THEME_DEFINITIONS,
  applyWorkspaceTheme, syncDocumentThemeColor, getDisplayThemeMode, setDisplayThemeMode, initSavedDisplayThemeMode,
  applyStoredDisplayThemeMode, DISPLAY_THEME_MODE_STORAGE_KEY, WORKSPACE_PREFERENCES_STORAGE_KEY, DEFAULT_WORKSPACE_PREFERENCES,
  isWorkspaceThemeId, readWorkspacePreferences, saveWorkspacePreferences, readDrawerPinned, saveDrawerPinned,
} from './workspace-preferences';

export const BACKUP_SETTINGS_RESTORED_EVENT = 'mingyu:backup-settings-restored';

export type TopDomainId = 'home' | 'fortune' | 'chat' | 'personal-chart' | 'divination' | 'tools' | 'utilities'
  | 'history' | 'cases' | 'me' | 'connect';
export type WorkspaceRouteId = Exclude<TopDomainId, 'personal-chart' | 'divination'>
  | 'chart-input' | 'time-reverse' | 'divination-input' | 'result';

const workspaceMethods = new Set<string>(methodIds);
export const isWorkspaceMethod = (id: string): id is Method => workspaceMethods.has(id);
export const isRangeChartMethod = (method?: Method): method is 'astrolabe-range' | 'qizheng-range' =>
  method === 'astrolabe-range' || method === 'qizheng-range';

export const CUSTOM_ORACLE_ID = 'custom-oracle';
export const CUSTOM_ORACLE_LABEL = '时月神谕';
export type DivinationCenterMethod = DivinationFormMethod | 'number-energy' | typeof CUSTOM_ORACLE_ID;
export type AlmanacSubTabId = 'almanac' | 'calendar';
export type UtilityMainTabId = MethodUtilityTab | 'name-char';
export type NameCharSubTabId = MethodNameCharTab | 'terms';
export type UtilityToolId = MethodUtilityTab | NameCharSubTabId | 'calendar';

type DivinationOption = MethodWith<'divination', { option: unknown }>;
type StandaloneDivination = MethodWith<'divination', { standaloneOrder: number }>;
type CenterMethod<G extends DivinationGroup = DivinationGroup> = MethodWith<'divination', { center: { group: G } }>;

function orderedMethodEntries<Id extends Method, Entry extends { order: number; label?: string }>(
  ids: readonly Id[], entryFor: (id: Id, meta: MethodMetadata) => Entry,
) {
  return ids.map((id) => {
    const meta = METHOD_META[id];
    const entry = entryFor(id, meta);
    return { ...entry, id, label: entry.label ?? meta.label };
  }).sort((left, right) => left.order - right.order);
}

const divinationMethods = methodsWith('divination');
export const DIVINATION_METHOD_OPTIONS: ReadonlyArray<{ id: DivinationFormMethod; label: string }> = orderedMethodEntries(
  divinationMethods.filter((id): id is DivinationOption => 'option' in METHOD_META[id].divination),
  (id) => METHOD_META[id].divination.option,
).map(({ id, label }) => ({ id, label }));

export const HOME_NICHE_DIVINATION_ITEMS: ReadonlyArray<{ id: StandaloneDivination; label: string }> = orderedMethodEntries(
  divinationMethods.filter((id): id is StandaloneDivination => 'standaloneOrder' in METHOD_META[id].divination),
  (id) => ({ order: METHOD_META[id].divination.standaloneOrder }),
).map(({ id, label }) => ({ id, label }));

const divinationCenterItems = orderedMethodEntries(
  divinationMethods.filter((id): id is CenterMethod => 'center' in METHOD_META[id].divination),
  (id) => METHOD_META[id].divination.center,
).map(({ id, label, group }) => ({ id, label, group }));

const customOracleItems = [
  { id: CUSTOM_ORACLE_ID, label: CUSTOM_ORACLE_LABEL, group: 'cards' } as const,
];

export const DIVINATION_FLAT_ITEMS: ReadonlyArray<{
  id: DivinationCenterMethod;
  label: string;
  group?: DivinationGroup;
}> = [...divinationCenterItems, ...customOracleItems];

type DivinationDirectTabId = CenterMethod<'yijing' | 'shike'>;
export type DivinationTopTabId = DivinationDirectTabId | 'sanshan' | 'cards';
export type DivinationSanshanSubId = CenterMethod<'oracle'>;
export type DivinationCardsSubId = CenterMethod<'cards'> | typeof CUSTOM_ORACLE_ID;

function isDivinationTopTab(id: CenterMethod): id is DivinationDirectTabId {
  const { group } = METHOD_META[id].divination.center;
  return group === 'yijing' || group === 'shike';
}

export const DIVINATION_SANSHAN_SUB_ITEMS = divinationCenterItems.filter(
  (item): item is typeof item & { id: DivinationSanshanSubId } => item.group === 'oracle',
);

export const DIVINATION_CARDS_SUB_ITEMS = [
  ...divinationCenterItems.filter(
    (item): item is typeof item & { id: CenterMethod<'cards'> } => item.group === 'cards',
  ),
  ...customOracleItems,
];

export const DIVINATION_TOP_TABS: ReadonlyArray<{
  id: DivinationTopTabId;
  label: string;
  group: DivinationGroup;
}> = [
  ...divinationCenterItems.filter((item): item is typeof item & { id: DivinationDirectTabId } => isDivinationTopTab(item.id)),
  { id: 'sanshan', label: '三山签筶', group: 'oracle' },
  { id: 'cards', label: '抽牌占卜', group: 'cards' },
];

export function resolveDivinationTopTab(method: DivinationCenterMethod): DivinationTopTabId {
  const item = divinationCenterItems.find(({ id }) => id === method);
  if (!item) return customOracleItems.some(({ id }) => id === method) ? 'cards' : 'liuyao';
  if (item.group === 'oracle') return 'sanshan';
  if (item.group === 'cards') return 'cards';
  return isDivinationTopTab(item.id) ? item.id : 'liuyao';
}

type MethodUtilityTab = MethodWith<'utility', { group: 'main' }>;
type MethodNameCharTab = MethodWith<'utility', { group: 'name-char' }>;

const utilityItems = orderedMethodEntries(methodsWith('utility'), (id) => METHOD_META[id].utility);

const nameCharEntry = { id: 'name-char', label: '汉字经籍' } as const;

export const UTILITY_MAIN_TABS: ReadonlyArray<{ id: UtilityMainTabId; label: string }> = [
  ...utilityItems.filter((item): item is typeof item & { id: MethodUtilityTab } => item.group === 'main'),
  { ...nameCharEntry, order: 3 },
].sort((left, right) => left.order - right.order).map(({ id, label }) => ({ id, label }));

export const NAME_CHAR_SUB_TABS: ReadonlyArray<{ id: NameCharSubTabId; label: string }> = [
  ...utilityItems.filter((item): item is typeof item & { id: MethodNameCharTab } => item.group === 'name-char'),
  { id: 'terms' as const, label: '术语词典', order: 5 },
].sort((left, right) => left.order - right.order).map(({ id, label }) => ({ id, label }));

export interface CustomShortcutOption {
  id: string;
  label: string;
  group: ShortcutGroup;
}

const compatibilityEntry = { id: 'compatibility', label: '双人合盘' } as const;
const casesEntry = { id: 'cases', label: '个人档案' } as const;

export const CUSTOM_SHORTCUT_CATALOG: ReadonlyArray<CustomShortcutOption> = [
  ...methodsWith('shortcut').map((id) => {
    const { shortcut, label } = METHOD_META[id];
    const meta: MethodMetadata = METHOD_META[id];
    const shortcutLabel = 'label' in shortcut ? shortcut.label : meta.utility?.label ?? label;
    return { id, ...shortcut, label: shortcutLabel };
  }),
  { ...compatibilityEntry, group: '命盘' as const, order: 12 },
  { ...casesEntry, group: '命盘' as const, order: 13 },
  { ...nameCharEntry, group: '工具' as const, order: 34 },
  { id: 'history', label: '历史记录', group: '工具' as const, order: 40 },
].sort((left, right) => left.order - right.order).map(({ id, label, group }) => ({ id, label, group }));

export interface HomeInstantCastOption {
  id: string;
  label: string;
  group: HomeInstantCastGroup;
}

const homeInstantMethods = orderedMethodEntries(methodsWith('homeInstant'), (id) => METHOD_META[id].homeInstant);

export const HOME_INSTANT_CAST_CATALOG: ReadonlyArray<HomeInstantCastOption> =
  homeInstantMethods.map(({ id, label, group }) => ({ id, label, group }));

export interface HomeChartEntryOption {
  id: string;
  label: string;
  hint: string;
}

export const HOME_CHART_ENTRY_CATALOG: ReadonlyArray<HomeChartEntryOption> = [
  ...orderedMethodEntries(methodsWith('homeChart'), (id) => METHOD_META[id].homeChart),
  { ...compatibilityEntry, hint: '八字 · 紫微 · 星盘合盘', order: 11 },
  { id: 'birth-range', label: '时辰反推', hint: '未知时辰范围校对', order: 12 },
  { id: 'single', label: '单人排盘', hint: '八字 · 紫微 · 星盘 · 七政 · 奇门', order: 13 },
  { ...casesEntry, hint: '调用与管理已存生辰', order: 14 },
].sort((left, right) => left.order - right.order).map(({ id, label, hint }) => ({ id, label, hint }));

export const DEFAULT_HOME_INSTANT_CAST_IDS: ReadonlyArray<string> =
  homeInstantMethods.filter((entry) => 'default' in entry).map(({ id }) => id);

export const DEFAULT_HOME_CHART_ENTRY_IDS: ReadonlyArray<string> = ['single', compatibilityEntry.id, casesEntry.id];

export const DEFAULT_HOME_CARD_IDS: ReadonlyArray<string> = [
  ...methodsWith('homeCardOrder').map((id) => ({ id, order: METHOD_META[id].homeCardOrder })),
  { id: nameCharEntry.id, order: 3 },
].sort((left, right) => left.order - right.order).map(({ id }) => id);

export function formatUpdatedAt(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return `${String(dt.getMonth() + 1).padStart(2, '0')}/${String(dt.getDate()).padStart(2, '0')} ${String(
    dt.getHours(),
  ).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
}

type InstantTimeStandard = 'beijing' | 'true-solar';

export function instantTimeOptions(timeStandard: InstantTimeStandard, longitude: number) {
  return timeStandard === 'true-solar' ? { timeStandard, longitude } : { timeStandard };
}

export function buildInstantDivinationFields(
  method: 'qimen' | 'liuren',
  time: ReturnType<typeof instantTimeOptions>,
): Record<string, unknown> {
  return method === 'qimen'
    ? { qimen: { method: '转盘', scope: 'hour', ...time }, prompt: { scope: 'hourly' } }
    : { liuren: time, prompt: { liurenTemplate: 'general' } };
}

export function buildInstantPayload(
  choice: 'bazi' | 'qimen' | 'liuren' | 'qizheng' | 'ziwei' | 'bazi-ziwei' | 'astrolabe',
  timeStandard: InstantTimeStandard,
  place: { displayName: string; longitude: number; latitude: number },
  question: string,
): { method: Method; payload: Record<string, unknown> } {
  const now = new Date();
  const q = question.trim() || '请根据当下即时起盘，解析目前态势与核心吉凶。';

  if (choice === 'qimen' || choice === 'liuren') {
    const time = instantTimeOptions(timeStandard, place.longitude);
    const raw = { question: q, ...buildInstantDivinationFields(choice, time) };
    return { method: choice, payload: applyGlobalRulesToPayload(choice, raw, true) as Record<string, unknown> };
  }

  const rules = loadGlobalRules();
  const date = { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
  const clock = { hour: now.getHours(), minute: now.getMinutes(), second: 0 };
  const raw = {
    question: q,
    birth: {
      ...date, calendar: 'solar', gender: 'male', timeStandard,
      clock: { kind: 'exact', hour: clock.hour, minute: clock.minute },
      referenceInstant: formatCivilDateTime({ ...date, ...clock }) + formatFixedTimezoneOffset(-now.getTimezoneOffset() / 60),
      ...(timeStandard === 'true-solar' || choice === 'astrolabe' || choice === 'qizheng'
        ? {
            locationName: place.displayName || rules.time.defaultPlaceDisplayName,
            longitude: place.longitude,
            latitude: place.latitude,
          }
        : {}),
    },
  };
  return {
    method: choice,
    payload: applyGlobalRulesToPayload(choice, raw, false) as Record<string, unknown>,
  };
}

const cultureMethods = new Set<UtilityMainTabId | UtilityToolId>(['character-query', 'chinese-name', 'chinese-naming', 'number-energy']);
export function isCultureTabToolMethod(tab: UtilityToolId | UtilityMainTabId): tab is CultureToolTabId {
  return cultureMethods.has(tab);
}
