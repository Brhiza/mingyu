import { closeQuestionInspirationSession, openQuestionInspirationSession } from '../app/modal-bus';
import type { SynastryRelationship } from '../systems/focus-presets';
import type { InspirationContextMode, InspirationEntry, InspirationMethod, InspirationTabGroup } from './inspiration-library-data';

export {
  DEFAULT_SUPPLEMENTARY_VALUES,
  formatSupplementaryAppendix,
  inferInspirationMode,
  type SupplementaryInfoValues,
} from './supplementary-info';

export type {
  InspirationContextMode,
  InspirationEntry,
  InspirationMethod,
  InspirationSubSection,
  InspirationTabGroup,
} from './inspiration-library-data';

export type InspirationLibrary = typeof import('./inspiration-library-data');

export function loadInspirationLibrary(): Promise<InspirationLibrary> {
  return import('./inspiration-library-data');
}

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

export function resolveInspirationTabs(library: InspirationLibrary, options: {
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
  const { mode, method, compatRelationship = 'general', libraryView = 'primary' } = options;
  const { COMPAT_INSPIRATION_TABS, MATTER_INSPIRATION_TABS, METHOD_SPECIAL_INSPIRATION, NATAL_INSPIRATION_TABS } = library;
  const special = method ? METHOD_SPECIAL_INSPIRATION[method] : undefined;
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
}): number {
  return openQuestionInspirationSession(options);
}

export function closeQuestionInspirationModal(onlyIfKey?: number): void {
  closeQuestionInspirationSession(onlyIfKey);
}
