import * as React from 'react';
import '../shared/boards-common.css';
import './natal-east.css';
import { formatZiweiWindow } from '../../../../systems/ziwei/window';
import { shortPillarLabels } from '../../../../systems/bazi/pillar-labels';
import type { MethodData } from '../shared/method-types';
import { readTypedBoardData } from '../shared/method-types';
import { DetailSection } from '../shared/BoardLayout';
import { BoardDensityToggle, useBoardDensity } from '../shared/board-density';
import { BoardHeader, BoardMetaGrid, BoardShell } from '../shared/BoardShell';
import { asArray, asNumber, asRecord as rec, asString, records, strings, type BoardComponentProps, type UnknownRecord } from '../shared/types';
import { PEOPLE, STACK, badge, cardSection, chips, details, names, range, str, subtitle } from './SynastryLayout';

const PILLARS: Partial<Record<string, string>> = shortPillarLabels;

function coverageText(coverage?: UnknownRecord) {
  if (!coverage) return undefined;
  const describe = (key: string) => records(coverage[key]).filter((item) => asArray(item.sources).length)
    .map((item) => `${str(item.element)}(${asArray(item.sources).length}处)`).join('、');
  const good = describe('favorable'), bad = describe('unfavorable');
  return [coverage.useful && `喜${str(coverage.useful)}`, good ? `得对方${good}` : '无明显喜用补益', bad && `忌星见${bad}`].filter(Boolean).join(' · ');
}

function fortuneText(person: UnknownRecord | undefined, ziwei: boolean) {
  if (ziwei) return [['大限', rec(person?.decadal)], ['流年', rec(person?.yearly)]].flatMap(([label, value]) => {
    const layer = rec(value);
    return layer ? [`${label} ${str(layer.heavenlyStem)}${str(layer.earthlyBranch)}(${str(layer.natalPalace)})`] : [];
  }).join(' · ') || '—';
  const cycle = rec(person?.dayun);
  return `${cycle ? `${str(cycle.ganZhi)}（${str(cycle.stemTendency)}）` : str(person?.stage, '—')} · 流年${str(rec(person?.yearTendency)?.stemTendency, '—')}`;
}

