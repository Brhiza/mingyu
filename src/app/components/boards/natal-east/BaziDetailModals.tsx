import { formatClockLike } from '../../../../systems/prompt-format';
import { baziDailyToken } from '../../../../systems/daily-range';
import { useBoardDisplayPreferences } from '../../../hooks/useWorkspacePreferences';
import { DetailList, DetailSection } from '../shared/BoardLayout';
import { BoardDetailBar, BoardModalTrigger } from '../shared/BoardPrimitives';
import { BoardClassicsTrigger } from '../shared/ClassicsCard';
import { BoardMetaGrid } from '../shared/BoardShell';
import { formatShenshaLabel, sortShenshaItems } from '../shared/shensha-sort';
import { formatFortuneLayerLabel, getShenshaTone, type BaziChartPayload } from './bazi-data';
import { BaziTerm } from './BaziPillarsTable';

const TIME_STANDARDS: Record<string, string> = {
  'true-solar': '真太阳时', trueSolar: '真太阳时', civil: '标准钟表时', beijing: '北京时间', local: '地方平太阳时',
};

export function formatBaziTimeStandard(code?: string) {
  return code ? TIME_STANDARDS[code] ?? '真太阳时/标准时' : undefined;
}

function formatMinutes(value?: number) {
  return typeof value === 'number' && Number.isFinite(value) ? `${value.toFixed(2)} 分钟` : undefined;
}

export function BaziDetailModals({ payload, method, showClassics }: {
  payload: BaziChartPayload; method: string; showClassics: boolean;
}) {
  const { shenshaSortMode, shenshaLabelMode } = useBoardDisplayPreferences();
  const { chart, located, dailyRange } = payload;
  const { basis, strength } = chart;
  const rules = chart.usefulGod?.matchedRules?.filter((rule) => rule.label || rule.description) ?? [];
  const roots = strength?.roots ?? [];
  const support = strength?.support ?? [];
  const constraint = strength?.constraint ?? [];
  const hasStrengthBasis = roots.length + support.length + constraint.length > 0;
  const layers = (located?.shensha?.layers ?? []).filter(({ entries }) => entries?.length);
  const commander = located?.monthCommander;
  const count = layers.reduce((sum, layer) => sum + (layer.entries?.length ?? 0), 0);
  const timestamp = basis?.utcTimestamp;
  const instant = timestamp !== undefined && Number.isFinite(new Date(timestamp).getTime())
    ? new Date(timestamp).toISOString() : undefined;

  const timeLabels = basis?.precision === 'instant' ? ['起盘钟表', '起盘瞬时（UTC）']
    : basis?.precision === 'candidate' ? ['候选时段起点', '候选起点（UTC）']
    : basis?.precision === 'unknown' ? ['出生日期', '出生瞬时（UTC）']
    : ['出生钟表', '出生瞬时（UTC）'];

  return <BoardDetailBar>
    {basis && <BoardModalTrigger label="时间依据" title="八字排盘时间依据" facts={[
        [timeLabels[0], basis.localDateTime?.replace('T', ' ')],
        ['时间口径', formatBaziTimeStandard(basis.timeStandard)],
        ['排盘钟表', formatClockLike(basis.calculationClock)],
        [timeLabels[1], instant],
        ['时区', basis.timeZoneId ?? (basis.timezone !== undefined ? `UTC${basis.timezone >= 0 ? '+' : ''}${basis.timezone}` : undefined)],
        ['出生经度', basis.trueSolar?.longitude !== undefined ? `${basis.trueSolar.longitude}°` : undefined],
        ['经度修正', formatMinutes(basis.trueSolar?.longitudeCorrectionMinutes)],
        ['均时差修正', formatMinutes(basis.trueSolar?.equationOfTimeMinutes)],
        ['合计修正', formatMinutes(basis.trueSolar?.totalCorrectionMinutes)],
        ['夏令时', basis.chinaDstWarning],
        ['精度说明', basis.limitation],
      ]} />}
    {(hasStrengthBasis || rules.length > 0) && <BoardModalTrigger label="根气与取用依据" title="日主根气与喜用取法依据"
      badge={rules.length ? `${rules.length}条` : undefined} renderContent={() => <>
      {!!rules.length && <DetailList items={rules.map(({ label, description }) => ({ title: label, description }))} />}
      {hasStrengthBasis && <BoardMetaGrid items={[
        ['日主根气', roots.map((root) => `${root.branch ?? ''}藏${root.stem ?? ''}(${root.hiddenRole ?? '根'}·${root.clashStatus ?? '未受冲'})`).join('、') || '四柱地支无通根（虚浮无根）'],
        ['生助来源', support.map((source) => `${source.value ?? ''}(${source.effect ?? '扶身'})`).join(' · ')],
        ['克泄耗源', constraint.map((source) => `${source.value ?? ''}(${source.effect ?? '制身'})`).join(' · ')],
      ]} />}
      </>} />}
    {(count > 0 || commander?.stem) && <BoardModalTrigger label="岁运神煞与司令" title="岁运神煞与流月司令"
      badge={count ? `${count}项` : undefined} renderContent={() => <>
      {commander?.stem && <p className="wb-note-box">
        流月人元司令：{commander.stem}干用事
        {commander.branch && `（${commander.branch}月）`}
        {commander.previousJie?.name && ` · ${commander.previousJie.name}交节`}
        {commander.nextJie?.name && `至${commander.nextJie.name}`}
      </p>}
      {layers.map((layer) => <DetailSection title={`${formatFortuneLayerLabel(layer.id)} · ${layer.ganZhi}`} key={layer.id}>
        <div className="wb-chip-wrap">{sortShenshaItems(layer.entries ?? [], {
          getLabel: ({ name }) => name,
          mode: shenshaSortMode,
        }).map(({ name, target }, index) => {
          const displayName = formatShenshaLabel(name, shenshaLabelMode);
          return <BaziTerm key={index} query={name} className={`wb-badge ${getShenshaTone(name)}`}
            label={target ? `${displayName}(${target})` : displayName} />;
        })}</div>
      </DetailSection>)}
      </>} />}
    {dailyRange?.dates?.length ? <BoardModalTrigger label="流日区间" title={dailyRange.label ?? '手动流日区间'}
      badge={`${dailyRange.dates.length}日`} renderContent={() => (
        <DetailList items={dailyRange.dates!.map((d) => ({
          title: `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`,
          description: `北京时（含起不含止） · ${baziDailyToken(d, payload.dailyContext?.pillars ?? [chart.pillars], payload.dailyContext?.validFrom ?? basis?.utcTimestamp, payload.input?.rules)}`,
        }))} />
      )} /> : null}
    {showClassics && <BoardClassicsTrigger method={method} data={payload} />}
  </BoardDetailBar>;
}
