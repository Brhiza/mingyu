import globalRuleOptions from './global-rule-options.json';
import { warnDev } from '../lib/dev-log';
import { asRecord } from '../lib/record-coerce';
import { applyStorageChanges, requireBrowserStorage, storageChanges } from './browser-storage';
import { withSettingsWriteLock } from '../lib/settings-lock';
export { withSettingsWriteLock };
import {
  setDefaultPromptGuidanceProvider,
} from '../prompt/prompt-guidance-provider';
import {
  setDefaultFortuneTimingModeProvider,
} from '../router-model/fortune-timing-provider';
import { NON_CLASSICS_METHODS } from '../method-registry';
import type { Method } from '../schemas/index';

export const GLOBAL_RULES_CHANGED_EVENT = 'mingyu:global-rules-changed';
export const GLOBAL_RULES_STORAGE_KEY = 'mingyu:global-rules:v1';

export type PromptDefaultTier = 'brief' | 'standard' | 'deep';
export type PromptPresetId = 'standard' | 'brief' | 'classics' | 'raw' | 'custom';

export interface PromptPresetDefinition {
  id: Exclude<PromptPresetId, 'custom'>;
  label: string;
  desc: string;
  patch: Pick<
    GlobalRulesSettings['prompt'],
    'preset' | 'defaultTier' | 'includeClassics' | 'enableContract' | 'replyStyle' | 'timingMode'
  >;
}

type RuleGroup = Record<string, Record<string, boolean> | string | number | boolean>;

// The first choice in each group entry is the default. The keys also define its TypeScript union.
const GLOBAL_RULES = globalRuleOptions.groups;

export function globalRuleChoices(group: keyof GlobalRulesSettings, key: string): readonly string[] {
  const rule = (GLOBAL_RULES[group] as RuleGroup)[key];
  return typeof rule === 'object' ? Object.keys(rule) : [];
}

type RuleValues<Group> = {
  [Key in keyof Group]: Group[Key] extends Record<string, boolean> ? keyof Group[Key] : Group[Key];
};

type GlobalRuleGroups = {
  [Group in keyof typeof GLOBAL_RULES]: RuleValues<(typeof GLOBAL_RULES)[Group]>;
};

export interface GlobalRulesSettings extends GlobalRuleGroups {}

export const DEFAULT_GLOBAL_RULES: GlobalRulesSettings = Object.fromEntries(
  Object.entries(GLOBAL_RULES).map(([group, rules]) => [
    group, Object.fromEntries(Object.entries(rules).map(([key, rule]) => [key, typeof rule === 'object' ? Object.keys(rule)[0] : rule])),
  ]),
) as unknown as GlobalRulesSettings;

type OptionItem = { value: string; label: string };
export type GlobalRuleFieldDescriptor =
  | { kind: 'select'; id: string; group: keyof GlobalRulesSettings; key: string; label: string; options: OptionItem[] }
  | { kind: 'checkbox'; id: string; group: keyof GlobalRulesSettings; key: string; label: string }
  | {
      kind: 'textarea';
      id: string;
      group: keyof GlobalRulesSettings;
      key: string;
      label: string;
      placeholder?: string;
      rows?: number;
    };

export interface GlobalRuleSectionDescriptor {
  title: string;
  desc?: string;
  fields: GlobalRuleFieldDescriptor[];
}

type PresetPatch = Partial<Omit<PromptPresetDefinition['patch'], 'preset'>>;

function promptPreset(
  id: PromptPresetDefinition['id'], label: string, desc: string, patch: PresetPatch = {},
): PromptPresetDefinition {
  const { customFramework: _customFramework, outputLanguage: _outputLanguage, ...defaults } = DEFAULT_GLOBAL_RULES.prompt;
  return { id, label, desc, patch: { ...defaults, preset: id, ...patch } };
}

export const PROMPT_PRESETS: ReadonlyArray<PromptPresetDefinition> = [
  promptPreset('standard', '标准平衡（默认）', '完整盘面 + 智能岁运 + 通俗分节结论，无古籍/废话干扰'),
  promptPreset('brief', '精简速读', '核心骨架与关键要点，省约一半字数、快问快答更省额', {
    defaultTier: 'brief', replyStyle: 'concise',
  }),
  promptPreset('classics', '典籍深研', '附带核验古籍原文与分层深挖，适合研读命理推演脉络', {
    defaultTier: 'deep', includeClassics: true, replyStyle: 'deep',
  }),
  promptPreset('raw', '纯盘面数据', '只输出干净排盘事实与岁运，不附解读要求，方便自写提示词', {
    enableContract: false,
  }),
];

