import { pillarLabels, pillarPositions } from '../../../../systems/bazi/pillar-labels';
import { comparePillars } from '../../../../systems/bazi/natal-facts';
import { buildPillarFact } from '../../../../systems/bazi/pillars';
import { getYearSixtyCycle } from '../../../../systems/ganzhi-foundation';
import { DetailSection, TagList } from '../shared/BoardLayout';
import { BoardMiniCardGrid } from '../shared/BoardShell';
import { getWuxing, type Wuxing } from '../shared/wuxing';
import { formatFortuneLayerLabel, toComparablePillar, type BaziChartPayload } from './bazi-data';
import type { BaziFortune } from './BaziFortuneFlow';
import { BaziTerm } from './BaziPillarsTable';

const ELEMENTS: Wuxing[] = ['木', '火', '土', '金', '水'];
const TEN_GOD_GROUP: Record<string, string> = {
  比肩: '比劫', 劫财: '比劫', 食神: '食伤', 伤官: '食伤', 正财: '财星', 偏财: '财星',
  正官: '官杀', 七杀: '官杀', 正印: '印枭', 偏印: '印枭',
};

export function BaziRelations({ flow, hideHour }: { flow: BaziFortune; hideHour: boolean }) {
  const { chart, year, located, activeCycle, hasFortune } = flow;
  const { day } = chart.pillars;
  const natal = pillarPositions.filter((key) => key !== 'hour' || !hideHour);

  const relations = (chart.natalFacts?.relations ?? []).filter((relation) => !hideHour || !relation.positions?.includes('hour')).map((relation) =>
    [relation.name, relation.values?.join(''), relation.element && `(${relation.element})`].filter(Boolean).join(' '),
  ).filter(Boolean);
  const fortune = new Map<string, boolean>();
  if (located?.flowYear === year) {
    for (const formation of located.evidence?.formations ?? []) {
      const triggers = (formation.triggers ?? []).map(({ layer }) => formatFortuneLayerLabel(layer)).filter(Boolean).join('/');
      fortune.set([
        `${formation.name ?? '成局'}${formation.element ? `(${formation.element})` : ''}`,
        formation.branches?.join(''),
        triggers && `· ${triggers}引动`,
      ].filter(Boolean).join(' '), true);
    }
  }

  if (hasFortune) {
    const cycle = activeCycle?.pillar ?? (activeCycle?.ganZhi ? buildPillarFact(activeCycle.ganZhi, day.gan) : located?.cycle?.pillar);
    const annualGanZhi = getYearSixtyCycle(year);
    const annual = located?.flowYear === year && located.year?.ganZhi === annualGanZhi
      ? located.year : buildPillarFact(annualGanZhi, day.gan);
    const sources = [
      { label: '大运', pillar: cycle },
      { label: `${year}流年`, pillar: annual },
    ];
    for (const { label, pillar } of sources) {
      if (!pillar?.ganZhi) continue;
      const comparable = toComparablePillar(pillar);
      for (const key of natal) {
        const natalPillar = chart.pillars[key];
        const hits = comparePillars(comparable, toComparablePillar(natalPillar));
        if (!hits.length) continue;
        const names = hits.map((hit) => `${hit.name}${hit.subtype ? `(${hit.subtype})` : ''}`).join('·');
        const text = `${label}${pillar.ganZhi} ↔ ${pillarLabels[key]}${natalPillar.ganZhi}：${names}`;
        if (!fortune.has(text)) fortune.set(text, false);
      }
    }
  }

  return <>{[
    { title: '合冲关系', tags: relations.map((text) => ({ text })) },
    { title: '岁运引动', tags: [...fortune].map(([text, accent]) => ({ text, className: accent ? 'is-accent' : undefined })) },
  ].map(({ title, tags }) => !!tags.length && <DetailSection title={title} key={title}>
    <TagList className="wb-chip-wrap" tagClassName="board-chip !whitespace-normal" tags={tags} />
  </DetailSection>)}</>;
}

