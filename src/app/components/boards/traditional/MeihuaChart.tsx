import { BoardHeader, BoardMetaGrid } from '../shared/BoardShell';
import { BoardModalTrigger } from '../shared/BoardPrimitives';
import { formatGanzhi, asArray, asNumber, asRecord, asString, strings, records } from '../shared/types';
import { type SingleMethodData } from './TraditionalBoardShell';
import { HexagramCard } from './HexagramCard';

type MeihuaSingle = SingleMethodData<'meihua'>;

const evidenceText = (item: unknown) => asString(asRecord(item)?.promptText) ?? asString(item);

export function MeihuaChart({ data }: { data: MeihuaSingle }) {
  const main = data?.mainHexagram;
  if (!main) return null;
  const moving = data.movingYao;
  const pos = asNumber(moving?.position);
  const analysis = data.analysis;
  const trend = analysis?.timelineTrend;
  const original = asString(data.originalName) ?? asString(main.name) ?? '梅花易数';
  const changed = asString(data.changedName);
  const relation = asString(analysis?.tiYongRelation);
  const change = asString(analysis?.changedTiYongRelation);
  const middle = [asString(analysis?.inter1Relation), asString(analysis?.inter2Relation)].filter(Boolean).join(' · ');
  const details = Array.isArray(data.yaosDetail) ? data.yaosDetail : [];
  const roles = {
    lowerRole: asString(details[0]?.tiYong) ?? (pos === undefined ? undefined : pos <= 3 ? '用' : '体'),
    upperRole: asString(details[5]?.tiYong) ?? (pos === undefined ? undefined : pos <= 3 ? '体' : '用'),
  };
  const ev = data.evidenceAnalysis;
  const calc = ev?.calculationFact;
  const facts = asRecord((data as Record<string, unknown>).traditionalFacts);
  const rawMain = asRecord(main);
  const rawMoving = asRecord(moving);
  const modal: [string, string | undefined][] = [
    ['起卦口径', [data.calculation?.ziHourMode && `${data.calculation.ziHourMode} 换日`,
      data.calculation?.methodKey === 'time' && `农历${data.calculation.isLeapMonth ? '闰' : ''}${data.calculation.month}月${data.calculation.day}日 · 年支${data.calculation.yearZhi}取${data.calculation.yearZhiIndex}`].filter(Boolean).join(' · ')],
    ['起卦算式', records(calc?.steps).map(evidenceText).filter(Boolean).join('；') || asString(calc?.promptText)],
    ['体用旺衰详评', asString(analysis?.tiYongSeasonEvaluation)],
    ['梅花三段演进', asArray(ev?.stages).map(evidenceText).filter(Boolean).join(' → ') ||
      [facts?.beginSummary, facts?.middleSummary, facts?.endSummary].map(asString).filter(Boolean).join(' → ')],
    ['应期推衍线索', strings(analysis?.yingQi).join('；')],
  ];
  return <>
    <BoardHeader title={changed ? `${original} → ${changed}` : original}
      subtitle={[asString(moving?.description), analysis && `${asString(analysis.season) ?? ''}令 ${asString(analysis.monthBranch) ?? ''}月(${asString(analysis.monthElement) ?? ''})`,
        formatGanzhi(data.ganzhi)].filter(Boolean).join(' · ')}
      badges={[
        { text: pos ? `第${pos}爻动` : '', tone: 'warn' },
        { text: asString(trend?.trend) ?? '', tone: trend?.balance ? (trend.balance.endEffectiveOk ? 'good' : 'warn') : 'neutral' },
      ]} />
    <div className="hx-mh-grid grid grid-cols-3 gap-1.5 @max-[500px]:gap-1">
      <HexagramCard label="本卦 · 主" hex={main} ti={data.tiGua} yong={data.yongGua} moving={pos}
        {...roles} relation={relation} />
      <HexagramCard label="互卦 · 中" hex={data.interHexagram} ti={data.interTiGua} yong={data.interYongGua} {...roles} relation={middle} />
      <HexagramCard label="变卦 · 变" hex={data.changedHexagram} ti={data.changedTiGua} yong={data.changedYongGua} moving={pos} {...roles} relation={change} />
    </div>
    <BoardMetaGrid items={[
      ['主卦体用', [relation, asString(analysis?.tiSeasonState) && `体${asString(analysis?.tiSeasonState)}`,
        asString(analysis?.yongSeasonState) && `用${asString(analysis?.yongSeasonState)}`].filter(Boolean).join(' · ')],
      ['本卦卦辞', asString(rawMain?.guaCi)],
      ['动爻辞', asString(rawMoving?.yaoCi) ?? asString(rawMain?.movingYaoCi) ?? (pos ? asString(asArray(main.yaoCi)[pos - 1]) : undefined)],
      ['趋势研判', asString(trend?.summary)],
    ]} />
    {modal.some(([, value]) => value) && <BoardModalTrigger label="起卦算式与推演" title="梅花起卦算式与推演详情"
      facts={modal} />}
  </>;
}