export function detectPromptPreset(prompt: GlobalRulesSettings['prompt']): PromptPresetId {
  if (prompt.customFramework.trim()) return 'custom';
  const fields = ['defaultTier', 'includeClassics', 'enableContract', 'replyStyle', 'timingMode'] as const;
  return PROMPT_PRESETS.find(({ patch }) => fields.every((key) => prompt[key] === patch[key]))?.id ?? 'custom';
}

export function applyPromptPresetToSettings(
  current: GlobalRulesSettings['prompt'],
  presetId: Exclude<PromptPresetId, 'custom'>,
): GlobalRulesSettings['prompt'] {
  const preset = PROMPT_PRESETS.find((item) => item.id === presetId) ?? PROMPT_PRESETS[0]!;
  return { ...current, ...preset.patch };
}

function mergeGroup(group: keyof GlobalRulesSettings, raw: unknown): Record<string, unknown> {
  const defaults = DEFAULT_GLOBAL_RULES[group] as Record<string, unknown>;
  const result = { ...defaults };
  const source = asRecord(raw);
  if (!source) return result;
  const rules: RuleGroup = GLOBAL_RULES[group];
  for (const key of Object.keys(defaults)) {
    const value = source[key];
    if (typeof value !== typeof defaults[key]) continue;
    const rule = rules[key];
    if (typeof value === 'string' && typeof rule === 'object' && !Object.hasOwn(rule, value)) continue;
    if (typeof value === 'number' && (!Number.isFinite(value) || Math.abs(value) > (key === 'defaultPlaceTimezone' ? 14 : key === 'defaultPlaceLatitude' ? 90 : 180))) continue;
    result[key] = value;
  }
  return result;
}

export function normalizeGlobalRules(value: unknown): GlobalRulesSettings {
  const parsed = asRecord(value);
  if (!parsed) return structuredClone(DEFAULT_GLOBAL_RULES);
  const settings = Object.fromEntries(
    (Object.keys(GLOBAL_RULES) as Array<keyof GlobalRulesSettings>).map((group) => [group, mergeGroup(group, parsed[group])]),
  ) as unknown as GlobalRulesSettings;
  const rawZiwei = asRecord(parsed.ziwei);
  if (rawZiwei?.fixLeap === false && rawZiwei.leapMonthMode === undefined) {
    settings.ziwei.leapMonthMode = 'same';
  }
  if (asRecord(parsed.prompt)?.defaultTier === undefined && settings.prompt.includeClassics) settings.prompt.defaultTier = 'deep';
  settings.prompt.preset = detectPromptPreset(settings.prompt);
  return settings;
}

function readGlobalRules() {
  return normalizeGlobalRules(JSON.parse(requireBrowserStorage().getItem(GLOBAL_RULES_STORAGE_KEY) ?? 'null'));
}

export function loadGlobalRules(): GlobalRulesSettings {
  try {
    return readGlobalRules();
  } catch {
    return structuredClone(DEFAULT_GLOBAL_RULES);
  }
}

export function saveGlobalRules(settings: GlobalRulesSettings): void {
  const storage = requireBrowserStorage();
  const value = JSON.stringify(settings);
  if (storage.getItem(GLOBAL_RULES_STORAGE_KEY) !== value) {
    storage.setItem(GLOBAL_RULES_STORAGE_KEY, value);
  }
  notifyGlobalRulesChanged(settings);
}

export function patchGlobalTimeRules(patch: Partial<GlobalRulesSettings['time']>): void | Promise<void> {
  return withSettingsWriteLock(() => {
    const current = loadGlobalRules();
    try {
      saveGlobalRules({ ...current, time: { ...current.time, ...patch } });
    } catch (error) {
      warnDev('web-settings', '更新默认时间口径失败', error);
    }
  });
}

export function persistSettingsBatch(entries: ReadonlyArray<readonly [string, string]>): void {
  const storage = requireBrowserStorage();
  applyStorageChanges(storage, storageChanges(storage, entries), (errors, cause) => {
    if (errors.length) throw new AggregateError(errors, '设置恢复失败', { cause });
    throw cause;
  });
}

export function notifyGlobalRulesChanged(settings: GlobalRulesSettings): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(GLOBAL_RULES_CHANGED_EVENT, { detail: settings }));
  }
}

type NestedRuleGroup = Exclude<keyof GlobalRulesSettings, 'prompt' | 'time' | 'casting' | 'hecan'>;
type PayloadFields = Record<string, unknown>;
type PayloadRuleTarget =
  | { group: NestedRuleGroup; key: string; parent?: 'person1' | 'person2' }
  | { key: string; read: (settings: GlobalRulesSettings, payload: PayloadFields) => unknown };

function readQimenJuMethod(settings: GlobalRulesSettings): 'zhirun' | undefined {
  return settings.qimen.juMethod === 'zhirun' ? 'zhirun' : undefined;
}

