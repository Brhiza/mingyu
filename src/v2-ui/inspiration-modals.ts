import { openQuestionInspirationSession } from '../app/modal-bus';
import {
  FENGSHUI_METHODS,
  MACRO_LUCK_METHODS,
  NAMING_METHODS,
  REFERENCE_LOOKUP_METHODS,
  SYNASTRY_METHODS,
} from '../method-registry';
import type { SynastryRelationship } from '../systems/focus-presets';
import {
  COMPAT_INSPIRATION_TABS,
  MATTER_INSPIRATION_TABS,
  METHOD_SPECIAL_INSPIRATION,
  NATAL_INSPIRATION_TABS,
  type InspirationContextMode,
  type InspirationEntry,
  type InspirationMethod,
  type InspirationTabGroup,
} from './inspiration-library-data';

export type {
  InspirationContextMode,
  InspirationEntry,
  InspirationMethod,
  InspirationSubSection,
  InspirationTabGroup,
} from './inspiration-library-data';

export {
  COMPAT_INSPIRATION_TABS,
  MATTER_INSPIRATION_TABS,
  METHOD_SPECIAL_INSPIRATION,
  NATAL_INSPIRATION_TABS,
};

export type QuestionInspirationFilter = {
  label: string;
  value: string;
};

export type QuestionInspirationItem = {
  id: string;
  label?: string;
  question: string;
  prompt?: string;
  tag?: string;
};

export type QuestionInspirationSection = {
  id: string;
  heading?: string;
  items: QuestionInspirationItem[];
};

export type SupplementaryInfoValues = {
  gender: '' | '男' | '女';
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
  'horary',
  'jinkoujue',
  'liuren',
  'meihua',
  'liuyao',
  'qimen',
  'shiyue-oracle',
]);

export function inferInspirationMode(
  method?: InspirationMethod,
  explicitMode?: InspirationContextMode,
): InspirationContextMode {
  if (explicitMode) return explicitMode;
  if (!method) return 'divination';
  if (SYNASTRY_METHODS.has(method as Exclude<InspirationMethod, 'shiyue-oracle'>)) {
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

export function getSpecialInspirationForMethod(method?: InspirationMethod) {
  if (!method) return undefined;
  return METHOD_SPECIAL_INSPIRATION[method];
}

function toModalItem(
  secId: string,
  entry: InspirationEntry,
  idx: number,
): QuestionInspirationItem {
  return {
    id: `${secId}-${idx}`,
    label: entry.label,
    question: entry.question,
    prompt: entry.prompt ?? entry.question,
  };
}

export function resolveInspirationTabs(options: {
  mode: InspirationContextMode;
  method?: InspirationMethod;
  compatRelationship?: SynastryRelationship;
  libraryView?: 'primary' | 'matter';
}): {
  tabs: InspirationTabGroup[];
  defaultTabId: string;
  canSwitchToMatter: boolean;
  primaryLabel: string;
} {
  const { mode, method, compatRelationship = 'marriage', libraryView = 'primary' } = options;
  const special = getSpecialInspirationForMethod(method);
  const specialTab: InspirationTabGroup | null = special
    ? { id: 'special', label: special.label, sections: special.sections }
    : null;

  if (mode === 'compatibility') {
    if (libraryView === 'matter') {
      return {
        tabs: [...MATTER_INSPIRATION_TABS],
        defaultTabId: MATTER_INSPIRATION_TABS[0].id,
        canSwitchToMatter: true,
        primaryLabel: '合盘场景',
      };
    }
    const orderedCompatTabs = [...COMPAT_INSPIRATION_TABS].sort((a, b) => {
      if (a.id === compatRelationship) return -1;
      if (b.id === compatRelationship) return 1;
      return 0;
    });
    return {
      tabs: orderedCompatTabs,
      defaultTabId: orderedCompatTabs[0]?.id ?? compatRelationship,
      canSwitchToMatter: true,
      primaryLabel: '合盘场景',
    };
  }

  if (mode === 'natal') {
    if (libraryView === 'matter') {
      return {
        tabs: [...MATTER_INSPIRATION_TABS],
        defaultTabId: MATTER_INSPIRATION_TABS[0].id,
        canSwitchToMatter: true,
        primaryLabel: '本命专题',
      };
    }
    const tabs: InspirationTabGroup[] = [
      ...(specialTab ? [specialTab] : []),
      ...NATAL_INSPIRATION_TABS,
    ];
    return {
      tabs,
      defaultTabId: specialTab ? 'special' : NATAL_INSPIRATION_TABS[0].id,
      canSwitchToMatter: true,
      primaryLabel: '本命专题',
    };
  }

  const tabs: InspirationTabGroup[] = [
    ...(specialTab ? [specialTab] : []),
    ...MATTER_INSPIRATION_TABS,
  ];
  return {
    tabs,
    defaultTabId: specialTab ? 'special' : MATTER_INSPIRATION_TABS[0].id,
    canSwitchToMatter: false,
    primaryLabel: mode === 'tool' ? '场景灵感' : '断事灵感',
  };
}

export function searchInspirationTabs(
  tabs: readonly InspirationTabGroup[],
  activeTabId: string,
  keyword: string,
): QuestionInspirationSection[] {
  const kw = keyword.trim();
  if (!kw) {
    const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0];
    if (!activeTab) return [];
    return activeTab.sections.map((sec) => ({
      id: `${activeTab.id}-${sec.id}`,
      heading: sec.heading,
      items: sec.items.map((entry, idx) => toModalItem(`${activeTab.id}-${sec.id}`, entry, idx)),
    }));
  }

  const tokens = kw
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const seen = new Set<string>();
  const matchedSections: QuestionInspirationSection[] = [];

  for (const tab of tabs) {
    for (const sec of tab.sections) {
      const matchedItems: QuestionInspirationItem[] = [];
      sec.items.forEach((entry, idx) => {
        const dedupKey = `${entry.label}::${entry.question}`;
        if (seen.has(dedupKey)) return;
        const haystack = [
          tab.label,
          sec.heading,
          entry.label,
          entry.question,
          entry.prompt ?? '',
          entry.keywords ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (tokens.every((token) => haystack.includes(token))) {
          seen.add(dedupKey);
          matchedItems.push(toModalItem(`${tab.id}-${sec.id}`, entry, idx));
        }
      });
      if (matchedItems.length > 0) {
        matchedSections.push({
          id: `${tab.id}-${sec.id}`,
          heading: sec.heading.includes(tab.label)
            ? sec.heading
            : `${tab.label} · ${sec.heading}`,
          items: matchedItems,
        });
      }
    }
  }

  return matchedSections;
}

export function openQuestionInspirationModal(options: {
  method?: InspirationMethod;
  mode?: InspirationContextMode;
  compatRelationship?: SynastryRelationship;
  selectedQuestion?: string;
  onSelect: (question: string) => void;
}): void {
  openQuestionInspirationSession(options);
}

export function formatSupplementaryAppendix(values: Partial<SupplementaryInfoValues>): string {
  const parts: string[] = [];
  const personMeta = [
    values.compatRelationshipLabel?.trim() ? `合盘场景：${values.compatRelationshipLabel.trim()}` : '',
    values.gender?.trim() ? `性别：${values.gender.trim()}` : '',
    values.birthYear?.trim() ? `出生年：${values.birthYear.trim()}年` : '',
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
