import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { calculateFortuneShensha } from '../../../../systems/bazi/fortune-shensha';
import { pillarLabels, pillarPositions } from '../../../../systems/bazi/pillar-labels';
import { buildPillarFact } from '../../../../systems/bazi/pillars';
import { resolveBaziRules } from '../../../../systems/defaults';
import { getYearSixtyCycle } from '../../../../systems/ganzhi-foundation';
import type { TenGodDisplayMode } from '../../../../web/workspace/workspace-preferences';
import { useBoardDisplayPreferences } from '../../../hooks/useWorkspacePreferences';
import { BadgeList, BoardTabs, DataTable } from '../shared/BoardLayout';
import { TermTrigger } from '../shared/BoardPrimitives';
import { formatShenshaLabel, sortShenshaItems, sortShenshaNames } from '../shared/shensha-sort';
import { getWuxing } from '../shared/wuxing';
import { formatTenGod, formatYear, getShenshaTone, groupShenshaByPosition, isPillar, toComparablePillar, type BaziPillarData } from './bazi-data';
import type { BaziFortune } from './BaziFortuneFlow';

interface DisplayColumn {
  key: string;
  label: string;
  caption?: string;
  pillar: BaziPillarData;
  isDay?: boolean;
  isUnknown?: boolean;
  isFortune?: boolean;
  isFortuneStart?: boolean;
  shensha: string[];
}

export function BaziTerm({ label, query = label, className, wuxing }: {
  label: string; query?: string; className?: string; wuxing?: string;
}) {
  if (!label || label === '—' || label === '无') return <span className={className ?? 'text-muted-foreground'}>{label || '—'}</span>;
  const trigger = <TermTrigger label={label} query={query} className={className} fallback={{ category: '八字' }} />;
  return wuxing ? <span data-wuxing={wuxing}>{trigger}</span> : trigger;
}

function columnTone(column: DisplayColumn) {
  return [
    column.isDay && 'bg-ring-soft',
    column.isFortune && 'min-w-[54px] @[500px]:min-w-[76px] bg-[color-mix(in_srgb,var(--surface-soft)_56%,transparent)]',
    column.isFortuneStart && 'shadow-[inset_1px_0_color-mix(in_srgb,var(--accent)_34%,transparent)]',
  ].filter(Boolean).join(' ');
}

function PillarValue({ column, tenGodMode }: { column: DisplayColumn; tenGodMode: TenGodDisplayMode }) {
  const { pillar, isUnknown, isDay } = column;
  const stemTenGod = pillar.tenGod;
  const mainHiddenTenGod = pillar.hiddenStems?.[0]?.tenGod;
  return <div className={`grid justify-items-center gap-0.5 py-0.5 ${isUnknown ? 'opacity-70' : ''}`}>
    {isUnknown
      ? <span className="text-xs">未定</span>
      : <BaziTerm
          label={stemTenGod ? formatTenGod(stemTenGod, tenGodMode, 'table') : (isDay ? '日主' : '—')}
          query={stemTenGod ?? (isDay ? '日主' : '—')}
          className="text-xs"
        />}
    {(isUnknown ? ['未', '知'] : [pillar.gan, pillar.zhi]).map((char, index) => isUnknown ? <span key={index} className="font-serif text-2xl">{char}</span> : <BaziTerm key={index}
      label={char} className="font-serif text-2xl font-bold" wuxing={getWuxing(index ? pillar.branchElement : pillar.stemElement) ?? getWuxing(char)} />)}
    {isUnknown
      ? <span className="text-xs">三柱</span>
      : <BaziTerm
          label={mainHiddenTenGod ? formatTenGod(mainHiddenTenGod, tenGodMode, 'table') : '—'}
          query={mainHiddenTenGod ?? '—'}
          className="text-xs text-muted-foreground"
        />}
  </div>;
}

