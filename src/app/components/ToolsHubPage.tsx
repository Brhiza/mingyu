import { useState } from 'react';
import { instantChoices, instantTileId } from '../instant-choices';
import toolGroups from './tool-groups.json';
import { ArrowUpRight } from 'lucide-react';
import { PageHeader } from '../../components/ui/index';
import { getMethodIcon } from './shared/method-icons';

export interface ToolsHubPageProps {
  onOpenShortcut: (shortcutId: string) => void;
  onInstant: (itemId: string, question: string) => void;
  instantClock: string;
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
      className="group flex min-h-[50px] items-center justify-between gap-2 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] px-3.5 py-2.5 text-left [box-shadow:var(--surface-highlight-inset),var(--shadow-card)] transition-[border-color,background-color,color,box-shadow,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer hover:-translate-y-0.5 hover:border-[var(--accent)] hover:bg-[var(--state-selected-surface)] hover:shadow-[var(--surface-highlight-inset),var(--shadow-md)] active:translate-y-0 active:scale-[0.985]"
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
        className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] opacity-50 transition-opacity group-hover:text-[var(--accent-strong)] group-hover:opacity-100"
        aria-hidden="true"
      />
    </button>
  );
}

/** 工具箱平铺页：集中收纳其他主入口未覆盖的历法、风水、神数与经籍专业工具 */
export function ToolsHubPage({ onOpenShortcut, onInstant, instantClock }: ToolsHubPageProps) {
  const [question, setQuestion] = useState('');
  return (
    <div
      data-testid="tools-hub-page"
      className="mx-auto flex w-full min-w-0 max-w-(--ws-canvas) flex-col gap-5 pb-10"
    >
      <PageHeader title="工具箱" />
      <section aria-label="即时起盘" className="flex flex-col gap-2.5">
        <h2 className="m-0 px-0.5 text-xs font-bold text-[var(--text-muted)]">即时起盘 · {instantClock}</h2>
        <input aria-label="即时盘问题" value={question} onChange={e => setQuestion(e.target.value)}
          placeholder="想问什么？可留空，按点击时刻起盘" maxLength={2000}
          className="w-full rounded-xl border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] px-3.5 py-2.5 text-sm" />
        <div className={`${toolGroupGrid} sm:grid-cols-3 min-[900px]:grid-cols-5`}>
          {instantChoices.map(({ type, label }) =>
            <ToolTileButton key={type} id={type} label={label} onClick={() => onInstant(instantTileId(type), question.trim())} />)}
        </div>
      </section>
      {toolGroups.map((group) => (
        <section key={group.id} className="flex flex-col gap-2.5">
          <h2 className="m-0 px-0.5 text-[12px] font-bold tracking-[0.04em] text-[var(--text-muted)]">
            {group.label}
          </h2>
          <div className={`${toolGroupGrid} sm:grid-cols-3 min-[900px]:grid-cols-4`}>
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
