import { WUXING } from '../ganzhi-foundation';
import { pillarPositions as positions, pillarLabels as labels } from './pillar-labels';
import type { BaziPillar, BaziRules, calculateBaziPillars, PillarName } from './pillars';
import type { calculateBaziFortune } from './fortune';
import { stemElementOf } from './natal-facts';
import { formatBaziShensha, formatBaziShenshaHits } from './shensha';
import { formatTransformation } from './transformation';
import { formatQuzhi } from './quzhi';
import { formatCongEr } from './conger';
import { formatExtremePattern } from './extreme';
import { formatPatternEvidence } from './pattern-evidence';
import { formatUsefulBaseline } from './useful-baseline';
import { summarizeClimate } from './climate';
import { formatClimateDecision } from './climate-decision';
import { formatUsefulStrategy } from './useful-strategy';
import { formatUsefulGod, type determineUsefulGod } from './useful-god';
import { buildBaziTopicFocusBlock } from './topic-focus';
import { buildClimateUrgencyNote, buildPatternRelations, formatPatternRelations, type PatternRelationsResult, } from './pattern-relations';
import { civilYmdFromIso, resolveIsMinor } from '../minor-guard';
import { formatBaziClimateMode } from '../prompt-format';

type BasePillarChart = Awaited<ReturnType<typeof calculateBaziPillars>>;
export type BaziNatalCoreSource = Omit<BasePillarChart, 'input' | 'basis' | 'extraPalaces'> & {
  usefulGod: ReturnType<typeof determineUsefulGod>;
  extraPalaces?: BasePillarChart['extraPalaces'];
};

const iso = (timestamp: number) => new Date(timestamp).toISOString();

export function formatBaziPillarLine(position: PillarName, p: BaziPillar, isFull: boolean): string {
  return isFull
    ? `${labels[position]}：${p.ganZhi}（${p.tenGod}）；藏干 ${p.hiddenStems.map((x) => `${x.stem}${x.tenGod}`).join('、')}；纳音 ${p.naYin}；旬空 ${p.voidBranches.join('、')}；日主十二长生 ${p.lifeStage}；自坐 ${p.selfLifeStage}`
    : `${labels[position]}：${p.ganZhi}(${p.tenGod}) ${p.hiddenStems.map((x) => `${x.stem}${x.tenGod}`).join('')} ${p.naYin} 空${p.voidBranches.join('')} ${p.lifeStage}/坐${p.selfLifeStage}`;
}

export function formatBaziPillarsLines(
  pillars: Record<PillarName, BaziPillar>,
  isFull: boolean,
  targetPositions: readonly PillarName[] = positions,
): string[] {
  return targetPositions.map((position) => formatBaziPillarLine(position, pillars[position], isFull));
}