function HiddenStems({ column, visibleStems, tenGodMode }: {
  column: DisplayColumn; visibleStems: ReadonlySet<string>; tenGodMode: TenGodDisplayMode;
}) {
  const hidden = column.isUnknown ? [] : column.pillar.hiddenStems ?? [];
  if (!hidden.length) return <span className="bazi-shensha-empty text-xs text-muted-foreground">{column.isUnknown ? '—' : '无'}</span>;
  return <div className="grid justify-items-center gap-1">
    {hidden.map(({ stem, tenGod }) => (
      <div className="bazi-hidden-item grid grid-cols-[1.1rem_2.25rem_0.9rem] items-center justify-items-center gap-0.5 whitespace-nowrap @max-[500px]:grid-cols-[0.95rem_1.85rem_0.7rem]" key={stem}>
        <BaziTerm label={stem} className="bazi-hidden-stem !px-0 font-serif font-bold" wuxing={getWuxing(stem)} />
        <BaziTerm label={formatTenGod(tenGod, tenGodMode, 'table')} query={tenGod} className="bazi-hidden-god !px-0 text-xs text-muted-foreground" />
        {visibleStems.has(stem)
          ? <span className="bazi-stem-revealed rounded bg-ring-soft px-0.5 text-[10px] font-bold text-primary-strong" title={`${stem}已透出至原局天干`}>透</span>
          : <span className="inline-block size-3.5 @max-[480px]:size-3" aria-hidden="true" />}
      </div>
    ))}
  </div>;
}

