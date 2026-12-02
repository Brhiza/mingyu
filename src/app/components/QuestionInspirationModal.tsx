import * as React from 'react';
import { Search, Sparkles, X } from 'lucide-react';
import {
  loadInspirationLibrary,
  resolveInspirationTabs,
  searchInspirationTabs,
  type InspirationLibrary,
} from '../../v2-ui/inspiration-modals';
import { inferInspirationMode } from '../../v2-ui/supplementary-info';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Input,
} from '../../components/ui';
import { cn } from '../../lib/utils';
import {
  closeQuestionInspirationSession,
  getModalBusSnapshot,
  type InspirationModalSession,
} from '../modal-bus';

export function selectInspirationQuestion(session: InspirationModalSession, question: string) {
  const sessionKey = session.key;
  if (getModalBusSnapshot().inspiration?.key !== sessionKey) return;
  session.onSelect(question);
  closeQuestionInspirationSession(sessionKey);
}

export function QuestionInspirationModal({ session }: { session: InspirationModalSession }) {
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

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) closeQuestionInspirationSession(session.key);
      }}
    >
      <DialogContent layer="nested" className="max-w-[760px]">
        <DialogHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--accent-strong)]" />
            <span>问题灵感</span>
          </DialogTitle>
          {resolved?.canSwitchToMatter ? (
            <div
              className="inline-flex items-center rounded-lg border border-[var(--border-soft)] bg-[var(--surface-soft)] p-0.5"
              role="group"
              aria-label="切换题库视角"
            >
              <button
                type="button"
                aria-pressed={libraryView === 'primary'}
                onClick={() => handleSwitchLibraryView('primary')}
                className={cn(
                  'rounded-md border-0 px-2.5 py-1 text-[11px] font-bold cursor-pointer transition-colors',
                  libraryView === 'primary'
                    ? 'bg-[var(--surface-elevated-strong)] text-[var(--accent-strong)] shadow-xs'
                    : 'bg-transparent text-[var(--text-muted)] hover:text-[var(--text-strong)]',
                )}
              >
                {resolved.primaryLabel}
              </button>
              <button
                type="button"
                aria-pressed={libraryView === 'matter'}
                onClick={() => handleSwitchLibraryView('matter')}
                className={cn(
                  'rounded-md border-0 px-2.5 py-1 text-[11px] font-bold cursor-pointer transition-colors',
                  libraryView === 'matter'
                    ? 'bg-[var(--surface-elevated-strong)] text-[var(--accent-strong)] shadow-xs'
                    : 'bg-transparent text-[var(--text-muted)] hover:text-[var(--text-strong)]',
                )}
              >
                日常断事
              </button>
            </div>
          ) : null}
        </DialogHeader>

        <DialogBody className="flex flex-col gap-3">
          {resolved && (
            <div className="grid shrink-0 gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {resolved.tabs.map((tab) => {
                  const isActive = !hasSearch && activeTabId === tab.id;
                  return (
                    <Button
                      key={tab.id}
                      variant={isActive ? 'pillActive' : 'pill'}
                      size="xs"
                      onClick={() => {
                        if (hasSearch) setSearchQuery('');
                        setActiveFilter(tab.id);
                      }}
                    >
                      {tab.label}
                    </Button>
                  );
                })}
              </div>

              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <Input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索关键词（如：跳槽、正缘、二胎、复合、官司…）"
                  className="pl-8 pr-8"
                  autoFocus
                />
                {hasSearch ? (
                  <button
                    type="button"
                    aria-label="清空搜索"
                    onClick={() => setSearchQuery('')}
                    className="absolute top-1/2 right-2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted)] cursor-pointer hover:text-[var(--text-strong)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
            </div>
          )}

          {!resolved ? (
            <div role="status" className="py-10 text-center text-xs text-[var(--text-muted)]">
              {library === null ? '灵感库加载失败，请关闭后重试' : '正在加载灵感库…'}
            </div>
          ) : matchedSections.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              没有找到匹配的问题，试试换个关键词
            </div>
          ) : (
            <div className="grid gap-4">
              {matchedSections.map((sec) => (
                <section key={sec.id} className="grid gap-2">
                  {sec.heading ? (
                    <h3 className="m-0 text-xs font-extrabold text-[var(--text-muted)]">
                      {sec.heading}
                    </h3>
                  ) : null}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {sec.items.map((item) => {
                      const selectValue = item.prompt ?? item.question;
                      const isSelected =
                        Boolean(session.selectedQuestion) &&
                        (session.selectedQuestion === item.question ||
                          session.selectedQuestion === selectValue);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => selectInspirationQuestion(session, selectValue)}
                          className={cn(
                            'flex flex-col items-start gap-1 rounded-xl border px-3 py-2.5 text-left cursor-pointer transition-colors',
                            isSelected
                              ? 'border-[var(--accent-strong)] bg-[var(--state-selected-surface)] text-[var(--state-selected-text)]'
                              : 'border-[var(--border-soft)] bg-[var(--surface-soft)] text-[var(--text-primary)] hover:border-[var(--border-contrast)] hover:bg-[var(--surface-base)]',
                          )}
                        >
                          {item.label ? (
                            <span
                              className={cn(
                                'inline-flex items-center rounded-md px-1.5 py-0.5 text-[10.5px] font-bold leading-none',
                                isSelected
                                  ? 'bg-[var(--accent-strong)] text-[var(--accent-contrast)]'
                                  : 'border border-[var(--border-soft)] bg-[var(--surface-base)] text-[var(--accent-deep)]',
                              )}
                            >
                              {item.label}
                            </span>
                          ) : null}
                          <span className={cn('text-xs leading-relaxed', isSelected && 'font-semibold')}>
                            {item.question}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
