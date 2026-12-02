import {
  setDefaultPromptGuidanceProvider,
  type PromptReplyStyle,
} from './prompt-guidance-provider';
import {
  setDefaultFortuneTimingModeProvider,
  type FortuneTimingMode,
} from './router-model/fortune-timing-provider';
import { NON_CLASSICS_METHODS } from './method-registry';
import type { Method } from './schema';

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
    'preset' | 'defaultTier' | 'includeClassics' | 'enableContract' | 'replyStyle' | 'timingMode' | 'topTaskAnchor'
  >;
}

export interface GlobalRulesSettings {
  bazi: {
    yearBoundary: 'lichun' | 'lunar-new-year' | 'dongzhi';
    ziHourMode: '23:00' | 'split-zi';
    nightZiStemMode: 'next-day' | 'current-day';
    solarTermMode: 'exact-instant' | 'civil-day';
    patternMode: 'standard' | 'main-qi-first' | 'special-first';
    kongWangMode: 'day' | 'day-and-year';
    fortuneRule: 'exact-3days' | 'round-day';
    includeExtraPalaces: boolean;
    mingGongMethod: 'traditional' | 'solar-position';
    yangRenMode: 'all-stems' | 'yang-only' | 'all-stems-guandai';
    shenshaBaseMode: 'year-and-day' | 'day-only' | 'year-only';
    xueTangMode: 'nayin' | 'stem-changsheng' | 'zheng-xuetang' | 'nayin-and-stem';
    tianYiMode: 'standard' | 'classical-geng-yinwu';
    tianGuanMode: 'standard' | 'jingji-variant';
    hongYanMode: 'standard' | 'yi-shen' | 'year-and-day';
    tongZiMode: 'standard' | 'hour-only' | 'strict-both';
    commanderMode: 'standard' | 'yuanhai';
    earthRule: 'follow-fire' | 'follow-water' | 'independent';
  };
  ziwei: {
    ageDivide: 'normal' | 'birthday';
    algorithm: 'default' | 'zhongzhou' | 'beipai';
    mutagenSchool: 'default' | 'zhongzhou' | 'zhanyan' | 'quanshu' | 'tianfu';
    leapMonthMode: 'split-15' | 'same' | 'next';
    plateType: 'heaven' | 'earth' | 'human';
    tianmaMode: 'year' | 'month';
    yearDivide: 'normal' | 'exact';
    horoscopeDivide: 'normal' | 'exact';
    dayDivide: 'forward' | 'current';
    includeTimeline: boolean;
  };
  qizheng: {
    mingGongMethod: 'mao-palace' | 'ascendant';
    nodeModel: 'true' | 'mean';
  };
  qimen: {
    juMethod: 'chaibu' | 'zhirun' | 'maoshan';
    centerPalace: 'kun2' | 'yang-gen8-yin-kun2';
    feipanMode: 'star-only' | 'all-fly';
  };
  liuren: {
    guiRenTable: 'jia-wu-geng-chou-wei' | 'jia-yang-wu-geng-niu';
    dayNightMode: 'mao-you' | 'sunrise-sunset';
    shehaiMode: 'depth' | 'meng-zhong-ji';
  };
  jinkoujue: {
    guiRenTable: 'jia-wu-geng-chou-wei' | 'jia-yang-wu-geng-niu';
    dayNightMode: 'mao-you' | 'sunrise-sunset';
  };
  xuankong: {
    hourDunMode: 'solstice' | 'nearest-jiazi';
  };
  almanac: {
    screeningMode: 'standard' | 'strict';
  };
  hecan: {
    missingLocationPolicy: 'skip-coord-systems' | 'default-beijing';
  };
  liuyao: {
    ziHourMode: '23:00' | '00:00';
  };
  xiaoliuren: {
    ziHourMode: '00:00' | '23:00';
    leapMonthMode: 'same' | 'next' | 'split-15';
  };
  astro: {
    houseSystem:
      | 'placidus'
      | 'whole_sign'
      | 'equal'
      | 'koch'
      | 'porphyry'
      | 'regiomontanus'
      | 'campanus'
      | 'alcabitius'
      | 'morinus'
      | 'meridian'
      | 'polich_page'
      | 'vehlow';
  };
  prompt: {
    preset: PromptPresetId;
    defaultTier: PromptDefaultTier;
    includeClassics: boolean;
    enableContract: boolean;
    replyStyle: PromptReplyStyle;
    timingMode: FortuneTimingMode;
    topTaskAnchor: boolean;
    customFramework: string;
  };
  time: {
    defaultDivinationTimeMode: 'current' | 'custom';
    defaultTimeStandard: 'beijing' | 'true-solar';
    defaultPlaceDisplayName: string;
    defaultPlaceLongitude: number;
    defaultPlaceLatitude: number;
    defaultBirthUseTrueSolar: boolean;
  };
  casting: {
    preferManualMode: 'manual' | 'auto';
    liuyaoDefaultMethod: 'coins' | 'manual' | 'yarrow' | 'time';
    meihuaDefaultMethod: 'time' | 'number' | 'character' | 'sound' | 'direction';
    jinkoujueDefaultMethod: 'time' | 'branch' | 'number' | 'random';
    tarotDefaultDrawMode: 'interactive' | 'random' | 'manual';
    tarotReversalMode: 'realistic' | 'balanced' | 'upright-only';
    lenormandDefaultDrawMode: 'interactive' | 'random' | 'manual';
    ssgwDefaultMode: 'interactive' | 'random' | 'manual';
    kongmingDefaultMode: 'manual' | 'random';
    qimenDefaultMethod: 'zhuanpan' | 'feipan';
    xiaoliurenDefaultRule: 'common' | 'duoneng';
  };
}