export function BaziPillarsTable({ flow, hideHour, tags = [], simple = false }: {
  flow: BaziFortune; hideHour: boolean; tags?: readonly string[]; simple?: boolean;
}) {
  const { shenshaSortMode, shenshaLabelMode, tenGodDisplayMode, baziDefaultColumns } = useBoardDisplayPreferences();
  const [mode, setMode] = useState<'natal' | 'cycle' | 'full'>(baziDefaultColumns);
  useEffect(() => {
    setMode(baziDefaultColumns);
  }, [baziDefaultColumns]);
  const { chart, located, activeCycle, inChildhood, annualPillar, selectedCycle,
    birthFlowYear, cycleStartYears, year, month, months, locatedDay, activeDay, activeHour,
    earthRule, rules, gender } = flow;
  const fortuneShenshaLayers = located?.shensha?.layers ?? [];
  const shenshaByPos = groupShenshaByPosition(chart.shensha?.entries, shenshaSortMode);
  const displayColumns: DisplayColumn[] = pillarPositions.map((key) => {
    const isDay = key === 'day', isUnknown = key === 'hour' && hideHour;
    return { key, label: pillarLabels[key], pillar: chart.pillars[key], isDay, isUnknown,
      caption: isDay ? '日主' : isUnknown ? '未知' : undefined,
      shensha: isUnknown ? [] : (shenshaByPos[key] ?? []),
    };
  });
  const visibleStems = new Set(displayColumns.filter(({ isUnknown }) => !isUnknown).map(({ pillar }) => pillar.gan));

  const dmGan = chart.pillars.day?.gan ?? '';
  const annualGanZhi = year ? getYearSixtyCycle(year) : annualPillar?.ganZhi ?? '';
  const monthGanZhi = months[month]?.ganZhi ?? located?.month?.ganZhi ?? '';
  const make = (ganZhi?: string, historical?: BaziPillarData, matches = true) =>
    ganZhi && historical?.ganZhi === ganZhi && matches ? historical : ganZhi && dmGan ? buildPillarFact(ganZhi, dmGan, false, earthRule) : undefined;
  const sameYear = located?.flowYear === year;
  const sameDay = locatedDay === activeDay?.key;
  const cyclePillar = inChildhood ? undefined : activeCycle?.pillar ?? make(activeCycle?.ganZhi) ?? located?.cycle?.pillar;
  const yearPillar = make(annualGanZhi, located?.year, sameYear) ?? (isPillar(annualPillar) ? annualPillar : undefined);
  const monthPillar = make(monthGanZhi, located?.month, sameYear);
  const dayPillar = make(activeHour?.dayGanZhi ?? activeDay?.ganZhi, located?.day, sameDay) ?? located?.day;
  const hourPillar = make(activeHour?.ganZhi, located?.hour, sameDay) ?? located?.hour;
  const cycleStartYear = activeCycle ? (cycleStartYears[selectedCycle] ?? Number(formatYear(activeCycle.startTimestamp))) : undefined;
  const dayunCaption = activeCycle
    ? activeCycle.latestStartTimestamp !== undefined ? `候选第${selectedCycle + 1}步`
    : (birthFlowYear !== undefined && cycleStartYear !== undefined
      ? `虚岁${Math.max(1, cycleStartYear - birthFlowYear + 1)}`
      : `第${selectedCycle + 1}步`)
    : undefined;
  const fortuneColumns = [
    { key: 'dayun', layerId: 'dayun' as const, label: '大运', pillar: cyclePillar, layers: ['dayun', 'cycle'], caption: dayunCaption },
    { key: 'liunian', layerId: 'year' as const, label: '流年', pillar: yearPillar, layers: ['year'], caption: year ? `${year}年` : undefined },
    { key: 'liuyue', layerId: 'month' as const, label: '流月', pillar: monthPillar, layers: ['month'], caption: monthPillar && `${monthGanZhi[1] ?? monthPillar.zhi}月` },
    { key: 'liuri', layerId: 'day' as const, label: '流日', pillar: dayPillar, layers: ['day'], caption: activeDay?.shortDate },
    { key: 'liushi', layerId: 'hour' as const, label: '流时', pillar: hourPillar, layers: ['hour'], caption: activeHour?.label ?? (hourPillar && `${hourPillar.zhi}时`) },
  ];
  const visibleFortuneColumns = simple || mode === 'natal' || !flow.hasFortune
    ? []
    : (mode === 'cycle' ? fortuneColumns.slice(0, 1) : fortuneColumns).filter((col) => Boolean(col.pillar?.ganZhi));

  const computedFortuneShensha = useMemo(() => {
    if (!visibleFortuneColumns.length) return new Map<string, string[]>();
    try {
      const natalPillars = {
        year: toComparablePillar(chart.pillars.year),
        month: toComparablePillar(chart.pillars.month),
        day: toComparablePillar(chart.pillars.day),
        hour: toComparablePillar(chart.pillars.hour),
      };
      const layers = visibleFortuneColumns.map(({ layerId, pillar }) => ({
        id: layerId,
        pillar: toComparablePillar(pillar!),
      }));
      const resolved = rules ? resolveBaziRules(rules) : undefined;
      const result = calculateFortuneShensha(natalPillars, layers, gender, {
        ...(resolved ?? {}),
        ...(earthRule ? { earthRule } : {}),
      });
      return new Map(result.layers.map((layer) => [`${layer.id}:${layer.ganZhi}`, layer.entries.map(({ name }) => name)]));
    } catch {
      return new Map<string, string[]>();
    }
  }, [chart.pillars, visibleFortuneColumns, rules, gender, earthRule]);

  for (const { key, layerId, label, pillar, layers, caption } of visibleFortuneColumns) {
    if (!pillar?.ganZhi) continue;
    const computed = computedFortuneShensha.get(`${layerId}:${pillar.ganZhi}`);
    const fallback = fortuneShenshaLayers.find(({ id, ganZhi }) => layers.includes(id) && ganZhi === pillar.ganZhi)?.entries?.map(({ name }) => name) ?? [];
    displayColumns.push({
      key, label, caption, pillar,
      shensha: sortShenshaNames(computed ?? fallback, shenshaSortMode),
      isFortune: true,
      isFortuneStart: displayColumns.length === pillarPositions.length,
    });
  }

  const hasExtra = displayColumns.length > pillarPositions.length;
  const dayVoid = new Set(chart.pillars.day.voidBranches ?? []);
  const hasYearVoidMode = rules?.kongWangMode === 'day-and-year'
    || (chart.shensha?.entries ?? []).some((entry) => entry.name === '空亡' && entry.basis?.some((b) => b.pillar === 'year'));
  const yearVoid = hasYearVoidMode ? new Set(chart.pillars.year.voidBranches ?? []) : new Set<string>();
  const globalShensha = !hideHour
    ? sortShenshaItems(chart.shensha?.global ?? [], { getLabel: (item) => item.name, mode: shenshaSortMode })
    : [];
  const allRows: Array<{ label: string; topAlign?: boolean; cell: (column: DisplayColumn) => ReactNode }> = [
    { label: '命式', cell: (column) => <PillarValue column={column} tenGodMode={tenGodDisplayMode} /> },
    { label: '藏干', topAlign: true, cell: (column) => <HiddenStems column={column} visibleStems={visibleStems} tenGodMode={tenGodDisplayMode} /> },
    ...([
      ['纳音', 'naYin'], ['自坐', 'selfLifeStage'], ['星运', 'lifeStage'],
    ] as const).map(([label, field]) => ({
      label, cell: (column: DisplayColumn) =>
        <BaziTerm label={column.isUnknown ? '—' : column.pillar[field] ?? '—'} className="bazi-meta-btn text-xs text-content-secondary" />,
    })),
    { label: '空亡', cell: (column) => <>
      <BaziTerm label={column.isUnknown ? '—' : column.pillar.voidBranches?.join('') || '无'} query="旬空" className="bazi-meta-btn text-xs text-content-secondary" />
      {!column.isUnknown && !column.isDay && dayVoid.has(column.pillar.zhi) && (
        <span className="bazi-void-hit-badge block rounded bg-ring-soft text-[10px] font-bold text-primary-strong" title={`${column.label}地支${column.pillar.zhi}落入日柱旬空`}>日空</span>
      )}
      {!column.isUnknown && column.key !== 'year' && yearVoid.has(column.pillar.zhi) && (
        <span className="bazi-void-hit-badge block rounded bg-ring-soft text-[10px] font-bold text-primary-strong" title={`${column.label}地支${column.pillar.zhi}落入年柱旬空`}>年空</span>
      )}
    </> },
    { label: '神煞', topAlign: true, cell: (column) => column.shensha.length ? (
      <div className="bazi-shensha-list grid justify-items-center gap-1">
        {column.shensha.map((name, index) =>
          <BaziTerm label={formatShenshaLabel(name, shenshaLabelMode)} query={name} key={`${name}-${index}`} className={`bazi-shensha-tag ${getShenshaTone(name)} wb-badge max-w-full !whitespace-normal`} />)}
      </div>
    ) : <span className="bazi-shensha-empty text-xs text-muted-foreground">{column.isFortune || column.isUnknown ? '—' : '无'}</span> },
  ];
  const rows = simple
    ? allRows.filter(({ label }) => label === '命式' || label === '藏干')
    : hideHour || !chart.shensha ? allRows.filter(({ label }) => label !== '神煞') : allRows;
  const displayTags = simple ? tags.slice(0, 2) : tags;

  return <>
    {(displayTags.length > 0 || (!simple && flow.hasFortune)) && <div className="bazi-table-mode-bar flex flex-wrap items-center justify-between gap-2 @[520px]:flex-nowrap">
      {displayTags.length > 0 ? <BadgeList className="w-full min-w-0 flex-none flex-wrap empty:hidden @[520px]:w-auto @[520px]:flex-1 @[520px]:flex-nowrap @[520px]:overflow-x-auto @[520px]:scrollbar-none" tags={displayTags} /> : <span className="bazi-table-mode-hint">{hasExtra ? mode === 'cycle' ? '四柱与大运' : '四柱与岁运' : '原局四柱'}</span>}
      {!simple && flow.hasFortune && <BoardTabs className="shrink-0 flex-nowrap" label="盘面显示列切换" active={mode} onSelect={setMode} options={[
        { value: 'full', label: '含岁运' },
        ...(activeCycle || located?.cycle?.pillar ? [{ value: 'cycle' as const, label: '四柱与大运' }] : []),
        { value: 'natal', label: '仅四柱' },
      ]} />}
    </div>}
    <div className="bazi-pillars-frame overflow-hidden rounded-lg border border-[color-mix(in_srgb,var(--border-soft)_78%,transparent)] bg-card shadow-[var(--surface-highlight-inset)]">
      <div className="table-scroll ws-scroll-fade-x ws-scroll-fade-sm min-w-0 overflow-x-auto">
        <DataTable aria-label={hasExtra ? '四柱与岁运并列命表' : '四柱八字表'}
          className="bazi-pillars-table text-center text-xs"
          rows={rows} rowKey={({ label }) => label} rowClassName={({ topAlign }) => topAlign ? 'is-top-align' : undefined} columns={[
            { id: 'label', heading: '四柱', rowHeader: true, cell: ({ label }) => label },
            ...displayColumns.map((column) => ({
              id: column.key, className: `min-w-11 @[500px]:min-w-14 ${columnTone(column)}`,
              heading: <>{column.label}<small className="block text-primary-strong">{column.caption ?? '\u00a0'}</small></>,
              cell: ({ cell }: typeof rows[number]) => cell(column),
            })),
          ]} />
      </div>
    </div>
    {!simple && globalShensha.length > 0 && (
      <div className="bazi-global-shensha mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-muted-foreground">整局神煞：</span>
        {globalShensha.map((item, index) => (
          <BaziTerm key={`${item.name}-${index}`} label={formatShenshaLabel(item.name, shenshaLabelMode)} query={item.name}
            className={`bazi-shensha-tag ${getShenshaTone(item.name)} wb-badge`} />
        ))}
      </div>
    )}
  </>;
}
