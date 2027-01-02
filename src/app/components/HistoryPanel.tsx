import * as React from 'react';
import { History, Trash2 } from 'lucide-react';
import type { CompatibilityRecord, DivinationRecord } from '../../web/workspace/cases-store';
import type { AgentChatSession } from '../../web/web-agent';
import { Badge, Button, Card, PageHeader } from '../../components/ui/index';
import { getSemanticEmbedder } from '../../router-model/runtime-hook';
import { cn } from '../../lib/utils';
import { formatUpdatedAt } from '../workspace-catalog';
import { recordPageClass, recordCardClass, RecordSearch, RecordDeleteDialog, RecordFilterTabs } from './shared/RecordListControls';

import { filterHistoryItems, type HistoryFilter, type UnifiedHistoryItem } from './history-items';
export type { UnifiedHistoryItem } from './history-items';

export interface SharedHistoryProps {
  divinationRecords: DivinationRecord[];
  compatibilityRecords: CompatibilityRecord[];
  agentSessions?: readonly AgentChatSession[];
  onSelectDivination: (rec: DivinationRecord) => void;
  onSelectCompatibility: (rec: CompatibilityRecord) => void;
  onSelectChatSession?: (session: AgentChatSession) => void;
  onDeleteRecord: (
    kind: 'divination' | 'instant' | 'compatibility' | 'chat',
    id: string,
  ) => void;
}

const FILTER_OPTIONS: ReadonlyArray<{ id: HistoryFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'divination', label: '占卜' },
  { id: 'instant', label: '即时盘' },
  { id: 'compatibility', label: '合盘' },
  { id: 'chat', label: '对话' },
];

function HistoryListRows({ items, compact = false, onSelect, onAskDelete }: {
  items: UnifiedHistoryItem[]; compact?: boolean;
  onSelect: (item: UnifiedHistoryItem) => void; onAskDelete: (item: UnifiedHistoryItem) => void;
}) {
  const pageSize = compact ? 30 : 50;
  const [visibleCount, setVisibleCount] = React.useState(pageSize);
  const remaining = items.length - visibleCount;
  if (items.length === 0) return <div className={cn(
    'flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-muted text-center',
    compact ? 'min-h-55 flex-1 px-4 py-8' : 'px-6 py-12',
  )}>
    <span aria-hidden="true" className="grid size-10 place-items-center rounded-xl bg-accent text-primary-strong">
      <History className="size-5" />
    </span>
    <strong className="text-sm font-bold text-foreground">暂无推演记录</strong>
  </div>;

  return <div className={cn('grid grid-cols-1 gap-2', !compact && 'min-[720px]:max-lg:grid-cols-2')}>
    {items.slice(0, visibleCount).map((item) => <article key={`${item.kind}-${item.id}`}
      className="flex w-full min-w-0 items-center justify-between gap-2 overflow-hidden rounded-xl border border-border bg-card px-3.5 py-2.5 transition-colors hover:border-border-contrast hover:bg-muted">
      <button type="button" onClick={() => onSelect(item)} className="flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-1.5 overflow-hidden text-left">
        <strong className="line-clamp-2 w-full text-[13.5px] leading-snug text-foreground sm:line-clamp-1">{item.title}</strong>
        <div className="flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-muted-foreground">
          <Badge variant={item.kind === 'compatibility' || item.kind === 'chat' ? 'accent' : 'outline'} className="shrink-0 px-1.5 py-0 text-[10.5px]">
            {item.badgeText}
          </Badge>
          {item.subtitle && <span className="min-w-0 flex-1 truncate">{item.subtitle}</span>}
          <time className="shrink-0 font-mono text-[10.5px]">{formatUpdatedAt(item.updatedAt)}</time>
        </div>
      </button>
      <Button variant="ghost" size="icon" className="size-9 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
        title="删除记录" aria-label="删除记录" onClick={() => onAskDelete(item)}><Trash2 className="size-4" /></Button>
    </article>)}
    {remaining > 0 && <Button type="button" variant="secondary" size="sm" className="col-span-full mt-1 w-full"
      onClick={() => setVisibleCount((prev) => prev + pageSize)}>加载更多（剩余 {remaining} 条）</Button>}
  </div>;
}

function useHistoryList({
  divinationRecords, compatibilityRecords, agentSessions = [],
  onSelectDivination, onSelectCompatibility, onSelectChatSession, onDeleteRecord,
}: SharedHistoryProps) {
  const [keyword, setKeyword] = React.useState('');
  const deferredKeyword = React.useDeferredValue(keyword);
  const [filter, setFilter] = React.useState<HistoryFilter>('all');
  const [pendingDelete, setPendingDelete] = React.useState<UnifiedHistoryItem | null>(null);
  const [semanticReady, setSemanticReady] = React.useState(0);
  React.useEffect(() => {
    if (keyword.trim().length < 2 || getSemanticEmbedder()) return;
    let active = true;
    void import('../../router-model/neural-engine').then(
      () => { if (active) setSemanticReady((n) => n + 1); },
      () => {},
    );
    return () => { active = false; };
  }, [keyword]);
  const items = React.useMemo(() => filterHistoryItems(divinationRecords, compatibilityRecords, agentSessions, filter, deferredKeyword),
    [divinationRecords, compatibilityRecords, agentSessions, filter, deferredKeyword, semanticReady]);

  const onSelect = (item: UnifiedHistoryItem) => {
    if (item.kind === 'compatibility') onSelectCompatibility(item.rawCompat);
    else if (item.kind === 'chat') onSelectChatSession?.(item.rawChat);
    else onSelectDivination(item.rawDiv);
  };
  return {
    items,
    search: <RecordSearch value={keyword} onChange={setKeyword} placeholder="搜索历史记录..." />,
    filters: { options: FILTER_OPTIONS, selected: filter, onSelect: setFilter },
    rows: { key: `${filter}::${keyword}`, props: { items, onSelect, onAskDelete: setPendingDelete } },
    deleteDialog: <RecordDeleteDialog pending={pendingDelete} clear={setPendingDelete}
      remove={(item) => onDeleteRecord(item.kind, item.id)}
      title="删除推演记录" message="删除后无法恢复，确定继续吗？" />,
  };
}

/** 顶栏点击后进入的独立历史记录页面（与全站 760px 居中风格一致） */
export function HistoryPage(history: SharedHistoryProps) {
  const { items, search, filters, rows, deleteDialog } = useHistoryList(history);

  return (
    <div
      data-testid="history-page"
      className={recordPageClass}
    >
      <PageHeader
        title="历史记录"
        rightSlot={
          <Badge variant="outline" className="ws-desktop-only-action hidden min-[680px]:inline-flex">
            共 {items.length} 条
          </Badge>
        }
      />

      <Card className={cn(recordCardClass, "overflow-hidden")}>
        <div className="flex min-w-0 flex-col gap-2.5 min-[680px]:flex-row min-[680px]:items-center min-[680px]:justify-between">
          <RecordFilterTabs {...filters}
            label="记录分类筛选" buttonClassName="h-8 shrink-0 px-2.5 min-[680px]:px-3.5 text-[11.5px] min-[680px]:text-xs" />

          <div className="flex items-center gap-2 min-w-0 min-[680px]:w-[240px]">
            {search}
            <span className="shrink-0 text-[12px] text-[var(--text-muted)] min-[680px]:hidden">
              {items.length} 条
            </span>
          </div>
        </div>

        <HistoryListRows key={rows.key} {...rows.props} />
      </Card>
      {deleteDialog}
    </div>
  );
}
