import { cn } from '../../../../lib/utils';
import { formatHuangjiTableLabel } from '../../../../systems/prompt-format';
import type { MethodData } from '../shared/method-types';
import { BadgeList, DetailList, PalaceGrid, TagList } from '../shared/BoardLayout';
import { BoardHeader, BoardMetaGrid, BoardSection } from '../shared/BoardShell';
import { BoardModalTrigger, MobileDetailSheet, useDetailSelection, TermChipsBar } from '../shared/BoardPrimitives';
import { asArray, asNumber, asRecord, asString, strings, records, type BoardComponentProps, type UnknownRecord } from '../shared/types';
import { TRIGRAM_LINES, YaoBars } from './HexagramSvg';
import { TraditionalBoardShell, typedTraditionalChart, type SingleMethodData } from './TraditionalBoardShell';

type TaiyiData = SingleMethodData<'taiyi'>;
type HuangjiData = SingleMethodData<'huangji-jingshi'>;
type TaiyiChartInner = TaiyiData['chart'];
type TaiyiRelationItem = {
  kind?: string;
  relation?: string;
  left?: string;
  leftPalace?: number;
  right?: string;
  rightPalace?: number;
};

const slots = [
  [9, '巽', '☴', '东南'], [2, '离', '☲', '南'], [7, '坤', '☷', '西南'],
  [4, '震', '☳', '东'], [5, '中', '☯', '中宫'], [6, '兑', '☱', '西'],
  [3, '艮', '☶', '东北'], [8, '坎', '☵', '北'], [1, '乾', '☰', '西北'],
] as const;

function TaiyiRelations({ relations }: { relations: readonly TaiyiRelationItem[] }) {
  return relations.length ? <BadgeList tagClassName="wb-badge-warn"
    tags={relations.map((rel) => ({
      text: `${asString(rel?.kind) ?? asString(rel?.relation) ?? ''}：${asString(rel?.left) ?? ''}(${asNumber(rel?.leftPalace) ?? ''}宫) ${asString(rel?.relation) ?? ''} ${asString(rel?.right) ?? ''}(${asNumber(rel?.rightPalace) ?? ''}宫)`,
    }))} /> : null;
}

