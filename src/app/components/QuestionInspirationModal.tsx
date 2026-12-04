import * as React from 'react';
import { Search, Sparkles, X } from 'lucide-react';
import type { SynastryRelationship } from '../../systems/focus-presets';
import type { InspirationContextMode, InspirationEntry, InspirationMethod, InspirationTabGroup } from '../../web/workspace/inspiration-library-data';
import { inferInspirationMode } from '../../web/workspace/supplementary-info';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Input,
} from '../../components/ui/index';
import { cn } from '../../lib/utils';
import { useWorkspaceModals, type InspirationModalSession } from '../contexts/WorkspaceModalContext';

export type InspirationLibrary = typeof import('../../web/workspace/inspiration-library-data');

export function loadInspirationLibrary(): Promise<InspirationLibrary> {
  return import('../../web/workspace/inspiration-library-data');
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

  const canSwitchToMatter = mode === 'compatibility' || mode === 'natal';
  const primaryLabel = {
    compatibility: '合盘场景', natal: '本命专题', tool: '场景灵感', divination: '断事灵感',
  }[mode];
  const matterView = canSwitchToMatter && libraryView === 'matter';
  const tabs = matterView ? [...MATTER_INSPIRATION_TABS]
    : mode === 'compatibility' ? [...COMPAT_INSPIRATION_TABS].sort((a, b) => Number(b.id === compatRelationship) - Number(a.id === compatRelationship))
      : [...(specialTab ? [specialTab] : []), ...(mode === 'natal' ? NATAL_INSPIRATION_TABS : MATTER_INSPIRATION_TABS)];
  return { tabs, defaultTabId: tabs[0]?.id ?? compatRelationship, canSwitchToMatter, primaryLabel };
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

export function QuestionInspirationModal({ session }: { session: InspirationModalSession }) {
  const modals = useWorkspaceModals();
  const [library, setLibrary] = React.useState<InspirationLibrary | null>();
  const [libraryView, setLibraryView] = React.useState<'primary' | 'matter'>('primary');
  const [activeFilter, setActiveFilter] = React.useState<string>();
  const [searchQuery, setSearchQuery] = React.useState('');

  React.useEffect(() => {
    let active = true;
    void loadInspirationLibrary().then(
      (loaded) => { if (active) setLibrary(loaded ?? null); },
      () => { if (active) setLibrary(null); },
    );
    return () => { active = false; };
  }, []);

  const resolved = React.useMemo(
    () => library && resolveInspirationTabs(library, {
      mode: inferInspirationMode(session.method, session.mode),
      method: session.method,
      compatRelationship: session.compatRelationship,
      libraryView,
    }),
    [library, session, libraryView],
  );
  const activeTabId = activeFilter ?? resolved?.defaultTabId ?? '';

  const handleSwitchLibraryView = (nextView: 'primary' | 'matter') => {
    if (nextView === libraryView) return;
    setLibraryView(nextView);
    setActiveFilter(undefined);
  };

  const hasSearch = searchQuery.trim().length > 0;
  const matchedSections = React.useMemo(
    () => resolved ? searchInspirationTabs(resolved.tabs, activeTabId, searchQuery) : [],
    [resolved, activeTabId, searchQuery],
  );

  const close = () => modals.close('inspiration', session.key);
  function select(value: string) {
    if (modals.getSnapshot().inspiration?.key !== session.key) return;
    session.onSelect(value);
    close();
  }
  return <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
    <DialogContent layer="nested" className="max-w-190">
      <DialogHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <DialogTitle className="flex items-center gap-2"><Sparkles className="size-4 text-primary-strong" />问题灵感</DialogTitle>
        {resolved?.canSwitchToMatter && <div className="inline-flex items-center rounded-lg border border-border bg-muted p-0.5"
          role="group" aria-label="切换题库视角">
          {(['primary', 'matter'] as const).map((view) => <Button key={view} type="button" size="xs"
            variant={libraryView === view ? 'pillActive' : 'ghost'} aria-pressed={libraryView === view}
            onClick={() => handleSwitchLibraryView(view)}>{view === 'primary' ? resolved.primaryLabel : '日常断事'}</Button>)}
        </div>}
      </DialogHeader>

      <DialogBody className="flex flex-col gap-3">
        {resolved && <div className="grid shrink-0 gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {resolved.tabs.map(({ id, label }) => <Button key={id} variant={!hasSearch && activeTabId === id ? 'pillActive' : 'pill'}
              size="xs" onClick={() => { if (hasSearch) setSearchQuery(''); setActiveFilter(id); }}>{label}</Button>)}
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input type="text" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="搜索关键词（如：跳槽、正缘、二胎、复合、官司…）" className="px-8" autoFocus />
            {hasSearch && <button type="button" aria-label="清空搜索" onClick={() => setSearchQuery('')}
              className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-muted-foreground hover:text-foreground">
              <X className="size-3.5" />
            </button>}
          </div>
        </div>}
        {matchedSections.length === 0 ? <div role={resolved ? undefined : 'status'} className="py-10 text-center text-xs text-muted-foreground">
          {resolved ? '没有找到匹配的问题，试试换个关键词' : library === null ? '灵感库加载失败，请关闭后重试' : '正在加载灵感库…'}
        </div> : <div className="grid gap-4">
          {matchedSections.map(({ id, heading, items }) => <section key={id} className="grid gap-2">
            {heading && <h3 className="m-0 text-xs font-extrabold text-muted-foreground">{heading}</h3>}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {items.map((item) => {
                const value = item.prompt ?? item.question;
                const chosen = session.selectedQuestion;
                const active = Boolean(chosen) && (chosen === item.question || chosen === value);
                return <button key={item.id} type="button" onClick={() => select(value)} className={cn(
                  'flex cursor-pointer flex-col items-start gap-1 rounded-xl border px-3 py-2.5 text-left transition-colors',
                  active ? 'border-primary-strong bg-accent text-accent-foreground' : 'border-border bg-muted text-card-foreground hover:border-border-contrast hover:bg-card',
                )}>
                  {item.label && <span className={cn('rounded-md px-1.5 py-0.5 text-[10.5px] font-bold leading-none',
                    active ? 'bg-primary-strong text-primary-foreground' : 'border border-border bg-card text-primary-deep')}>{item.label}</span>}
                  <span className={cn('text-xs leading-relaxed', active && 'font-semibold')}>{item.question}</span>
                </button>;
              })}
            </div>
          </section>)}
        </div>}
      </DialogBody>
    </DialogContent>
  </Dialog>;
}
