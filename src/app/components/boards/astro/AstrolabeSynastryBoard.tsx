import { WesternClockNote } from './WesternClockNote';
import { formatDerivedInstant, formatSkyInstant, jointSkyInstant } from '../../../../systems/shared/sky-clock';
import { lazy, Suspense, useState } from 'react';
import { annualContactLabel, annualWindowText, selectAnnualSyncAspects } from '../../../../systems/astrolabe/annual-sync';
import { WorkspaceSkeleton } from '../../WorkspaceSkeleton';
import { BoardTabs, DetailSection } from '../shared/BoardLayout';
import { BoardDensityToggle, useBoardDensity } from '../shared/board-density';
import { BoardHeader, BoardMetaGrid, BoardShell, type BoardBadgeItem } from '../shared/BoardShell';
import type { MethodData } from '../shared/method-types';
import { asArray, asNumber, asRecord as rec, asString, records, strings, type BoardComponentProps, type UnknownRecord } from '../shared/types';
import { savedSkyLabel, readTypedAstroBoardData } from './board-utils';
import { PEOPLE, STACK, badge, cardSection, chips, details, names, range, str, subtitle } from '../natal-east/SynastryLayout';

const AstrolabeBoard = lazy(() => import('./AstrolabeBoard').then(({ AstrolabeBoard }) => ({ default: AstrolabeBoard })));
const QizhengBoard = lazy(() => import('./QizhengBoard').then(({ QizhengBoard }) => ({ default: QizhengBoard })));

type View = { id: string; label: string; charts: Array<{ data: unknown; label: string }> };

function AstroChartViews({ views }: { views: View[] }) {
  const [active, setActive] = useState('compare');
  const current = views.find(({ id }) => id === active) ?? views[0];
  const charts = <div className={STACK}>{current.charts.map(({ data, label }, index) =>
    <ChartPreview key={`${current.id}-${index}`} method="astrolabe" data={data} personName={label} showDensityToggle={false} />)}</div>;
  return views.length === 1 ? charts : <div className={STACK}>
    <BoardTabs tabList label="星盘合盘视图" active={current.id} onSelect={setActive}
      options={views.map(({ id: value, label }) => ({ value, label }))} />
    {charts}
  </div>;
}

export function ChartPreview({ method, data, personName, showDensityToggle = true }: {
  method: 'astrolabe' | 'qizheng'; data: unknown; personName?: string; showDensityToggle?: boolean;
}) {
  const Board = method === 'astrolabe' ? AstrolabeBoard : QizhengBoard;
  return <Suspense fallback={<WorkspaceSkeleton variant="studio" />}>
    <Board method={method} data={data} result={data} personName={personName} showDensityToggle={showDensityToggle} />
  </Suspense>;
}

type AstrolabeSynastryData = MethodData<'astrolabe-synastry'>;
type AstrolabeDerivedChart = AstrolabeSynastryData['composite'];

function derivedText(chart?: AstrolabeDerivedChart | UnknownRecord | null) {
  const recChart = rec(chart);
  if (!recChart) return;
  const asc = asString(rec(recChart.ascendant)?.sign), points = records(recChart.points);
  const at = asString(recChart.utcDateTime);
  return [at && savedSkyLabel(() => formatDerivedInstant(at)), asc && `升${asc}`, ...['sun', 'moon', 'venus'].map((id, i) => {
    const p = points.find((row) => row.id === id);
    return p && `${'日月金'[i]}${str(p.sign)}${asNumber(p.house) ? p.house + '宫' : ''}`;
  })].filter(Boolean).join(' · ');
}

const transitText = (p: UnknownRecord) => str(p.transitName) + str(p.label) + str(p.natalName);

