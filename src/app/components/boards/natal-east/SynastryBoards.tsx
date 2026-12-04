import '../shared/boards-common.css';
import './natal-east.css';
import { shortPillarLabels } from '../../../../systems/bazi/pillar-labels';
import { DetailSection } from '../shared/BoardLayout';
import { BoardHeader, BoardMetaGrid, BoardShell } from '../shared/BoardShell';
import { asArray, asNumber, asRecord as rec, asString, unwrapBoardData, records, strings, type BoardComponentProps, type UnknownRecord } from '../shared/types';
import { BaziNatalBoard } from './BaziBoard';
import { ZiweiNatalBoard } from './ZiweiBoard';

import { ChartPreview } from '../astro/AstrolabeSynastryBoard';
import { PEOPLE, STACK, badge, cardSection, chips, details, names, range, str, subtitle } from './SynastryLayout';

export { AstrolabeSynastryBoard } from '../astro/AstrolabeSynastryBoard';

const PILLARS: Partial<Record<string, string>> = shortPillarLabels;
const ALL = ['year', 'month', 'day', 'hour'], CORE = ['month', 'day', 'hour'];
const THEMES = [
  ['命局总纲', ALL, ['命宫', '福德', '迁移']], ['性情与能力', CORE, ['命宫', '福德']],
  ['事业与发展', CORE, ['官禄', '命宫', '迁移', '财帛']], ['财帛与资源', CORE, ['财帛', '田宅', '官禄']],
  ['感情与关系', ['day', 'hour'], ['夫妻', '福德', '命宫']], ['家庭与六亲', ALL, ['父母', '兄弟', '子女', '田宅']],
  ['身心与健康', CORE, ['疾厄', '福德', '命宫']], ['迁移与环境', ['year', 'month', 'day'], ['迁移', '田宅', '官禄']],
  ['内在状态', CORE, ['福德', '命宫']], ['大运与流年', ALL, ['命宫', '官禄', '财帛']],
] as const;
export function BaziZiweiBoard({ method, data, result }: BoardComponentProps) {
  const raw = unwrapBoardData(data ?? result);
  if (!raw) return null;
  const charts = rec(raw.charts), corroboration = rec(raw.corroboration), balance = rec(corroboration?.crossSystemBalance);
  const sha = rec(corroboration?.shaYao), gui = rec(corroboration?.guiRen);
  const judgments = [asString(sha?.judgment), asString(gui?.judgment)];
  const points = strings(corroboration?.corroborationPoints).filter((item) => !judgments.includes(item));
  const themes = records(raw.themes);
  const comparisons = themes.length ? themes : THEMES.map(([label, pillars, palaces]) => ({ label, pillars, palaces }));
  const signals = (['resonances', 'tensions'] as const).flatMap((key) => records(balance?.[key]).map((item) => ({
    tone: key === 'resonances' ? 'good' as const : 'bad' as const,
    title: `${key === 'resonances' ? '同向' : '张力'} · ${str(item.topic)}`,
    description: `八字：${str(item.baziSignal, '—')} ｜ 紫微：${str(item.ziweiSignal, '—')}`, quote: asString(item.condition),
  })));
  return <div className={STACK}>
    {(corroboration || themes.length > 0) && <BoardShell ariaLabel="八字与紫微斗数合参互证摘要">
      <BoardHeader title="八字 · 紫微斗数双盘合参互证" subtitle={asString(corroboration?.summary)} badges={[
        { text: '星平合参', tone: 'accent' },
        { text: sha ? sha.isHarmonized ? '煞刃相济' : '刚柔观察' : '', tone: sha?.isHarmonized ? 'good' : 'neutral' },
        { text: gui ? gui.isDoubleBlessed ? '贵星并见' : '贵人观察' : '', tone: gui?.isDoubleBlessed ? 'good' : 'neutral' },
      ]} />
      <BoardMetaGrid items={[[ '煞曜与羊刃互证', judgments[0]], ['贵人与吉辅互证', judgments[1]]]} />
      {details('十维主题对照与互证要点', '八字紫微十维生命主题与互证要点', `${comparisons.length}维`, <>
        {!!points.length && <p className="wb-note-box">跨体系互证要点：{points.join('；')}</p>}
        <DetailSection title={`同向共振与制衡张力（${signals.length} 项）`} items={signals} />
        {cardSection(`十维生命主题对照（${comparisons.length} 维）`, comparisons, (t) => ({
          title: str(t.label, '主题'), compact: true,
          range: `八字：${strings(t.pillars).map((key) => PILLARS[key] ?? key).join('/') || '全盘'} ｜ 紫微：${strings(t.palaces).join('·') || '—'}`,
        }))}
      </>)}
    </BoardShell>}
    <BaziNatalBoard method={method} data={charts?.bazi ?? raw} result={result} />
    <ZiweiNatalBoard method="ziwei" data={charts?.ziwei ?? raw} result={result} showClassics={false} />
  </div>;
}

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

