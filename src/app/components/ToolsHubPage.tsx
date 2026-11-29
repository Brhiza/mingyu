import * as React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { getMethodIcon } from './shared/method-icons';

export interface ToolsHubPageProps {
  onOpenShortcut: (shortcutId: string) => void;
}

const FLAT_TOOL_ITEMS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'almanac', label: '万年历' },
  { id: 'calendar', label: '天文历法' },
  { id: 'residential', label: '阳宅风水' },
  { id: 'time-reverse', label: '时辰逆推' },
  { id: 'huangji-jingshi', label: '皇极经世' },
  { id: 'wuyun-liuqi', label: '五运六气' },
  { id: 'taiyi', label: '太乙神数' },
  { id: 'zhuge', label: '诸葛神数' },
  { id: 'chinese-name', label: '姓名五格' },
  { id: 'chinese-naming', label: '起名方案' },
  { id: 'number-energy', label: '数字能量' },
  { id: 'character-query', label: '汉字字典' },
  { id: 'zhouyi', label: '周易经文' },
  { id: 'terms', label: '术语词典' },
];

function ToolTileButton({
  id,
  label,
  onClick,
}: {
  id: string;
  label: string;
  onClick: () => void;
}) {
  const Icon = getMethodIcon(id);
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex min-h-[48px] items-center justify-between gap-2 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] px-3.5 py-2.5 text-left transition-colors cursor-pointer hover:border-[var(--accent)] hover:bg-[var(--state-selected-surface)]"
    >
      <span className="flex min-w-0 items-center gap-2.5">
        <span
          aria-hidden="true"
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-soft)] text-[var(--accent-strong)]"
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="truncate text-[13px] font-bold text-[var(--text-strong)] group-hover:text-[var(--accent-strong)]">
          {label}
        </span>
      </span>
      <ArrowUpRight
        className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] opacity-50 transition-opacity group-hover:text-[var(--accent-strong)] group-hover:opacity-100"
        aria-hidden="true"
      />
    </button>
  );
}

/** 工具箱平铺页：集中收纳其他主入口未覆盖的历法、风水、神数与经籍专业工具 */
export function ToolsHubPage({ onOpenShortcut }: ToolsHubPageProps) {
  return (
    <div
      data-testid="tools-hub-page"
      className="mx-auto flex w-full min-w-0 max-w-[960px] flex-col gap-3 pb-10"
    >
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 sm:gap-3">
        {FLAT_TOOL_ITEMS.map((item) => (
          <ToolTileButton
            key={item.id}
            id={item.id}
            label={item.label}
            onClick={() => onOpenShortcut(item.id)}
          />
        ))}
      </div>
    </div>
  );
}

export default ToolsHubPage;