function TaiyiChart({ data }: { data: TaiyiData }) {
  const { selected: selection, select, open, close } = useDetailSelection<number>();
  const chart = (asRecord(data)?.chart ? data.chart : data) as TaiyiChartInner;
  const main = asNumber(chart?.taiyiPalace);
  if (main === undefined && asNumber(chart?.lordCount) === undefined) return null;
  const conditions = chart?.conditions;
  const gates = conditions?.threeGates;
  const byPalace = asRecord(gates?.gateByPalace);
  const direct = asString(gates?.directGate);
  const five = conditions?.fiveGenerals;
  const harmony = conditions?.yinYangHarmony;
  const hostGuest = five?.hostGuestElementRelation;
  const relations = Array.isArray(five?.relations) ? five.relations : [];
  const gods = Array.isArray(chart?.sixteenGods) ? chart.sixteenGods : [];
  const natures = chart?.countNatures;
  const tactic = asString(chart?.tacticGuidance);
  const accumulated = asNumber(chart?.accumulatedValue);
  const entry = asNumber(chart?.entryYears);
  const bureau = asNumber(chart?.bureau);
  const ev = chart?.evidenceAnalysis;
  const rawJudgments = ('judgments' in data ? data.judgments : undefined) ?? asRecord(chart)?.judgments;
  const judgments = asArray(rawJudgments).flatMap((item) =>
    asString(item) ?? asString(asRecord(item)?.summary) ?? asString(asRecord(item)?.text) ?? []);
  const evidence = [...judgments.map((description) => ({ description })),
    ...strings(ev?.primaryFacts).map((description) => ({ description, tone: 'good' as const })),
    ...strings(ev?.counterEvidence).map((description) => ({ description: `限制：${description}`, tone: 'bad' as const }))];
  const roleMarkers = [
    ['太乙', 'accent', chart?.taiyiPalace, chart?.taiyiPosition],
    ['文昌', 'good', chart?.wenChangPalace, chart?.wenChangPosition],
    ['始击', 'warn', chart?.shiJiPalace, chart?.shiJiPosition],
    ['计神', 'neutral', chart?.jiShenPalace, chart?.jiShenPosition],
  ] as const;
  const generalMarkers = [
    ['主大将', 'good', chart?.lordGeneral],
    ['主参将', 'neutral', chart?.lordAssistant],
    ['客大将', 'warn', chart?.guestGeneral],
    ['客参将', 'neutral', chart?.guestAssistant],
    ['定大将', 'neutral', chart?.setGeneral],
    ['定参将', 'neutral', chart?.setAssistant],
  ] as const;
  const markers = [
    ...roleMarkers.map(([name, tone, palace, position]) => ({
      palace: asNumber(palace), tone, label: `${name}(${asString(position) ?? ''})`,
    })),
    ...generalMarkers.map(([label, tone, palace]) => ({ palace: asNumber(palace), label, tone })),
  ];
  const tags = (palace: number) => markers.filter((marker) => marker.palace === palace)
    .map(({ label, tone }) => ({ key: label, text: label, className: `wb-badge-${tone}` }));
  const gate = (palace: number) => {
    const value = asString(byPalace?.[palace]);
    return value === direct && value ? `${value}（直门）` : value;
  };
  const [active, gua, symbol, direction] = slots.find(([palace]) => palace === (selection ?? main)) ?? slots[4];
  const activeTags = tags(active);
  const launch = five ? five.launched === true ? '五将发' : '五将不发' : '';
  const relation = asString(hostGuest?.relation);
  const counts = [
    ['主', chart?.lordCount, natures?.lord],
    ['客', chart?.guestCount, natures?.guest],
    ['定', chart?.setCount, natures?.set],
  ] as const;
  const annualYear = chart?.scope === 'year' ? asNumber(chart.year) : undefined;
  return <>
    <BoardHeader title="太乙神数九宫盘" subtitle={[chart?.ganZhi, annualYear === undefined ? chart?.dateTime : `公历${annualYear}年`].map(asString).filter(Boolean).join(' · ')}
      badges={[
      { text: asString(chart?.yinYang) ?? '' }, { text: bureau === undefined ? '' : `${bureau}局`, tone: 'accent' },
      { text: main === undefined ? '' : `太乙${main}宫(${asString(chart?.taiyiPosition) ?? ''})`, tone: 'accent' },
      { text: asString(gates?.status) ?? '', tone: gates?.complete === true ? 'good' : 'warn' },
      { text: launch, tone: five?.launched === true ? 'good' : 'warn' },
    ]} />
    <BoardMetaGrid items={[
      ['主算 / 客算 / 定算', counts.flatMap(([label, rawCount, rawNature]) => {
        const count = asNumber(rawCount);
        const nature = asString(rawNature);
        return count === undefined ? [] : [`${label}${count}${nature ? `(${nature})` : ''}`];
      }).join(' · ')],
      ['门将条件', [asString(gates?.status), launch, harmony && (harmony.matched === true ? '阴阳和' : '阴阳不和'),
        relation && relation !== '未判定' && [relation, asString(hostGuest?.dayNayin)].filter(Boolean).join(' · ')].filter(Boolean).join(' · ')],
      ['天目直门', (Array.isArray(gates?.roles) ? gates.roles : []).map((item) => `${asString(item?.role) ?? ''}(${asString(item?.position) ?? ''}·${asString(item?.gate) ?? ''})`).join(' · ')],
    ]} />
    <TermChipsBar items={['太乙主客算', '五行生克', '旺相休囚死']} category="通论" />
    <PalaceGrid className="ty-nine-grid grid w-full grid-cols-3 gap-1.5" aria-label="太乙神数九宫格"
      slots={slots} slotKey={([palace]) => palace} active={active}
      onSelect={([palace]) => select(palace)}
      describe={([palace, name, sym, dir]) => ({
        className: cn('ty-palace flex min-h-20 min-w-0 cursor-pointer flex-col gap-1 rounded-lg border border-border bg-muted p-1.5 text-left text-xs @[520px]:p-2.5',
          'hover:border-primary aria-pressed:border-primary aria-pressed:bg-ring-soft aria-pressed:ring-1 aria-pressed:ring-primary',
          palace === main && 'border-primary/60', palace === 5 && 'bg-ring-soft/50'),
        content: <><strong>{sym}{palace}宫·{name}{dir}</strong><small>{gate(palace)}</small>
          <BadgeList tagClassName="@max-[520px]:px-1 @max-[520px]:text-[0.65rem]" tags={tags(palace)} /></>,
      })} />
    <MobileDetailSheet open={open} onClose={close} label="太乙宫位详情">
      <div className="ty-detail-card grid gap-2 rounded-xl border border-border bg-muted p-3">
        <strong>{symbol} {active}宫 · {gua}（{direction}）{active === main && ' · 太乙所在'}</strong>
        <BoardMetaGrid items={[
          ['八门', gate(active) ?? (active === 5 ? '中宫寄位' : '—')], ['宫位卦象', `${gua}宫 · ${direction}`],
          ['驻守神将', activeTags.map(({ text }) => text).join('、') || '无主客神将驻守'],
        ]} />
        <TaiyiRelations relations={relations.filter((item) => asNumber(item.leftPalace) === active || asNumber(item.rightPalace) === active)} />
        {tactic && active === main && <p className="wb-note-box">{tactic}</p>}
      </div>
    </MobileDetailSheet>
    {!!gods.length && <BoardSection title="十六神方位"><TagList className="grid grid-cols-4 gap-1 @[520px]:grid-cols-8"
      tagClassName="rounded border border-border bg-muted p-1 text-center text-xs" tags={gods.map((god) => {
        const branch = asString(god?.branch);
        const hits = roleMarkers.filter(([, , , position]) => branch && position === branch).map(([name]) => name);
        return { text: [branch, asString(god?.god), hits.join('/')].filter(Boolean).join(' · '), className: hits.length ? 'border-primary text-primary-strong' : undefined };
      })} /></BoardSection>}
    <TaiyiRelations relations={relations} />
    {(accumulated !== undefined || entry !== undefined || tactic || evidence.length) ? <BoardModalTrigger label="积数推演与断语核验"
      title="太乙积数推演与格局断语" badge={evidence.length ? `${evidence.length}项` : undefined} renderContent={() => <>
        <BoardMetaGrid items={[[asString(chart?.accumulatedLabel) ?? '积数', accumulated?.toString()], ['入纪元', entry === undefined ? undefined : `${entry}年`]]} />
        {tactic && <p className="wb-note-box">{tactic}</p>}<DetailList items={evidence} />
      </>} /> : null}
  </>;
}

