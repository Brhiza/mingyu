import '../shared/boards-common.css';
import './natal-east.css';
import { useLayoutEffect, useRef } from 'react';
import {
  ALL_COMPAT_SYSTEMS, COMPAT_SYSTEM_META, DEFAULT_COMPAT_SYSTEMS, type MultiCompatData,
} from '../../../../web/workspace/multi-compat';
import type { CompatibilityChartTabId } from '../../../../web/workspace/chart-tabs';
import { BoardHeader, BoardShell } from '../shared/BoardShell';

interface CompatOverviewBoardProps {
  data: MultiCompatData;
  selectedSystems?: readonly CompatibilityChartTabId[];
  onToggleSystems: (systems: CompatibilityChartTabId[]) => void;
  onOpenSystemTab: (id: CompatibilityChartTabId) => void;
  onRetrySystem: (id: CompatibilityChartTabId) => void;
}

export function CompatOverviewBoard({ data, selectedSystems, onToggleSystems, onOpenSystemTab, onRetrySystem }: CompatOverviewBoardProps) {
  const active = selectedSystems ?? data.selectedSystems;
  const latest = useRef(active);
  useLayoutEffect(() => { latest.current = active; }, [active]);

  const toggle = (id: CompatibilityChartTabId) => {
    const current = latest.current;
    const removing = current.includes(id);
    if (removing && current.length === 1) return;
    const next = removing ? current.filter((item) => item !== id) : [...current, id];
    latest.current = next;
    onToggleSystems(next);
  };

  const cards = [
    ...data.cards.map(({ systemId, label, headline, highlights, precisionNote }) => ({
      systemId, label, headline, note: precisionNote, action: '查看完整盘面 →',
      actionLabel: `查看${label}完整盘面`, onClick: onOpenSystemTab,
      lines: [...new Set(highlights.map((line) => line.trim()))].filter((line) => line && line !== headline.trim()).slice(0, 3),
    })),
    ...data.errors.map(({ systemId, label, reason }) => ({
      systemId, label, headline: '计算失败', note: reason === '排盘失败' ? undefined : reason,
      action: '重试', actionLabel: `重试${label}`, onClick: onRetrySystem, lines: [],
    })),
  ];

  const isAll = active.length === ALL_COMPAT_SYSTEMS.length;
  const isDefault = active.length === DEFAULT_COMPAT_SYSTEMS.length
    && DEFAULT_COMPAT_SYSTEMS.every((id) => active.includes(id));

  return <BoardShell className="compat-overview-board-shell" ariaLabel="双人综合合盘总览">
    <BoardHeader title="综合合盘"
      badges={[
        ...(data.relationshipLabel ? [{ text: data.relationshipLabel }] : []),
        { text: `${data.cards.length}/${ALL_COMPAT_SYSTEMS.length} 体系`, tone: 'accent' as const },
      ]} />
    <div className="compat-overview-toggles ws-scroll-fade-x ws-scroll-fade-sm items-center" role="group" aria-label="选择参合体系">
      {ALL_COMPAT_SYSTEMS.map((id) => <button key={id} type="button"
        className={`workspace-prompt-focus-pill${active.includes(id) ? ' is-active' : ''}`}
        aria-pressed={active.includes(id)} aria-disabled={active.length === 1 && active[0] === id}
        onClick={() => toggle(id)}>{COMPAT_SYSTEM_META[id].label}</button>)}
      <span className="mx-0.5 h-3.5 w-px shrink-0 bg-border" aria-hidden="true" />
      {!isAll && (
        <button type="button" className="workspace-prompt-focus-pill"
          onClick={() => onToggleSystems([...ALL_COMPAT_SYSTEMS])}>全选</button>
      )}
      {!isDefault && (
        <button type="button" className="workspace-prompt-focus-pill"
          onClick={() => onToggleSystems([...DEFAULT_COMPAT_SYSTEMS])}>恢复默认</button>
      )}
    </div>
    <div className="compat-overview-grid">
      {cards.map(({ systemId, label, headline, lines, note, action, actionLabel, onClick }) =>
        <div className="board-inset-panel compat-overview-card" key={systemId}>
          <div className="compat-overview-card-copy">
            <strong>{label}</strong><div className="compat-overview-headline">{headline}</div>
            {lines.map((line) => <div className="compat-overview-highlight" key={line}>· {line}</div>)}
            {note && <div className="compat-overview-highlight">{note}</div>}
          </div>
          <button type="button" className="workspace-ui-button is-secondary is-small self-start"
            aria-label={actionLabel} onClick={() => onClick(systemId)}>{action}</button>
        </div>)}
    </div>
  </BoardShell>;
}
