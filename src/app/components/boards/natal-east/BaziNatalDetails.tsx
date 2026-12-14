import { tallyWuxing, WUXING, type Wuxing } from '../../../../systems/ganzhi-foundation';
import { DetailSection } from '../shared/BoardLayout';
import { BoardMiniCardGrid } from '../shared/BoardShell';
import { getWuxing } from '../shared/wuxing';
import type { BaziChartPayload } from './bazi-data';
import { BaziTerm } from './BaziPillarsTable';
import { mingGongLabels } from '../../../../systems/bazi/rule-summary';

const ELEMENTS: readonly Wuxing[] = WUXING;
const TEN_GOD_GROUP: Record<string, string> = {
  比肩: '比劫', 劫财: '比劫', 食神: '食伤', 伤官: '食伤', 正财: '财星', 偏财: '财星',
  正官: '官杀', 七杀: '官杀', 正印: '印枭', 偏印: '印枭',
};

function BaziInsights({ chart, simple = false }: { chart: BaziChartPayload['chart']; simple?: boolean }) {
  const { strength, patternOverview, ordinaryPattern, usefulGod, climateDecision, climate, usefulStrategy } = chart;
  const insights: Array<{ label: string; value: string; note?: string }> = [];
  if (strength?.status) insights.push({
    label: '日主强弱', value: strength.status,
    note: [
      strength.month?.season && `月令${strength.month.season}`,
      strength.strongRoot ? '强根' : strength.hasRoot ? '有根' : '无根',
    ].filter(Boolean).join(' · '),
  });
  if (patternOverview?.pattern) insights.push({
    label: '参考格局', value: patternOverview.pattern,
    note: [
      patternOverview.source,
      ordinaryPattern?.selectedStem && `取干${ordinaryPattern.selectedStem}`,
      ordinaryPattern?.monthPrincipal?.pattern && ordinaryPattern.monthPrincipal.pattern !== patternOverview.pattern
        ? `本气${ordinaryPattern.monthPrincipal.pattern}` : undefined,
    ].filter(Boolean).join(' · '),
  });
  if (usefulGod?.favorableWuxing?.length || usefulGod?.useful) insights.push({
    label: '喜用五行', value: usefulGod.favorableWuxing?.length ? `喜 ${usefulGod.favorableWuxing.join('、')}` : usefulGod.useful ?? '—',
    note: [
      usefulGod.primaryReason && `主取${usefulGod.primaryReason}`,
      usefulGod.favorable?.slice(0, 4).join('·'),
      usefulGod.unfavorableWuxing?.length && `忌${usefulGod.unfavorableWuxing.join('、')}`,
    ].filter(Boolean).join(' · '),
  });
  if (!simple && (climateDecision?.referenceOrder?.length || climate?.candidates?.length)) insights.push({
    label: `调候参考${climate?.currentJieqi ? `（${climate.currentJieqi}）` : ''}`,
    value: climateDecision?.referenceOrder?.join(' → ') || climate?.candidates?.[0]?.recommendationStems?.join('、') || '—',
    note: climate?.candidates?.[0]?.hint ?? usefulGod?.strategyTrace?.find((trace) => trace.startsWith('病药提示:'))?.slice('病药提示:'.length),
  });
  const bridges = usefulStrategy?.bridges ?? [];
  if (!simple && (bridges.length || usefulStrategy?.disease?.reason)) insights.push({
    label: '病药与通关',
    value: bridges.length ? `通关 ${bridges.map(({ bridge }) => bridge).filter(Boolean).join('、')}` : usefulStrategy?.disease?.status ?? '均衡观察',
    note: [bridges.map(({ elements, bridge }) => `${elements?.join('↔') ?? ''}需${bridge ?? ''}`).join('；'), usefulStrategy?.disease?.reason].filter(Boolean).join(' · '),
  });

  return <BoardMiniCardGrid items={insights} describe={({ label, value, note }) => ({ title: label, range: value, note, compact: true })} />;
}