export const DEFAULT_GLOBAL_RULES: GlobalRulesSettings = {
  bazi: {
    yearBoundary: 'lichun',
    ziHourMode: '23:00',
    nightZiStemMode: 'next-day',
    solarTermMode: 'exact-instant',
    patternMode: 'standard',
    kongWangMode: 'day',
    fortuneRule: 'exact-3days',
    includeExtraPalaces: true,
    mingGongMethod: 'traditional',
    yangRenMode: 'all-stems',
    shenshaBaseMode: 'year-and-day',
    xueTangMode: 'nayin',
    tianYiMode: 'standard',
    tianGuanMode: 'standard',
    hongYanMode: 'standard',
    tongZiMode: 'standard',
    commanderMode: 'standard',
    earthRule: 'follow-fire',
  },
  ziwei: {
    ageDivide: 'normal',
    algorithm: 'default',
    mutagenSchool: 'default',
    leapMonthMode: 'split-15',
    plateType: 'heaven',
    tianmaMode: 'year',
    yearDivide: 'normal',
    horoscopeDivide: 'normal',
    dayDivide: 'forward',
    includeTimeline: false,
  },
  qizheng: {
    mingGongMethod: 'mao-palace',
    nodeModel: 'true',
  },
  qimen: {
    juMethod: 'chaibu',
    centerPalace: 'kun2',
    feipanMode: 'star-only',
  },
  liuren: {
    guiRenTable: 'jia-wu-geng-chou-wei',
    dayNightMode: 'mao-you',
    shehaiMode: 'depth',
  },
  jinkoujue: {
    guiRenTable: 'jia-wu-geng-chou-wei',
    dayNightMode: 'mao-you',
  },
  xuankong: {
    hourDunMode: 'solstice',
  },
  almanac: {
    screeningMode: 'standard',
  },
  hecan: {
    missingLocationPolicy: 'skip-coord-systems',
  },
  liuyao: {
    ziHourMode: '23:00',
  },
  xiaoliuren: {
    ziHourMode: '00:00',
    leapMonthMode: 'same',
  },
  astro: {
    houseSystem: 'placidus',
  },
  prompt: {
    preset: 'standard',
    defaultTier: 'standard',
    includeClassics: false,
    enableContract: true,
    replyStyle: 'standard',
    timingMode: 'auto',
    topTaskAnchor: true,
    customFramework: '',
  },
  time: {
    defaultDivinationTimeMode: 'current',
    defaultTimeStandard: 'beijing',
    defaultPlaceDisplayName: '北京市 东城区',
    defaultPlaceLongitude: 116.416,
    defaultPlaceLatitude: 39.928,
    defaultBirthUseTrueSolar: false,
  },
  casting: {
    preferManualMode: 'manual',
    liuyaoDefaultMethod: 'time',
    meihuaDefaultMethod: 'time',
    jinkoujueDefaultMethod: 'time',
    tarotDefaultDrawMode: 'random',
    tarotReversalMode: 'realistic',
    lenormandDefaultDrawMode: 'random',
    ssgwDefaultMode: 'interactive',
    kongmingDefaultMode: 'random',
    qimenDefaultMethod: 'zhuanpan',
    xiaoliurenDefaultRule: 'common',
  },
};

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