function HuangjiHexCard({ label, node, annual }: { label: string; node?: UnknownRecord; annual?: boolean }) {
  if (!node) return null;
  const hex = asRecord(node.hexagram) ?? node;
  const up = asString(hex.upper) ?? '';
  const low = asString(hex.lower) ?? '';
  const upper = TRIGRAM_LINES.get(up);
  const lower = TRIGRAM_LINES.get(low);
  const changed = asNumber(node.changedLine);
  const from = asString(node.derivedFrom);
  const start = asNumber(node.startYear);
  const end = asNumber(node.endYear);
  const range = annual ? [asNumber(node.year), asString(node.ganzhi)].filter((value) => value !== undefined).join(' ')
    : start !== undefined && end !== undefined ? `${start}~${end}` : undefined;
  return <article className={cn('grid gap-1 rounded-lg border border-border bg-muted p-2 text-xs', annual && 'border-primary bg-ring-soft')}>
    <div className="flex justify-between gap-1"><b>{label}</b><small>{range}</small></div>
    <div className="flex items-center gap-2">
      {upper && lower ? <svg viewBox="0 0 64 46" width={56} height={40} className="shrink-0" aria-hidden="true">
        {[...lower, ...upper].map((yang, index) => <YaoBars key={index} yang={yang} y={40 - index * 7} variant="huangji"
          className={changed === index + 1 ? 'fill-primary' : 'fill-current'} />)}
      </svg> : <span className="text-2xl">{asString(hex.symbol)}</span>}
      <div className="grid"><strong>{asString(hex.name) ?? asString(hex.shortName) ?? '—'}</strong>{up && low && <small>{up}上{low}下</small>}</div>
    </div>
    <small>{from && changed !== undefined ? `自${from}第${changed}爻变` : asString(hex.judgment)}</small>
  </article>;
}

