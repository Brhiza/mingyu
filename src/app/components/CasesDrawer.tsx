import * as React from 'react';
import { FolderPlus, Upload } from 'lucide-react';
import { toast } from '../../components/ui/toast';
import { sortPersonalCases, type PersonalCase } from '../../web/workspace/cases-store';
import { hasLegacyProfileKeys } from '../../web/workspace/legacy-sydf-keys';
import type { PersonRole } from './person/person-form-helpers';
import { Badge, Button, Card, Drawer, DrawerBody, DrawerContent, DrawerHeader, PageHeader, PanelTitle } from '../../components/ui/index';
import { cn } from '../../lib/utils';
import { recordPageClass, recordCardClass, RecordSearch, RecordDeleteDialog, RecordFilterTabs } from './shared/RecordListControls';

import { CaseListRows } from './person/CaseListRows';

export interface CaseFillTarget {
  role: PersonRole;
  applyCase: (person: PersonalCase, isTemporary: boolean) => void;
}

type CasesFilter = 'all' | 'pinned';

const CASES_FILTER_OPTIONS: ReadonlyArray<{ id: CasesFilter; label: string }> = [
  { id: 'all', label: '全部档案' },
  { id: 'pinned', label: '已置顶' },
];

export interface CasesPageProps {
  cases: PersonalCase[];
  activeCaseId?: string | null;
  onSelectActiveCase?: (id: string | null) => void;
  onNewCase: () => void;
  onEditCase: (record: PersonalCase) => void;
  onOpenChart: (record: PersonalCase) => void;
  onTogglePin: (id: string) => void;
  onDeleteCase: (record: PersonalCase) => void;
}

export interface CasesDrawerProps extends Omit<CasesPageProps, 'activeCaseId' | 'onSelectActiveCase'> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fillTarget: CaseFillTarget | null;
  onFillCase: (record: PersonalCase) => void;
}

function useFilteredCases(cases: readonly PersonalCase[], filter: CasesFilter, keyword: string) {
  const sortedCases = React.useMemo(() => sortPersonalCases(cases, 'recent'), [cases]);
  const kw = keyword.trim().toLowerCase();
  const filtered = React.useMemo(() => sortedCases.filter((record) =>
    (filter !== 'pinned' || record.pinned) && (!kw || `${record.name} ${record.birthText} ${record.birthPlace}`.toLowerCase().includes(kw)),
  ), [sortedCases, filter, kw]);
  return { sortedCases, filtered };
}

function NewCaseButton({ onClick, className, label = '新建档案', decorativeIcon = true }: {
  onClick: () => void; className?: string; label?: string; decorativeIcon?: boolean;
}) {
  return <Button variant="primary" size="sm" className={className} onClick={onClick}>
    <FolderPlus className="h-3.5 w-3.5" aria-hidden={decorativeIcon || undefined} />
    <span>{label}</span>
  </Button>;
}

function useCaseDelete(onDeleteCase: CasesPageProps['onDeleteCase'], enabled = true) {
  const [pending, setPending] = React.useState<PersonalCase | null>(null);
  return {
    setPending,
    dialog: <RecordDeleteDialog enabled={enabled} pending={pending} clear={setPending} remove={onDeleteCase}
      title="删除个人档案" message={pending ? `确定删除“${pending.name}”吗？删除后无法恢复。` : ''} />,
  };
}

