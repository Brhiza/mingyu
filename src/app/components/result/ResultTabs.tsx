import * as React from 'react';
import { flushSync } from 'react-dom';
import { Users } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { COMPATIBILITY_CHART_TABS, PERSONAL_CHART_TABS } from '../../../web/workspace/chart-tabs';
import type { Method } from '../../../method-meta';
import { PageSchoolSettingsButton } from '../shared/PageSchoolSettingsButton';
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
  const selectedSystems = active === 'overview'
    ? session.state.selectedCompatSystems
    : active === 'bazi-ziwei'
      ? session.state.selectedHecanSystems
      : undefined;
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
    <nav className="workspace-result-navigation mx-auto flex w-full min-w-0 flex-nowrap items-center justify-between gap-2 bg-background pb-1 min-[680px]:pb-1.5 lg:gap-2.5 lg:py-1.5"
      aria-label="排盘结果" hidden={hidden}>
      <div className="workspace-ui-tabs result-navigation-tabs flex min-w-0 flex-1">
        <div className="workspace-ui-tabs-track ws-scroll-fade-x ws-scroll-fade-sm" aria-label="结果内容" role="tablist">
          {options.map(({ id, shortLabel, group }, index) => (
            <React.Fragment key={id}>
              {index > 0 && group !== options[index - 1]?.group && <span className="workspace-ui-tab-divider" aria-hidden="true" />}
              {tab(id, shortLabel)}
            </React.Fragment>
          ))}
          {compatibility && <><span className="workspace-ui-tab-divider" aria-hidden="true" />{tab('overview', '综合合盘')}</>}
        </div>
      </div>
      <PageSchoolSettingsButton method={active} selectedSystems={selectedSystems} compact className="shrink-0 min-[680px]:hidden" />
      <div className="workspace-result-nav-actions ml-auto hidden shrink-0 flex-nowrap items-center gap-1.5 min-[680px]:flex">
        <PageSchoolSettingsButton method={active} selectedSystems={selectedSystems} />
        {compatibility ? (
          <button type="button"
            title={`修改合盘资料（${person?.name || '命主一'} × ${currentCtx?.partner?.name || '命主二'}）`}
            className="workspace-result-person-badge inline-flex max-w-52 cursor-pointer items-center gap-1.5 overflow-hidden rounded-full border border-border bg-muted px-2.5 py-1 text-xs font-semibold transition-colors hover:border-border-contrast hover:bg-accent hover:text-accent-foreground max-lg:px-2"
            onClick={onBack}>
            <Users size={13} className="shrink-0" aria-hidden="true" />
            <span className="hidden min-w-0 truncate min-[820px]:inline">{person?.name || '命主一'} × {currentCtx?.partner?.name || '命主二'}</span>
            <span className="whitespace-nowrap min-[820px]:hidden">修改资料</span>
          </button>
        ) : !person && onSwitchPerson ? (
          <button type="button" className="workspace-ui-button is-secondary is-small workspace-result-switch-case-btn min-[680px]:max-lg:min-h-7.5"
            onClick={onSwitchPerson}>切换档案</button>
        ) : null}
        {actions}
        {!compatibility && (
          <button type="button" className="workspace-ui-button is-ghost is-small workspace-result-back-btn min-[680px]:max-lg:min-h-7.5" onClick={onBack}>
            修改生辰
          </button>
        )}
      </div>
    </nav>
  );
}