function HuangjiReference({ reference }: { reference: UnknownRecord }) {
  const table = asString(reference.table) ?? '';
  const shi = asNumber(reference.shiIndex);
  const rows = records(reference.rows);
  const body = asRecord(reference.bodyCounts);
  const sound = !rows.length && table === 'sound-rhythm';
  const branchNote = asString(reference.sourceBranchNote);
  const pairings = sound ? records(reference.pairings) : [];
  return <>
    <BoardHeader title={asString(reference.title) ?? '皇极经世参考表'}
      subtitle={shi === undefined ? undefined : `经辰 ${shi} · ${asString(reference.branch) ?? ''}`}
      badges={[{ text: formatHuangjiTableLabel(table) || '参考表', tone: 'accent' }]} />
    {branchNote && <p className="wb-note-box">{branchNote}</p>}
    {sound && <BoardMetaGrid items={[
      ['体用总目', body && `天体 ${asNumber(body.heavenlyBody) ?? '—'} · 地体 ${asNumber(body.earthlyBody) ?? '—'} · 天用声 ${asNumber(body.heavenlyUseSound) ?? '—'} · 地用音 ${asNumber(body.earthlyUseTone) ?? '—'}`],
      ['四声分类', strings(reference.soundCategories).join(' · ')], ['四音分类', strings(reference.toneCategories).join(' · ')],
    ]} />}
    {pairings.length > 0 && <BoardSection title="四象配属">
      <DetailList items={pairings.map((p) => ({
        title: asString(p.image) ?? '四象',
        description: `${asString(p.sound) ?? ''}/${asString(p.tone) ?? ''} · ${asString(p.element) ?? ''}`,
      }))} />
    </BoardSection>}
    <DetailList items={rows.length ? rows.map((row) => ({
      title: `第${asNumber(row.rowIndex) ?? '?'} · ${[asString(row.ganzhi), asString(row.historicalLabel)].filter(Boolean).join(' · ')}`,
      description: asString(row.sourceText),
    })) : [
      ...records(sound ? reference.diagramCounts : table === 'animal-plant' ? reference.counts : undefined).map((item) => ({
        title: `${asString(item.name) ?? ''}：${asNumber(item.value) ?? '—'}`, description: asString(item.formula),
      })),
      ...(sound ? strings(reference.rules).map((description) => ({ description })) : []),
    ]} />
  </>;
}

