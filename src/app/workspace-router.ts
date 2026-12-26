import { APP_NAME } from '../brand-config';
import { methodLabels, type Method } from '../method-meta';
import type { FortuneScope } from '../systems/fortune/types';
import {
  isCompatibilityChartMethod, isPersonalChartMethod,
  type CompatibilityChartTabId, type PersonalChartTabId,
} from '../web/workspace/chart-tabs';
import {
  CUSTOM_ORACLE_ID, CUSTOM_ORACLE_LABEL, DIVINATION_FLAT_ITEMS,
  HOME_NICHE_DIVINATION_ITEMS, NAME_CHAR_SUB_TABS, UTILITY_MAIN_TABS, isRangeChartMethod, isWorkspaceMethod,
  type AlmanacSubTabId, type DivinationCenterMethod, type NameCharSubTabId,
  type TopDomainId, type UtilityMainTabId, type WorkspaceRouteId,
} from './workspace-catalog';

export { RESULT_SNAPSHOT_STORAGE_KEY, pruneHistoryResultSnapshots } from '../web/workspace/divination-codec';
import { isResultMode, type ResultMode } from './workspace-result-snapshot';
export { loadResultSnapshot, saveResultSnapshot, type ResultMode, type StoredResultSnapshot } from './workspace-result-snapshot';

export interface WorkspaceResultRef {
  mode?: ResultMode;
  caseId?: string;
  recordId?: string;
}

interface RouteFields {
  fortuneScope?: FortuneScope;
  utilityMainTab?: UtilityMainTabId;
  almanacSubTab?: AlmanacSubTabId;
  nameCharSubTab?: NameCharSubTabId;
  chatSessionId?: string;
  resultRef?: WorkspaceResultRef;
}

export interface WorkspaceUrlBuildInput extends RouteFields {
  route: WorkspaceRouteId;
  domainHint?: TopDomainId;
  featureId?: string;
  method?: Method;
}

export interface ParsedWorkspaceLocation extends Required<Pick<WorkspaceUrlBuildInput, 'route' | 'domainHint' | 'featureId' | 'method'>>, RouteFields {
  divinationMethod?: DivinationCenterMethod;
  compatibilityMethod?: CompatibilityChartTabId;
  personalChartTab?: PersonalChartTabId;
  canonicalPath: string;
}

export interface WorkspaceRouterDefaults {
  defaultChartFeature: PersonalChartTabId;
  defaultDivinationFeature: string;
}

type RouteLocation = Omit<ParsedWorkspaceLocation, 'canonicalPath'>;

const pages = {
  home: { path: '/', title: '' },
  tools: { path: '/tools', title: '工具箱' },
  history: { path: '/history', title: '历史记录' },
  cases: { path: '/cases', title: '个人档案' },
  me: { path: '/me', title: '我的' },
  connect: { path: '/connect', title: '开发者接入' },
} as const;
const pageRoutes = Object.keys(pages) as (keyof typeof pages)[];
const domains = new Set<string>([...pageRoutes, 'fortune', 'chat', 'personal-chart', 'divination', 'utilities']);

const divinationMethods = new Set<string>(
  [...DIVINATION_FLAT_ITEMS, ...HOME_NICHE_DIVINATION_ITEMS].map(({ id }) => id),
);
const standaloneMethods = new Set<string>(HOME_NICHE_DIVINATION_ITEMS.map(({ id }) => id));
const nameCharLabels = new Map(NAME_CHAR_SUB_TABS.map(({ id, label }) => [id, label]));
export const UTILITY_SINGLE_PAGE_TITLES = Object.fromEntries(
  UTILITY_MAIN_TABS.map(({ id, label }) => [id, label]),
) as Record<UtilityMainTabId, string>;

export const isStandaloneHomeMethod = (id: string): id is (typeof HOME_NICHE_DIVINATION_ITEMS)[number]['id'] =>
  standaloneMethods.has(id);
export function normalizeDivinationAlias(method: string): string {
  if (method === 'kongming') return 'zhuge';
  if (method === 'shiyue-oracle') return 'custom-oracle';
  return method === 'tarot-major' ? 'tarot' : method;
}

function divinationDomain(method: string): TopDomainId {
  return isStandaloneHomeMethod(method) ? 'tools' : 'divination';
}

function utilityAlias(raw: string): 'almanac' | 'residential' | 'number-energy' | undefined {
  if (raw === 'bazhai' || raw === 'xuankong') return 'residential';
  if (raw === 'almanac' || raw === 'residential' || raw === 'number-energy') return raw;
  return undefined;
}

