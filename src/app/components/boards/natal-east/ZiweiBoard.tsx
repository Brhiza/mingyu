import '../shared/boards-common.css';
import './natal-east.css';
import { BoardTabs, DetailList } from '../shared/BoardLayout';
import { useCallback, useMemo, useState } from 'react';
import { BoardDetailBar, BoardModalTrigger, MobileDetailSheet, TermTrigger } from '../shared/BoardPrimitives';
import { BoardDensityToggle, useBoardDensity } from '../shared/board-density';
import { BoardHeader, BoardShell } from '../shared/BoardShell';
import { BoardClassicsTrigger } from '../shared/ClassicsCard';
import { asRecord, formatPersonalBoardTitle, records, unwrapBoardData, type BoardComponentProps, type UnknownRecord } from '../shared/types';
import {
  extractZiweiBundle, extractZiweiUnknownCandidates, formatZiweiAgeRange, getSanfangIndices, LAYER_LABELS,
  ZIWEI_GRID_ORDER, ZIWEI_PALACE_CENTER, type LayerKey, type ZiweiBundle,
} from './ziwei-data';
import { ZiweiPalaceCell, ZiweiPalaceDetail } from './ZiweiPalace';

const SCHOOLS: Record<string, string> = { zhongzhou: '中州四化', zhanyan: '占验四化', quanshu: '全书四化', tianfu: '天府科四化' };
const MUTAGEN_ORDER: Record<string, number> = { 禄: 0, 权: 1, 科: 2, 忌: 3 };
const FLOW_LAYERS = ['decadal', 'yearly', 'age', 'monthly'] as const;

function ZiweiRelationsSvg({ selected }: { selected: number }) {
  const { opposite, trines } = getSanfangIndices(selected);
  const [focus, across, first, second] = [selected, opposite, ...trines].map((index) => ZIWEI_PALACE_CENTER[index]);
  if (!focus || !across || !first || !second) return null;
  return <svg className="ziwei-relation-svg pointer-events-none absolute inset-2 z-2 h-[calc(100%-1rem)] w-[calc(100%-1rem)] @max-[520px]:inset-1 @max-[520px]:h-[calc(100%-0.5rem)] @max-[520px]:w-[calc(100%-0.5rem)] @max-[520px]:opacity-35" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    <polygon className="ziwei-relation-triangle fill-primary/5 stroke-primary/60 stroke-[1.35]" points={[focus, first, second].map((point) => point.join(',')).join(' ')} />
    <line className="ziwei-relation-opposite stroke-(--secondary-strong) stroke-[1.25]" x1={focus[0]} y1={focus[1]} x2={across[0]} y2={across[1]} />
    {[focus, across, first, second].map(([x, y]) => <circle key={`${x}-${y}`} className="ziwei-relation-dot fill-card stroke-primary stroke-[1.2]" cx={x} cy={y} r={0.7} />)}
  </svg>;
}

