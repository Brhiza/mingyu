import { useState } from 'react';
import { instantChoices, instantTileId } from '../instant-choices';
import toolGroups from './tool-groups.json';
import { ArrowUpRight, MapPin, X } from 'lucide-react';
import { PageHeader } from '../../components/ui/index';
import { getMethodIcon } from './shared/method-icons';

export interface ToolsHubPageProps {
  onOpenShortcut: (shortcutId: string) => void;
  onInstant: (itemId: string, question: string) => void;
  instantClock: string;
  onOpenTimeSettings?: () => void;
}

const toolGroupGrid = 'grid grid-cols-2 gap-2.5 sm:gap-3';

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
      className="group flex min-h-[42px] items-center justify-between gap-1.5 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] px-3 py-2 text-left [box-shadow:var(--surface-highlight-inset),var(--shadow-card)] transition-[border-color,background-color,color,box-shadow,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer hover:-translate-y-0.5 hover:border-[var(--accent)] hover:bg-[var(--state-selected-surface)] hover:shadow-[var(--surface-highlight-inset),var(--shadow-md)] active:translate-y-0 active:scale-[0.985]"
    >
      <span className="flex min-w-0 items-center gap-2.5">
        <span
          aria-hidden="true"
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-soft)] text-[var(--accent-strong)]"
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="truncate text-[13.5px] font-bold text-[var(--text-strong)] group-hover:text-[var(--accent-strong)]">
          {label}
        </span>
      </span>
      <ArrowUpRight
        className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)] opacity-85 transition-colors group-hover:text-[var(--accent-strong)] group-hover:opacity-100"
        aria-hidden="true"
      />
    </button>
  );
}

/** 工具箱平铺页：集中收纳其他主入口未覆盖的历法、风水、神数与经籍专业工具 */
export function ToolsHubPage({ onOpenShortcut, onInstant, instantClock, onOpenTimeSettings }: ToolsHubPageProps) {
  const [question, setQuestion] = useState('');
  return (
    <div
      data-testid="tools-hub-page"
      className="mx-auto flex w-full min-w-0 max-w-(--ws-canvas) flex-col gap-3.5 pb-6"
    >
      <PageHeader title="工具箱" />
      <section aria-label="即时起盘" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <h2 className="m-0 text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-strong)]">即时起盘</h2>
          {onOpenTimeSettings ? (
            <button
              type="button"
              onClick={onOpenTimeSettings}
              aria-label={`当前起盘时间与地点：${instantClock}，点击前往设置调整`}
              className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] px-2.5 py-1 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-contrast)] hover:text-[var(--accent-strong)] [@media(pointer:coarse)]:min-h-10"
            >
              <MapPin className="size-3.5 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
              <span>{instantClock}</span>
              <span className="ml-0.5 text-[var(--accent-strong)]">调整</span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--text-secondary)]">
              <MapPin className="size-3.5 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
              {instantClock}
            </span>
          )}
        </div>
        <div className="relative flex items-center">
          <input aria-label="即时盘问题" value={question} onChange={e => setQuestion(e.target.value)}
            placeholder="想问什么？（可留空起盘）" maxLength={2000}
            className="w-full truncate rounded-xl border border-[var(--border-strong)] bg-[var(--surface-base)] py-2.5 pr-28 pl-3.5 text-sm text-[var(--text-strong)] shadow-[0_1px_2px_rgba(28,25,23,0.04)] placeholder:truncate placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-[var(--accent)] max-[520px]:text-[16px]" />
          {question ? (
            <button
              type="button"
              aria-label="清空问题"
              onClick={() => setQuestion('')}
              className="absolute right-2 inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-[var(--text-secondary)] transition-colors hover:bg-[var(--state-hover-surface)] hover:text-[var(--text-strong)]"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          ) : (
            <span aria-hidden="true" className="pointer-events-none absolute right-3 rounded-md border border-[var(--border-soft)] bg-[var(--surface-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
              选术数起盘
            </span>
          )}
        </div>
        <div className={`${toolGroupGrid} min-[640px]:max-[899px]:grid-cols-3 min-[900px]:grid-cols-5`}>
          {instantChoices.map(({ type, label }) =>
            <ToolTileButton key={type} id={type} label={label} onClick={() => onInstant(instantTileId(type), question.trim())} />)}
        </div>
      </section>
      {toolGroups.map((group) => (
        <section key={group.id} className="flex flex-col gap-2">
          <h2 className="m-0 px-0.5 text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-strong)]">
            {group.label}
          </h2>
          <div className={`${toolGroupGrid} min-[640px]:max-[899px]:grid-cols-3 ${group.items.length === 6 ? 'min-[900px]:max-[1099px]:grid-cols-3 min-[1100px]:grid-cols-6' : 'min-[900px]:grid-cols-4'}`}>
            {group.items.map((item) => (
              <ToolTileButton
                key={item.id}
                id={item.id}
                label={item.label}
                onClick={() => onOpenShortcut(item.id)}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export default ToolsHubPage;