function nameCharTab(raw: string): NameCharSubTabId | undefined {
  const tab = raw as NameCharSubTabId;
  return nameCharLabels.has(tab) ? tab : undefined;
}

export function isUtilityDestination(
  segment: string,
): segment is UtilityMainTabId | NameCharSubTabId | 'calendar' | 'bazhai' | 'xuankong' {
  return Boolean(utilityAlias(segment) || nameCharTab(segment) || segment === 'calendar' || segment === 'name-char');
}

export function resolveUtilityLocation(segment: string, nameChar?: string) {
  const tab = segment === 'name-char' ? nameCharTab(nameChar ?? '') ?? 'chinese-name' : nameCharTab(segment);
  const route = 'utilities' as const;
  const domainHint = 'utilities' as const;
  if (tab) {
    return { route, domainHint, featureId: tab, method: tab === 'terms' ? 'character-query' as const : tab,
      utilityMainTab: 'name-char' as const, nameCharSubTab: tab };
  }
  if (segment === 'calendar') {
    return { route, domainHint, featureId: 'calendar', method: 'calendar' as const, utilityMainTab: 'almanac' as const, almanacSubTab: 'calendar' as const };
  }
  const method = utilityAlias(segment) ?? 'almanac';
  return { route, domainHint, featureId: method, method, utilityMainTab: method,
    ...(method === 'almanac' ? { almanacSubTab: 'almanac' as const } : {}) };
}

function chartLocation(method: Method, featureId: string, extra?: Partial<RouteLocation>): RouteLocation {
  return { route: 'chart-input', domainHint: 'personal-chart', featureId, method, ...extra };
}

function divinationLocation(method: DivinationCenterMethod): RouteLocation {
  return { route: 'divination-input', domainHint: divinationDomain(method), featureId: method,
    method: method as Method, divinationMethod: method };
}

export function isCompatibilityEntry(feature?: string, method?: Method): boolean {
  return feature === 'compatibility' || Boolean(method && isCompatibilityChartMethod(method) && !isPersonalChartMethod(method));
}

export function isRangeEntry(feature?: string, method?: Method): boolean {
  return feature === 'range' || isRangeChartMethod(method);
}

type UtilityResultMethod = Extract<Method, UtilityMainTabId | NameCharSubTabId | 'calendar' | 'bazhai' | 'xuankong'>;

export function isUtilityResultMethod(method: Method, domain: TopDomainId): method is UtilityResultMethod {
  if (method === 'bazhai') return domain === 'utilities';
  return Boolean(utilityAlias(method) || nameCharTab(method) || method === 'calendar');
}

function withSearch(path: string, values: Record<string, string | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value) params.set(key, value);
  }
  const search = params.toString();
  return search ? `${path}?${search}` : path;
}

function resultUrl({ method: requested, featureId, domainHint, resultRef }: WorkspaceUrlBuildInput): string {
  const method = requested && isWorkspaceMethod(requested) ? requested : 'bazi';
  const { mode, caseId, recordId } = resultRef ?? {};
  const personal = isPersonalChartMethod(method);
  const compatibility = isCompatibilityChartMethod(method);
  const showMode = (personal && compatibility) ||
    (mode === 'divination' && ((personal && domainHint !== 'utilities') || featureId === 'instant')) ||
    (mode === 'personal' && !personal) || (mode === 'compatibility' && !compatibility);
  return withSearch(`/result/${method === 'bazi-ziwei' ? 'hecan' : method}`, {
    mode: showMode ? mode : undefined,
    feature: featureId === 'instant' ? featureId : undefined,
    domain: domainHint === 'utilities' && method === 'bazhai' ? domainHint : undefined,
    case: caseId === 'temporary' ? undefined : caseId,
    record: recordId,
  });
}

