import timeSettingsFields from '../app/components/settings/time-settings-fields.json';
import type { Method } from '../method-meta';
import {
  DEFAULT_GLOBAL_RULES,
  type GlobalRuleFieldDescriptor,
  type GlobalRuleSectionDescriptor,
  type GlobalRulesSettings,
} from './web-settings';
import { GLOBAL_RULE_SECTIONS } from './web-settings-ui';

export interface ExtraSchoolField {
  id: string;
  label: string;
  value: string;
  defaultValue: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  control?: 'select' | 'segmented';
  onChange: (next: string) => void;
}

const ALL_RULE_FIELDS = new Map<string, GlobalRuleFieldDescriptor>();
for (const section of GLOBAL_RULE_SECTIONS) {
  for (const field of section.fields) {
    ALL_RULE_FIELDS.set(`${field.group}.${field.key}`, field);
  }
}

function registerCastingSelect(key: 'qimenDefaultMethod' | 'xiaoliurenDefaultRule') {
  const entry = timeSettingsFields.casting[key];
  ALL_RULE_FIELDS.set(`casting.${key}`, {
    kind: 'select',
    id: `gs-casting-${key}`,
    group: 'casting',
    key,
    label: entry.label,
    options: entry.options,
  });
}

registerCastingSelect('qimenDefaultMethod');
registerCastingSelect('xiaoliurenDefaultRule');

function pickFields(keys: readonly string[]): GlobalRuleFieldDescriptor[] {
  return keys.flatMap((key) => {
    const found = ALL_RULE_FIELDS.get(key);
    return found ? [found] : [];
  });
}

function buildSection(title: string, keys: readonly string[]): GlobalRuleSectionDescriptor[] {
  const fields = pickFields(keys);
  return fields.length ? [{ title, fields }] : [];
}

const BAZI_TIME_KEYS = [
  'bazi.ziHourMode',
  'bazi.nightZiStemMode',
  'bazi.yearBoundary',
  'bazi.solarTermMode',
] as const;

const BAZI_SCHOOL_KEYS = [
  'bazi.patternMode',
  'bazi.commanderMode',
  'bazi.shenshaBaseMode',
  'bazi.xueTangMode',
  'bazi.tianYiMode',
  'bazi.tianGuanMode',
  'bazi.yangRenMode',
  'bazi.kongWangMode',
  'bazi.hongYanMode',
  'bazi.tongZiMode',
  'bazi.deXiuMode',
  'bazi.tianLuoMode',
  'bazi.sanQiMode',
  'bazi.guChenMode',
  'bazi.fortuneRule',
  'bazi.earthRule',
  'bazi.mingGongMethod',
  'bazi.includeExtraPalaces',
] as const;

const ZIWEI_TIME_KEYS = [
  'ziwei.dayDivide',
  'ziwei.yearDivide',
  'ziwei.horoscopeDivide',
  'ziwei.leapMonthMode',
  'ziwei.ageDivide',
] as const;

const ZIWEI_SCHOOL_KEYS = [
  'ziwei.algorithm',
  'ziwei.mutagenSchool',
  'ziwei.brightnessSchool',
  'ziwei.kuiYueMode',
  'ziwei.shangShiMode',
  'ziwei.plateType',
  'ziwei.tianmaMode',
  'ziwei.includeTimeline',
] as const;

const QIZHENG_KEYS = ['qizheng.mingGongMethod', 'qizheng.nodeModel'] as const;
const ASTRO_KEYS = ['astro.houseSystem', 'astro.termsMode', 'astro.lotOfFortuneMode', 'astro.firdariaSchool', 'astro.includeAsteroids'] as const;
const ASTRO_SYNASTRY_KEYS = ['astro.houseSystem', 'astro.termsMode', 'astro.lotOfFortuneMode'] as const;
const MINGLU_ZIWEI_SCHOOL_KEYS = ZIWEI_SCHOOL_KEYS.filter((key) => key !== 'ziwei.includeTimeline');
const MINGLU_ASTRO_KEYS = ['astro.houseSystem', 'astro.termsMode', 'astro.lotOfFortuneMode', 'astro.includeAsteroids'] as const;
const VEDIC_KEYS = ['vedic.ayanamsa', 'vedic.nodeModel', 'vedic.perspective'] as const;
const QIMEN_LIFETIME_KEYS = ['qimen.juMethod', 'qimenLifetime.method', 'qimenLifetime.stageModel'] as const;
const SUYAO_KEYS = ['suyao.leapMonthPolicy', 'suyao.oxMergeRule'] as const;
const HUMAN_DESIGN_KEYS = ['humanDesign.nodeModel'] as const;
const LIUREN_KEYS = ['liuren.guiRenTable', 'liuren.dayNightMode', 'liuren.shehaiMode'] as const;
const JINKOUJUE_KEYS = ['jinkoujue.guiRenTable', 'jinkoujue.dayNightMode'] as const;
const LIUYAO_KEYS = ['liuyao.ziHourMode'] as const;
const XIAOLIUREN_KEYS = [
  'casting.xiaoliurenDefaultRule',
  'xiaoliuren.ziHourMode',
  'xiaoliuren.leapMonthMode',
] as const;
const XUANKONG_KEYS = ['xuankong.hourDunMode'] as const;
const ALMANAC_KEYS = ['almanac.screeningMode'] as const;
const HECAN_KEYS = ['hecan.missingLocationPolicy'] as const;

