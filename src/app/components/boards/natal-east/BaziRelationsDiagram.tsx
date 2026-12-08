import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { pillarLabels, pillarPositions } from '../../../../systems/bazi/pillar-labels';
import { buildPillarFact } from '../../../../systems/bazi/pillars';
import { getYearSixtyCycle } from '../../../../systems/ganzhi-foundation';
import { DetailSection, TagList } from '../shared/BoardLayout';
import { getWuxing } from '../shared/wuxing';
import { formatFortuneLayerLabel } from './bazi-data';
import type { BaziFortune } from './BaziFortuneFlow';
import {
  buildBaziRelationGraph,
  type GraphPillarColumn,
  type RelationEdge,
  type RelationTone,
} from './bazi-relations-graph';

const TRACK_HEIGHT = 28;

const TONE_STYLES: Record<RelationTone, { line: string; dot: string; pill: string }> = {
  good: {
    line: 'bg-emerald-500/55 dark:bg-emerald-400/55',
    dot: 'bg-emerald-600 dark:bg-emerald-400',
    pill: 'border-emerald-500/35 bg-card text-emerald-700 dark:border-emerald-400/35 dark:text-emerald-300',
  },
  bad: {
    line: 'bg-destructive/55',
    dot: 'bg-destructive',
    pill: 'border-destructive/35 bg-card text-destructive',
  },
  warn: {
    line: 'bg-amber-500/55 dark:bg-amber-400/55',
    dot: 'bg-amber-600 dark:bg-amber-400',
    pill: 'border-amber-500/40 bg-card text-amber-700 dark:border-amber-400/35 dark:text-amber-300',
  },
};

