import { formatGenderLabel } from '../../../systems/shared/declarative';
import { listenForPopoverDismiss } from '../shared/popover-dismiss';
import * as React from 'react';
import { Check, FolderOpen, FolderPlus, MoreHorizontal, Pencil, Pin, PinOff, Trash2 } from 'lucide-react';
import { formatBirthTimeText, type PersonalCase } from '../../../web/workspace/cases-store';
import { Badge, Button } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';

export function CaseListRows({
  items,
  totalCount,
  emptyTitle,
  activeCaseId,
  mode,
  onPrimaryAction,
  onSetActiveCase,
  onEditCase,
  onTogglePin,
  onAskDelete,
  onNewCase,
}: {
  items: PersonalCase[];
  totalCount: number;
  emptyTitle?: string;
  activeCaseId?: string | null;
  mode: 'page' | 'picker';
  onPrimaryAction: (record: PersonalCase) => void;
  onSetActiveCase?: (id: string | null) => void;
  onEditCase: (record: PersonalCase) => void;
  onTogglePin: (id: string) => void;
  onAskDelete: (record: PersonalCase) => void;
  onNewCase?: () => void;
}) {
  const [openMenuId, setOpenMenuId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!openMenuId) return;
    return listenForPopoverDismiss(window, (target) => Boolean((target as HTMLElement | null)?.closest('[data-case-row-menu]')),
      () => setOpenMenuId(null));
  }, [openMenuId]);

  if (!items.length) return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border bg-muted px-5 py-10 text-center">
      <FolderOpen className="size-8 text-primary-strong" aria-hidden="true" />
      <strong className="text-sm text-foreground">{emptyTitle ?? (totalCount ? '没有匹配的个人档案' : '尚未保存个人档案')}</strong>
      {!totalCount && onNewCase && <Button variant="primary" size="sm" onClick={onNewCase}>
        <FolderPlus className="size-3.5" aria-hidden="true" />新建档案
      </Button>}
    </div>
  );

  return (
    <div className={cn('grid grid-cols-1 gap-2', mode === 'page' && 'min-[720px]:max-lg:grid-cols-2')}>
      {items.map((record, index) => {
        const current = record.id === activeCaseId;
        const menuOpen = openMenuId === record.id;
        const picker = mode === 'picker';
        const calendar = record.reverseSource ? '四柱' : record.calendar === 'lunar' ? '农历' : '公历';
        const select = () => onPrimaryAction(record);
        const setCurrent = onSetActiveCase && !current && !picker ? () => onSetActiveCase(record.id) : undefined;
        const actions = [
          { label: '编辑档案', icon: Pencil, run: () => onEditCase(record), style: '' },
          { label: record.pinned ? '取消置顶' : '置顶档案', icon: record.pinned ? PinOff : Pin,
            run: () => onTogglePin(record.id), style: record.pinned ? 'text-primary-strong' : '' },
          { label: '删除档案', icon: Trash2, run: () => onAskDelete(record), style: 'hover:bg-destructive/10 hover:text-destructive' },
        ];
        const callMenuAction = (action: () => void) => {
          setOpenMenuId(null);
          action();
        };
        return (
          <article key={record.id} className={cn(
            'workspace-drawer-flat-row @container flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-3 py-2.5 transition-colors hover:border-border-contrast',
            record.pinned && 'is-pinned border-border-contrast bg-accent',
          )}>
            <button type="button" onClick={select} className="grid min-h-11 min-w-0 flex-1 cursor-pointer content-center gap-1 text-left">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <strong className="truncate text-sm text-foreground">{record.name}</strong>
                {record.pinned && <Pin aria-label="已置顶" className="size-3 shrink-0 fill-current text-primary-strong" />}
                <Badge variant={record.gender === 'male' ? 'outline' : 'accent'} className="px-1.5 py-0">{formatGenderLabel(record.gender) || '女'}</Badge>
                {current && <Badge variant="good" className="px-1.5 py-0">当前</Badge>}
              </div>
              <span className="truncate text-xs text-muted-foreground">
                {calendar} {record.birthText} {formatBirthTimeText(record)}{record.birthPlace ? ` · ${record.birthPlace}` : ''}
              </span>
            </button>
            {picker && <Button variant="primary" size="xs" className="h-8 sm:h-7" onClick={select}>填入</Button>}
            <div className="hidden shrink-0 items-center gap-1 @[430px]:flex">
              {setCurrent && <Button variant="ghost" size="xs" onClick={setCurrent}>设为当前</Button>}
              {actions.map(({ label, icon: Icon, run, style }) => (
                <Button key={label} variant="ghost" size="icon" title={label} aria-label={label} onClick={run} className={style}>
                  <Icon className="size-3.5" aria-hidden="true" />
                </Button>
              ))}
            </div>
            <div data-case-row-menu className="relative shrink-0 @[430px]:hidden">
              <Button variant="ghost" size="icon" data-testid={`case-more-${record.id}`} aria-label="更多操作"
                aria-expanded={menuOpen} aria-haspopup="menu" onClick={() => setOpenMenuId(menuOpen ? null : record.id)}>
                <MoreHorizontal className="size-4" />
              </Button>
              {menuOpen && <div role="menu" aria-label={`${record.name} 操作菜单`} className={cn(
                'ws-popover-in ws-glass-chrome absolute right-0 z-30 min-w-36 rounded-xl border border-border-contrast p-1 [box-shadow:var(--surface-highlight-inset),var(--shadow-lg)]',
                items.length > 1 && index === items.length - 1 ? 'bottom-full mb-1' : 'top-full mt-1',
              )}>
                {[
                  ...(setCurrent ? [{ label: '设为当前', icon: Check, run: setCurrent, style: 'text-primary-strong' }] : []),
                  ...actions,
                ].map(({ label, icon: Icon, run, style }) => (
                  <Button key={label} role="menuitem" variant="ghost" size="sm" onClick={() => callMenuAction(run)}
                    className={cn('w-full justify-start', style, label === '删除档案' && 'text-destructive')}>
                    <Icon className="size-3.5" aria-hidden="true" />{label}
                  </Button>
                ))}
              </div>}
            </div>
          </article>
        );
      })}
    </div>
  );
}