export function formatBaziWuxingSummary(
  pillars: Record<PillarName, BaziPillar>,
  isFull: boolean,
  targetPositions: readonly PillarName[] = positions,
): string {
  const elements = WUXING;
  const stats = Object.fromEntries(elements.map((el) => [el, { stem: 0, branch: 0, hidden: 0 }])) as Record<
    (typeof elements)[number],
    { stem: number; branch: number; hidden: number }
  >;
  for (const pos of targetPositions) {
    const p = pillars[pos];
    if (p.stemElement in stats) stats[p.stemElement as (typeof elements)[number]].stem += 1;
    if (p.branchElement in stats) stats[p.branchElement as (typeof elements)[number]].branch += 1;
    for (const h of p.hiddenStems) {
      const hEl = stemElementOf(h.stem);
      if (hEl in stats) stats[hEl as (typeof elements)[number]].hidden += 1;
    }
  }
  const isPartial = targetPositions.length < positions.length;
  const scopeNoun = isPartial ? `固定${targetPositions.length}柱` : '四柱';
  const missingSuffix = isPartial ? '（未计未知时柱）' : '';
  const totallyMissing = elements.filter((el) => stats[el].stem === 0 && stats[el].hidden === 0);
  const surfaceMissing = elements.filter((el) => stats[el].stem === 0 && stats[el].branch === 0 && stats[el].hidden > 0);
  const countsText = elements.map((el) => `${el}(${stats[el].stem}干${stats[el].branch}支${stats[el].hidden}藏)`).join(' ');
  const missingText = totallyMissing.length
    ? `缺${totallyMissing.join('、')}${missingSuffix}`
    : surfaceMissing.length
      ? `明字无${surfaceMissing.join('、')}(仅藏)${missingSuffix}`
      : `${scopeNoun}明字五行俱全`;
  if (isFull) {
    const fullMissing = totallyMissing.length
      ? `${isPartial ? scopeNoun : '原局'}明暗缺${totallyMissing.join('、')}${missingSuffix}`
      : surfaceMissing.length
        ? `${scopeNoun}五行俱全（干支明字不见${surfaceMissing.join('、')}，仅存于藏干）`
        : `${scopeNoun}明字五行俱全`;
    return `五行分布${isPartial ? `（${scopeNoun}）` : ''}：${elements.map((el) => `${el}（干${stats[el].stem}/支${stats[el].branch}/藏${stats[el].hidden}）`).join('、')}；${fullMissing}。`;
  }
  return `${isPartial ? `${scopeNoun}五行` : '五行'}：${countsText}；${missingText}。`;
}

export function formatBaziTenGodDistribution(
  tenGodDistribution: BaziNatalCoreSource['natalFacts']['tenGodDistribution'],
  isFull: boolean,
): string[] {
  return tenGodDistribution
    .filter((item) => item.visible.length || item.hidden.length)
    .map((item) => {
      const vis = item.visible.length ? `透${item.visible.map((x) => labels[x]).join('、')}` : '';
      const hid = item.hidden.length
        ? (isFull
          ? `藏${item.hidden.map((x) => `${labels[x.position]}${x.stem}`).join('、')}`
          : `藏${item.hidden.map((x) => labels[x.position].slice(0, 1)).join('')}`)
        : '';
      return `${item.tenGod}（${[vis, hid].filter(Boolean).join(isFull ? '，' : '·')}）`;
    });
}

