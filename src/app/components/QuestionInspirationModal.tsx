import * as React from 'react';
import { ChevronDown, ChevronUp, Search, Sparkles, X } from 'lucide-react';
import type { SynastryRelationship } from '../../systems/focus-presets';
import type { InspirationContextMode, InspirationEntry, InspirationMethod, InspirationTabGroup } from '../../web/workspace/inspiration-library-data';
import { inferInspirationMode } from '../../web/workspace/supplementary-info';
import { cosineSimilarity, getSemanticEmbedder } from '../../router-model/runtime-hook';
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

export type QuestionInspirationItem = {
  id: string;
  label?: string;
  question: string;
  prompt?: string;
  dimensions?: readonly string[];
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
    dimensions: entry.dimensions,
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
  const semanticPool: Array<{ secHeading: string; entry: InspirationEntry; key: string; idx: number; text: string }> = [];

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
        } else if (kw.length >= 2) {
          semanticPool.push({
            secHeading: sec.heading,
            entry,
            key: `${tab.id}-${sec.id}`,
            idx,
            text: `${entry.label} ${entry.question} ${entry.keywords ?? ''}`.trim(),
          });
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

  if (kw.length >= 2 && semanticPool.length > 0) {
    const embed = getSemanticEmbedder();
    if (embed) {
      const qVec = embed(kw);
      const ranked = semanticPool
        .filter((cand) => !seen.has(`${cand.entry.label}::${cand.entry.question}`))
        .map((cand) => ({ cand, score: cosineSimilarity(qVec, embed(cand.text)) }))
        .filter((r) => r.score >= 0.58)
        .sort((a, b) => b.score - a.score)
        .slice(0, 12);
      if (ranked.length > 0) {
        matchedSections.push({
          id: 'semantic-related',
          heading: '语义相关灵感',
          items: ranked.map(({ cand }) => toModalItem(`sem-${cand.key}`, cand.entry, cand.idx)),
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
  const deferredSearchQuery = React.useDeferredValue(searchQuery);
  const [expandedId, setExpandedId] = React.useState<string>();
  const [semanticReady, setSemanticReady] = React.useState(0);

  React.useEffect(() => {
    if (searchQuery.trim().length < 2 || getSemanticEmbedder()) return;
    let active = true;
    void import('../../router-model/neural-engine').then(
      () => { if (active) setSemanticReady((n) => n + 1); },
      () => {},
    );
    return () => { active = false; };
  }, [searchQuery]);

  React.useEffect(() => {
    let active = true;
    void loadInspirationLibrary().then(
      (loaded) => { if (active) setLibrary(loaded ?? null); },
      () => { if (active) setLibrary(null); },
    );
    return () => { active = false; };
  }, []);

  const mode = inferInspirationMode(session.method, session.mode);
  const resolved = React.useMemo(
    () => library && resolveInspirationTabs(library, {
      mode,
      method: session.method,
      compatRelationship: session.compatRelationship,
      libraryView,
    }),
    [library, mode, session.method, session.compatRelationship, libraryView],
  );
  const crossViewTabs = React.useMemo(
    () => (library && resolved?.canSwitchToMatter
      ? resolveInspirationTabs(library, {
        mode,
        method: session.method,
        compatRelationship: session.compatRelationship,
        libraryView: libraryView === 'primary' ? 'matter' : 'primary',
      }).tabs
      : []),
    [library, resolved?.canSwitchToMatter, mode, session.method, session.compatRelationship, libraryView],
  );
  const activeTabId = activeFilter ?? resolved?.defaultTabId ?? '';

  const handleSwitchLibraryView = (nextView: 'primary' | 'matter') => {
    if (nextView === libraryView) return;
    setLibraryView(nextView);
    setActiveFilter(undefined);
    setExpandedId(undefined);
  };

  const hasSearch = searchQuery.trim().length > 0;
  const matchedSections = React.useMemo(() => {
    if (!resolved) return [];
    const tabs = hasSearch && crossViewTabs.length > 0
      ? [...resolved.tabs, ...crossViewTabs]
      : resolved.tabs;
    return searchInspirationTabs(tabs, activeTabId, deferredSearchQuery);
  }, [resolved, crossViewTabs, hasSearch, activeTabId, deferredSearchQuery, semanticReady]);

  const close = () => modals.close('inspiration', session.key);
  function select(item: QuestionInspirationItem) {
    if (modals.getSnapshot().inspiration?.key !== session.key) return;
    const prompt = item.prompt ?? item.question;
    session.onSelect(prompt, {
      label: item.label,
      question: item.question,
      prompt,
    });
    close();
  }
  return <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
    <DialogContent layer="nested" aria-describedby={undefined} className="max-w-190">
      <DialogHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <DialogTitle className="flex items-center gap-2"><Sparkles className="size-4 text-primary-strong" />问题灵感</DialogTitle>
        {resolved?.canSwitchToMatter && <div className="inline-flex items-center rounded-lg border border-border bg-muted p-0.5"
          role="group" aria-label="切换题库视角">
          {(['primary', 'matter'] as const).map((view) => <Button key={view} type="button" size="xs"
            variant={libraryView === view ? 'pillActive' : 'ghost'} aria-pressed={libraryView === view}
            onClick={() => handleSwitchLibraryView(view)}>{view === 'primary' ? resolved.primaryLabel : '日常断事'}</Button>)}
        </div>}
      </DialogHeader>

      {resolved && <div className="grid shrink-0 gap-2.5 border-b border-border px-5 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {resolved.tabs.map(({ id, label }) => <Button key={id} variant={!hasSearch && activeTabId === id ? 'pillActive' : 'pill'}
            size="xs" onClick={() => { if (hasSearch) setSearchQuery(''); setActiveFilter(id); setExpandedId(undefined); }}>{label}</Button>)}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input type="text" aria-label="搜索问题灵感" value={searchQuery} onChange={(event) => { setSearchQuery(event.target.value); setExpandedId(undefined); }}
            placeholder="搜索想算的事（如：跳槽、正缘、失物、合婚、解梦…）" className="px-8" autoFocus />
          {hasSearch && <button type="button" aria-label="清空搜索" onClick={() => { setSearchQuery(''); setExpandedId(undefined); }}
            className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-muted-foreground hover:text-foreground">
            <X className="size-3.5" />
          </button>}
        </div>
      </div>}

      <DialogBody className="flex flex-col gap-3">
        {matchedSections.length === 0 ? (!resolved && library !== null ? (
          <div role="status" aria-label="正在加载灵感库" className="grid grid-cols-1 gap-2 py-2 sm:grid-cols-2">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="ws-skeleton-block h-16 w-full rounded-xl" />
            ))}
          </div>
        ) : (
          <div role={resolved ? undefined : 'status'} className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-muted px-4 py-10 text-center text-xs text-muted-foreground">
            <Search className="size-5 opacity-45" aria-hidden="true" />
            <span>{resolved ? '没有找到匹配的问题，试试换个关键词' : '灵感库加载失败，请关闭后重试'}</span>
          </div>
        )) : <div className="grid gap-4">
          {matchedSections.map(({ id, heading, items }) => <section key={id} className="grid gap-2">
            {heading && <h3 className="m-0 flex items-center gap-1.5 text-xs font-extrabold text-muted-foreground">
              <span>{heading}</span>
              <span className="tabular-nums text-[11px] font-medium text-muted-foreground/75">{items.length}</span>
            </h3>}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {items.map((item) => {
                const value = item.prompt ?? item.question;
                const chosen = session.selectedQuestion;
                const active = Boolean(chosen) && (
                  chosen === item.question ||
                  chosen === value ||
                  (Boolean(item.label) && chosen === item.label)
                );
                const isExpanded = expandedId === item.id;
                const hasDimensions = Boolean(item.dimensions?.length);
                return <div key={item.id} className={cn(
                  'relative flex flex-col rounded-xl border transition-colors',
                  active ? 'border-primary-strong bg-accent text-accent-foreground' : 'border-border bg-muted text-card-foreground hover:border-border-contrast hover:bg-card',
                )}>
                  <button type="button" onClick={() => select(item)} className={cn(
                    'flex w-full cursor-pointer flex-col items-start gap-1 rounded-xl px-3 py-2.5 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
                    hasDimensions && 'pr-9',
                  )}>
                    {item.label && <span className={cn('text-[13px] font-bold leading-snug', active ? 'text-accent-foreground' : 'text-foreground')}>{item.label}</span>}
                    <span className={cn('text-xs leading-snug', active ? 'font-medium text-accent-foreground/90' : 'text-muted-foreground')}>{item.question}</span>
                  </button>
                  {hasDimensions && <button
                    type="button"
                    aria-label={isExpanded ? `收起「${item.label ?? item.question}」解析维度` : `查看「${item.label ?? item.question}」解析维度`}
                    aria-expanded={isExpanded}
                    onClick={() => setExpandedId((prev) => (prev === item.id ? undefined : item.id))}
                    className={cn(
                      'absolute top-2 right-2 grid size-6 cursor-pointer place-items-center rounded-md transition-colors',
                      active
                        ? 'text-accent-foreground/80 hover:bg-primary-strong/15 hover:text-accent-foreground'
                        : 'text-muted-foreground hover:bg-muted-foreground/10 hover:text-foreground',
                    )}
                  >
                    {isExpanded ? <ChevronUp className="size-3.5" aria-hidden="true" /> : <ChevronDown className="size-3.5" aria-hidden="true" />}
                  </button>}
                  {isExpanded && item.dimensions && <div className={cn(
                    'mx-3 mb-2.5 border-t pt-2',
                    active ? 'border-primary-strong/25' : 'border-border/70',
                  )}>
                    <ul className="m-0 grid list-none gap-1 p-0 text-[11px] leading-relaxed text-muted-foreground">
                      {item.dimensions.map((dim, dimIdx) => (
                        <li key={dimIdx} className="flex items-start gap-1.5">
                          <span className="mt-1.5 size-1 shrink-0 rounded-full bg-primary-strong/65" aria-hidden="true" />
                          <span>{dim}</span>
                        </li>
                      ))}
                    </ul>
                  </div>}
                </div>;
              })}
            </div>
          </section>)}
        </div>}
      </DialogBody>
    </DialogContent>
  </Dialog>;
}
