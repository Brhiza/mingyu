import * as React from 'react';
import { flushSync } from 'react-dom';
import { UserRound, Users } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { formatCaseSummary } from '../../../web/workspace/cases-store';
import { COMPATIBILITY_CHART_TABS, PERSONAL_CHART_TABS } from '../../../web/workspace/chart-tabs';
import type { Method } from '../../../method-meta';
import type { ResultSession } from './useResultCalculation';
import { preloadResultWorkspace } from './preload-result';

export function ResultTabs({ session, actions, hidden, onBack, onSwitchPerson }: {
  session: ResultSession;
  actions: React.ReactNode;
  hidden?: boolean;
  onBack: () => void;
  onSwitchPerson?: () => void;
}) {
  const { currentCtx, activeMethod } = session.state;
  const compatibility = currentCtx?.mode === 'compatibility';
  const active = compatibility && session.state.compatViewMode === 'overview' ? 'overview' : activeMethod;
  const options = compatibility ? COMPATIBILITY_CHART_TABS : PERSONAL_CHART_TABS;
  const activeRef = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    const button = activeRef.current;
    const list = button?.parentElement;
    if (button && list && list.scrollWidth > list.clientWidth) {
      list.scrollLeft = Math.max(0, button.offsetLeft - list.clientWidth / 2 + button.clientWidth / 2);
    }
  }, [active]);

  function tab(id: Method | 'overview', label: string) {
    const warm = () => {
      if (id === 'overview') return;
      preloadResultWorkspace(id);
      if (id === 'bazi-ziwei') void import('../../../web/workspace/multi-hecan').catch(() => {});
    };
    return (
      <button ref={active === id ? activeRef : undefined} type="button" role="tab"
        className={cn('workspace-ui-tab max-lg:flex-none max-lg:whitespace-nowrap max-lg:px-2.5 max-lg:text-[12.5px] min-[680px]:max-lg:py-0 max-[679px]:py-1.25', active === id && 'is-active')} aria-selected={active === id}
        onPointerEnter={warm} onPointerDown={warm} onFocus={warm}
        onClick={() => flushSync(() => session.selectTab(id))}>{label}</button>
    );
  }

  const person = currentCtx?.person;
  return (
    <nav className="workspace-result-navigation mx-auto flex w-full min-w-0 items-center justify-between gap-2 bg-background pb-1 min-[680px]:pb-1.5 lg:flex-wrap lg:gap-3 lg:py-2"
      aria-label="排盘结果" hidden={hidden}>
      <div className="workspace-ui-tabs ws-scroll-fade-x ws-scroll-fade-sm result-navigation-tabs max-lg:flex max-lg:min-w-0 max-lg:flex-auto max-lg:flex-nowrap max-lg:gap-1 max-lg:overflow-x-auto max-lg:pr-4.5" aria-label="结果内容" role="tablist">
        {compatibility && <>{tab('overview', '综合合盘')}<span className="workspace-ui-tab-divider" aria-hidden="true" /></>}
        {options.map(({ id, shortLabel, group }, index) => (
          <React.Fragment key={id}>
            {index > 0 && group !== options[index - 1]?.group && <span className="workspace-ui-tab-divider" aria-hidden="true" />}
            {tab(id, shortLabel)}
          </React.Fragment>
        ))}
      </div>
      <div className="workspace-result-nav-actions ml-auto hidden shrink-0 items-center gap-1.5 min-[680px]:flex lg:flex-wrap lg:gap-2">
        {(compatibility || person) ? (
          <button type="button" className="workspace-result-person-badge hidden max-w-85 cursor-pointer items-center gap-1.5 truncate rounded-full border border-border bg-muted px-3 py-1.25 text-xs font-semibold transition-colors hover:border-border-contrast hover:bg-accent hover:text-accent-foreground lg:inline-flex"
            onClick={compatibility ? onBack : onSwitchPerson ?? onBack}>
            {compatibility ? <><Users size={13} aria-hidden="true" /> {person?.name || '命主一'} &amp; {currentCtx?.partner?.name || '命主二'}</>
              : person && <><UserRound size={13} aria-hidden="true" /> {person.name || '临时排盘'} · {formatCaseSummary(person)} ▾</>}
          </button>
        ) : onSwitchPerson && (
          <button type="button" className="workspace-ui-button is-secondary is-small workspace-result-switch-case-btn min-[680px]:max-lg:min-h-7.5"
            onClick={onSwitchPerson}>切换档案</button>
        )}
        {actions}
        <button type="button" className="workspace-ui-button is-ghost is-small workspace-result-back-btn min-[680px]:max-lg:min-h-7.5" onClick={onBack}>
          {compatibility ? '← 修改合盘资料' : '← 修改生辰'}
        </button>
      </div>
    </nav>
  );
}