function ZiweiChart({ bundle, method, showClassics, personLabel, degraded, subtitle, showDensityToggle = true, dailyLabel, dailySamples = [] }: {
  bundle: ZiweiBundle; method: string; showClassics: boolean; personLabel?: string; degraded?: string; subtitle?: string; showDensityToggle?: boolean;
  dailyLabel?: string; dailySamples?: ReadonlyArray<UnknownRecord>;
}) {
  const [density] = useBoardDensity();
  const simple = density === 'simple';
  const { natal, layers, decadalPeriod, rules, referenceLunar } = bundle;
  const byIndex = useMemo(() => new Map(natal.palaces.map((palace) => [palace.index, palace])), [natal.palaces]);
  const soul = natal.palaces.find((palace) => palace.name === '命宫') ?? natal.palaces.find((palace) => palace.earthlyBranch === natal.soulBranch);
  const body = natal.palaces.find((palace) => palace.isBodyPalace) ?? natal.palaces.find((palace) => palace.earthlyBranch === natal.bodyBranch);
  const origin = natal.palaces.find((palace) => palace.isOriginalPalace);
  const [selection, setSelection] = useState(soul?.index ?? natal.palaces[0].index);
  const [requestedLayer, setActiveLayer] = useState<LayerKey>('natal');
  const activeLayer = requestedLayer !== 'natal' && layers?.[requestedLayer] ? requestedLayer : 'natal';
  const [sheetOpen, setSheetOpen] = useState(false);
  const closeSheet = useCallback(() => setSheetOpen(false), []);

  const selected = byIndex.get(selection) ?? soul ?? natal.palaces[0];
  const layer = activeLayer === 'natal' ? undefined : layers?.[activeLayer];
  const { title, prefix } = LAYER_LABELS[activeLayer];
  const scope = new Map((layer?.mutagenPlacements ?? []).map((item) => [item.star, item.mutagen]));
  const { opposite, trines } = getSanfangIndices(selected.index);
  const oppositeName = byIndex.get(opposite)?.name;
  const trineNames = trines.map((index) => byIndex.get(index)?.name).filter(Boolean).join('、');
  const scopeName = layer?.palaceNames?.[selected.index];
  const ageRangeLabel = formatZiweiAgeRange(selected, activeLayer === 'decadal' ? decadalPeriod : undefined);
  const select = (index: number, openSheet = false) => {
    if (!byIndex.has(index)) return;
    setSelection(index);
    if (openSheet) setSheetOpen(true);
  };
  const layerTabs: Array<{ key: LayerKey; label: string }> = [
    { key: 'natal', label: '本命盘' },
    ...FLOW_LAYERS.flatMap((key) => {
      const item = layers?.[key];
      if (!item) return [];
      const ganzhi = `${item.heavenlyStem ?? ''}${item.earthlyBranch ?? ''}`;
      return [{ key, label: `${LAYER_LABELS[key].title}${ganzhi ? `·${ganzhi}` : ''}${key === 'age' && item.nominalAge ? `(${item.nominalAge}岁)` : ''}` }];
    }),
  ];
  const allMeta = [
    ['solar', '阳历', natal.solarDate], ['lunar', '农历', natal.lunarDate], ['chinese', '四柱', natal.chineseDate],
    ['time', '时辰', natal.time && `${natal.time}${natal.timeRange ? ` (${natal.timeRange})` : ''}`],
    ['reference', '运限参考', layer && referenceLunar],
  ];
  const meta = simple
    ? allMeta.filter(([key]) => key === 'lunar' || key === 'chinese' || key === 'time')
    : allMeta;
  const mutagens = natal.palaces.flatMap((palace) =>
    [...(palace.majorStars ?? []), ...(palace.minorStars ?? []), ...(palace.adjectiveStars ?? [])]
      .flatMap((star) => star.mutagen ? [{ star: star.name, mutagen: star.mutagen, palace }] : []),
  ).sort((a, b) => (MUTAGEN_ORDER[a.mutagen] ?? 9) - (MUTAGEN_ORDER[b.mutagen] ?? 9));
  const mainStars = selected.majorStars?.map((star) =>
    `${star.name}${star.brightness ?? ''}${star.mutagen ? `[化${star.mutagen}]` : ''}`).join('、') || '无主星（借对宫）';
  const school = rules?.mutagenSchool && SCHOOLS[rules.mutagenSchool];
  const patterns = natal.patterns ?? [];

  return <BoardShell className={showDensityToggle ? 'ziwei-board-shell' : 'ziwei-board-shell is-synastry-child'} ariaLabel="紫微斗数十二宫盘">
    <BoardHeader title={formatPersonalBoardTitle('紫微十二宫方盘', personLabel, '紫微斗数')} subtitle={subtitle}
      action={showDensityToggle ? <BoardDensityToggle /> : undefined} badges={[
      { text: degraded ?? '', tone: 'accent' }, { text: natal.fiveElementsClass ?? '', tone: 'accent' },
      { text: rules?.plateType === 'earth' ? '地盘·身宫立极' : rules?.plateType === 'human' ? '人盘·福德立极' : '' },
      { text: school ?? '' }, { text: origin ? `来因 ${origin.name}(${origin.heavenlyStem}${origin.earthlyBranch})` : '' },
    ]} />
    {layerTabs.length > 1 && (
      <BoardTabs className="ziwei-layer-tabs max-w-full" label="紫微盘层切换" active={activeLayer} onSelect={setActiveLayer}
        options={layerTabs.map(({ key: value, label }) => ({ value, label }))} />
    )}
    <div className="ziwei-board-wrap relative min-w-0 rounded-lg border border-border bg-muted p-2 @max-[520px]:p-1">
      <ZiweiRelationsSvg selected={selected.index} />
      <div className="ziwei-grid relative grid min-w-0 grid-cols-4 grid-rows-[repeat(4,minmax(8rem,auto))] gap-1.5 @max-[520px]:grid-rows-[repeat(4,minmax(5.5rem,auto))] @max-[520px]:gap-0.5">
        <div className="ziwei-center col-start-2 col-span-2 row-start-2 row-span-2 relative z-3 flex min-w-0 flex-col justify-between gap-1 rounded-md border border-border bg-card p-2 @max-[520px]:p-1">
          <div className="ziwei-center-head flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
            <span className="ziwei-center-title text-sm font-bold @max-[520px]:text-xs">{title}摘要</span>
            {natal.fiveElementsClass && <span className="ziwei-center-class wb-badge wb-badge-accent @[521px]:hidden">{natal.fiveElementsClass}</span>}
          </div>
          <div className="ziwei-center-meta grid gap-0.5 @max-[520px]:hidden">
            {meta.map(([key, label, value]) => value && <div key={key} className="ziwei-center-row flex min-w-0 flex-wrap items-baseline gap-x-1 text-xs @max-[520px]:text-[10px]" data-meta-key={key}>
              <span className="ziwei-center-label text-content-secondary">{label}</span><strong className="ziwei-center-val min-w-0 wrap-anywhere">{value}</strong>
            </div>)}
            {!!layer?.mutagenPlacements?.length && <div className="ziwei-center-scope-mutagens flex flex-wrap items-center gap-1">
              {layer.mutagenPlacements.map((entry, index) => <span key={index} className="ziwei-mutagen-badge is-scope rounded border border-current/20 bg-muted px-0.5 text-[0.85em] font-bold data-[mutagen=禄]:text-(--wuxing-mu) data-[mutagen=权]:text-(--wuxing-huo) data-[mutagen=科]:text-(--wuxing-shui) data-[mutagen=忌]:text-(--wuxing-tu)" data-mutagen={entry.mutagen}>
                {prefix}{entry.mutagen}:{entry.star}→{entry.natalPalace}
              </span>)}
            </div>}
          </div>
          <div className="flex flex-wrap items-center gap-1 @max-[520px]:text-[10px]">
            {([
              ['命主', '命宫', natal.soul, soul, natal.soulBranch], ['身主', '身宫', natal.body, body, natal.bodyBranch],
            ] as const).map(([label, query, star, palace, branch]) => <div key={query} className="flex flex-wrap gap-1">
              {star && <TermTrigger label={`${label} ${star}`} query={query} className="wb-badge" fallback={{ category: '紫微' }} />}
              {palace && <button type="button" className="wb-badge cursor-pointer hover:bg-hover" onClick={() => select(palace.index, true)}>
                {query} {branch ?? palace.earthlyBranch}
              </button>}
            </div>)}
            {origin && <span className="wb-badge @[521px]:hidden">来因 {origin.name}</span>}
          </div>
          <div className="ziwei-center-focus @[521px]:hidden border-t border-[color-mix(in_srgb,var(--border-soft)_72%,transparent)] pt-1.5 text-xs @max-[520px]:pt-1 @max-[520px]:text-[10px]">
            <div className="ziwei-center-focus-head">
              <strong className="ziwei-center-focus-name text-sm font-bold @max-[520px]:text-xs">{selected.name}{scopeName && ` / ${prefix}·${scopeName}`}（{selected.heavenlyStem}{selected.earthlyBranch}）</strong>
              {ageRangeLabel && <span className="board-chip">{ageRangeLabel}</span>}
            </div>
            <div className="ziwei-center-focus-stars text-content-secondary">主星：{mainStars}</div>
            <div className="ziwei-center-relations flex flex-wrap gap-[6px] @max-[520px]:hidden">
              <TermTrigger label={`对宫：${oppositeName ?? '—'}`} query="对宫" className="ziwei-rel-chip wb-badge" fallback={{ category: '紫微' }} />
              <TermTrigger label={`三方：${trineNames || '—'}`} query="三方四正" className="ziwei-rel-chip wb-badge" fallback={{ category: '紫微' }} />
            </div>
          </div>
        </div>
        {ZIWEI_GRID_ORDER.map((item) => {
          const palace = byIndex.get(item);
          if (!palace) return null;
          const status = item === selected.index ? 'selected' : item === opposite ? 'opposite' : trines.some((index) => index === item) ? 'sanfang' : undefined;
          return <ZiweiPalaceCell key={item} palace={palace} status={status} isMing={palace.index === soul?.index}
            layer={layer} prefix={prefix} scope={scope} simple={simple} onSelect={() => select(item, true)} />;
        })}
      </div>
    </div>
    {!simple && mutagens.length > 0 && <div className="ziwei-natal-mutagens flex flex-wrap items-center gap-2 text-xs" aria-label="生年四化总览">
      <span className="ziwei-natal-mutagens-label font-bold">生年四化</span>
      <div className="ziwei-natal-mutagens-list flex flex-wrap items-center gap-1">
        {mutagens.map((entry, index) => <button key={index} type="button" className="ziwei-natal-mutagen-btn cursor-pointer rounded-md border border-border bg-muted px-1.5 py-1 font-bold hover:bg-hover data-[mutagen=禄]:text-(--wuxing-mu) data-[mutagen=权]:text-(--wuxing-huo) data-[mutagen=科]:text-(--wuxing-shui) data-[mutagen=忌]:text-(--wuxing-tu)"
          data-mutagen={entry.mutagen} onClick={() => select(entry.palace.index, true)}>{entry.mutagen} {entry.star}·{entry.palace.name}</button>)}
      </div>
    </div>}
    <MobileDetailSheet open={sheetOpen} onClose={closeSheet} label="紫微宫位详情">
      <ZiweiPalaceDetail palace={selected} layer={layer} layerTitle={title} prefix={prefix} opposite={oppositeName}
        trines={trineNames} scope={scope} ageRangeLabel={ageRangeLabel} onSelect={select} />
    </MobileDetailSheet>
    <BoardDetailBar>
      {patterns.length > 0 && <BoardModalTrigger label="命盘经典格局" title="紫微命盘经典格局" badge={`${patterns.length}项`}
        renderContent={() => <DetailList items={patterns.map((pattern) => ({
          title: pattern.name ?? '格局', description: pattern.description,
          quote: [pattern.source, pattern.quote].filter(Boolean).join('：'),
          tone: pattern.kind === 'auspicious' ? 'good' : undefined,
        }))} />} />}
      {dailySamples.length > 0 && <BoardModalTrigger label="流日区间" title={dailyLabel || '手动流日区间'} badge={`${dailySamples.length}日`}
        renderContent={() => <DetailList items={dailySamples.map((sample) => {
          const ts = typeof sample.timestamp === 'number' ? new Date(sample.timestamp + 8 * 3600_000).toISOString().slice(0, 10) : '';
          return {
            title: `${ts} · ${String(sample.ganZhi ?? '')}`,
            description: `流日本宫：${String(sample.natalPalaceName ?? '—')}${sample.jiStar ? ` · 流日化忌：${String(sample.jiStar)}` : ''}`,
          };
        })} />} />}
      {showClassics && <BoardClassicsTrigger method={method} data={bundle} />}
    </BoardDetailBar>
  </BoardShell>;
}