function EasternSynastry({ data, result, ziwei }: BoardComponentProps & { ziwei?: boolean }) {
  const raw = unwrapBoardData(data ?? result);
  if (!raw) return null;
  const people = names(raw), [first, second] = people, comparison = rec(raw.compatibility);
  const evidence = rec(rec(raw.selected)?.evidence), fallback = rec(rec(raw.selected)?.natal), charts = rec(raw.charts);
  const natal = PEOPLE.map((key) => charts?.[key] ?? (ziwei ? fallback?.[key] : undefined));
  const overlays = records(evidence?.overlays), mutagens = records(evidence?.crossMutagens);
  if (!natal.some(Boolean) && !(ziwei ? overlays.length : comparison)) return null;
  const relation = rec(comparison?.dayMasterRelation), coverage = rec(comparison?.finalUsefulGodCoverage);
  const fortune = ziwei ? rec(raw.horoscopeComparison) : rec(comparison?.fortuneComparison);
  const sync = ziwei ? rec(raw.annualSync) : rec(comparison?.annualSync), years = records(sync?.years);
  const pairs = ziwei ? overlays.filter(({ sourcePerson }) => sourcePerson === 'person1')
    : records(comparison?.comparisons).filter((item) => asArray(item.relations).length);
  const Board = ziwei ? ZiweiNatalBoard : BaziNatalBoard;
  const joinNames = (describe: (key: typeof PEOPLE[number], index: number) => string) =>
    PEOPLE.map((key, i) => `${people[i]}：${describe(key, i)}`).join(' ｜ ');
  const describeYear = (row: UnknownRecord) => {
    const syncLabel = str(row.syncAssessment);
    return { title: ziwei ? `${asNumber(row.year) ?? ''} 年` : `${asNumber(row.year) ?? ''} ${str(row.yearGanZhi)}年`,
      badge: ziwei ? rec(row.yearlyOverlap)?.sameBranch === true && badge('流年同支', 'accent') : badge(syncLabel),
      range: (ziwei && asString(row.reason)) || joinNames((key) => {
        const p = rec(row[key]), spouse = strings(p?.spousePalaceRelations).join('、');
        return ziwei ? `限${str(p?.decadal, '—')} · 年${str(p?.yearly, '—')}`
          : `运${str(p?.dayun, '—')}(${str(p?.yearTendency, '—')}${spouse ? `·日支${spouse}` : ''})`;
      }) };
  };
  return <div className={STACK}>
    <BoardShell ariaLabel={ziwei ? '紫微合盘叠宫与四化摘要' : '八字合盘关系摘要'}>
      <BoardHeader title={ziwei ? '紫微斗数双盘合参' : '八字双人合盘对照'} subtitle={subtitle(result)} badges={[
        { text: `${first} × ${second}`, tone: 'accent' },
        ...(ziwei ? [{ text: `同支叠宫 ${overlays.length} 组`, tone: 'good' as const }, { text: `跨盘四化 ${mutagens.length} 项` }]
          : strings(rec(rec(result)?.summary)?.tags).map((text) => ({ text }))),
        { text: relation ? `日主：${PEOPLE.map((key) => str(relation[`${key}Stem`]) + str(relation[`${key}Element`])).join(' ↔ ')}` : '', tone: 'good' },
      ]} />
      {ziwei ? chips(mutagens.slice(0, 8).map((m) => ({ className: 'wb-badge-accent',
        text: `${m.sourcePerson === 'person1' ? first : second}${str(m.star)}化${str(m.mutagen)} → 入${m.targetPerson === 'person1' ? first : second}${str(m.targetPalace)}`,
      }))) : <BoardMetaGrid items={[
        ...PEOPLE.map((key, i): [string, string] => {
          const other = PEOPLE[1 - i], otherName = people[1 - i], side = i ? 'Person2' : 'Person1';
          return relation ? [`${people[i]}视角`, `${otherName}日主为「${str(relation[`${other}As${side}TenGod`], '—')}」（${str(relation[`${key}To${i ? 'Person1' : 'Person2'}`])}）`]
            : [i ? '命主二' : '命主一', people[i]];
        }),
        [`${first}得${second}用神补益`, coverageText(rec(coverage?.person1FromPerson2))],
        [`${second}得${first}用神补益`, coverageText(rec(coverage?.person2FromPerson1))],
        ['跨盘合会成局', records(comparison?.combinations).map((r) => str(r.name) + str(r.element)).join('、') || '无跨盘三合三会成局'],
      ]} />}
      {fortune && <BoardMetaGrid items={[
        ['参考岁运流年', !ziwei ? [str(fortune.sharedYear) && `${fortune.sharedYear}年`, str(fortune.sharedMonth) && `${fortune.sharedMonth}月`].filter(Boolean).join(' · ') : undefined],
        ...PEOPLE.map((key, i): [string, string] => [`${people[i]}${ziwei ? '大限流年' : '大运/流年'}`, fortuneText(rec(fortune[key]), !!ziwei)]),
        ['双方大运交互', !ziwei ? records(fortune.crossDayunRelations).map((r) => str(r.name)).filter(Boolean).join('、') || '大运干支无明显刑冲合害' : undefined],
      ]} />}
      {!!(pairs.length || years.length) && details(ziwei ? '同支叠宫与流年同步' : '跨盘引动与多年同步',
        ziwei ? '紫微合盘同支叠宫对照与流年同步' : '八字双人跨盘干支引动与多年同步',
        pairs.length ? `${pairs.length}${ziwei ? '宫' : '处'}` : ziwei ? undefined : `${years.length}年`, <>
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
      personLabel={people[i]} showClassics={false} />)}
  </div>;
}