const xuankongHourRule: PayloadRuleTarget = {
  key: 'hourDunMode',
  read: ({ xuankong }) => xuankong.hourDunMode,
};

const PAYLOAD_RULE_TARGETS: Partial<Record<Method, readonly PayloadRuleTarget[]>> = {
  bazi: [{ group: 'bazi', key: 'rules' }],
  'bazi-synastry': [{ group: 'bazi', key: 'rules' }],
  ziwei: [
    { group: 'ziwei', key: 'rules' },
    { key: 'includeTimeline', read: ({ ziwei }) => ziwei.includeTimeline },
  ],
  'ziwei-synastry': [
    { group: 'ziwei', key: 'rules', parent: 'person1' },
    { group: 'ziwei', key: 'rules', parent: 'person2' },
  ],
  'bazi-ziwei': [{ group: 'ziwei', key: 'ziweiRules' }],
  minglu: [
    { group: 'bazi', key: 'baziRules' },
    { group: 'ziwei', key: 'ziweiRules' },
    { group: 'qizheng', key: 'qizhengOptions' },
    { key: 'qimenJuMethod', read: readQimenJuMethod },
    { group: 'astro', key: 'astroOptions' },
  ],
  instant: [{
    key: 'ziweiAlgorithm',
    read: ({ ziwei }, { type }) => type === 'ziwei' || type === 'bazi-ziwei' ? ziwei.algorithm : undefined,
  }],
  qizheng: [{ group: 'qizheng', key: 'options' }],
  'qizheng-range': [{ group: 'qizheng', key: 'options' }],
  qimen: [{ group: 'qimen', key: 'qimen' }],
  'qimen-lifetime': [
    { key: 'juMethod', read: readQimenJuMethod },
    { key: 'method', read: ({ qimenLifetime }) => qimenLifetime.method !== 'zhuanpan' ? qimenLifetime.method : undefined },
    {
      key: 'stagePolicy',
      read: ({ qimenLifetime }) => {
        const model = qimenLifetime.stageModel;
        if (model === 'decadalGanzhi') return undefined;
        return model === 'pillarFourLimits' || model === 'palaceWalk' || model === 'fushiAlternating'
          ? { model }
          : undefined;
      },
    },
  ],
  liuren: [{ group: 'liuren', key: 'liuren' }],
  jinkoujue: [{ group: 'jinkoujue', key: 'jinkoujue' }],
  xuankong: [xuankongHourRule],
  residential: [xuankongHourRule],
  almanac: [{ key: 'screeningMode', read: ({ almanac }) => almanac.screeningMode }],
  liuyao: [{ group: 'liuyao', key: 'liuyao' }],
  xiaoliuren: [{ group: 'xiaoliuren', key: 'xiaoliuren' }],
  astrolabe: [{ group: 'astro', key: 'options' }],
  'astrolabe-range': [{ group: 'astro', key: 'options' }],
  'astrolabe-synastry': [{ group: 'astro', key: 'options' }],
  vedic: [{ group: 'vedic', key: 'options' }],
  suyao: [{ group: 'suyao', key: 'options' }],
  'human-design': [{ group: 'humanDesign', key: 'options' }],
};

function collectNestedRuleDiff(
  method: Method,
  group: NestedRuleGroup,
  settings: GlobalRulesSettings,
  existing: PayloadFields,
): PayloadFields {
  const current: PayloadFields = settings[group];
  const diff = Object.fromEntries(Object.entries(DEFAULT_GLOBAL_RULES[group])
    .filter(([key, fallback]) => current[key] !== fallback)
    .map(([key]) => [key, current[key]]));
  if (group === 'ziwei') delete diff.includeTimeline;
  if (group === 'astro') delete diff.firdariaSchool;
  if (group === 'vedic' && existing.__hasPartner !== true) delete diff.perspective;
  if (method === 'astrolabe-synastry' && group === 'astro') delete diff.includeAsteroids;
  if (group === 'qimen') {
    if (existing.scope === 'month' || existing.scope === 'year') delete diff.juMethod;
    if (existing.method !== 'feipan') delete diff.feipanMode;
  }
  if (
    (group === 'liuren' || group === 'jinkoujue')
    && (existing.dayNightMode ?? diff.dayNightMode) === 'sunrise-sunset'
  ) {
    if (existing.latitude === undefined) diff.latitude = settings.time.defaultPlaceLatitude;
    if (existing.longitude === undefined) diff.longitude = settings.time.defaultPlaceLongitude;
  }
  return diff;
}

/**
 * 将用户改动过的非默认流派规则自动注入对应术数的请求载荷。
 * 默认开启附经典依据时，也会为支持典籍的方法自动附带 includeClassics: true。
 */