export const PROMPT_PRESETS: ReadonlyArray<PromptPresetDefinition> = [
  {
    id: 'standard',
    label: '标准平衡（默认）',
    desc: '完整盘面 + 智能岁运 + 通俗分节结论，无古籍/废话干扰',
    patch: {
      preset: 'standard',
      defaultTier: 'standard',
      includeClassics: false,
      enableContract: true,
      replyStyle: 'standard',
      timingMode: 'auto',
      topTaskAnchor: true,
    },
  },
  {
    id: 'brief',
    label: '精简速读',
    desc: '核心骨架与关键要点，省约一半字数、快问快答更省额',
    patch: {
      preset: 'brief',
      defaultTier: 'brief',
      includeClassics: false,
      enableContract: true,
      replyStyle: 'concise',
      timingMode: 'auto',
      topTaskAnchor: false,
    },
  },
  {
    id: 'classics',
    label: '典籍深研',
    desc: '附带核验古籍原文与分层深挖，适合研读命理推演脉络',
    patch: {
      preset: 'classics',
      defaultTier: 'deep',
      includeClassics: true,
      enableContract: true,
      replyStyle: 'deep',
      timingMode: 'auto',
      topTaskAnchor: true,
    },
  },
  {
    id: 'raw',
    label: '纯盘面数据',
    desc: '只输出干净排盘事实与岁运，不附解读要求，方便自写提示词',
    patch: {
      preset: 'raw',
      defaultTier: 'standard',
      includeClassics: false,
      enableContract: false,
      replyStyle: 'standard',
      timingMode: 'auto',
      topTaskAnchor: false,
    },
  },
];

export function detectPromptPreset(prompt: GlobalRulesSettings['prompt']): PromptPresetId {
  if (prompt.customFramework.trim()) return 'custom';
  for (const item of PROMPT_PRESETS) {
    const p = item.patch;
    if (
      prompt.defaultTier === p.defaultTier
      && prompt.includeClassics === p.includeClassics
      && prompt.enableContract === p.enableContract
      && prompt.replyStyle === p.replyStyle
      && prompt.timingMode === p.timingMode
      && prompt.topTaskAnchor === p.topTaskAnchor
    ) {
      return item.id;
    }
  }
  return 'custom';
}