function BaziInsights({ chart }: { chart: BaziChartPayload['chart'] }) {
  const { strength, patternOverview, ordinaryPattern, usefulGod, climateDecision, climate, usefulStrategy } = chart;
  const insights: Array<{ label: string; value: string; note?: string }> = [];
  if (strength?.status) insights.push({
    label: '日主强弱', value: strength.status,
    note: [
      strength.month?.season && `月令${strength.month.season}`,
      strength.strongRoot ? '强根' : strength.hasRoot ? '有根' : '无根',
      strength.month?.commanderStem && `司令${strength.month.commanderStem}`,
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
  if (climateDecision?.referenceOrder?.length || climate?.candidates?.length) insights.push({
    label: `调候参考${climate?.currentJieqi ? `（${climate.currentJieqi}）` : ''}`,
    value: climateDecision?.referenceOrder?.join(' → ') || climate?.candidates?.[0]?.recommendationStems?.join('、') || '—',
    note: climate?.candidates?.[0]?.hint ?? usefulGod?.strategyTrace?.find((trace) => trace.startsWith('病药提示:'))?.slice('病药提示:'.length),
  });
  const bridges = usefulStrategy?.bridges ?? [];
  if (bridges.length || usefulStrategy?.disease?.reason) insights.push({
    label: '病药与通关',
    value: bridges.length ? `通关 ${bridges.map(({ bridge }) => bridge).filter(Boolean).join('、')}` : usefulStrategy?.disease?.status ?? '均衡观察',
    note: [bridges.map(({ elements, bridge }) => `${elements?.join('↔') ?? ''}需${bridge ?? ''}`).join('；'), usefulStrategy?.disease?.reason].filter(Boolean).join(' · '),
  });

  return <BoardMiniCardGrid items={insights} describe={({ label, value, note }) => ({ title: label, range: value, note, compact: true })} />;
}

function BaziElementBalance({ chart, hideHour }: { chart: BaziChartPayload['chart']; hideHour: boolean }) {
  const { pillars, usefulGod } = chart;
  const counts: Record<Wuxing, number> = { 木: 0, 火: 0, 土: 0, 金: 0, 水: 0 };
  const weights = { ...counts };
  const gods: Record<string, number> = { 比劫: 0, 食伤: 0, 财星: 0, 官杀: 0, 印枭: 0 };
  const countGod = (god?: string) => {
    const group = god && TEN_GOD_GROUP[god];
    if (group) gods[group] += 1;
  };
  for (const [key, pillar] of Object.entries(pillars)) {
    if (key === 'hour' && hideHour) continue;
    const stem = getWuxing(pillar.stemElement) ?? getWuxing(pillar.gan);
    const branch = getWuxing(pillar.branchElement) ?? getWuxing(pillar.zhi);
    if (stem) {
      counts[stem] += 1;
      weights[stem] += 1;
    }
    if (branch) counts[branch] += 1;
    if (key !== 'day') countGod(pillar.tenGod);
    if (pillar.hiddenStems?.length) {
      pillar.hiddenStems.forEach(({ stem: hiddenStem, tenGod }, index) => {
        const element = getWuxing(hiddenStem);
        if (element) weights[element] += [1, 0.5][index] ?? 0.25;
        if (index === 0) countGod(tenGod);
      });
    } else if (branch) weights[branch] += 1;
  }
  const total = ELEMENTS.reduce((sum, element) => sum + weights[element], 0) || 1;
  const dominant = ELEMENTS.reduce((a, b) => counts[b] > counts[a] ? b : a);
  const missing = ELEMENTS.filter((element) => !counts[element]);
  const godText = Object.entries(gods).flatMap(([name, count]) => count ? [`${name}×${count}`] : []).join(' · ');
  const summary = `${dominant}旺(${counts[dominant]}) · ${missing.length ? `缺${missing.join('、')}` : '五行俱全'}${godText && ` · 十神：${godText}`}`;
  return <DetailSection title="含藏干五行力量分布">
    <p className="wb-subtitle">{summary}</p>
    <div className="grid grid-cols-5 gap-2 max-sm:grid-cols-3">{ELEMENTS.map((element) => {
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

export function BaziNatalDetails({ chart, hideHour }: { chart: BaziChartPayload['chart']; hideHour: boolean }) {
  const { extraPalaces } = chart;
  const extras = [
    ['胎元', extraPalaces?.taiYuan], ['命宫', extraPalaces?.mingGong],
    ['身宫', extraPalaces?.shenGong], ['胎息', extraPalaces?.taiXi],
  ] as const;
  return <>
    <BaziInsights chart={chart} />
    <BaziElementBalance chart={chart} hideHour={hideHour} />
    {extras.some(([, pillar]) => pillar?.ganZhi) && <div className="grid grid-cols-4 gap-2 max-sm:grid-cols-2">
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