function HuangjiChart({ data }: { data: HuangjiData }) {
  const raw = asRecord(data) ?? {};
  const reference = asRecord(raw.reference);
  if (reference) return <HuangjiReference reference={reference} />;
  const chart = asRecord(raw.chart) ?? raw;
  const coords = asRecord(chart.position) ?? asRecord(chart.coordinates) ?? asRecord(raw.coordinates);
  const forecast = asRecord(chart.forecast) ?? asRecord(raw.forecast);
  const dtForecast = asRecord(chart.dateTimeForecast);
  const sixDayCycle = asRecord(chart.sixDayCycle);
  const timeHexagrams = asRecord(dtForecast?.hexagrams);
  const sixDayHexagrams = asRecord(sixDayCycle?.hexagrams);
  const dtCalendar = asRecord(dtForecast?.calendar);
  const dtCivil = asRecord(dtForecast?.civilTime);
  const sixAnchor = asRecord(sixDayCycle?.anchor);
  const timeContext = asRecord(chart.timeContext);
  if (!coords && !forecast && !timeHexagrams && !sixDayHexagrams) return null;
  const progress = asRecord(chart.progress);
  const reading = asRecord(forecast?.reading);
  const trend = asRecord(chart.eraTrend) ?? asRecord(raw.eraTrend);
  const branch = asString((asRecord(forecast?.hui) ?? asRecord(coords?.hui))?.branch);
  const yang = asNumber(trend?.yangLineCount);
  const yin = asNumber(trend?.yinLineCount);
  const hexagrams = asRecord(forecast?.hexagrams);
  const related = asRecord(forecast?.relatedHexagrams) ?? asRecord(chart.relatedHexagrams) ?? asRecord(raw.relatedHexagrams);
  const context = asString(reading?.cycleContext);
  const order = strings(reading?.interpretationOrder).join(' → ');
  const summary = asString(trend?.summary);
  return <>
    <BoardHeader title="皇极经世运势盘" subtitle={asString(reading?.headline) ?? context}
      badges={[
      { text: branch ? `${branch}会` : '' }, { text: asString(trend?.phase) ?? '', tone: 'accent' },
      { text: asString(trend?.trendNature) ?? '', tone: 'good' }, { text: yang !== undefined && yin !== undefined ? `${yang}阳${yin}阴` : '' },
    ]} />
    {coords && <div className="grid grid-cols-2 gap-2 @[500px]:grid-cols-4">
      {([['元', 'yuan'], ['会', 'hui'], ['运', 'yun'], ['世', 'shi']] as const).map(([label, key]) => {
        const item = asRecord(coords[key]);
        if (!item) return null;
        const index = asNumber(item.indexFromEpoch) ?? asNumber(item.indexInYuan) ?? asNumber(item.indexInHui) ?? asNumber(item.indexInYun);
        const mark = key === 'hui' ? branch : asString(item.branch);
        const start = asNumber(item.startYear);
        const end = asNumber(item.endYear);
        const step = asRecord(progress?.[key]);
        const elapsed = asNumber(step?.currentYearIndex);
        const remaining = asNumber(step?.remainingYearsAfterCurrent);
        const total = (elapsed ?? 0) + (remaining ?? 0);
        return <div key={key} className="grid gap-1 rounded-lg border border-border bg-muted p-2 text-xs">
          <span>{label}{mark && ` · ${mark}`}</span><b>{index === undefined ? '—' : `第${index}${label}`}</b>
          {start !== undefined && end !== undefined && <small>{start} ~ {end}</small>}
          {elapsed !== undefined && remaining !== undefined && total > 0 && <>
            <progress className="h-1.5 w-full accent-primary" aria-label={`${label}进度`} max={total} value={elapsed} />
            <small>已行 {elapsed}年 ({Math.round(elapsed / total * 100)}%)</small>
          </>}
        </div>;
      })}
    </div>}
    {hexagrams && <BoardSection title="值卦层级与卦变"><div className="grid grid-cols-2 gap-2 @[520px]:grid-cols-3">
      {[['governing', '统卦'], ['yun', '运卦'], ['sixtyYear', '六十年卦'], ['decade', '十年卦'], ['annual', '值年卦']].map(([key, label]) =>
        <HuangjiHexCard key={key} label={label} node={asRecord(hexagrams[key])} annual={key === 'annual'} />)}
    </div></BoardSection>}
    {timeHexagrams && <BoardSection title="年月日时经纬卦"><div className="grid grid-cols-2 gap-2 @[520px]:grid-cols-3">
      {[['annual', '值年卦'], ['monthJing', '月经卦'], ['xunWei', '旬纬卦'], ['daily', '日卦'], ['hourJing', '时经卦']].map(([key, label]) =>
        <HuangjiHexCard key={key} label={label} node={asRecord(timeHexagrams[key])} annual={key === 'annual'} />)}
    </div></BoardSection>}
    {sixDayHexagrams && <BoardSection title="六日逐爻卦"><div className="grid grid-cols-2 gap-2 @[520px]:grid-cols-3">
      {[['jing', '经卦'], ['daily', '当日变卦'], ['hourly', '时变卦']].map(([key, label]) =>
        <HuangjiHexCard key={key} label={label} node={asRecord(sixDayHexagrams[key])} />)}
    </div></BoardSection>}
    {related && <div className="grid grid-cols-2 gap-2 @[520px]:grid-cols-3">{[['mutual', '互卦'], ['opposite', '错卦'], ['reversed', '综卦']].map(([key, label]) =>
      <HuangjiHexCard key={key} label={label} node={asRecord(related[key])} />)}</div>}
    <BoardMetaGrid items={[
      ['年坐标与世序', asRecord(coords?.year) ? `第${asNumber(asRecord(coords?.year)?.indexInShi) ?? '?'}年/本世（本元第${asNumber(asRecord(coords?.year)?.indexInYuan) ?? '?'}年）` : undefined],
      ['年月时分历象', dtCalendar ? `${asString(dtCalendar.activeSolarTerm) ?? ''}第${asNumber(dtCalendar.actualDayInSolarTerm) ?? '?'}日 · ${asString(dtCalendar.monthBranch) ?? ''}月 · ${asString(dtCalendar.hourRange) ?? ''}` : undefined],
      ['起盘北京时间', asString(dtCivil?.dateTime)?.replace('T', ' ').slice(0, 19)],
      ['六日历元信息', sixDayCycle ? `第 ${asNumber(sixDayCycle.dayOfCycle) ?? '?'} 日（经卦 ${asNumber(sixDayCycle.jingIndex) ?? '?'} · 日第${asNumber(sixDayCycle.dayLine) ?? '?'}爻 · 时第${asNumber(sixDayCycle.hourLine) ?? '?'}爻 · ${asString(sixDayCycle.hourRange) ?? ''}）` : undefined],
      ['起算冬至 / 历元', asString(sixAnchor?.dateTime)?.replace('T', ' ').slice(0, 19)],
      ['真太阳时校正', timeContext ? `经度 ${asNumber(timeContext.longitude) ?? ''}° · 合计 ${(asNumber(timeContext.totalCorrectionMinutes) ?? 0).toFixed(1)} 分钟` : undefined],
      ['值年重点', asString(reading?.annualFocus)],
    ]} />
    {(context || order || summary) && <BoardModalTrigger label="世运脉络与参断次序" title="皇极经世世运背景与参断次序"
      facts={[[ '世运背景', context ], [ '参断次序', order ], [ '世运概述', summary ]]} />}
  </>;
}

const charts = {
  taiyi: typedTraditionalChart<'taiyi'>('太乙神数九宫盘', TaiyiChart),
  'huangji-jingshi': typedTraditionalChart<'huangji-jingshi'>('皇极经世运势盘', HuangjiChart),
};

export function TaiyiBoard({ method, data }: BoardComponentProps) {
  const name = method === 'huangji' ? 'huangji-jingshi' : method;
  return <TraditionalBoardShell method={name} data={data} charts={charts} />;
}