export function applyPromptPresetToSettings(
  current: GlobalRulesSettings['prompt'],
  presetId: Exclude<PromptPresetId, 'custom'>,
): GlobalRulesSettings['prompt'] {
  const found = PROMPT_PRESETS.find((item) => item.id === presetId) ?? PROMPT_PRESETS[0]!;
  return {
    ...current,
    ...found.patch,
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

type EnumOptions<T> = {
  [Key in keyof T as T[Key] extends string ? (string extends T[Key] ? never : Key) : never]: readonly T[Key][];
};

const enumOptions: { [Group in keyof GlobalRulesSettings]: EnumOptions<GlobalRulesSettings[Group]> } = {
  bazi: {
    ziHourMode: ['23:00', 'split-zi'],
    nightZiStemMode: ['next-day', 'current-day'],
    yearBoundary: ['lichun', 'lunar-new-year', 'dongzhi'],
    solarTermMode: ['exact-instant', 'civil-day'],
    patternMode: ['standard', 'main-qi-first', 'special-first'],
    commanderMode: ['standard', 'yuanhai'],
    earthRule: ['follow-fire', 'follow-water', 'independent'],
    shenshaBaseMode: ['year-and-day', 'day-only', 'year-only'],
    xueTangMode: ['nayin', 'stem-changsheng', 'zheng-xuetang', 'nayin-and-stem'],
    tianYiMode: ['standard', 'classical-geng-yinwu'],
    tianGuanMode: ['standard', 'jingji-variant'],
    yangRenMode: ['all-stems', 'yang-only', 'all-stems-guandai'],
    kongWangMode: ['day', 'day-and-year'],
    hongYanMode: ['standard', 'yi-shen', 'year-and-day'],
    tongZiMode: ['standard', 'hour-only', 'strict-both'],
    fortuneRule: ['exact-3days', 'round-day'],
    mingGongMethod: ['traditional', 'solar-position'],
  },
  ziwei: {
    dayDivide: ['forward', 'current'],
    yearDivide: ['normal', 'exact'],
    horoscopeDivide: ['normal', 'exact'],
    leapMonthMode: ['split-15', 'same', 'next'],
    algorithm: ['default', 'zhongzhou', 'beipai'],
    mutagenSchool: ['default', 'zhongzhou', 'zhanyan', 'quanshu', 'tianfu'],
    plateType: ['heaven', 'earth', 'human'],
    tianmaMode: ['year', 'month'],
    ageDivide: ['normal', 'birthday'],
  },
  qizheng: {
    mingGongMethod: ['mao-palace', 'ascendant'],
    nodeModel: ['true', 'mean'],
  },
  qimen: {
    juMethod: ['chaibu', 'zhirun', 'maoshan'],
    centerPalace: ['kun2', 'yang-gen8-yin-kun2'],
    feipanMode: ['star-only', 'all-fly'],
  },
  liuren: {
    guiRenTable: ['jia-wu-geng-chou-wei', 'jia-yang-wu-geng-niu'],
    dayNightMode: ['mao-you', 'sunrise-sunset'],
    shehaiMode: ['depth', 'meng-zhong-ji'],
  },
  jinkoujue: {
    guiRenTable: ['jia-wu-geng-chou-wei', 'jia-yang-wu-geng-niu'],
    dayNightMode: ['mao-you', 'sunrise-sunset'],
  },
  xuankong: {
    hourDunMode: ['solstice', 'nearest-jiazi'],
  },
  almanac: {
    screeningMode: ['standard', 'strict'],
  },
  hecan: {
    missingLocationPolicy: ['skip-coord-systems', 'default-beijing'],
  },
  liuyao: {
    ziHourMode: ['23:00', '00:00'],
  },
  xiaoliuren: {
    ziHourMode: ['00:00', '23:00'],
    leapMonthMode: ['same', 'next', 'split-15'],
  },
  astro: {
    houseSystem: [
      'placidus', 'whole_sign', 'equal', 'koch', 'porphyry', 'regiomontanus',
      'campanus', 'alcabitius', 'morinus', 'meridian', 'polich_page', 'vehlow',
    ],
  },
  prompt: {
    preset: [...PROMPT_PRESETS.map(({ id }) => id), 'custom'],
    defaultTier: ['brief', 'standard', 'deep'],
    replyStyle: ['standard', 'concise', 'deep'],
    timingMode: ['auto', 'natal', 'years', 'months', 'days'],
  },
  time: {
    defaultDivinationTimeMode: ['current', 'custom'],
    defaultTimeStandard: ['beijing', 'true-solar'],
  },
  casting: {
    preferManualMode: ['manual', 'auto'],
    liuyaoDefaultMethod: ['coins', 'manual', 'yarrow', 'time'],
    meihuaDefaultMethod: ['time', 'number', 'character', 'sound', 'direction'],
    jinkoujueDefaultMethod: ['time', 'branch', 'number', 'random'],
    tarotDefaultDrawMode: ['interactive', 'random', 'manual'],
    tarotReversalMode: ['realistic', 'balanced', 'upright-only'],
    lenormandDefaultDrawMode: ['interactive', 'random', 'manual'],
    ssgwDefaultMode: ['interactive', 'random', 'manual'],
    kongmingDefaultMode: ['manual', 'random'],
    qimenDefaultMethod: ['zhuanpan', 'feipan'],
    xiaoliurenDefaultRule: ['common', 'duoneng'],
  },
};

function mergeGroup<T extends Record<string, unknown>>(group: keyof GlobalRulesSettings, defaults: T, raw: unknown): T {
  if (!isPlainObject(raw)) return { ...defaults };
  const allowed: Readonly<Record<string, readonly string[] | undefined>> = enumOptions[group];
  const result: Record<string, unknown> = { ...defaults };
  for (const key of Object.keys(defaults)) {
    const val = raw[key];
    if (typeof val !== typeof defaults[key]) continue;
    const options = allowed[key];
    if (typeof val === 'string' && options && !options.includes(val)) continue;
    if (typeof val === 'number') {
      const limit = key === 'defaultPlaceLatitude' ? 90 : 180;
      if (!Number.isFinite(val) || Math.abs(val) > limit) continue;
    }
    result[key] = val;
  }
  return result as T;
}

export function normalizeGlobalRules(parsed: unknown): GlobalRulesSettings {
  if (!isPlainObject(parsed)) return structuredClone(DEFAULT_GLOBAL_RULES);
  return {
    bazi: mergeGroup('bazi', DEFAULT_GLOBAL_RULES.bazi, parsed.bazi),
    ziwei: (() => {
      const merged = mergeGroup('ziwei', DEFAULT_GLOBAL_RULES.ziwei, parsed.ziwei);
      if (isPlainObject(parsed.ziwei) && parsed.ziwei.leapMonthMode === undefined && parsed.ziwei.fixLeap === false) {
        merged.leapMonthMode = 'same';
      }
      return merged;
    })(),
    qizheng: mergeGroup('qizheng', DEFAULT_GLOBAL_RULES.qizheng, parsed.qizheng),
    qimen: mergeGroup('qimen', DEFAULT_GLOBAL_RULES.qimen, parsed.qimen),
    liuren: mergeGroup('liuren', DEFAULT_GLOBAL_RULES.liuren, parsed.liuren),
    jinkoujue: mergeGroup('jinkoujue', DEFAULT_GLOBAL_RULES.jinkoujue, parsed.jinkoujue),
    xuankong: mergeGroup('xuankong', DEFAULT_GLOBAL_RULES.xuankong, parsed.xuankong),
    almanac: mergeGroup('almanac', DEFAULT_GLOBAL_RULES.almanac, parsed.almanac),
    hecan: mergeGroup('hecan', DEFAULT_GLOBAL_RULES.hecan, parsed.hecan),
    liuyao: mergeGroup('liuyao', DEFAULT_GLOBAL_RULES.liuyao, parsed.liuyao),
    xiaoliuren: mergeGroup('xiaoliuren', DEFAULT_GLOBAL_RULES.xiaoliuren, parsed.xiaoliuren),
    astro: mergeGroup('astro', DEFAULT_GLOBAL_RULES.astro, parsed.astro),
    prompt: (() => {
      const merged = mergeGroup('prompt', DEFAULT_GLOBAL_RULES.prompt, parsed.prompt);
      const rawPrompt = isPlainObject(parsed.prompt) ? parsed.prompt : {};
      if (rawPrompt.defaultTier === undefined && merged.includeClassics) {
        merged.defaultTier = 'deep';
      }
      merged.preset = detectPromptPreset(merged);
      return merged;
    })(),
    time: mergeGroup('time', DEFAULT_GLOBAL_RULES.time, parsed.time),
    casting: mergeGroup('casting', DEFAULT_GLOBAL_RULES.casting, parsed.casting),
  };
}

export function loadGlobalRules(): GlobalRulesSettings {
  try {
    return normalizeGlobalRules(JSON.parse(localStorage.getItem(GLOBAL_RULES_STORAGE_KEY) ?? 'null'));
  } catch {
    return structuredClone(DEFAULT_GLOBAL_RULES);
  }
}

export function saveGlobalRules(settings: GlobalRulesSettings): void {
  const value = JSON.stringify(settings);
  if (localStorage.getItem(GLOBAL_RULES_STORAGE_KEY) !== value) {
    localStorage.setItem(GLOBAL_RULES_STORAGE_KEY, value);
  }
  notifyGlobalRulesChanged(settings);
}

let settingsWriteTail: Promise<void> | undefined;

// An idle local writer can finish synchronously. Web Locks always require an async caller.
export function withSettingsWriteLock<T>(write: () => T, synchronous: true): T;
export function withSettingsWriteLock<T>(write: () => T): T | Promise<T>;
export function withSettingsWriteLock<T>(write: () => T, synchronous = false): T | Promise<T> {
  const locks = typeof window === 'undefined' ? undefined : window.navigator?.locks;
  const hasWebLock = typeof locks?.request === 'function';
  const previous = settingsWriteTail;
  if (synchronous && (previous || hasWebLock)) {
    throw new Error('设置写入需要等待，请使用异步导入。');
  }

  let resolveTurn!: () => void;
  const turn = new Promise<void>((resolve) => { resolveTurn = resolve; });
  settingsWriteTail = turn;
  const release = () => {
    if (settingsWriteTail === turn) settingsWriteTail = undefined;
    resolveTurn();
  };
  const run = () => hasWebLock ? locks.request('mingyu_settings_write', write) : write();
  try {
    const result = previous ? previous.then(run) : run();
    if (result && typeof (result as Promise<T>).then === 'function') {
      return Promise.resolve(result).finally(release);
    }
    release();
    return result;
  } catch (error) {
    release();
    throw error;
  }
}

export function persistSettingsBatch(entries: ReadonlyArray<readonly [string, string]>): void {
  const storage = localStorage;
  const changes = entries.map(([key, value]) => ({ key, value, previous: storage.getItem(key) }))
    .filter(({ value, previous }) => value !== previous);
  const written: typeof changes = [];
  try {
    for (const change of changes) {
      storage.setItem(change.key, change.value);
      written.push(change);
    }
  } catch (error) {
    const rollbackErrors: unknown[] = [];
    for (const { key, value, previous } of written.reverse()) {
      try {
        if (storage.getItem(key) !== value) continue;
        if (previous === null) storage.removeItem(key);
        else storage.setItem(key, previous);
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError);
      }
    }
    if (rollbackErrors.length) throw new AggregateError(rollbackErrors, '设置恢复失败', { cause: error });
    throw error;
  }
}

export function notifyGlobalRulesChanged(settings: GlobalRulesSettings): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(GLOBAL_RULES_CHANGED_EVENT, { detail: settings }));
  }
}