function ZiweiCandidates({ unknown, method, personLabel, showClassics, showDensityToggle = true }: {
  unknown: NonNullable<ReturnType<typeof extractZiweiUnknownCandidates>>; method: string; personLabel?: string; showClassics: boolean; showDensityToggle?: boolean;
}) {
  const { candidates, isShichen } = unknown;
  const [selection, setSelection] = useState(0);
  const index = candidates[selection] ? selection : 0;
  const candidate = candidates[index];
  const degraded = candidates.length === 1 ? isShichen ? '时辰降级盘' : '单候选降级盘'
    : `${isShichen ? '时辰跨界候选' : '候选盘'} ${index + 1}/${candidates.length}`;
  const chart = <ZiweiChart key={index} bundle={candidate.bundle} method={method} showClassics={showClassics}
    showDensityToggle={showDensityToggle} personLabel={personLabel} degraded={degraded} subtitle={`${candidate.startTime}–${candidate.endTime}`} />;
  if (candidates.length === 1) return chart;
  return <div className="ziwei-unknown-board-wrap grid min-w-0 gap-3">
    <BoardTabs tabList className="ziwei-candidate-tabs max-w-full" label="紫微候选时段切换" active={index} onSelect={setSelection}
      options={candidates.map((item, value) => ({ value, label: <>{item.startTime} 命宫{item.bundle.natal.soulBranch}</> }))} />
    {chart}
  </div>;
}