export function applyGlobalRulesToPayload(
  method: Method,
  input: unknown,
  supportsIncludeClassics: boolean,
  settings = loadGlobalRules(),
): unknown {
  const payload = asRecord(input);
  if (!payload) return input;
  const patch: PayloadFields = {};
  const targets = Object.hasOwn(PAYLOAD_RULE_TARGETS, method) ? PAYLOAD_RULE_TARGETS[method] : undefined;
  for (const target of targets ?? []) {
    const { key } = target;
    if ('read' in target) {
      const value = target.read(settings, payload);
      const canOverrideQimenStage = key === 'stagePolicy' && method === 'qimen-lifetime'
        && asRecord(payload.stagePolicy)?.model === 'decadalGanzhi' && Object.keys(asRecord(payload.stagePolicy) ?? {}).length === 1;
      if (value !== undefined && (payload[key] === undefined || canOverrideQimenStage) && value !== target.read(DEFAULT_GLOBAL_RULES, payload)) {
        patch[key] = value;
      }
      continue;
    }

    const container = target.parent ? asRecord(payload[target.parent]) : payload;
    if (!container) continue;
    const existing = asRecord(container[key]) ?? {};
    const diff = collectNestedRuleDiff(
      method,
      target.group,
      settings,
      target.group === 'vedic' ? { ...existing, __hasPartner: payload.birth2 !== undefined } : existing,
    );
    if (!Object.keys(diff).length) continue;
    const merged = { ...diff, ...existing };
    if (target.parent) patch[target.parent] = { ...container, [key]: merged };
    else patch[key] = merged;
  }

  if (method === 'bazi-reverse' && (payload.rules === undefined || asRecord(payload.rules))) {
    const { ziHourMode, nightZiStemMode } = settings.bazi;
    patch.rules = { ziHourMode, nightZiStemMode, ...asRecord(payload.rules) };
  }

  const reversalMode = settings.casting.tarotReversalMode;
  if (method === 'tarot' && reversalMode !== DEFAULT_GLOBAL_RULES.casting.tarotReversalMode) {
    const tarot = asRecord(payload.tarot) ?? {};
    if (tarot.manualCards === undefined && tarot.reversalMode === undefined) {
      patch.tarot = { reversalMode, ...tarot };
    }
  }

  const runesOrientationMode = settings.casting.runesOrientationMode;
  if (method === 'runes' && runesOrientationMode !== DEFAULT_GLOBAL_RULES.casting.runesOrientationMode) {
    const runesObj = asRecord(payload.runes) ?? {};
    if (runesObj.manualRunes === undefined && runesObj.orientationMode === undefined && runesObj.allowReversed === undefined) {
      patch.runes = { orientationMode: runesOrientationMode, ...runesObj };
    }
  }

  const astroFirdariaSchool = settings.astro.firdariaSchool;
  if ((method === 'astrolabe' || method === 'astrolabe-range') && astroFirdariaSchool !== DEFAULT_GLOBAL_RULES.astro.firdariaSchool) {
    const flowObj = asRecord(payload.flow);
    if (
      flowObj
      && flowObj.firdariaSchool === undefined
      && (!Array.isArray(flowObj.techniques) || flowObj.techniques.includes('firdaria'))
    ) {
      patch.flow = { firdariaSchool: astroFirdariaSchool, ...flowObj };
    }
  }

  const astroTermsMode = settings.astro.termsMode;
  if (method === 'horary' && astroTermsMode !== DEFAULT_GLOBAL_RULES.astro.termsMode) {
    const horaryObj = asRecord(payload.horary) ?? {};
    if (horaryObj.termsMode === undefined) {
      patch.horary = { termsMode: astroTermsMode, ...horaryObj };
    }
  }

  const includeClassics = settings.prompt.includeClassics;
  const isHuangjiReference =
    method === 'huangji-jingshi' && asRecord(payload.huangji)?.mode === 'reference';
  if (
    supportsIncludeClassics && !isHuangjiReference && !NON_CLASSICS_METHODS.has(method)
    && (includeClassics || includeClassics !== DEFAULT_GLOBAL_RULES.prompt.includeClassics)
  ) {
    const prompt = asRecord(payload.prompt) ?? {};
    patch.prompt = { includeClassics, ...prompt };
  }

  const outputLanguage = settings.prompt.outputLanguage;
  if (
    !isHuangjiReference
    && outputLanguage !== DEFAULT_GLOBAL_RULES.prompt.outputLanguage
    && payload.outputLanguage === undefined
  ) {
    patch.outputLanguage = outputLanguage;
  }

  return Object.keys(patch).length ? { ...payload, ...patch } : payload;
}

if (typeof window !== 'undefined') {
  setDefaultPromptGuidanceProvider(() => loadGlobalRules().prompt);
  setDefaultFortuneTimingModeProvider(() => loadGlobalRules().prompt.timingMode);
}