function collectDiff<T extends Record<string, unknown>>(current: T, defaults: T): Partial<T> {
  const diff: Partial<T> = {};
  for (const key of Object.keys(defaults) as Array<keyof T>) {
    if (current[key] !== defaults[key]) {
      diff[key] = current[key];
    }
  }
  return diff;
}

type NestedRuleGroup = Exclude<keyof GlobalRulesSettings, 'prompt' | 'time' | 'casting' | 'hecan'>;
type PayloadFields = Record<string, unknown>;
type PayloadRuleTarget =
  | { group: NestedRuleGroup; key: string; parent?: 'person1' | 'person2' }
  | { key: string; read: (settings: GlobalRulesSettings, payload: PayloadFields) => string | boolean | undefined };

function readQimenJuMethod(settings: GlobalRulesSettings): 'zhirun' | undefined {
  return settings.qimen.juMethod === 'zhirun' ? 'zhirun' : undefined;
}

const xuankongHourRule: PayloadRuleTarget = {
  key: 'hourDunMode',
  read: ({ xuankong }) => xuankong.hourDunMode,
};

const PAYLOAD_RULE_TARGETS: Partial<Record<Method, readonly PayloadRuleTarget[]>> = {
  bazi: [{ group: 'bazi', key: 'rules' }],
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
  'qimen-lifetime': [{ key: 'juMethod', read: readQimenJuMethod }],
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
};