function dedupeSections(sections: readonly GlobalRuleSectionDescriptor[]): GlobalRuleSectionDescriptor[] {
  const seenFields = new Set<string>();
  const result: GlobalRuleSectionDescriptor[] = [];
  for (const section of sections) {
    const fields = section.fields.filter((field) => {
      const id = `${field.group}.${field.key}`;
      if (seenFields.has(id)) return false;
      seenFields.add(id);
      return true;
    });
    if (fields.length) result.push({ ...section, fields });
  }
  return result;
}

export function getMethodSchoolRuleSections(
  method: Method | 'overview',
  options?: { rules?: GlobalRulesSettings; selectedSystems?: readonly Method[] },
): GlobalRuleSectionDescriptor[] {
  const rules = options?.rules;
  switch (method) {
    case 'bazi':
    case 'bazi-synastry':
      return [
        ...buildSection('历法与时间分界', BAZI_TIME_KEYS),
        ...buildSection('格局、神煞与起运', BAZI_SCHOOL_KEYS),
      ];
    case 'ziwei':
    case 'ziwei-synastry':
      return [
        ...buildSection('历法与分界', ZIWEI_TIME_KEYS),
        ...buildSection('安星与四化流派', ZIWEI_SCHOOL_KEYS),
      ];
    case 'qizheng':
    case 'qizheng-range':
      return buildSection('七政四余口径', QIZHENG_KEYS);
    case 'astrolabe':
    case 'astrolabe-range':
      return buildSection('西洋占星口径', ASTRO_KEYS);
    case 'astrolabe-synastry':
      return buildSection('西洋占星口径', ASTRO_SYNASTRY_KEYS);
    case 'vedic':
      return buildSection('印度占星口径', VEDIC_KEYS);
    case 'suyao':
      return buildSection('宿曜占星口径', SUYAO_KEYS);
    case 'human-design':
      return buildSection('人类图口径', HUMAN_DESIGN_KEYS);
    case 'qimen':
      return buildSection('奇门遁甲流派', [
        'casting.qimenDefaultMethod',
        'qimen.juMethod',
        'qimen.centerPalace',
        ...(rules?.casting.qimenDefaultMethod === 'feipan' ? ['qimen.feipanMode'] : []),
      ]);
    case 'qimen-lifetime':
      return buildSection('奇门终身局口径', QIMEN_LIFETIME_KEYS);
    case 'liuren':
      return buildSection('大六壬流派', LIUREN_KEYS);
    case 'jinkoujue':
      return buildSection('金口诀流派', JINKOUJUE_KEYS);
    case 'liuyao':
      return buildSection('六爻口径', LIUYAO_KEYS);
    case 'xiaoliuren':
      return buildSection('小六壬流派与历法', XIAOLIUREN_KEYS);
    case 'xuankong':
    case 'residential':
      return buildSection('玄空风水口径', XUANKONG_KEYS);
    case 'almanac':
      return buildSection('黄历择日口径', ALMANAC_KEYS);
    case 'bazi-ziwei': {
      const selected = options?.selectedSystems?.length
        ? options.selectedSystems
        : (['bazi', 'ziwei'] as const);
      return dedupeSections([
        ...buildSection('合参口径', HECAN_KEYS),
        ...selected.flatMap((id) => getMethodSchoolRuleSections(id, { rules })),
      ]);
    }
    case 'minglu':
      return dedupeSections([
        ...getMethodSchoolRuleSections('bazi', { rules }),
        ...buildSection('历法与分界', ZIWEI_TIME_KEYS),
        ...buildSection('安星与四化流派', MINGLU_ZIWEI_SCHOOL_KEYS),
        ...getMethodSchoolRuleSections('qizheng', { rules }),
        ...buildSection('奇门遁甲定局', ['qimen.juMethod']),
        ...buildSection('西洋占星口径', MINGLU_ASTRO_KEYS),
      ]);
    case 'overview': {
      const selected = options?.selectedSystems ?? [];
      return dedupeSections(selected.flatMap((id) => getMethodSchoolRuleSections(id, { rules })));
    }
    default:
      return [];
  }
}

export function countCustomizedMethodSchoolRules(
  sections: readonly GlobalRuleSectionDescriptor[],
  rules: GlobalRulesSettings,
  extraFields: readonly ExtraSchoolField[] = [],
): number {
  let count = 0;
  for (const section of sections) {
    for (const field of section.fields) {
      const current = (rules[field.group] as Record<string, unknown>)[field.key];
      const fallback = (DEFAULT_GLOBAL_RULES[field.group] as Record<string, unknown>)[field.key];
      if (!Object.is(current, fallback)) count += 1;
    }
  }
  for (const field of extraFields) {
    if (!Object.is(field.value, field.defaultValue)) count += 1;
  }
  return count;
}

export function resetMethodSchoolRules(
  currentRules: GlobalRulesSettings,
  sections: readonly GlobalRuleSectionDescriptor[],
): GlobalRulesSettings {
  const next: GlobalRulesSettings = { ...currentRules };
  const clonedGroups = new Set<keyof GlobalRulesSettings>();
  for (const section of sections) {
    for (const field of section.fields) {
      if (!clonedGroups.has(field.group)) {
        next[field.group] = { ...currentRules[field.group] } as never;
        clonedGroups.add(field.group);
      }
      const fallback = (DEFAULT_GLOBAL_RULES[field.group] as Record<string, unknown>)[field.key];
      (next[field.group] as Record<string, unknown>)[field.key] = fallback;
    }
  }
  return next;
}