export function ZiweiNatalBoard({ method, data, result, personLabel, showClassics = true, showDensityToggle = true }: BoardComponentProps & {
  personLabel?: string; showClassics?: boolean; showDensityToggle?: boolean;
}) {
  const bundle = useMemo(() => extractZiweiBundle(data) ?? extractZiweiBundle(result), [data, result]);
  const unknown = useMemo(() => bundle ? undefined : extractZiweiUnknownCandidates(data) ?? extractZiweiUnknownCandidates(result),
    [bundle, data, result]);
  const raw = useMemo(() => unwrapBoardData(data) ?? unwrapBoardData(result), [data, result]);
  const dailyRange = asRecord(raw?.dailyRange);
  const dailyLabel = typeof dailyRange?.label === 'string' ? dailyRange.label : undefined;
  const dailySamples = useMemo(() => records(raw?.dailySamples), [raw?.dailySamples]);
  if (bundle) {
    return <ZiweiChart key={`${bundle.natal.solarDate}/${bundle.natal.time}/${bundle.natal.soulBranch}`}
      bundle={bundle} personLabel={personLabel} method={method} showClassics={showClassics} showDensityToggle={showDensityToggle}
      dailyLabel={dailyLabel} dailySamples={dailySamples} />;
  }
  return unknown ? <ZiweiCandidates unknown={unknown} personLabel={personLabel} method={method}
    showClassics={showClassics} showDensityToggle={showDensityToggle} /> : null;
}

export function ZiweiBoard({ method, data, result, personName, showDensityToggle = true }: BoardComponentProps & { showDensityToggle?: boolean }) {
  return <ZiweiNatalBoard method={method} data={data} result={result} personLabel={personName} showDensityToggle={showDensityToggle} />;
}