export function buildWorkspaceUrl(input: WorkspaceUrlBuildInput): string {
  const { route, method, featureId, fortuneScope } = input;
  switch (route) {
    case 'fortune': return fortuneScope === 'monthly' || fortuneScope === 'yearly' ? `/fortune/${fortuneScope}` : '/fortune';
    case 'chart-input':
      if (isCompatibilityEntry(featureId, method)) return '/chart/compat';
      return isRangeEntry(featureId, method) ? '/chart/range' : '/chart';
    case 'time-reverse': return '/chart/time-reverse';
    case 'divination-input': {
      const raw = normalizeDivinationAlias(String(method ?? featureId ?? 'liuyao'));
      const utility = utilityAlias(raw);
      return utility ? `/utilities/${utility}` : `/divination/${divinationMethods.has(raw) ? raw : 'liuyao'}`;
    }
    case 'utilities': {
      const tab = input.utilityMainTab ?? 'almanac';
      const segment = tab === 'name-char' ? nameCharTab(input.nameCharSubTab ?? '') ?? 'chinese-name'
        : tab === 'almanac' && input.almanacSubTab === 'calendar' ? 'calendar'
        : tab;
      return `/utilities/${segment}`;
    }
    case 'chat': return withSearch('/chat', {
      session: input.chatSessionId?.trim(), from: input.domainHint === 'history' ? 'history' : undefined,
    });
    case 'result': return resultUrl(input);
    default: return pages[route].path;
  }
}

function resultLocation(segment: string, params: URLSearchParams): RouteLocation | undefined {
  const method = segment === 'hecan' ? 'bazi-ziwei' : segment;
  if (!isWorkspaceMethod(method)) return;
  const rawMode = params.get('mode');
  const rawDomain = params.get('domain');
  const domain = rawDomain && domains.has(rawDomain) ? rawDomain as TopDomainId : undefined;
  const feature = params.get('feature')?.trim();
  const caseId = params.get('case')?.trim();
  const recordId = params.get('record')?.trim();
  const personal = isPersonalChartMethod(method);
  const compatibility = isCompatibilityChartMethod(method);
  const mode = isResultMode(rawMode) ? rawMode
    : compatibility && !personal ? 'compatibility'
    : personal && domain !== 'utilities' && feature !== 'instant' ? 'personal'
    : 'divination';

  let domainHint = domain;
  if (!domainHint) {
    if (mode !== 'divination' || compatibility || isRangeChartMethod(method)) domainHint = 'personal-chart';
    else if (nameCharTab(method) || utilityAlias(method) || method === 'calendar') domainHint = 'utilities';
    else domainHint = divinationDomain(method);
  }

  return {
    route: 'result', domainHint, method,
    featureId: feature || (mode === 'compatibility' ? 'compatibility' : isRangeChartMethod(method) ? 'range' : method),
    ...(mode === 'compatibility' && compatibility ? { compatibilityMethod: method } : {}),
    ...(mode === 'personal' && personal ? { personalChartTab: method } : {}),
    resultRef: { mode, ...(caseId ? { caseId } : {}), ...(recordId ? { recordId } : {}) },
  };
}

function chartEntry(segment: string, defaultChart: PersonalChartTabId, savedMethod: unknown): RouteLocation {
  if (segment === 'compat' || segment === 'compatibility') {
    const method = typeof savedMethod === 'string' && isCompatibilityChartMethod(savedMethod) ? savedMethod : 'bazi-synastry';
    return chartLocation(method, 'compatibility', { compatibilityMethod: method });
  }
  if (segment === 'range') return chartLocation('astrolabe-range', 'range');
  if (segment === 'time-reverse') return chartLocation(defaultChart, defaultChart, { route: 'time-reverse' });
  const method = typeof savedMethod === 'string' && isPersonalChartMethod(savedMethod) ? savedMethod : defaultChart;
  return chartLocation(method, method, { personalChartTab: method });
}

export function parseWorkspaceLocation(
  pathname: string,
  search: string,
  defaults: WorkspaceRouterDefaults,
  historyState?: { mingyuNavigation?: { chartMethod?: unknown } } | null,
): ParsedWorkspaceLocation {
  const [head, segment = '', last] = pathname.replace(/\/+/g, '/').replace(/\/$/, '').slice(1).split('/');
  const method = isPersonalChartMethod(defaults.defaultChartFeature) ? defaults.defaultChartFeature : 'bazi';
  const params = new URLSearchParams(search);
  const page = pageRoutes.find((route) => route === head) ?? 'home';
  const homeOrPage: RouteLocation = { route: page, domainHint: page, featureId: page, method };
  let location: RouteLocation;

  switch (head) {
    case 'fortune':
      location = { route: 'fortune', domainHint: 'fortune', featureId: 'fortune', method: 'fortune',
        fortuneScope: segment === 'monthly' || segment === 'yearly' ? segment : 'daily' };
      break;
    case 'chart':
      location = chartEntry(segment, method, historyState?.mingyuNavigation?.chartMethod);
      break;
    case 'divination': {
      const raw = normalizeDivinationAlias(segment);
      const preferred = normalizeDivinationAlias(defaults.defaultDivinationFeature);
      const divination = divinationMethods.has(raw) ? raw : divinationMethods.has(preferred) ? preferred : 'liuyao';
      const utility = utilityAlias(raw);
      location = utility ? resolveUtilityLocation(utility) : divinationLocation(divination as DivinationCenterMethod);
      break;
    }
    case 'utilities':
      location = resolveUtilityLocation(segment, last);
      break;
    case 'chat': {
      const session = params.get('session')?.trim();
      location = { route: 'chat', domainHint: params.get('from') === 'history' ? 'history' : 'home',
        featureId: 'chat', method, ...(session ? { chatSessionId: session } : {}) };
      break;
    }
    case 'result':
      location = resultLocation(segment, params) ?? homeOrPage;
      break;
    default:
      location = homeOrPage;
  }
  const canonicalPath = location.route === 'chart-input' && location.personalChartTab ? '/chart' : buildWorkspaceUrl(location);
  return { ...location, canonicalPath };
}