export function formatBaziCoreNatalSections(params: {
  chart: BaziNatalCoreSource;
  gender?: 'male' | 'female';
  kongWangMode?: BaziRules['kongWangMode'];
  isFull: boolean;
  climateDetail: (id: string) => string;
  question: string;
  fortune?: ReturnType<typeof calculateBaziFortune> | null;
  referenceTime?: string | number;
  birthYear?: number;
  birthDate?: { year: number; month?: number; day?: number };
  isMinor?: boolean;
  precomputedPatternRelations?: PatternRelationsResult;
}): { sections: string[]; patternRelations: PatternRelationsResult } {
  const {
    chart,
    gender,
    kongWangMode,
    isFull,
    climateDetail,
    question,
    fortune,
    referenceTime,
    birthYear,
    birthDate,
    isMinor,
    precomputedPatternRelations,
  } = params;
  const refIsoStr = typeof referenceTime === 'number' ? new Date(referenceTime).toISOString() : referenceTime;
  const refCivil = civilYmdFromIso(refIsoStr, true);
  const resolvedBirth = birthDate ?? (birthYear !== undefined ? { year: birthYear } : undefined);
  const effectiveIsMinor = isMinor ?? resolveIsMinor({ birth: resolvedBirth, ref: refCivil, question });
  const facts = chart.natalFacts;
  const pillars = formatBaziPillarsLines(chart.pillars, isFull);
  const relations = facts.relations.map((item) =>
    `${item.positions.map((position) => labels[position]).join('、')} ${item.values.join('、')}：${item.name}${item.subtype ? `（${item.subtype}）` : ''}${item.element ? `（${item.element}）` : ''}`,
  );
  const rootAndExposure = facts.roots.map((root, index) => {
    const exp = facts.exposedStems[index];
    const expText = exp ? `月令${exp.seasonStatus}，${exp.matchesCommander ? '司权透出' : exp.monthHiddenIndex >= 0 ? `月支藏干第${exp.monthHiddenIndex + 1}位透出` : exp.sameElementAsMonthBranch ? '与月支同气' : '未见月支同气'}；` : '';
    const srcText = root.sources.map((source) => `${labels[source.position]}${source.branch}藏${source.stem}（${source.hiddenRole}、${source.kind}${source.clashSources.length ? `；与${source.clashSources.map((x) => `${labels[x.position]}${x.branch}`).join('、')}六冲` : ''}）`).join('、') || '未见同气藏干';
    return `${labels[root.position]}${root.stem}：${expText}${root.status}；${srcText}`;
  });
  const distribution = formatBaziTenGodDistribution(facts.tenGodDistribution, isFull);
  const wuxingSummary = formatBaziWuxingSummary(chart.pillars, isFull);
  const patternRelations = precomputedPatternRelations ?? buildPatternRelations({
    pillars: chart.pillars,
    strength: chart.strength,
    patternOverview: chart.patternOverview,
    ordinaryPattern: chart.ordinaryPattern,
    usefulGod: chart.usefulGod,
    patternEvidence: chart.patternEvidence,
  });
  const extraPalacesSection = isFull && chart.extraPalaces
    ? (() => {
        const ep = chart.extraPalaces;
        const baseItems = ([
          ['命宫', ep.mingGong],
          ['身宫', ep.shenGong],
          ['胎元', ep.taiYuan],
          ['胎息', ep.taiXi],
        ] as const).map(([label, p]) => `${label}：${p.ganZhi}（${p.tenGod}，${p.naYin}，旬空${p.voidBranches.join('、')}，长生${p.lifeStage}）`).join('；');
        const calibers = ep.mingGongCalibers;
        const methodLabels = { traditional: '古法卯宫', solarPosition: '过宫按中气', ziweiSync: '紫微农历同步' } as const;
        const activeLabel = calibers
          ? (calibers.method === 'solar-position' ? methodLabels.solarPosition : calibers.method === 'ziwei-sync' ? methodLabels.ziweiSync : methodLabels.traditional)
          : '';
        const caliberLine = calibers
          ? `\n命宫三口径对照（当前：${activeLabel}）：古法 ${calibers.traditional.ganZhi}｜过宫 ${calibers.solarPosition.ganZhi}｜紫微同步 命${calibers.ziweiSync.ganZhi}/身${calibers.ziweiSyncShenGong.ganZhi}。`
          : '';
        return `【辅助宫位（命宫/身宫/胎元/胎息）】\n${baseItems}${caliberLine}`;
      })()
    : '';
  const kongWangLine = kongWangMode === 'day-and-year'
    ? `\n旬空查法（年日互换）：日柱旬空 ${chart.pillars.day.voidBranches.join('、')}；年柱旬空 ${chart.pillars.year.voidBranches.join('、')}。`
    : '';
  const patternEvidenceText = formatPatternEvidence(chart.patternEvidence, isFull);
  const usefulBaselineText = formatUsefulBaseline(chart.usefulBaseline, isFull);
  const usefulStrategyText = formatUsefulStrategy(chart.usefulStrategy, isFull);

  const sections = [
    `【四柱】\n${pillars.join('\n')}${kongWangLine}\n${isFull ? `月支${chart.monthCommander.branch}，分日司权${chart.monthCommander.stem}；范围 ${iso(chart.monthCommander.startTimestamp)} 至 ${iso(chart.monthCommander.endTimestamp)}（终点不含）。${chart.monthCommander.rule}` : `月令${chart.monthCommander.branch}·司权${chart.monthCommander.stem}。`}`,
    extraPalacesSection,
    isFull
      ? `【本命神煞（${chart.shensha.included.length}项）】\n${formatBaziShensha(chart.shensha)}`
      : `【本命神煞】\n${formatBaziShenshaHits(chart.shensha, false, undefined, { commonOnly: true, pillars: chart.pillars, excludeRomantic: effectiveIsMinor })}${chart.shensha.unavailable.length ? `\n${chart.shensha.unavailable.map((item) => item.name).join('、')}因未提供性别未计算。` : ''}`,
    `【本命结构】\n${relations.length ? relations.join('；') : '未命中所列干支关系。'}${isFull ? `\n${facts.limitation}` : ''}`,
    isFull ? `【通根与月令透干】\n${rootAndExposure.join('\n')}` : '',
    `【日主旺衰条件模型】\n${chart.strength.status}${chart.strength.transformationFeedback?.mode === '成化' ? `（${chart.strength.transformationFeedback.note}）` : ''}；月令五行${chart.strength.month.season}·${isFull ? `司权${chart.strength.month.commanderStem}` : '司权'}${chart.strength.month.commanderEffect}；月令${chart.strength.tendencies.month}、根气${chart.strength.tendencies.root}、结构${chart.strength.tendencies.structure}。\n日主根气：${chart.strength.roots.map((root) => isFull ? `${labels[root.position]}${root.branch}藏${root.stem}（${root.hiddenRole}，${root.clashStatus}；${root.actionable ? '参与结构' : '受冲减力'}）` : `${labels[root.position]}${root.branch}藏${root.stem}(${root.hiddenRole}${root.actionable ? '' : '·受冲'})`).join('、') || '无同气根'}。${(() => {
      const classifyItem = (item: (typeof chart.strength.support)[number]) => {
        if (item.source === 'visible-stem') {
          const rootInfo = facts.roots.find((r) => r.position === item.position);
          const hasRoots = Boolean(rootInfo && rootInfo.sources.length > 0);
          return {
            clashed: hasRoots && rootInfo!.sources.every((s) => s.clashSources.length > 0),
            rootless: !hasRoots,
          };
        }
        return { clashed: !item.stable, rootless: false };
      };
      if (isFull) {
        const fmtFull = (item: (typeof chart.strength.support)[number]) => {
          const { clashed, rootless } = classifyItem(item);
          const clashSuffix = clashed ? (item.source === 'visible-stem' ? '(根受冲)' : '(受冲)') : '';
          return `${labels[item.position]}${item.value}${item.effect}${clashSuffix || (rootless ? '(虚浮)' : '')}`;
        };
        return `\n扶身：${chart.strength.support.map(fmtFull).join('、') || '无'}；克泄耗：${chart.strength.constraint.map(fmtFull).join('、') || '无'}。`;
      }
      const itemTag = (item: (typeof chart.strength.support)[number]) => {
        const { clashed, rootless } = classifyItem(item);
        const clashSuffix = clashed ? (item.source === 'visible-stem' ? '·根冲' : '·冲') : '';
        return `${labels[item.position].slice(0, 1)}${item.value}${clashSuffix || (rootless ? '·虚浮' : '')}`;
      };
      const groupedSameSide = new Map<string, { main?: string; stems: string[]; clashed: boolean }>();
      const ensureSame = (pos: PillarName, zhi: string) => {
        const key = `${pos}:${zhi}`;
        let entry = groupedSameSide.get(key);
        if (!entry) {
          entry = { stems: [], clashed: false };
          groupedSameSide.set(key, entry);
        }
        return entry;
      };
      const sameSideOrder: string[] = [];
      for (const r of chart.strength.roots) {
        const key = `${r.position}:${r.branch}`;
        if (!groupedSameSide.has(key)) sameSideOrder.push(key);
        const entry = ensureSame(r.position, r.branch);
        if (!r.actionable) entry.clashed = true;
        if (r.hiddenRole === '本气') entry.main = chart.pillars[r.position].hiddenStems[0]?.stem ?? r.stem;
        else if (!entry.stems.includes(r.stem)) entry.stems.push(r.stem);
      }
      const sameStemItems: string[] = [];
      for (const item of chart.strength.support) {
        const { clashed, rootless } = classifyItem(item);
        if (item.source === 'visible-stem') {
          sameStemItems.push(`${labels[item.position].slice(0, 1)}${item.value}${clashed ? '·根冲' : rootless ? '·虚浮' : ''}`);
          continue;
        }
        const zhi = chart.pillars[item.position].zhi;
        const key = `${item.position}:${zhi}`;
        if (!groupedSameSide.has(key)) sameSideOrder.push(key);
        const entry = ensureSame(item.position, zhi);
        if (clashed) entry.clashed = true;
        if (item.source === 'branch-main-qi') {
          if (!entry.main) entry.main = chart.pillars[item.position].hiddenStems[0]?.stem ?? item.value;
        } else {
          const m = item.value.match(/^[^(]+\(([^)]+)\)$/);
          const hiddenStem = m ? m[1]! : item.value;
          const mainStem = chart.pillars[item.position].hiddenStems[0]?.stem;
          if (hiddenStem === mainStem) {
            if (!entry.main) entry.main = hiddenStem;
          } else if (entry.main !== hiddenStem && !entry.stems.includes(hiddenStem)) {
            entry.stems.push(hiddenStem);
          }
        }
      }
      const sameSide = [
        ...sameStemItems,
        ...sameSideOrder.map((key) => {
          const [pos, zhi] = key.split(':') as [PillarName, string];
          const entry = groupedSameSide.get(key)!;
          const parts = [entry.main ? `本${entry.main}` : '', entry.stems.length ? `藏${entry.stems.join('')}` : ''].filter(Boolean);
          return `${labels[pos].slice(0, 1)}${zhi}${entry.clashed ? '·冲' : ''}${parts.length ? `(${parts.join('·')})` : ''}`;
        }),
      ];
      const groupedConstraint = new Map<string, string[]>();
      const mainBranchStemMap = new Map<string, string>();
      const flatConstraint: string[] = [];
      for (const item of chart.strength.constraint) {
        const { clashed } = classifyItem(item);
        if (item.source === 'hidden-qi') {
          const m = item.value.match(/^([^(]+)\(([^)]+)\)$/);
          if (m) {
            const key = `${labels[item.position].slice(0, 1)}${m[1]}${clashed ? '·冲' : ''}`;
            const arr = groupedConstraint.get(key) ?? [];
            arr.push(m[2]);
            groupedConstraint.set(key, arr);
            continue;
          }
        }
        if (item.source === 'branch-main-qi') {
          const label = itemTag(item);
          const mainStem = chart.pillars[item.position].hiddenStems[0]?.stem;
          if (mainStem) mainBranchStemMap.set(label, mainStem);
          flatConstraint.push(label);
          continue;
        }
        flatConstraint.push(itemTag(item));
      }
      for (const [key, stems] of groupedConstraint) {
        const existingIdx = flatConstraint.findIndex((s) => s === key || s.startsWith(key));
        if (existingIdx >= 0) {
          const mainStem = mainBranchStemMap.get(flatConstraint[existingIdx]!) ?? '';
          flatConstraint[existingIdx] = mainStem
            ? `${flatConstraint[existingIdx]}(本${mainStem}·藏${stems.join('')})`
            : `${flatConstraint[existingIdx]}(藏${stems.join('')})`;
        } else {
          flatConstraint.push(`${key}(藏${stems.join('')})`);
        }
      }
      return sameSide.length || flatConstraint.length
        ? `\n同党生扶：${sameSide.join('、') || '无'}｜异党克泄：${flatConstraint.join('、') || '无'}。`
        : '';
    })()}${chart.strength.formations.length || isFull ? `\n${chart.strength.formations.map((item) => `${item.members}${item.name}${item.element}：月令${item.monthState}，${item.established ? '满足成势条件' : '未满足成势条件'}`).join('；') || '未见完整三合三会。'}` : ''}${isFull ? `\n${chart.strength.limitation}` : ''}`,
    isFull ? `【普通月令取格候选】\n${chart.ordinaryPattern.candidate}；依据${chart.ordinaryPattern.source}（${chart.ordinaryPattern.selectedStem}）。月支本气${chart.ordinaryPattern.monthPrincipal.stem}${chart.ordinaryPattern.monthPrincipal.tenGod}，本气候选${chart.ordinaryPattern.monthPrincipal.pattern}；分日司权${chart.ordinaryPattern.commander.stem}${chart.ordinaryPattern.commander.tenGod}，${chart.ordinaryPattern.commander.positions.length ? `透于${chart.ordinaryPattern.commander.positions.map((position) => labels[position]).join('、')}` : '未透年、月、时干'}。\n月支藏干：${chart.ordinaryPattern.monthHiddenStems.map((item) => `${item.stem}${item.tenGod}（${item.positions.length ? `透于${item.positions.map((position) => labels[position]).join('、')}` : '未透年、月、时干'}）`).join('、')}。\n${chart.ordinaryPattern.limitation}` : '',
    chart.transformation || isFull ? `【日干五合化气】\n${formatTransformation(chart.transformation)}` : '',
    isFull || chart.quzhi?.status === '条件成立' ? `【曲直格条件】\n${formatQuzhi(chart.quzhi)}` : '',
    isFull || chart.conger?.status === '条件成立' || Boolean(chart.conger?.competingWealth) ? `【从儿与从财条件】\n${formatCongEr(chart.conger)}` : '',
    isFull || chart.extreme?.status === '条件成立' || chart.extreme?.status.startsWith('假从候选') ? `【专旺与通用从格条件】\n${formatExtremePattern(chart.extreme)}` : '',
    isFull || chart.patternOverview.mode === 'special-first' ? `【已迁移路线的格局排序】\n${chart.patternOverview.pattern}（${chart.patternOverview.source}）。${isFull ? chart.patternOverview.limitation : ''}` : '',
    `【格局组合与互制关系】\n${formatPatternRelations(patternRelations, { compact: !isFull })}`,
    isFull ? `【格局透干与根气条件】\n${patternEvidenceText}` : '',
    isFull ? `【取用基础取向】\n${usefulBaselineText}` : '',
    isFull
      ? `【调候条件候选】\n节气${chart.climate.currentJieqi ?? '按月令当季论'}；${chart.climate.applicability}。\n${chart.climate.candidates.map((item) => `${item.label}（${item.status}，${formatBaziClimateMode(item.mode)}）：${item.hint}${item.missingInputs.length ? `；缺少${item.missingInputs.join('、')}` : ''}${climateDetail(item.id)}`).join('\n') || '未命中可列候选。'}\n${chart.climate.limitation}`
      : chart.climate.candidates.length
        ? `【调候参考】\n${summarizeClimate(chart.climate)}；${buildClimateUrgencyNote({ monthBranch: chart.pillars.month.zhi, climate: chart.climate, climateDecision: chart.climateDecision, usefulGod: chart.usefulGod, reconcileWithUsefulGod: true })}`
        : `【调候参考】\n${buildClimateUrgencyNote({ monthBranch: chart.pillars.month.zhi, climate: chart.climate, climateDecision: chart.climateDecision, usefulGod: chart.usefulGod, reconcileWithUsefulGod: true })}`,
    isFull ? `【调候条件协调】\n${formatClimateDecision(chart.climateDecision, chart.climate.candidates)}` : '',
    isFull ? `【司权、病药与通关候选】\n${usefulStrategyText}` : '',
    `【用神裁定与落位】\n${formatUsefulGod(chart.usefulGod, { compact: !isFull })}`,
    buildBaziTopicFocusBlock({
      chart: { ...chart, gender, ...(birthYear !== undefined ? { birthYear } : {}) },
      question,
      fortune: fortune ?? undefined,
      referenceTime,
    }),
    `【十神分布】\n${distribution.join('；') || '无可用透藏记录。'}\n${wuxingSummary}${isFull ? '\n日干作为参照，不计作透出的比肩；数量不等于力量。' : ''}`,
  ];
  return { sections, patternRelations };
}

export { resolveBaziAnchorYear, formatRecentAnnualTriggersOnPillars } from './natal-annual-triggers';