function RelationTrackArea({
  edges,
  trackCount,
  colCount,
  direction,
  highlightedCol,
  hoveredEdgeId,
  onHoverEdge,
}: {
  edges: readonly RelationEdge[];
  trackCount: number;
  colCount: number;
  direction: 'up' | 'down';
  highlightedCol: number | null;
  hoveredEdgeId: string | null;
  onHoverEdge: (id: string | null) => void;
}) {
  if (!trackCount || !colCount) return null;
  const height = trackCount * TRACK_HEIGHT;
  const hasHighlight = highlightedCol !== null || hoveredEdgeId !== null;
  const colCenter = (col: number) => `${((col + 0.5) / colCount) * 100}%`;

  return (
    <div className="relative w-full select-none" style={{ height }} aria-hidden="true">
      {edges.map((edge) => {
        const railOffset = edge.track * TRACK_HEIGHT + TRACK_HEIGHT / 2;
        const leftPct = ((edge.minCol + 0.5) / colCount) * 100;
        const widthPct = ((edge.maxCol - edge.minCol) / colCount) * 100;
        const midPct = (((edge.minCol + edge.maxCol + 1) / 2) / colCount) * 100;
        const active = hoveredEdgeId === edge.id || (highlightedCol !== null && edge.cols.includes(highlightedCol));
        const dimmed = hasHighlight && !active;
        const style = TONE_STYLES[edge.tone];
        const verticalAnchor = direction === 'up' ? { bottom: 0, height: railOffset } : { top: 0, height: railOffset };
        const railPos = direction === 'up' ? { bottom: railOffset } : { top: railOffset };

        return (
          <div
            key={edge.id}
            className={cn(
              'pointer-events-none absolute inset-0 transition-opacity duration-150',
              dimmed ? 'opacity-25' : 'opacity-100',
            )}
          >
            {edge.nodes.map((node) => (
              <div
                key={`${edge.id}-${node.col}`}
                className={cn('absolute w-[1.5px] -translate-x-1/2', style.line)}
                style={{ left: colCenter(node.col), ...verticalAnchor }}
              />
            ))}
            <div
              className={cn('absolute h-[1.5px]', style.line)}
              style={{ left: `${leftPct}%`, width: `${widthPct}%`, ...railPos }}
            />
            {edge.nodes.map((node) => (
              <span
                key={`${edge.id}-dot-${node.col}`}
                className={cn(
                  'absolute size-1.5 -translate-x-1/2 rounded-full',
                  direction === 'up' ? 'translate-y-1/2' : '-translate-y-1/2',
                  style.dot,
                )}
                style={{ left: colCenter(node.col), ...railPos }}
              />
            ))}
            <button
              type="button"
              tabIndex={-1}
              onMouseEnter={() => onHoverEdge(edge.id)}
              onMouseLeave={() => onHoverEdge(null)}
              title={edge.text}
              className={cn(
                'pointer-events-auto absolute z-10 inline-flex -translate-x-1/2 items-center whitespace-nowrap rounded-full border px-1.5 py-px text-[10.5px] font-bold leading-tight shadow-2xs transition-transform duration-150',
                direction === 'up' ? 'translate-y-1/2' : '-translate-y-1/2',
                style.pill,
                active && 'scale-105 ring-1 ring-current',
              )}
              style={{ left: `${midPct}%`, ...railPos }}
            >
              {edge.label}
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function BaziRelationsDiagram({
  flow,
  hideHour,
  simple = false,
}: {
  flow: BaziFortune;
  hideHour: boolean;
  simple?: boolean;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [hoveredCol, setHoveredCol] = useState<number | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);

  const columns = useMemo<GraphPillarColumn[]>(() => {
    const { chart, located, activeCycle, inChildhood, annualPillar, year, month, months, hasFortune, earthRule } = flow;
    const base: GraphPillarColumn[] = pillarPositions
      .filter((key) => key !== 'hour' || !hideHour)
      .map((key) => {
        const p = chart.pillars[key];
        return {
          key,
          label: pillarLabels[key],
          caption: key === 'day' ? '日主' : undefined,
          gan: p.gan,
          zhi: p.zhi,
          stemElement: p.stemElement,
          branchElement: p.branchElement,
        };
      });

    if (simple || !hasFortune) return base;

    const dmGan = chart.pillars.day?.gan ?? '';
    const ensurePillar = (ganZhi?: string, fallback?: GraphPillarColumn | null) => {
      if (fallback && fallback.gan && fallback.zhi) return fallback;
      if (!ganZhi || !dmGan) return undefined;
      const fact = buildPillarFact(ganZhi, dmGan, false, earthRule);
      return { gan: fact.gan, zhi: fact.zhi, stemElement: fact.stemElement, branchElement: fact.branchElement };
    };

    const cyclePillar = inChildhood
      ? undefined
      : activeCycle?.pillar ?? (activeCycle?.ganZhi ? ensurePillar(activeCycle.ganZhi) : located?.cycle?.pillar);
    const annualGanZhi = year ? getYearSixtyCycle(year) : annualPillar?.ganZhi ?? '';
    const yearPillar = located?.flowYear === year && located?.year?.ganZhi === annualGanZhi
      ? located.year
      : ensurePillar(annualGanZhi);
    const monthGanZhi = months[month]?.ganZhi ?? located?.month?.ganZhi ?? '';
    const monthPillar = located?.flowYear === year && located?.month?.ganZhi === monthGanZhi
      ? located.month
      : ensurePillar(monthGanZhi);

    const extras: Array<[string, string, typeof cyclePillar]> = [
      ['dayun', '大运', cyclePillar],
      ['liunian', '流年', yearPillar],
      ['liuyue', '流月', monthPillar],
    ];
    for (const [key, label, pillar] of extras) {
      if (!pillar?.gan || !pillar.zhi) continue;
      base.push({
        key,
        label,
        gan: pillar.gan,
        zhi: pillar.zhi,
        stemElement: pillar.stemElement,
        branchElement: pillar.branchElement,
      });
    }
    return base.slice(0, 7);
  }, [flow, hideHour, simple]);

  const graph = useMemo(() => buildBaziRelationGraph(columns), [columns]);
  const formations = useMemo(() => {
    if (simple || flow.located?.flowYear !== flow.year) return [];
    return (flow.located.evidence?.formations ?? []).map((formation) => {
      const triggers = (formation.triggers ?? [])
        .map(({ layer }) => formatFortuneLayerLabel(layer))
        .filter(Boolean)
        .join('/');
      return [
        `${formation.name ?? '成局'}${formation.element ? `(${formation.element})` : ''}`,
        formation.branches?.join(''),
        triggers && `· ${triggers}引动`,
      ].filter(Boolean).join(' ');
    }).filter(Boolean);
  }, [flow.located, flow.year, simple]);

  const hasRelations = graph.stemEdges.length > 0 || graph.branchEdges.length > 0;
  if (!hasRelations && formations.length === 0) return null;

  const colCount = graph.columns.length;
  const wideColumns = colCount > 4;
  const activeCols = hoveredEdgeId
    ? new Set(
        [...graph.stemEdges, ...graph.branchEdges].find((edge) => edge.id === hoveredEdgeId)?.cols ?? [],
      )
    : hoveredCol !== null
      ? new Set([hoveredCol])
      : null;

  return (
    <DetailSection title="干支关系">
      {(graph.stemNotes.length > 0 || graph.branchNotes.length > 0) && (
        <div className="mb-2 grid gap-1 rounded-lg border border-[color-mix(in_srgb,var(--border-soft)_78%,transparent)] bg-[color-mix(in_srgb,var(--surface-soft)_65%,transparent)] px-3 py-2 text-xs leading-relaxed text-content-secondary">
          {graph.stemNotes.length > 0 && (
            <p className="m-0">
              <strong className="font-bold text-foreground">天干留意：</strong>
              {graph.stemNotes.join('；')}
            </p>
          )}
          {graph.branchNotes.length > 0 && (
            <p className="m-0">
              <strong className="font-bold text-foreground">地支留意：</strong>
              {graph.branchNotes.join('；')}
            </p>
          )}
        </div>
      )}

      {hasRelations && (
        <div
          className="rounded-lg border border-[color-mix(in_srgb,var(--border-soft)_82%,transparent)] bg-card shadow-[var(--surface-highlight-inset)]"
          aria-label="合化冲关系图"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[color-mix(in_srgb,var(--border-soft)_65%,transparent)] px-3 py-1.5">
            <span className="text-xs font-bold text-foreground">合化冲关系图</span>
            <button
              type="button"
              aria-expanded={!collapsed}
              onClick={() => setCollapsed((prev) => !prev)}
              className="inline-flex cursor-pointer items-center gap-0.5 rounded border-0 bg-transparent px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <span>{collapsed ? '展开' : '收起'}</span>
              {collapsed ? <ChevronDown className="size-3.5" aria-hidden="true" /> : <ChevronUp className="size-3.5" aria-hidden="true" />}
            </button>
          </div>

          {!collapsed && (
            <div className="ws-scroll-fade-x ws-scroll-fade-sm overflow-x-auto px-2 py-2.5">
              <div className={cn('mx-auto', wideColumns ? 'min-w-[440px]' : 'min-w-[260px]')}>
                <RelationTrackArea
                  edges={graph.stemEdges}
                  trackCount={graph.stemTrackCount}
                  colCount={colCount}
                  direction="up"
                  highlightedCol={hoveredCol}
                  hoveredEdgeId={hoveredEdgeId}
                  onHoverEdge={setHoveredEdgeId}
                />

                <div
                  className="grid items-center rounded-md border border-[color-mix(in_srgb,var(--border-soft)_72%,transparent)] bg-[color-mix(in_srgb,var(--surface-soft)_60%,transparent)] py-1.5"
                  style={{ gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))` }}
                >
                  {graph.columns.map((col, idx) => {
                    const stemEl = col.stemElement ?? getWuxing(col.gan);
                    const branchEl = col.branchElement ?? getWuxing(col.zhi);
                    const isActive = activeCols?.has(idx) ?? false;
                    return (
                      <div
                        key={col.key}
                        onMouseEnter={() => setHoveredCol(idx)}
                        onMouseLeave={() => setHoveredCol(null)}
                        className={cn(
                          'flex flex-col items-center gap-0.5 rounded px-1 py-0.5 transition-colors',
                          isActive && 'bg-ring-soft/70',
                        )}
                      >
                        <span className="text-[10.5px] font-medium text-muted-foreground">{col.label}</span>
                        <span className="font-serif text-lg font-bold leading-tight" data-wuxing={stemEl}>
                          {col.gan}
                        </span>
                        <span className="font-serif text-lg font-bold leading-tight" data-wuxing={branchEl}>
                          {col.zhi}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <RelationTrackArea
                  edges={graph.branchEdges}
                  trackCount={graph.branchTrackCount}
                  colCount={colCount}
                  direction="down"
                  highlightedCol={hoveredCol}
                  hoveredEdgeId={hoveredEdgeId}
                  onHoverEdge={setHoveredEdgeId}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {formations.length > 0 && (
        <TagList
          className="wb-chip-wrap mt-2"
          tagClassName="board-chip is-accent !whitespace-normal"
          tags={formations.map((text) => ({ text }))}
        />
      )}
    </DetailSection>
  );
}