function BaziElementBalance({ chart, hideHour }: { chart: BaziChartPayload['chart']; hideHour: boolean }) {
  const { pillars, usefulGod } = chart;
  const activePillars = Object.entries(pillars).filter(([key]) => !(key === 'hour' && hideHour));
  const pillarTokens = activePillars.map(([, pillar]) => `${pillar.gan}${pillar.zhi}`);
  const counts = tallyWuxing(pillarTokens, { weightHidden: false });
  const weights = tallyWuxing(pillarTokens, { weightHidden: true });
  const gods: Record<string, number> = { 比劫: 0, 食伤: 0, 财星: 0, 官杀: 0, 印枭: 0 };
  const countGod = (god?: string) => {
    const group = god && TEN_GOD_GROUP[god];
    if (group) gods[group] += 1;
  };
  for (const [key, pillar] of activePillars) {
    if (key !== 'day') countGod(pillar.tenGod);
    countGod(pillar.hiddenStems?.[0]?.tenGod);
  }
  const total = ELEMENTS.reduce((sum, element) => sum + weights[element], 0) || 1;
  const dominant = ELEMENTS.reduce((a, b) => counts[b] > counts[a] ? b : a);
  const missing = ELEMENTS.filter((element) => !counts[element]);
  const godText = Object.entries(gods).flatMap(([name, count]) => count ? [`${name}×${count}`] : []).join(' · ');
  const summary = `${dominant}旺(${counts[dominant]}) · ${missing.length ? `缺${missing.join('、')}` : '五行俱全'}${godText && ` · 十神：${godText}`}`;
  return <DetailSection title="含藏干五行力量分布">
    <p className="wb-subtitle">{summary}</p>
    <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 @[500px]:grid-cols-5 @[500px]:gap-2">{ELEMENTS.map((element) => {
      const percent = Math.round(weights[element] / total * 100);
      const tag = usefulGod?.favorableWuxing?.includes(element) ? '(喜)' : usefulGod?.unfavorableWuxing?.includes(element) ? '(忌)' : '';
      return <div className="min-w-0 text-xs" data-wuxing={element} key={element}>
        <div className="flex flex-wrap items-baseline justify-between gap-1"><strong>{element}{tag}</strong><span>{counts[element]}字 · {percent}%</span></div>
        <div className="h-1.5 overflow-hidden rounded-full bg-border">
          <div className="h-full rounded-full bg-current" style={{ width: `${Math.max(percent, counts[element] ? 6 : 0)}%` }} />
        </div>
      </div>;
    })}</div>
  </DetailSection>;
}

export function BaziNatalDetails({ chart, hideHour, simple = false }: {
  chart: BaziChartPayload['chart']; hideHour: boolean; simple?: boolean;
}) {
  const { extraPalaces } = chart;
  const extras = [
    ['胎元', extraPalaces?.taiYuan], ['命宫', extraPalaces?.mingGong],
    ['身宫', extraPalaces?.shenGong], ['胎息', extraPalaces?.taiXi],
  ] as const;
  return <>
    {!hideHour && <BaziInsights chart={chart} simple={simple} />}
    {!simple && <BaziElementBalance chart={chart} hideHour={hideHour} />}
    {!simple && extras.some(([, pillar]) => pillar?.ganZhi) && <div className="grid grid-cols-2 gap-2 @[500px]:grid-cols-4">
      {extraPalaces?.mingGongCalibers && <div className="col-span-full text-xs text-muted-foreground">命宫取法 · {mingGongLabels[extraPalaces.mingGongCalibers.method]}</div>}
      {extras.map(([label, pillar]) => pillar?.ganZhi && <div className="rounded-md border border-border bg-muted p-2 text-center" key={label}>
        <BaziTerm label={label} className="text-xs font-bold" /> <small>{pillar.tenGod}</small>
        <div className="font-serif font-bold">
          {([['gan', 'stemElement'], ['zhi', 'branchElement']] as const).map(([char, element]) =>
            <span key={char} data-wuxing={pillar[element] ?? getWuxing(pillar[char])}>{pillar[char]}</span>)}
        </div>
        <small className="text-muted-foreground">{[pillar.naYin, pillar.lifeStage].filter(Boolean).join(' · ')}</small>
      </div>)}
    </div>}
  </>;
}
