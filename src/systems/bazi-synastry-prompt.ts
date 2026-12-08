import { substituteSynastryNames, formatSections } from './shared/declarative';
import { pillarPositions as positions, pillarLabels as labels } from './bazi/pillar-labels';
import tables from './bazi/data/bazi-synastry-tables.json';
import type { z } from 'zod';
import type { baziSynastryIndependentInput } from '../schemas/birth';
import { baziSchools } from './bazi/prompt-options';
import { summarizeClimate } from './bazi/climate';
import { summarizeUsefulStrategy } from './bazi/useful-strategy';
import { formatPatternEvidence } from './bazi/pattern-evidence';
import { formatBaziShenshaHits } from './bazi/shensha';
import { formatDirectionCoverage, formatUsefulGodCoverage } from './bazi/direction-coverage';
import { dedupeExcerpts, formatClassicExcerpts, selectBaziClassics } from './classics/index';
import { buildMethodSituationDigest } from './situation-digest';
import type { BaziSynastryBalanceResult, BaziSynastryData } from './bazi-synastry';

type Input = z.infer<typeof baziSynastryIndependentInput>;
const relationTasks = tables.relationTasks;
const personIds = ['person1', 'person2'] as const;
type PersonId = typeof personIds[number];

export function formatBaziSynastryBalance(
  balance: BaziSynastryBalanceResult,
  persons: { person1: string; person2: string },
  options?: { compact?: boolean },
): string {
  const replaceNames = (text: string) => substituteSynastryNames(text, persons);
  const lines = [
    ...(options?.compact ? [] : [`- 喜用互补方向：${replaceNames(balance.usefulSummary)}。`]),
    ...(balance.usefulTensions.length
      ? [`- 喜忌张力条件：${balance.usefulTensions.map(replaceNames).join('；')}。`]
      : options?.compact ? [] : ['- 喜忌张力条件：未见显著喜忌对冲或忌重于喜失衡。']),
    `- 日柱与月柱互动：日柱呈「${balance.dayPillarPattern}」（${balance.dayPillarRelations.join('、') || '无直接刑冲合害'}）；月柱（提纲）为「${balance.monthPillarRelations.join('、') || '无直接刑冲合害'}」。`,
    `- 干支合冲制衡：全盘跨柱合类（五合/六合/跨盘三合三会）${balance.harmonyCount} 处 vs 冲刑害类 ${balance.clashHarmCount} 处（${balance.overallBalanceTag}）${balance.crossPillarModulations.length ? `；${balance.crossPillarModulations.map(replaceNames).join('；')}` : ''}。`,
  ];
  return lines.join('\n');
}

function formatComparison(comparison: NonNullable<BaziSynastryData['candidateComparison']>, persons: { person1: string; person2: string }, full: boolean) {
  const factText = (item: typeof comparison.common[number]) => {
    const fact = item.fact;
    let detail: string;
    if (fact.kind === '跨柱关系') detail = `${persons.person1}${labels[fact.person1Pillar]}与${persons.person2}${labels[fact.person2Pillar]}：${fact.values.join('、')}${fact.name}${fact.subtype ? `（${fact.subtype}）` : ''}`;
    else if (fact.kind === '日主关系') detail = `日主${fact.value.person1Stem}与${fact.value.person2Stem}：${fact.value.person1ToPerson2}/${fact.value.person2ToPerson1}`;
    else if (fact.kind === '双向十神') detail = `${persons[fact.value.observer]}观察${persons[fact.value.source]}${labels[fact.value.pillar]}：${fact.value.stem}${fact.value.stemTenGod}、${fact.value.branch}本气${fact.value.mainStem}${fact.value.branchMainTenGod}`;
    else detail = `${fact.value.members.map((member) => member.branch).join('')}${fact.value.name}${fact.value.element}；${fact.value.members.map((member) => `${member.branch}来自${member.sources.map((source) => `${persons[source.person]}${labels[source.pillar]}`).join('、')}`).join('；')}`;
    return `${fact.kind}｜${detail}｜${item.count}/${comparison.total}组；示例索引${item.example.person1Index ?? '精确'}/${item.example.person2Index ?? '精确'}`;
  };
  const variable = full ? comparison.variable : comparison.variable.slice(0, 20);
  return `【全部候选组合比较】\n双方候选分别 ${comparison.person1Candidates} 与 ${comparison.person2Candidates} 段，共 ${comparison.total} 组。\n共同事实（每组均出现）：\n${comparison.common.map(factText).join('\n') || '无'}\n变化事实（当前页 ${comparison.variable.length} / 全部 ${comparison.variableTotal} 条，偏移 ${comparison.page.offset}）：\n${variable.map(factText).join('\n') || '无'}${comparison.variable.length > variable.length ? `\n本页另有 ${comparison.variable.length - variable.length} 条变化事实保存在结构化结果；可用 detailMode=full 列出本页。` : ''}${comparison.page.nextOffset === null ? '' : `\n下一页 comparisonPage.offset=${comparison.page.nextOffset}。`}\n${comparison.limitation}`;
}