function AstrolabeSynastrySummary({
  aspects, receptions, overlays, transits, extras, first, second, overlayText, aspectTag,
}: {
  aspects: UnknownRecord[];
  receptions: UnknownRecord[];
  overlays: UnknownRecord[];
  transits: UnknownRecord | undefined;
  extras: ReadonlyArray<readonly [string, string, AstrolabeDerivedChart | UnknownRecord | null | undefined, string?]>;
  first: string;
  second: string;
  overlayText: (r: UnknownRecord) => string;
  aspectTag: (r: UnknownRecord) => { text: string; className: string };
}) {
  const [density] = useBoardDensity();
  const simple = density === 'simple';
  return <>
    {chips(aspects.slice(0, simple ? 4 : 6).map(aspectTag))}
    <BoardMetaGrid items={[
      ['互容与接纳', receptions.slice(0, 5).map((r) => r.type === 'mutual'
        ? `${str(r.person1Name)}(${str(r.sign1)}) ⇄ ${str(r.person2Name)}(${str(r.sign2)}) 互容`
        : `${str(r.person1Name)} ${str(r.aspect)} ${str(r.person2Name)}（接纳）`).join('；')],
      ['主要落宫叠入', overlays.filter((r) => ['sun', 'moon', 'venus', 'mars'].includes(str(r.point))).slice(0, 8).map(overlayText).join(' · ')],
      ...(!simple ? extras.slice(1).map(([, label, chart]): [string, string | undefined] => [label, derivedText(chart)]) : []),
      ...(!simple ? ['toPerson1', 'toPerson2'].map((key, i): [string, string | undefined] => [
        `${i ? second : first}行运引动（最多列5条）`, transits && (records(transits[key]).slice(0, 5).map(transitText).join(' · ') || '当前无容许度内行运相位'),
      ]) : []),
    ]} />
  </>;
}