type FallbackInput = Pick<WorkspaceUrlBuildInput, 'method' | 'featureId' | 'domainHint'> & { method: Method; mode?: ResultMode };
type FallbackTarget = Pick<WorkspaceUrlBuildInput, 'route' | 'method' | 'featureId' | 'utilityMainTab' | 'almanacSubTab' | 'nameCharSubTab'> & {
  domain?: TopDomainId;
};

export function resolveResultFallbackTarget({ method, mode, featureId }: FallbackInput): FallbackTarget {
  if (method === 'instant') return { route: 'tools', domain: 'tools' };
  if (mode === 'compatibility' || (mode !== 'personal' && isCompatibilityEntry(undefined, method))) {
    return { route: 'chart-input', featureId: 'compatibility', domain: 'personal-chart',
      method: isCompatibilityChartMethod(method) ? method : 'bazi-synastry' };
  }
  if (isRangeEntry(featureId, method)) {
    return { route: 'chart-input', featureId: 'range', method: 'astrolabe-range', domain: 'personal-chart' };
  }
  if (utilityAlias(method) || method === 'calendar' || (nameCharTab(method) && String(method) !== 'terms')) {
    const { domainHint: domain, ...location } = resolveUtilityLocation(method);
    return { ...location, domain };
  }
  if (isPersonalChartMethod(method) && mode !== 'divination') {
    return { route: 'chart-input', featureId: method, method, domain: 'personal-chart' };
  }
  if (!(mode === 'divination' && (featureId === 'instant' || isPersonalChartMethod(method))) && divinationMethods.has(method)) {
    return { route: 'divination-input', featureId: method, method, domain: divinationDomain(method) };
  }
  return { route: 'home', domain: 'home' };
}

export function resolveWorkspaceDocumentTitle(input: {
  route: WorkspaceRouteId;
  activeDomain: TopDomainId;
  activeFeatureId: string;
  activeMethod: Method;
  fortuneScope?: FortuneScope;
  currentUtilityMainTab: UtilityMainTabId;
  currentNameCharSubTab: NameCharSubTabId;
}): string {
  const { route, activeMethod, activeFeatureId, currentUtilityMainTab } = input;
  const label = (methodLabels as Record<string, string>)[activeMethod];
  let title: string;

  switch (route) {
    case 'fortune': title = input.fortuneScope === 'monthly' ? '月运' : input.fortuneScope === 'yearly' ? '年运' : '日运'; break;
    case 'chat': title = 'AI 对话'; break;
    case 'time-reverse': title = '时辰逆推'; break;
    case 'chart-input':
      title = isRangeEntry(activeFeatureId, activeMethod) ? '出生范围扫描'
        : isCompatibilityEntry(activeFeatureId, activeMethod) ? '双人合盘'
        : '命盘排盘';
      break;
    case 'utilities':
      title = currentUtilityMainTab === 'name-char'
        ? nameCharLabels.get(input.currentNameCharSubTab) ?? '汉字经籍'
        : UTILITY_SINGLE_PAGE_TITLES[currentUtilityMainTab];
      return `${title} · ${APP_NAME}`;
    case 'divination-input': title = String(activeMethod) === CUSTOM_ORACLE_ID ? CUSTOM_ORACLE_LABEL : label ?? '占卜起卦'; break;
    case 'result': title = activeMethod === 'bazi-ziwei' ? '多术数合参' : label ?? '排盘结果'; break;
    default: title = pages[route]?.title ?? (input.activeDomain === 'personal-chart' ? '命盘排盘' : '');
  }
  return title ? `${title} · ${APP_NAME}` : APP_NAME;
}