export function renderBaziSynastryPrompt(data: BaziSynastryData, question: string, options: Input['prompt']) {
  const schools = [...new Set(options?.schools ?? [])].map((id) => `${baziSchools[id].label}：${baziSchools[id].task}`);
  const { charts, compatibility } = data, persons = { person1: data.input.person1.name ?? '第一人', person2: data.input.person2.name ?? '第二人' };
  const personClassics = (id: PersonId) => {
    const chart = charts[id];
    if (chart) {
      return selectBaziClassics(
        chart.pillars.day.gan,
        chart.patternOverview.pattern || chart.ordinaryPattern.candidate,
        chart.pillars.month.zhi,
        {
          climateApplicability: chart.climate.applicability,
          climateMissingInputs: [...new Set(chart.climate.candidates.flatMap((c) => c.missingInputs))],
          climateConflicts: chart.climateDecision.conflicts.map(
            (cid) => chart.climate.candidates.find((c) => c.id === cid)?.label ?? '调候候选存在冲突',
          ),
          patternStatus: chart.patternEvidence.decision?.status,
          patternReason: chart.patternEvidence.decision?.reason,
          schools: options?.schools?.map((s) => baziSchools[s].label),
          isUnknownTime: Boolean(chart.candidate),
        },
      );
    }
    return (data.candidates?.[id] ?? []).flatMap((item) =>
      selectBaziClassics(item.pillars.day.slice(0, 1), undefined, item.pillars.month.slice(1, 2), {
        isUnknownTime: true,
      }),
    );
  };
  const classics = options?.includeClassics
    ? formatClassicExcerpts(dedupeExcerpts([...personClassics('person1'), ...personClassics('person2')]), '典籍片段', { showEmptyNote: true })
    : '';
  if (!compatibility || !charts.person1 || !charts.person2) {
    const comparison = data.candidateComparison!;
    const candidateText = (id: PersonId) => {
      const candidates = data.candidates?.[id] ?? [];
      if (!candidates.length) return `${persons[id]}：精确出生，不需要候选索引。`;
      const selected = data.input[id].candidateIndex;
      return `${persons[id]}：${selected === undefined ? '未选定' : `当前索引 ${selected}`}；候选如下（UTC，终点不含）：\n${candidates.map((item) =>
        `索引 ${item.index}｜${new Date(item.startTimestamp).toISOString()} 至 ${new Date(item.endTimestamp).toISOString()}｜${positions.map((position) => item.pillars[position]).join(' ')}｜司权${item.monthCommander}`).join('\n')}`;
    };
    const task = relationTasks[data.input.relationship];
    return { text: formatSections([
      { title: '八字双盘候选比较', lines: [tables.awaitingCandidates] },
      { title: '出生候选', lines: personIds.map(candidateText) },
      { lines: [formatComparison(comparison, persons, options?.detailMode === 'full')] },
      { title: '资料缺口', lines: [tables.candidateLimits] },
      { title: '解读口径', lines: schools },
      { lines: [classics] },
      ...(data.input.relationship !== 'general' ? [{ title: `${task.label}重点`, lines: [task.focus] }] : []),
      { lines: [`【问题】\n${question}`] },
    ]) };
  }
  const isFull = options?.detailMode === 'full';
  const chartText = (id: PersonId) => {
    const chart = charts[id];
    const pillars = positions.map((p) => { const item = chart.pillars[p]; return `${labels[p]}${item.ganZhi}（${item.tenGod}，藏${item.hiddenStems.map((hidden) => `${hidden.stem}${hidden.tenGod}`).join('、')}）`; });
    const birth = chart.candidate ? `候选时段 ${chart.candidate.index + 1}/${chart.candidate.total}：${new Date(chart.candidate.startTimestamp).toISOString()} 至 ${new Date(chart.candidate.endTimestamp).toISOString()}（终点不含），当地起点${chart.basis.localDateTime.replace('T', ' ')}；${chart.candidate.nextIndex === null ? '已是最后一个候选' : `下一候选索引${chart.candidate.nextIndex}`}；不能当作确定出生时刻或代表全部候选` : `出生钟表${chart.basis.localDateTime.replace('T', ' ')}`;
    const specialParts = [
      chart.transformation ? `化气${chart.transformation.pattern}（${chart.transformation.status}）` : isFull ? '化气未见日干配合' : '',
      chart.quzhi ? `曲直${chart.quzhi.route}（${chart.quzhi.status}）` : isFull ? '曲直未命中' : '',
      chart.conger?.route ? `从儿${chart.conger.route}（${chart.conger.status}）` : isFull ? '从儿未命中' : '',
      chart.conger?.competingWealth ? `从财优先${chart.conger.competingWealth}` : isFull ? '从财优先未命中' : '',
    ].filter(Boolean);
    const genderLabel = data.input[id].gender === 'male' ? '乾造（男）' : data.input[id].gender === 'female' ? '坤造（女）' : '';
    return `${persons[id]}：${genderLabel ? `性别${genderLabel}；` : ''}${birth}；时区${chart.basis.timeZoneId ?? `UTC${chart.basis.timezone >= 0 ? '+' : ''}${chart.basis.timezone}`}；日时依据${chart.basis.timeStandard === 'true-solar' ? '真太阳时' : '民用时间'}。\n${pillars.join('；')}；月令司权${chart.monthCommander.stem}；日主${chart.pillars.day.gan}${chart.pillars.day.stemElement}；旺衰模型${chart.strength.status}（月令${chart.strength.tendencies.month}、根气${chart.strength.tendencies.root}、结构${chart.strength.tendencies.structure}）；普通取格候选${chart.ordinaryPattern.candidate}（${chart.ordinaryPattern.source}）；${specialParts.length ? `${specialParts.join('；')}；` : ''}已核算路线优先${chart.patternOverview.pattern}；取用基础取向：有利${chart.usefulBaseline.favorable.join('、') || '待判'}，不利${chart.usefulBaseline.unfavorable.join('、') || '待判'}；${summarizeClimate(chart.climate)}。\n通根：${chart.natalFacts.roots.map((root) => `${labels[root.position]}${root.stem}${root.status}`).join('、')}。`;
  };
  const dm = compatibility.dayMasterRelation;
  const nayinAndSpousePalaceSummary = (() => {
    const y1 = charts.person1.pillars.year;
    const y2 = charts.person2.pillars.year;
    const d1 = charts.person1.pillars.day;
    const d2 = charts.person2.pillars.day;
    const nyEl1 = y1.naYin.slice(-1);
    const nyEl2 = y2.naYin.slice(-1);
    const dayPair = compatibility.comparisons.find(
      (pair) => pair.person1Pillar === 'day' && pair.person2Pillar === 'day',
    );
    const dayRelText = dayPair?.relations.length
      ? dayPair.relations.map((r) => r.name).join('、')
      : '无直接刑冲合害';
    const sp = compatibility.spousePalaceDeep;
    const spBadge = sp.isTianDeHe ? '（天地德合）' : sp.isTianKeDiChong ? '（天克地冲）' : '';
    return [
      `年命纳音合参：${persons.person1}年柱${y1.ganZhi}（${y1.naYin}）与${persons.person2}年柱${y2.ganZhi}（${y2.naYin}），纳音五行（${nyEl1}与${nyEl2}）供传统年命参考。`,
      `夫妻宫（日支）专论${spBadge}：${persons.person1}日支${d1.zhi}（本气${d1.hiddenStems[0]?.tenGod ?? ''}，自坐${d1.selfLifeStage}）与${persons.person2}日支${d2.zhi}（本气${d2.hiddenStems[0]?.tenGod ?? ''}，自坐${d2.selfLifeStage}），两盘日柱关系为：${dayRelText}；${sp.judgment}`,
    ].join('\n');
  })();
  const relations = compatibility.comparisons.filter((pair) => pair.relations.length).map((pair) => `${persons.person1}${labels[pair.person1Pillar]}${pair.person1GanZhi}与${persons.person2}${labels[pair.person2Pillar]}${pair.person2GanZhi}：${pair.relations.map((r) => r.name).join('、')}`);
  const groups = compatibility.combinations.map((item) => `${item.members.map((m) => m.branch).join('')}${item.name}${item.element}；${item.members.map((m) => `${m.branch}来自${m.sources.map((s) => `${persons[s.person]}${labels[s.pillar]}`).join('、')}`).join('；')}`);
  const mappings = (['person1', 'person2'] as const).map((obs) => {
    const tgt = obs === 'person1' ? 'person2' : 'person1';
    const items = compatibility.tenGodMappings
      .filter((item) => item.observer === obs)
      .map((item) => `${labels[item.pillar]}（干${item.stem}${item.stemTenGod}/支${item.branch}${item.branchMainTenGod}）`);
    return `${persons[obs]}观察${persons[tgt]}：${items.join('、')}`;
  });
  const task = relationTasks[data.input.relationship];
  const situationLines = buildMethodSituationDigest('bazi-synastry', data, question);
  const comparison = data.candidateComparison;
  const fc = compatibility.fortuneComparison;
  const fortuneText = fc ? [
    `【双方岁运合参】`,
    `参考时刻：${fc.referenceTime}；流年：${fc.sharedYear}，流月：${fc.sharedMonth}。`,
    ...personIds.map((id) => {
      const { dayun, yearTendency } = fc[id];
      const period = dayun
        ? `大运${dayun.ganZhi}（天干${dayun.stemElement}属${dayun.stemTendency}、地支${dayun.branchElement}属${dayun.branchTendency}，综合${dayun.overallTendency}）`
        : '童限';
      return `${persons[id]}：当前${period}；流年${fc.sharedYear}（天干${yearTendency.stemElement}属${yearTendency.stemTendency}、地支${yearTendency.branchElement}属${yearTendency.branchTendency}，综合${yearTendency.overallTendency}）。`;
    }),
    `双方大运跨柱关系：${fc.crossDayunRelations.map((r) => r.name).join('、') || '无直接合冲刑害'}。`,
  ].join('\n') : '';
  const sync = compatibility.annualSync;
  const syncText = sync ? [
    `【双方多年流年同步（${sync.startYear}–${sync.endYear}）】`,
    ...sync.years.map((item) => {
      if (item.sampleTimestamp === null) return `${item.year} 年：${item.reason}`;
      const details = personIds.map((id) => {
        const { dayun, yearTendency, spousePalaceRelations } = item[id];
        const branches = spousePalaceRelations.length ? `，日柱${spousePalaceRelations.join('、')}` : '';
        return `${persons[id]}[大运${dayun}，流年${yearTendency}${branches}]`;
      });
      const cycleRelations = item.crossDayunRelations.length ? `；大运关系：${item.crossDayunRelations.join('、')}` : '';
      return `${item.year} ${item.yearGanZhi}年（${item.syncAssessment}）：${details.join('；')}${cycleRelations}。`;
    }),
    sync.limitation,
  ].join('\n') : '';
  const hasTimingReq = Boolean(data.input.referenceTime || data.input.syncYears);
  const missingGender = !data.input.person1.gender || !data.input.person2.gender;
  const hasCandidate = Boolean(charts.person1.candidate || charts.person2.candidate);
  const timingGapNote = fc
    ? '双方大运与流年已按参考时刻比较。'
    : sync ? '双方动态岁运已按所选流年核对共同取样区间。'
    : hasTimingReq
      ? `已提供参考时刻或同步年份，但因${[
          hasCandidate ? '至少一方非精确出生（当前仅选定候选时段）' : '',
          missingGender ? '至少一方缺少性别（无法确定大运顺逆）' : '',
        ].filter(Boolean).join('且') || '岁运计算条件未齐'}，未展开双方动态岁运对比。`
      : '未提供参考时刻时未展开双方动态岁运对比。';
  const text = [
    `【八字双盘合盘】\n${chartText('person1')}\n${chartText('person2')}`,
    situationLines.length ? `【局势要点】\n${situationLines.join('\n')}` : '',
    isFull ? `【双方取用条件候选】\n${persons.person1}：${summarizeUsefulStrategy(charts.person1.usefulStrategy)}\n${persons.person2}：${summarizeUsefulStrategy(charts.person2.usefulStrategy)}` : '',
    isFull ? `【双方条件候选与对方盘面】\n${persons.person1}的条件候选在${persons.person2}盘中：${formatDirectionCoverage(compatibility.directionCoverage.person1FromPerson2)}\n${persons.person2}的条件候选在${persons.person1}盘中：${formatDirectionCoverage(compatibility.directionCoverage.person2FromPerson1)}` : '',
    isFull
      ? `【双方用神裁定与跨盘覆盖】\n互补等级：${compatibility.usefulGodComplementarity.level}（${substituteSynastryNames(compatibility.usefulGodComplementarity.judgment, persons)}）\n${persons.person1}用神在${persons.person2}盘中：${formatUsefulGodCoverage(compatibility.finalUsefulGodCoverage.person1FromPerson2)}\n${persons.person2}用神在${persons.person1}盘中：${formatUsefulGodCoverage(compatibility.finalUsefulGodCoverage.person2FromPerson1)}`
      : `【双方用神互补与盘面制衡】\n互补等级：${compatibility.usefulGodComplementarity.level}（${substituteSynastryNames(compatibility.usefulGodComplementarity.judgment, persons)}）\n${persons.person1}用神在${persons.person2}盘中：${formatUsefulGodCoverage(compatibility.finalUsefulGodCoverage.person1FromPerson2)}\n${persons.person2}用神在${persons.person1}盘中：${formatUsefulGodCoverage(compatibility.finalUsefulGodCoverage.person2FromPerson1)}\n${formatBaziSynastryBalance(compatibility.synastryBalance, persons, { compact: true })}`,
    isFull ? `【双盘喜忌互补与干支制衡关系】\n${formatBaziSynastryBalance(compatibility.synastryBalance, persons)}` : '',
    isFull ? `【双方格局透干条件】\n${persons.person1}：${formatPatternEvidence(charts.person1.patternEvidence)}\n${persons.person2}：${formatPatternEvidence(charts.person2.patternEvidence)}` : '',
    `【双方日主】\n${persons.person1}日主${dm.person1Stem}${dm.person1Element}对${persons.person2}日主${dm.person2Stem}${dm.person2Element}：${dm.person1ToPerson2}；反向：${dm.person2ToPerson1}。对方日干相对各自日主分别为${dm.person2AsPerson1TenGod}、${dm.person1AsPerson2TenGod}。\n${nayinAndSpousePalaceSummary}`,
    `【跨柱关系】\n${relations.join('；') || '未命中所列跨柱关系。'}`,
    `【跨盘三合三会】\n${groups.join('\n') || '未见所列跨盘三合三会成员齐备。'}`,
    `【双向十神】\n${mappings.join('\n')}`,
    fortuneText,
    syncText,
    comparison ? formatComparison(comparison, persons, options?.detailMode === 'full') : '',
    `【双方本命神煞】\n${persons.person1}：${formatBaziShenshaHits(charts.person1.shensha, options?.detailMode === 'full')}${options?.detailMode !== 'full' && charts.person1.shensha.unavailable.length ? `（${charts.person1.shensha.unavailable.map((item) => item.name).join('、')}因未提供性别未计算）` : ''}\n${persons.person2}：${formatBaziShenshaHits(charts.person2.shensha, options?.detailMode === 'full')}${options?.detailMode !== 'full' && charts.person2.shensha.unavailable.length ? `（${charts.person2.shensha.unavailable.map((item) => item.name).join('、')}因未提供性别未计算）` : ''}${options?.detailMode === 'full' ? `\n${charts.person1.shensha.rule}\n${persons.person1}：${charts.person1.shensha.limitation}\n${persons.person2}：${charts.person2.shensha.limitation}` : ''}`,
    hasTimingReq && !fc && !sync ? `【资料缺口】\n${timingGapNote}` : '',
    schools.length ? `【解读口径】\n${schools.join('\n')}` : '',
    classics,
    data.input.relationship !== 'general' ? `【${task.label}重点】\n${task.focus}` : '',
    `【问题】\n${question}`,
  ].filter(Boolean).join('\n\n');
  return { text };
}
