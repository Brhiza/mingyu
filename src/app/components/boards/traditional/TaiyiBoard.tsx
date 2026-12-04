import { cn } from '../../../../lib/utils';
import { formatHuangjiTableLabel } from '../../../../systems/prompt-format';
import { BadgeList, DetailList, PalaceGrid, TagList } from '../shared/BoardLayout';
import { BoardHeader, BoardMetaGrid, BoardSection } from '../shared/BoardShell';
import { BoardModalTrigger, MobileDetailSheet, useDetailSelection, TermChipsBar } from '../shared/BoardPrimitives';
import { readFields, asArray, asNumber, asRecord, asString, strings, records, type BoardComponentProps, type UnknownRecord } from '../shared/types';
import { TRIGRAM_LINES, YaoBars } from './HexagramSvg';
import { TraditionalBoardShell } from './TraditionalBoardShell';

const slots = [
  [9, '巽', '☴', '东南'], [2, '离', '☲', '南'], [7, '坤', '☷', '西南'],
  [4, '震', '☳', '东'], [5, '中', '☯', '中宫'], [6, '兑', '☱', '西'],
  [3, '艮', '☶', '东北'], [8, '坎', '☵', '北'], [1, '乾', '☰', '西北'],
] as const;
const roles = [
  ['taiyi', '太乙', 'accent'], ['wenChang', '文昌', 'good'], ['shiJi', '始击', 'warn'], ['jiShen', '计神', 'neutral'],
] as const;
const generals = [
  ['lordGeneral', '主大将', 'good'], ['lordAssistant', '主参将', 'neutral'],
  ['guestGeneral', '客大将', 'warn'], ['guestAssistant', '客参将', 'neutral'],
  ['setGeneral', '定大将', 'neutral'], ['setAssistant', '定参将', 'neutral'],
] as const;

function TaiyiRelations({ relations }: { relations: UnknownRecord[] }) {
  return relations.length ? <BadgeList tagClassName="wb-badge-warn"
    tags={relations.map((rel) => ({
      text: `${asString(rel.kind) ?? asString(rel.relation) ?? ''}：${asString(rel.left) ?? ''}(${asNumber(rel.leftPalace) ?? ''}宫) ${asString(rel.relation) ?? ''} ${asString(rel.right) ?? ''}(${asNumber(rel.rightPalace) ?? ''}宫)`,
    }))} /> : null;
}