export function AstrolabeSynastryBoard({ method, data, result }: BoardComponentProps) {
  const typed = readTypedAstroBoardData<'astrolabe-synastry'>({ method, data, result });
  const raw = rec(typed);
  if (!typed || !raw) return null;
  const [first, second] = names(raw), natal = rec(raw.charts), marks = rec(raw.marks);
  const aspects = records(raw.aspects), receptions = records(raw.receptions), overlays = records(raw.overlays);
  const transits = rec(raw.transits), sync = rec(raw.annualSync), years = records(sync?.years);
  const composite = rec(raw.composite), davison = rec(raw.davison), marker1 = rec(marks?.person1ToPerson2), marker2 = rec(marks?.person2ToPerson1);
  const mark1Label = `${first}对${second}马盘`, mark2Label = `${second}对${first}马盘`;
  const extras = [
    ['composite', '组合中点盘', composite && asArray(composite.points).length &&
      (asArray(composite.houses).length || composite.axisStatus === 'degenerate') ? { ...composite, houseSystem: str(composite.houseSystem, 'equal') } : undefined, '中点组合盘'],
    ['davison', '时空盘 (Davison)', davison], ['marks12', mark1Label, marker1], ['marks21', mark2Label, marker2],
  ] as const;
  const views: View[] = [
    { id: 'compare', label: '比较盘与本命', charts: PEOPLE.map((key, i) => ({ data: natal?.[key], label: i ? second : first })) },
    ...extras.map(([id, label, chart, name]) => ({ id, label, charts: [{ data: chart, label: name ?? label }] })),
  ].map((view) => ({ ...view, charts: view.charts.filter((chart) => chart.data) })).filter((view) => view.charts.length);
  if (!views.length && !aspects.length) return null;
  const count = asNumber(rec(raw.counts)?.matchedAspects) ?? aspects.length;
  const overlayText = (r: UnknownRecord) => `${r.visitor === 'person1' ? first : second}${str(r.pointName)} → 入${r.owner === 'person1' ? first : second}第${asNumber(r.house) ?? ''}宫`;
  const aspectTag = (r: UnknownRecord) => ({
    text: `${first}${str(r.person1Name)} ${str(r.label)} ${second}${str(r.person2Name)}`,
    className: ['拱相', '六合', '合相'].includes(str(r.label)) ? 'wb-badge-good' : 'wb-badge-warn',
  });
  const scores = rec(raw.scores);
  const patterns = strings(composite?.patterns);
  const badges: BoardBadgeItem[] = [
    { text: `${first} × ${second}`, tone: 'accent' }, { text: `跨盘相位 ${count} 条`, tone: 'good' },
    { text: count > aspects.length ? `明细返回 ${aspects.length} 条` : '' },
    { text: `互容与接纳 ${receptions.length} 条` }, { text: composite ? '含中点组合盘' : '', tone: 'accent' },
    { text: davison ? '含时空盘' : '', tone: 'good' }, { text: marks ? '含双马盘' : '', tone: 'accent' },
  ];
  const synastryTitle = first !== '命主一' || second !== '命主二'
    ? `${first} × ${second} 的西洋星盘合盘`
    : '西洋星盘双人合盘';
  return <div className={STACK}>
    <BoardShell ariaLabel="星盘合盘跨盘相位摘要">
      <BoardHeader title={synastryTitle} subtitle={subtitle(result)} action={<BoardDensityToggle />} badges={badges} />
      <WesternClockNote />
      {PEOPLE.flatMap((key, i) => strings(typed.charts?.[key]?.basis?.solarProjection).map(text =>
        <p className="wb-note-box" key={key + text}>{i ? second : first} · {text}</p>))}
      {typed.input?.person1 && typed.input?.person2 && <BoardMetaGrid items={[
        ...PEOPLE.map((key, i): [string, string | undefined] => [
          (i ? second : first) + '出生', savedSkyLabel(() => {
            const iso = typed.charts?.[key]?.basis?.utcDateTime;
            return iso && formatSkyInstant(iso, typed.input[key]);
          }),
        ]),
        ['双人行运参考', savedSkyLabel(() => typed.transits?.referenceTime
          && jointSkyInstant(typed.transits.referenceTime, typed.input.person1, typed.input.person2, [first, second]))],
      ]} />}
      {scores && <BoardMetaGrid items={[
        ['全量相位与互容规则评分', `综合 ${scores.overall}/100 · 情感共鸣 ${scores.emotion} · 沟通默契 ${scores.communication} · 长期稳定 ${scores.stability}`],
        ['组合盘核心格局', patterns.join('；')],
      ]} />}
      <AstrolabeSynastrySummary aspects={aspects} receptions={receptions} overlays={overlays} transits={transits}
        extras={extras} first={first} second={second} overlayText={overlayText} aspectTag={aspectTag} />
      {(aspects.length > 6 || overlays.length > 8 || years.length > 0) && details('相位明细、落宫与多年同步',
        '星盘合盘相位明细、叠宫与多年行运同步', `${aspects.length}相`, <>
          {!!aspects.length && <DetailSection title={`跨盘相位（返回 ${aspects.length}/${count} 条）`}>{chips(aspects.map(aspectTag))}</DetailSection>}
          {!!overlays.length && <DetailSection title={`全部落宫叠入（共 ${overlays.length} 条）`}>{chips(overlays.map((r) => ({ text: overlayText(r) })))}</DetailSection>}
          {sync && <p>{str(sync.limitation)}</p>}
          {cardSection(`多年外行星行运同步（北京时间 · ${range(sync)}）`, years, (r) => {
            const shared = strings(r.sharedBodies);
            const windows = typed.annualSync?.years.find(y => y.year === r.year)?.windows;
            const format = (value: unknown) => {
              const all = records(value), shown = selectAnnualSyncAspects(all, shared, 3);
              return (shown.map(annualContactLabel).join('、') || '无') + (shown.length < all.length ? `（列${shown.length}/${all.length}）` : '');
            };
            return { title: `${asNumber(r.year) ?? ''} 年`, badge: shared.length ? badge(`共引：${shared.join('、')}`, 'accent') : undefined,
              range: r.validFrom === null ? '双方尚未均出生，不计算同步。' : `${first}：${format(r.toPerson1)} ｜ ${second}：${format(r.toPerson2)}。${annualWindowText(windows ?? [])}` };
          })}
        </>)}
    </BoardShell>
    {!!views.length && <AstroChartViews views={views} />}
  </div>;
}