export function BaziSynastryBoard(props: BoardComponentProps) {
  return <EasternSynastry {...props} />;
}

export function ZiweiSynastryBoard(props: BoardComponentProps) {
  return <EasternSynastry {...props} ziwei />;
}

export function InstantBoard({ data, result }: BoardComponentProps) {
  const raw = unwrapBoardData(data ?? result);
  if (!raw) return null;
  const { bazi, ziwei, astrolabe, qizheng } = raw, basis = rec(raw.basis), chart = rec(bazi);
  if (!bazi && !ziwei && !astrolabe && !qizheng) return null;
  const payload = chart && basis ? { ...chart, basis: {
    ...basis, precision: 'instant', utcTimestamp: Date.parse(str(basis.utcDateTime)),
    calculationClock: chart.calculationClock, trueSolar: chart.trueSolar, timeStandard: rec(raw.input)?.timeStandard,
  } } : bazi;
  return <div className={STACK}>
    <BaziNatalBoard method="bazi" data={payload} result={undefined} showClassics={false} />
    <ZiweiNatalBoard method="ziwei" data={ziwei} result={undefined} showClassics={false} />
    {!!astrolabe && <ChartPreview method="astrolabe" data={astrolabe} />}
    {!!qizheng && <ChartPreview method="qizheng" data={qizheng} />}
  </div>;
}
