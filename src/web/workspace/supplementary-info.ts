import { formatGenderLabel } from '../../systems/shared/declarative';
import {
  FENGSHUI_METHODS,
  MACRO_LUCK_METHODS,
  NAMING_METHODS,
  REFERENCE_LOOKUP_METHODS,
  SYNASTRY_METHODS,
} from '../../method-registry';
import type { PersonalCase } from './case-codec';
import type { InspirationContextMode, InspirationMethod } from './inspiration-library-data';

export interface QuerentBackground {
  birthCalendar?: 'lunar' | 'leap-lunar';
  gender: '' | '男' | '女';
  birthDate: string;
  birthYear: string;
}

export function getCaseQuerentBackground(person: PersonalCase | null): QuerentBackground {
  if (!person) return { gender: '', birthDate: '', birthYear: '' };
  const [year, month, day] = [person.year, person.month, person.day].map((value) => Number.parseInt(value, 10));
  const validYear = year >= 1800 && year <= 2200;
  const validDate = validYear && month >= 1 && month <= 12 && day >= 1 && day <= 31;
  const gender = formatGenderLabel(person.gender);
  return {
    gender,
    ...(person.calendar === 'lunar' ? { birthCalendar: person.isLeapMonth ? 'leap-lunar' as const : 'lunar' as const } : {}),
    birthDate: validDate ? [year, month, day].map((value) => String(value).padStart(2, '0')).join('-') : '',
    birthYear: validYear ? String(year) : '',
  };
}

export type SupplementaryInfoValues = {
  /** 案例可供本地预选，主动选择后才进入本次提示词。 */
  pendingBackground?: boolean;
  birthCalendar?: QuerentBackground['birthCalendar'];
  gender: '' | '男' | '女';
  birthDate?: string;
  birthYear: string;
  subjectRole: '' | '自己' | '伴侣对象' | '家人长辈' | '子女晚辈' | '职场合作方';
  lifeStageContext: string;
  compatRelationshipLabel?: string;
  timeHorizon: '' | '近期几天' | '一三个月' | '半年一年' | '长期走向';
  userSupplement: string;
  currentSituation: string;
  currentState: string;
  knownFacts: string;
  desiredOutcome: string;
  constraints: string;
};

export const DEFAULT_SUPPLEMENTARY_VALUES: SupplementaryInfoValues = {
  gender: '',
  birthDate: '',
  birthYear: '',
  subjectRole: '',
  lifeStageContext: '',
  timeHorizon: '',
  userSupplement: '',
  currentSituation: '',
  currentState: '',
  knownFacts: '',
  desiredOutcome: '',
  constraints: '',
};

const TOOL_ONLY_METHODS: ReadonlySet<InspirationMethod> = new Set<InspirationMethod>([
  'almanac',
  'number-energy',
  'taiyi',
  ...FENGSHUI_METHODS,
  ...NAMING_METHODS,
  ...REFERENCE_LOOKUP_METHODS,
  ...MACRO_LUCK_METHODS,
]);

const DIVINATION_ONLY_METHODS: ReadonlySet<InspirationMethod> = new Set<InspirationMethod>([
  'instant',
  'random-divination',
  'tarot',
  'lenormand',
  'xiaoliuren',
  'ssgw',
  'sanshan-shengbei',
  'zhuge',
  'runes',
  'ziwei-cards',
  'yapai',
  'horary',
  'jinkoujue',
  'liuren',
  'meihua',
  'liuyao',
  'qimen',
  'custom-oracle',
]);

export function inferInspirationMode(
  method?: InspirationMethod,
  explicitMode?: InspirationContextMode,
): InspirationContextMode {
  if (explicitMode) return explicitMode;
  if (!method) return 'divination';
  if (SYNASTRY_METHODS.has(method as Exclude<InspirationMethod, 'custom-oracle'>)) {
    return 'compatibility';
  }
  if (TOOL_ONLY_METHODS.has(method)) {
    return 'tool';
  }
  if (DIVINATION_ONLY_METHODS.has(method)) {
    return 'divination';
  }
  return 'natal';
}

export function formatSupplementaryAppendix(values: Partial<SupplementaryInfoValues>): string {
  const parts: string[] = [];
  const personMeta = [
    values.compatRelationshipLabel?.trim() ? `合盘场景：${values.compatRelationshipLabel.trim()}` : '',
    !values.pendingBackground && values.gender?.trim() ? `性别：${values.gender.trim()}` : '',
    values.pendingBackground ? '' : values.birthDate?.trim()
      ? `出生日期：${values.birthDate.trim()}`
      : values.birthYear?.trim()
        ? `出生年：${values.birthYear.trim()}年`
        : '',
    !values.pendingBackground && values.birthCalendar && (values.birthDate || values.birthYear)
      ? `历法：农历${values.birthCalendar === 'leap-lunar' ? '闰月' : ''}` : '',
    values.subjectRole?.trim() ? `所问对象：${values.subjectRole.trim()}` : '',
    values.lifeStageContext?.trim() ? `当前处境：${values.lifeStageContext.trim()}` : '',
    values.timeHorizon?.trim() ? `关注周期：${values.timeHorizon.trim()}` : '',
  ]
    .filter(Boolean)
    .join('｜');
  if (personMeta) parts.push(`【求测背景】${personMeta}`);
  if (values.userSupplement?.trim()) parts.push(`【现状与已知前提】${values.userSupplement.trim()}`);
  if (values.currentSituation?.trim()) parts.push(`【当前情况】${values.currentSituation.trim()}`);
  if (values.currentState?.trim()) parts.push(`【当前状态】${values.currentState.trim()}`);
  if (values.knownFacts?.trim()) parts.push(`【已知事实】${values.knownFacts.trim()}`);
  if (values.desiredOutcome?.trim()) parts.push(`【期望结果】${values.desiredOutcome.trim()}`);
  if (values.constraints?.trim()) parts.push(`【期望目标与现实限制】${values.constraints.trim()}`);
  return parts.join('\n');
}
