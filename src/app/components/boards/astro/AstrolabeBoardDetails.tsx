import { DataTable, KvGrid } from '../shared/BoardLayout';
import { BoardDetailBar, BoardModalTrigger } from '../shared/BoardPrimitives';
import { BoardClassicsTrigger } from '../shared/ClassicsCard';
import { asNumber, asRecord, asString, records, type UnknownRecord } from '../shared/types';
import { formatOrb, formatZodiacDegree } from '../../../../systems/astronomy/circle-math';
import { AstroSection, SPLIT } from './AstroLayout';
import type { AstrolabeAspect } from './astrolabe-board-decode';
import { aspectTone, aspectDetails, ASPECT_GLYPHS, type buildAstrolabeBoardModel } from './astrolabe-board-model';

export function AstrolabeDetails({ method, raw, details, simple }: {
  method: string;
  raw: UnknownRecord;
  details: ReturnType<typeof buildAstrolabeBoardModel>['details'];
  simple: boolean;
}) {
  const { facts, patterns, flowRows, diagnostics, periodEvents, periodEventCount } = details;
  const classical = asRecord(raw.classicalDignities);
  const fixedStars = records(classical?.fixedStars).flatMap(star => {
    const orb = asNumber(star.orbDeg), degree = asNumber(star.starDegreeInSign);
    if (orb === undefined || degree === undefined) return [];
    return [`${star.starNameZh}（${star.starSign}${formatZodiacDegree(degree, 2)}°）合${star.bodyNameZh}，偏差${formatOrb(orb, 2)}°`];
  });

  return <>
    {!simple && (
      <div className={SPLIT}>
        {!!facts.length && <AstroSection title="元素与模式分布"><KvGrid facts={facts}
          className="grid gap-1 text-xs" rowClassName="flex justify-between gap-2 border-b border-border py-1"
          valueClassName="text-right text-content-secondary" /></AstroSection>}
        <AstroSection title="星盘格局与逆行星体" items={patterns} />
      </div>
    )}
    {!!flowRows.length && <AstroSection title="推运与星限摘要" items={flowRows} />}
    {!simple && !!fixedStars.length && <AstroSection title={asString(classical?.fixedStarRule) ?? '经典恒星'}>
      <p>{fixedStars.join('；')}</p>
    </AstroSection>}
    <BoardDetailBar>
      {!!periodEventCount && <BoardModalTrigger label="天象周期事件" title="周期扫描关键天象事件"
        badge={`${periodEventCount}条`} details={periodEvents} />}
      {!!diagnostics.length && <BoardModalTrigger label="虚点与盘面校验" title="虚点交点与星盘校验提示"
        badge={`${diagnostics.length}项`} details={diagnostics} />}
      <BoardClassicsTrigger method={method} data={raw} />
    </BoardDetailBar>
  </>;
}

export function AspectMatrix({ aspects, names, isHighlighted }: {
  aspects: AstrolabeAspect[];
  names: (id: string, fallback?: string) => string;
  isHighlighted: (id: string) => boolean;
}) {
  const points = new Map<string, string>();
  const pairs = new Map<string, AstrolabeAspect[]>();
  for (const aspect of aspects) {
    points.set(aspect.first, names(aspect.first, aspect.firstName ?? points.get(aspect.first)));
    points.set(aspect.second, names(aspect.second, aspect.secondName ?? points.get(aspect.second)));
    const key = [aspect.first, aspect.second].sort().join('|');
    const pair = pairs.get(key) ?? [];
    pair.push(aspect);
    pairs.set(key, pair);
  }
  const ids = [...points.keys()];
  return <div className="astrolabe-matrix-scroll table-scroll ws-scroll-fade-x ws-scroll-fade-sm min-w-0 overflow-x-auto">
    <DataTable className="astrolabe-matrix text-xs" aria-label="星体相位矩阵" rows={ids} rowKey={(id) => id}
      columns={[
        { id: 'planet', heading: '星体', rowHeader: true, cell: (id) => points.get(id) },
        ...ids.map((other, column) => ({
          id: `aspect-${other}`,
          heading: points.get(other),
          className: (id: string) => isHighlighted(id) || isHighlighted(other) ? 'is-active' : undefined,
          cell: (id: string, row: number) => {
            if (column === row) return '—';
            if (column > row) return null;
            return pairs.get([id, other].sort().join('|'))?.map((aspect, index) => (
              <span className={aspectTone(aspect.type)} key={index}
                title={[aspect.name, aspectDetails(aspect)].filter(Boolean).join(' · ')}
                aria-label={aspect.name}>{ASPECT_GLYPHS[aspect.type] ?? aspect.name}</span>
            ));
          },
        })),
      ]}
    />
  </div>;
}