function collectNestedRuleDiff(
  group: NestedRuleGroup,
  settings: GlobalRulesSettings,
  existing: PayloadFields,
): PayloadFields {
  const diff: PayloadFields = collectDiff(settings[group], DEFAULT_GLOBAL_RULES[group]);
  if (group === 'ziwei') delete diff.includeTimeline;
  if (group === 'qimen') {
    if (existing.scope === 'month' || existing.scope === 'year') delete diff.juMethod;
    if (existing.method !== 'feipan') delete diff.feipanMode;
  }
  if (
    (group === 'liuren' || group === 'jinkoujue')
    && Object.keys(diff).length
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
  payload: unknown,
  supportsIncludeClassics: boolean,
  settings = loadGlobalRules(),
): unknown {
  if (!isPlainObject(payload)) return payload;
  const patch: PayloadFields = {};
  const targets = Object.hasOwn(PAYLOAD_RULE_TARGETS, method) ? PAYLOAD_RULE_TARGETS[method] : undefined;
  for (const target of targets ?? []) {
    const { key } = target;
    if ('read' in target) {
      const value = target.read(settings, payload);
      if (value !== undefined && payload[key] === undefined && value !== target.read(DEFAULT_GLOBAL_RULES, payload)) {
        patch[key] = value;
      }
      continue;
    }

    const container = target.parent ? payload[target.parent] : payload;
    if (!isPlainObject(container)) continue;
    const nested = container[key];
    const existing = isPlainObject(nested) ? nested : {};
    const diff = collectNestedRuleDiff(target.group, settings, existing);
    if (!Object.keys(diff).length) continue;
    const merged = { ...diff, ...existing };
    if (target.parent) patch[target.parent] = { ...container, [key]: merged };
    else patch[key] = merged;
  }

  if (method === 'bazi-reverse' && (payload.rules === undefined || isPlainObject(payload.rules))) {
    const { ziHourMode, nightZiStemMode } = settings.bazi;
    patch.rules = { ziHourMode, nightZiStemMode, ...payload.rules };
  }

  const reversalMode = settings.casting.tarotReversalMode;
  if (method === 'tarot' && reversalMode !== DEFAULT_GLOBAL_RULES.casting.tarotReversalMode) {
    const tarot = isPlainObject(payload.tarot) ? payload.tarot : {};
    if (tarot.manualCards === undefined && tarot.reversalMode === undefined) {
      patch.tarot = { reversalMode, ...tarot };
    }
  }

  const includeClassics = settings.prompt.includeClassics;
  const isHuangjiReference =
    method === 'huangji-jingshi' && isPlainObject(payload.huangji) && payload.huangji.mode === 'reference';
  if (
    supportsIncludeClassics && !isHuangjiReference && !NON_CLASSICS_METHODS.has(method)
    && (includeClassics || includeClassics !== DEFAULT_GLOBAL_RULES.prompt.includeClassics)
  ) {
    const prompt = isPlainObject(payload.prompt) ? payload.prompt : {};
    patch.prompt = { includeClassics, ...prompt };
  }

  return Object.keys(patch).length ? { ...payload, ...patch } : payload;
}

if (typeof window !== 'undefined') {
  setDefaultPromptGuidanceProvider(() => loadGlobalRules().prompt);
  setDefaultFortuneTimingModeProvider(() => loadGlobalRules().prompt.timingMode);
}