/** 个人档案独立子页（与历史记录页保持一致的 760px 居中极简卡片布局） */
export function CasesPage({
  cases,
  activeCaseId = null,
  onSelectActiveCase,
  onNewCase,
  onEditCase,
  onOpenChart,
  onTogglePin,
  onDeleteCase,
}: CasesPageProps) {
  const [keyword, setKeyword] = React.useState('');
  const [filter, setFilter] = React.useState<CasesFilter>('all');
  const [importingLegacy, setImportingLegacy] = React.useState(false);
  const { setPending: setPendingDelete, dialog } = useCaseDelete(onDeleteCase);

  const { sortedCases, filtered } = useFilteredCases(cases, filter, keyword);
  const canImportLegacy = sortedCases.length === 0 && hasLegacyProfileKeys();

  const handleImportLegacy = async () => {
    if (importingLegacy) return;
    setImportingLegacy(true);
    try {
      const { ensureLegacySydfMigrated } = await import('../../web/workspace/legacy-sydf-import');
      const result = await ensureLegacySydfMigrated();
      if (result && (result.personalCasesAdded > 0 || result.historyAdded > 0 || result.compatibilityAdded > 0)) {
        toast.success(`已导入旧版档案 ${result.personalCasesAdded} 份`);
      } else {
        toast.info('未发现可导入的有效旧版档案');
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '导入旧版档案失败');
    } finally {
      setImportingLegacy(false);
    }
  };

  return (
    <div
      data-testid="cases-page"
      className={recordPageClass}
    >
      <PageHeader
        title="个人档案"
        rightSlot={
          <div className="ws-desktop-only-action hidden min-[680px]:inline-flex items-center gap-2">
            <Badge variant="outline">
              共 {filtered.length} 份
            </Badge>
            <NewCaseButton onClick={onNewCase} />
          </div>
        }
      />

      <Card className={cn(recordCardClass, "overflow-visible")}>
        <div className="flex min-w-0 flex-col gap-2.5 min-[680px]:flex-row min-[680px]:items-center min-[680px]:justify-between">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <RecordFilterTabs options={CASES_FILTER_OPTIONS} selected={filter} onSelect={setFilter}
              label="档案筛选" buttonClassName="h-8 shrink-0 px-3 text-[11.5px] min-[680px]:text-xs" />
            <span className="shrink-0 text-[12px] text-[var(--text-muted)] min-[680px]:hidden">
              {filtered.length} 份
            </span>
          </div>

          <div className="flex items-center gap-2 min-w-0 min-[680px]:w-[240px]">
            <RecordSearch value={keyword} onChange={setKeyword} placeholder="搜索姓名、生辰或出生地..." />
            <NewCaseButton onClick={onNewCase} label="新建" className="h-8 shrink-0 px-3 min-[680px]:hidden" />
          </div>
        </div>

        {canImportLegacy ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted px-3 py-2 text-xs">
            <span className="text-content-secondary">检测到浏览器中保留了旧版 sydf.cc 本地档案记录</span>
            <Button type="button" variant="secondary" size="xs" disabled={importingLegacy} onClick={() => void handleImportLegacy()}>
              <Upload className="size-3.5" aria-hidden="true" />
              {importingLegacy ? '正在导入...' : '导入旧版档案'}
            </Button>
          </div>
        ) : null}

        <CaseListRows
          items={filtered}
          totalCount={sortedCases.length}
          emptyTitle={
            filter === 'pinned' && !keyword.trim()
              ? '尚未置顶个人档案'
              : sortedCases.length
                ? '没有匹配的个人档案'
                : '尚未保存个人档案'
          }
          activeCaseId={activeCaseId}
          mode="page"
          onPrimaryAction={onOpenChart}
          onSetActiveCase={onSelectActiveCase}
          onEditCase={onEditCase}
          onTogglePin={onTogglePin}
          onAskDelete={setPendingDelete}
          onNewCase={onNewCase}
        />
      </Card>

      {dialog}
    </div>
  );
}

/** 表单内「从档案调取」临时抽屉选择器（不离开当前表单上下文） */
export function CasesDrawer({
  open,
  onOpenChange,
  cases,
  fillTarget,
  onNewCase,
  onEditCase,
  onFillCase,
  onOpenChart,
  onTogglePin,
  onDeleteCase,
}: CasesDrawerProps) {
  const [keyword, setKeyword] = React.useState('');
  const { setPending: setPendingDelete, dialog } = useCaseDelete(onDeleteCase, open);

  React.useEffect(() => {
    if (!open) {
      setKeyword('');
      setPendingDelete(null);
    }
  }, [open]);

  const { sortedCases, filtered } = useFilteredCases(cases, 'all', keyword);

  return (
    <>
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent data-testid="cases-drawer" aria-label="个人生辰档案抽屉">
          <DrawerHeader onClose={() => onOpenChange(false)}>
            <PanelTitle>
              {fillTarget
                ? `选择档案 · ${fillTarget.role === 'partner' ? '命主二' : '命主一'}`
                : '选择档案'}
            </PanelTitle>
          </DrawerHeader>

          <div className="flex shrink-0 flex-col gap-2.5 border-b border-[var(--border-soft)] px-4 py-3">
            <div className="flex items-center gap-2">
              <RecordSearch value={keyword} onChange={setKeyword} placeholder="搜索姓名或生辰..." />
              <NewCaseButton onClick={onNewCase} className="workspace-drawer-new-btn flex-none whitespace-nowrap" decorativeIcon={false} />
            </div>
          </div>

          <DrawerBody>
            <CaseListRows
              items={filtered}
              totalCount={sortedCases.length}
              mode={fillTarget ? 'picker' : 'page'}
              onPrimaryAction={(record) => (fillTarget ? onFillCase(record) : onOpenChart(record))}
              onEditCase={onEditCase}
              onTogglePin={onTogglePin}
              onAskDelete={setPendingDelete}
              onNewCase={onNewCase}
            />
          </DrawerBody>
        </DrawerContent>
      </Drawer>

      {dialog}
    </>
  );
}