function TaiyiChart({ data }: { data: UnknownRecord }) {
  const { selected: selection, select, open, close } = useDetailSelection<number>();
  const chart = asRecord(data.chart) ?? data;
  const main = asNumber(chart.taiyiPalace);
  if (main === undefined && asNumber(chart.lordCount) === undefined) return null;
  const conditions = asRecord(chart.conditions);
  const gates = asRecord(conditions?.threeGates);
  const byPalace = asRecord(gates?.gateByPalace);
  const direct = asString(gates?.directGate);
  const five = asRecord(conditions?.fiveGenerals);
  const harmony = asRecord(conditions?.yinYangHarmony);
  const hostGuest = asRecord(five?.hostGuestElementRelation);
  const relations = records(five?.relations);
  const gods = records(chart.sixteenGods);
  const natures = asRecord(chart.countNatures);
  const tactic = asString(chart.tacticGuidance);
  const [accumulated, entry, bureau] = readFields(chart, asNumber, 'accumulatedValue', 'entryYears', 'bureau');
  const ev = asRecord(chart.evidenceAnalysis);
  const judgments = asArray(chart.judgments ?? data.judgments).flatMap((item) =>
    asString(item) ?? asString(asRecord(item)?.summary) ?? asString(asRecord(item)?.text) ?? []);
  const evidence = [...judgments.map((description) => ({ description })),
    ...strings(ev?.primaryFacts).map((description) => ({ description, tone: 'good' as const })),
    ...strings(ev?.counterEvidence).map((description) => ({ description: `限制：${description}`, tone: 'bad' as const }))];
  const markers = [
    ...roles.map(([key, name, tone]) => ({ palace: asNumber(chart[`${key}Palace`]), tone,
      label: `${name}(${asString(chart[`${key}Position`]) ?? ''})` })),
    ...generals.map(([key, label, tone]) => ({ palace: asNumber(chart[key]), label, tone })),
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
  return <>
    <BoardHeader title="太乙神数九宫盘" subtitle={[chart.ganZhi, chart.dateTime].map(asString).filter(Boolean).join(' · ')} badges={[
      { text: asString(chart.yinYang) ?? '' }, { text: bureau === undefined ? '' : `${bureau}局`, tone: 'accent' },
      { text: main === undefined ? '' : `太乙${main}宫(${asString(chart.taiyiPosition) ?? ''})`, tone: 'accent' },
      { text: asString(gates?.status) ?? '', tone: gates?.complete === true ? 'good' : 'warn' },
      { text: launch, tone: five?.launched === true ? 'good' : 'warn' },
    ]} />
    <BoardMetaGrid items={[
      ['主算 / 客算 / 定算', ([['lord', '主'], ['guest', '客'], ['set', '定']] as const).flatMap(([key, label]) => {
        const count = asNumber(chart[`${key}Count`]);
        const nature = asString(natures?.[key]);
        return count === undefined ? [] : [`${label}${count}${nature ? `(${nature})` : ''}`];
      }).join(' · ')],
      ['门将条件', [asString(gates?.status), launch, harmony && (harmony.matched === true ? '阴阳和' : '阴阳不和'),
        relation && relation !== '未判定' && [relation, asString(hostGuest?.dayNayin)].filter(Boolean).join(' · ')].filter(Boolean).join(' · ')],
      ['天目直门', records(gates?.roles).map((item) => `${asString(item.role) ?? ''}(${asString(item.position) ?? ''}·${asString(item.gate) ?? ''})`).join(' · ')],
    ]} />
    <TermChipsBar items={['太乙主客算', '五行生克', '旺相休囚死']} category="通论" />
    <PalaceGrid className="ty-nine-grid mx-auto grid w-full max-w-2xl grid-cols-3 gap-1.5" aria-label="太乙神数九宫格"
      slots={slots} slotKey={([palace]) => palace} active={active}
      onSelect={([palace]) => select(palace)}
      describe={([palace, name, sym, dir]) => ({
        className: cn('ty-palace flex min-h-20 min-w-0 cursor-pointer flex-col gap-1 rounded-lg border border-border bg-muted p-1.5 text-left text-xs sm:p-2.5',
          'hover:border-primary aria-pressed:border-primary aria-pressed:bg-ring-soft aria-pressed:ring-1 aria-pressed:ring-primary',
          palace === main && 'border-primary/60', palace === 5 && 'bg-ring-soft/50'),
        content: <><strong>{sym}{palace}宫·{name}{dir}</strong><small>{gate(palace)}</small>
          <BadgeList tagClassName="max-sm:px-1 max-sm:text-[0.65rem]" tags={tags(palace)} /></>,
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
    {!!gods.length && <BoardSection title="十六神方位"><TagList className="grid grid-cols-4 gap-1 sm:grid-cols-8"
      tagClassName="rounded border border-border bg-muted p-1 text-center text-xs" tags={gods.map((god) => {
        const branch = asString(god.branch);
        const hits = roles.filter(([key]) => branch && chart[`${key}Position`] === branch).map(([, name]) => name);
        return { text: [branch, asString(god.god), hits.join('/')].filter(Boolean).join(' · '), className: hits.length ? 'border-primary text-primary-strong' : undefined };
      })} /></BoardSection>}
    <TaiyiRelations relations={relations} />
    {(accumulated !== undefined || entry !== undefined || tactic || evidence.length) ? <BoardModalTrigger label="积数推演与断语核验"
      title="太乙积数推演与格局断语" badge={evidence.length ? `${evidence.length}项` : undefined} renderContent={() => <>
        <BoardMetaGrid items={[[asString(chart.accumulatedLabel) ?? '积数', accumulated?.toString()], ['入纪元', entry === undefined ? undefined : `${entry}年`]]} />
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
  const rows = records(reference.rows).slice(0, 12);
  const body = asRecord(reference.bodyCounts);
  const sound = !rows.length && table === 'sound-rhythm';
  return <>
    <BoardHeader title={asString(reference.title) ?? '皇极经世参考表'}
      subtitle={shi === undefined ? undefined : `经辰 ${shi} · ${asString(reference.branch) ?? ''}`}
      badges={[{ text: formatHuangjiTableLabel(table) || '参考表', tone: 'accent' }]} />
    {sound && <BoardMetaGrid items={[
      ['体用总目', body && `天体 ${asNumber(body.heavenlyBody) ?? '—'} · 地体 ${asNumber(body.earthlyBody) ?? '—'} · 天用声 ${asNumber(body.heavenlyUseSound) ?? '—'} · 地用音 ${asNumber(body.earthlyUseTone) ?? '—'}`],
      ['四声分类', strings(reference.soundCategories).join(' · ')], ['四音分类', strings(reference.toneCategories).join(' · ')],
    ]} />}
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

function HuangjiChart({ data }: { data: UnknownRecord }) {
  const reference = asRecord(data.reference);
  if (reference) return <HuangjiReference reference={reference} />;
  const chart = asRecord(data.chart) ?? data;
  const coords = asRecord(chart.position) ?? asRecord(chart.coordinates) ?? asRecord(data.coordinates);
  const forecast = asRecord(chart.forecast) ?? asRecord(data.forecast);
  if (!coords && !forecast) return null;
  const progress = asRecord(chart.progress);
  const reading = asRecord(forecast?.reading);
  const trend = asRecord(chart.eraTrend) ?? asRecord(data.eraTrend);
  const branch = asString((asRecord(forecast?.hui) ?? asRecord(coords?.hui))?.branch);
  const yang = asNumber(trend?.yangLineCount);
  const yin = asNumber(trend?.yinLineCount);
  const hexagrams = asRecord(forecast?.hexagrams);
  const related = asRecord(forecast?.relatedHexagrams) ?? asRecord(chart.relatedHexagrams) ?? asRecord(data.relatedHexagrams);
  const context = asString(reading?.cycleContext);
  const order = strings(reading?.interpretationOrder).join(' → ');
  const summary = asString(trend?.summary);
  return <>
    <BoardHeader title="皇极经世运势盘" subtitle={asString(reading?.headline) ?? context} badges={[
      { text: branch ? `${branch}会` : '' }, { text: asString(trend?.phase) ?? '', tone: 'accent' },
      { text: asString(trend?.trendNature) ?? '', tone: 'good' }, { text: yang !== undefined && yin !== undefined ? `${yang}阳${yin}阴` : '' },
    ]} />
    {coords && <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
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
    {hexagrams && <BoardSection title="值卦层级与卦变"><div className="grid grid-cols-2 gap-2 md:grid-cols-3">
      {[['governing', '统卦'], ['yun', '运卦'], ['sixtyYear', '六十年卦'], ['decade', '十年卦'], ['annual', '值年卦']].map(([key, label]) =>
        <HuangjiHexCard key={key} label={label} node={asRecord(hexagrams[key])} annual={key === 'annual'} />)}
    </div></BoardSection>}
    {related && <div className="grid grid-cols-3 gap-2">{[['mutual', '互卦'], ['opposite', '错卦'], ['reversed', '综卦']].map(([key, label]) =>
      <HuangjiHexCard key={key} label={label} node={asRecord(related[key])} />)}</div>}
    <BoardMetaGrid items={[[ '值年重点', asString(reading?.annualFocus) ]]} />
    {(context || order || summary) && <BoardModalTrigger label="世运脉络与参断次序" title="皇极经世世运背景与参断次序"
      facts={[[ '世运背景', context ], [ '参断次序', order ], [ '世运概述', summary ]]} />}
  </>;
}

const charts = { taiyi: { Chart: TaiyiChart, label: '太乙神数九宫盘' }, 'huangji-jingshi': { Chart: HuangjiChart, label: '皇极经世运势盘' } };
export function TaiyiBoard({ method, data }: BoardComponentProps) {
  return <TraditionalBoardShell method={method === 'huangji' ? 'huangji-jingshi' : method} data={data} charts={charts} />;
}