export function EasternSynastry({
  data,
  result,
  ziwei,
  natalBoard: Board,
}: BoardComponentProps & {
  ziwei?: boolean;
  natalBoard: React.ComponentType<BoardComponentProps & { personLabel?: string; showClassics?: boolean; showDensityToggle?: boolean }>;
}) {
  const [density] = useBoardDensity();
  const simple = density === 'simple';
  const rawRecord = (ziwei ? readTypedBoardData<'ziwei-synastry'>({ data, result }) : readTypedBoardData<'bazi-synastry'>({ data, result })) as MethodData<'bazi-synastry'> | MethodData<'ziwei-synastry'> | undefined;
  const raw = rec(rawRecord);
  if (!raw) return null;
  const people = names(raw), [first, second] = people, comparison = rec(raw.compatibility);
  const evidence = rec(rec(raw.selected)?.evidence), fallback = rec(rec(raw.selected)?.natal), charts = rec(raw.charts);
  const windows: [string, string][] = [];
  const pendingBazi = !ziwei && !comparison && rec(raw.candidateComparison);
  const pendingRows: Array<{ title: string; range: string }> = [];
  const natal = PEOPLE.map((key, i) => {
    const chart = rec(charts?.[key]);
    if (!ziwei) {
      const selected = rec(chart?.candidate);
      const candidates = records(selected?.candidates ?? rec(raw.candidates)?.[key]);
      const index = asNumber(selected?.index);
      for (const row of candidates) {
        const start = asNumber(row.startTimestamp), end = asNumber(row.endTimestamp), zone = asNumber(row.timezone);
        if (start === undefined || end === undefined || zone === undefined) continue;
        const span = formatZiweiWindow(start, end, zone);
        const title = `${people[i]} · 候选索引 ${row.index}`;
        const pillars = rec(row.pillars);
        if (index === row.index) windows.push([title, span]);
        if (pendingBazi) pendingRows.push({ title, range: `${span} · ${Object.keys(PILLARS).map(pos => str(pillars?.[pos])).join(' ')}` });
      }
      if (candidates.length && index === undefined) windows.push([people[i], `${candidates.length} 个出生候选，尚未选定`]);
      return chart;
    }
    const unknown = rec(chart?.unknown);
    if (!unknown) return chart ?? (ziwei ? fallback?.[key] : undefined);
    const person = rec(rec(raw.input)?.[key]);
    const index = asNumber(rec(raw.selected)?.[`${key}Index`]) ?? asNumber(person?.candidateIndex);
    const rows = records(unknown.candidates);
    const row = index === undefined ? undefined : rows[index];
    const start = asNumber(row?.startTimestamp), end = asNumber(row?.endTimestamp), zone = asNumber(row?.timezone);
    windows.push([people[i], start !== undefined && end !== undefined && zone !== undefined
      ? `候选索引 ${index} · ${formatZiweiWindow(start, end, zone)}`
      : `${str(rec(unknown.source)?.solarDate)} · ${rows.length} 个出生候选，尚未选定`]);
    return fallback?.[key] ? { natal: fallback[key], rules: person?.rules } : chart;
  });
  const overlays = records(evidence?.overlays), mutagens = records(evidence?.crossMutagens);
  if (!pendingBazi && !natal.some(Boolean) && !(ziwei ? overlays.length : comparison)) return null;
  const relation = rec(comparison?.dayMasterRelation), coverage = rec(comparison?.finalUsefulGodCoverage);
  const fortune = ziwei ? rec(raw.horoscopeComparison) : rec(comparison?.fortuneComparison);
  const sync = ziwei ? rec(raw.annualSync) : rec(comparison?.annualSync), years = records(sync?.years);
  const pairs = ziwei ? overlays.filter(({ sourcePerson }) => sourcePerson === 'person1')
    : records(comparison?.comparisons).filter((item) => asArray(item.relations).length);
  const palaceCount = new Set(overlays.map(({ earthlyBranch }) => asString(earthlyBranch)).filter(Boolean)).size;
  const overlayCount = overlays.length > palaceCount ? ` · 双向 ${overlays.length} 条` : '';
  const joinNames = (describe: (key: typeof PEOPLE[number], index: number) => string) =>
    PEOPLE.map((key, i) => `${people[i]}：${describe(key, i)}`).join(' ｜ ');
  const describeYear = (row: UnknownRecord) => {
    const syncLabel = str(row.syncAssessment);
    return { title: ziwei ? `${asNumber(row.year) ?? ''} 年` : `${asNumber(row.year) ?? ''} ${str(row.yearGanZhi)}年`,
      badge: ziwei ? rec(row.yearlyOverlap)?.sameBranch === true && badge('流年同支', 'accent') : badge(syncLabel),
      range: asString(row.reason) || (asString(row.span) ? `${asString(row.span)} · ` : '') + joinNames((key) => {
        const p = rec(row[key]), spouse = strings(p?.spousePalaceRelations).join('、');
        return ziwei ? `限${str(p?.decadal, '—')} · 年${str(p?.yearly, '—')}`
          : `${p?.dayun === '童限' ? '童限' : `大运${str(p?.dayun, '—')}`}(${str(p?.yearTendency, '—')}${spouse ? `·日柱${spouse}` : ''})`;
      }) };
  };
  return <div className={STACK}>
    <BoardShell ariaLabel={ziwei ? '紫微合盘叠宫与四化摘要' : '八字合盘关系摘要'}>
      <BoardHeader title={ziwei ? '紫微斗数双盘合参' : '八字双人合盘对照'} subtitle={subtitle(result)} action={<BoardDensityToggle />} badges={[
        { text: `${first} × ${second}`, tone: 'accent' },
        ...(ziwei ? [{ text: palaceCount ? `同支叠宫 ${palaceCount} 宫${overlayCount}` : '', tone: 'good' as const }, { text: evidence ? `跨盘四化 ${mutagens.length} 项` : `候选组合 ${asNumber(rec(raw.comparison)?.total) ?? '待定'} · 未选定双盘` }]
          : strings(rec(rec(result)?.summary)?.tags).map((text) => ({ text }))),
        { text: pendingBazi ? `候选组合 ${pendingBazi.total} · 未选定双盘` : '' },
        { text: relation ? `日主：${PEOPLE.map((key) => str(relation[`${key}Stem`]) + str(relation[`${key}Element`])).join(' ↔ ')}` : '', tone: 'good' },
      ]} />
      {windows.length > 0 && <BoardMetaGrid items={windows} />}
      {pendingBazi && pendingRows.length > 0 && details('出生候选', '双方出生候选时段与四柱', String(pendingRows.length),
        cardSection('按各自排盘时区列示', pendingRows, row => row))}
      {ziwei ? chips(mutagens.slice(0, simple ? 4 : 8).map((m) => ({ className: 'wb-badge-accent',
        text: `${m.sourcePerson === 'person1' ? first : second}${str(m.star)}化${str(m.mutagen)} → 入${m.targetPerson === 'person1' ? first : second}${str(m.targetPalace)}`,
      }))) : comparison && <BoardMetaGrid items={[
        ...PEOPLE.map((key, i): [string, string] => {
          const other = PEOPLE[1 - i], otherName = people[1 - i], side = i ? 'Person2' : 'Person1';
          return relation ? [`${people[i]}视角`, `${otherName}日主为「${str(relation[`${other}As${side}TenGod`], '—')}」（${str(relation[`${key}To${i ? 'Person1' : 'Person2'}`])}）`]
            : [i ? '命主二' : '命主一', people[i]];
        }),
        [`${first}得${second}用神补益`, coverageText(rec(coverage?.person1FromPerson2))],
        [`${second}得${first}用神补益`, coverageText(rec(coverage?.person2FromPerson1))],
        ...(!simple ? [['跨盘合会成局', records(comparison?.combinations).map((r) => str(r.name) + str(r.element)).join('、') || '无跨盘三合三会成局'] as [string, string]] : []),
      ]} />}
      {!simple && fortune && <BoardMetaGrid items={[
        ['参考岁运流年', !ziwei ? [str(fortune.sharedYear) && `${fortune.sharedYear}年`, str(fortune.sharedMonth) && `${fortune.sharedMonth}月`].filter(Boolean).join(' · ') : undefined],
        ...PEOPLE.map((key, i): [string, string] => [`${people[i]}${ziwei ? '大限流年' : '大运/流年'}`, fortuneText(rec(fortune[key]), !!ziwei)]),
        ['双方大运交互', !ziwei ? records(fortune.crossDayunRelations).map((r) => str(r.name)).filter(Boolean).join('、') || '大运干支无明显刑冲合害' : undefined],
      ]} />}
      {!!(pairs.length || years.length) && details(ziwei ? '同支叠宫与流年同步' : '跨盘引动与多年同步',
        ziwei ? '紫微合盘同支叠宫对照与流年同步' : '八字双人跨盘干支引动与多年同步',
        pairs.length ? `${pairs.length}${ziwei ? '宫' : '处'}` : ziwei ? undefined : `${years.length}段`, <>
          {ziwei ? cardSection(`同支叠宫对照（共 ${pairs.length} 宫）`, pairs, (p) => ({
            title: `${str(p.earthlyBranch)}宫：${first}${str(p.sourcePalace)} ↔ ${second}${str(p.targetPalace)}`,
            range: `${first}：${strings(p.sourceMajorStars).join('·') || '无主星'} ｜ ${second}：${strings(p.targetMajorStars).join('·') || '无主星'}`,
          })) : !!pairs.length && <DetailSection title={`跨盘干支引动（${pairs.length} 处）`}>
            {chips(pairs.map((p) => ({ text: `${PEOPLE.map((key, i) => {
              const pillar = str(p[`${key}Pillar`]);
              return `${people[i]}${PILLARS[pillar] ?? pillar}(${str(p[`${key}GanZhi`])})`;
            }).join(' ↔ ')}：${records(p.relations).map((r) => str(r.name)).filter(Boolean).join('·')}` })))}
          </DetailSection>}
          {cardSection(`${ziwei ? '多年大限与流年同步' : '多年大运流年同步'}（${range(sync)}）`, years, describeYear)}
        </>)}
    </BoardShell>
    {natal.map((chart, i) => <Board key={PEOPLE[i]} method={ziwei ? 'ziwei' : 'bazi'} data={chart} result={undefined}
      personLabel={people[i]} showClassics={false} showDensityToggle={false} />)}
  </div>;
}
