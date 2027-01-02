import { natalSchoolEvidence } from './shared/natal-school-evidence';
import { promptSynastryNames } from '../prompt/prompt-question';
import { evaluateBaziSchoolAlgorithms } from './bazi/school-algorithms';
import { formatBaziRuleSummary, selectedMingShen } from './bazi/rule-summary';
import { formatBeijingTimestamp } from './prompt-format';
import { formatSections, substituteSynastryNames } from './shared/declarative';
import { pillarPositions as positions, pillarLabels as labels } from './bazi/pillar-labels';
import { formatBaziGenderLabel, getSpouseTenGods } from './bazi/natal-facts';
import tables from './bazi/data/bazi-synastry-tables.json';
import type { z } from 'zod';
import type { baziSynastryIndependentInput } from '../schemas/birth';
import { getBranchWuxing } from './ganzhi-foundation';
import { comparePillars } from './bazi/natal-facts';
import { buildPillarFact, resolveBaziDayHour } from './bazi/pillars';
import { buildDayMasterStrength } from './bazi/strength';
import { determineUsefulGod } from './bazi/useful-god';
import { alternateDstClock, shichenBoundaryMinutes, shichenLongitudeWindow } from './shared/natal-boundary';
import { formatCivilDateTime, formatCompactUtcOffset, HOUR_MS } from './shared/civil-time';
import { baziSchools } from './bazi/prompt-options';
import { summarizeClimate } from './bazi/climate';
import { summarizeUsefulStrategy } from './bazi/useful-strategy';
import { formatPatternEvidence } from './bazi/pattern-evidence';
import { formatBaziShenshaHits } from './bazi/shensha';
import { formatDirectionCoverage, formatUsefulGodCoverage } from './bazi/direction-coverage';
import { selectBaziClassics } from './classics/bazi';
import { dedupeExcerpts, formatClassicExcerpts } from './classics/types';
import { parseQuestionContext } from './question-context';
import { digestBaziSynastry } from './situation-digest/synastry-bazi';
import type { DigestRecord } from './situation-digest/types';
import { renderBaziSynastryAutoFortune } from './bazi-synastry-fortune';
import { buildBaziSynastryRelationshipBlock, isMinorSynastryCase, resolveSynastryRelationship } from './bazi-synastry-topic';
import { sanitizeMinorRomanceWording } from './minor-guard';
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
    `- 日柱与月柱互动：日柱呈「${balance.dayPillarDisplayPattern ?? balance.dayPillarPattern}」（${balance.dayPillarRelations.join('、') || '无直接刑冲合害'}）；月柱（提纲）为「${balance.monthPillarRelations.join('、') || '无直接刑冲合害'}」。`,
    `- 干支合冲制衡：全盘跨柱合类（五合/六合按柱对计；含跨盘三合三会）${balance.harmonyCount} 处 vs 冲刑害类 ${balance.clashHarmCount} 处（${balance.dualColPairCount ? `合与刑害同柱 ${balance.dualColPairCount} 处，净合 ${balance.netHarmonyCount} vs 实计冲刑害 ${balance.netClashHarmCount}，` : ''}${balance.overallBalanceTag}；相破另列不计）${balance.crossPillarModulations.length ? `；${balance.crossPillarModulations.map(replaceNames).join('；')}` : ''}。`,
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
  return `【全部候选组合比较】\n双方候选分别 ${comparison.person1Candidates} 与 ${comparison.person2Candidates} 段，共 ${comparison.total} 组。\n共同事实（每组均出现）：\n${comparison.common.map(factText).join('\n') || '无'}\n变化事实（当前页 ${comparison.variable.length} / 全部 ${comparison.variableTotal} 条，偏移 ${comparison.page.offset}）：\n${variable.map(factText).join('\n') || '无'}${comparison.variable.length > variable.length ? `\n本页另有 ${comparison.variable.length - variable.length} 条变化事实，展开完整模式可列出本页全部。` : ''}${comparison.page.nextOffset === null ? '' : `\n可传翻页偏移 ${comparison.page.nextOffset} 查看下一页。`}\n${comparison.limitation}`;
}

export function renderBaziSynastryPrompt(data: BaziSynastryData, question: string, options: Input['prompt'], currentTime?: string) {
  const schools = [...new Set(options?.schools ?? [])].map((id) => `${baziSchools[id].label}：${baziSchools[id].task}`);
  const { charts, compatibility } = data, persons = promptSynastryNames(data.input);
  schools.unshift(`双方排盘口径：${formatBaziRuleSummary(data.input.rules)}。`);
  for (const id of ['person1', 'person2'] as const) {
    const auxiliary = selectedMingShen(charts[id]?.extraPalaces);
    if (auxiliary) schools.push(`${persons[id]}：${auxiliary}。`);
  }
  if (options?.schools?.length) {
    schools.push(...natalSchoolEvidence(options?.schools, (['person1', 'person2'] as const).map(id =>
      ({ name: persons[id], chart: charts[id] })), evaluateBaziSchoolAlgorithms));
    if (!charts.person1 || !charts.person2) schools.push('未选定出生时段的一方只比较候选共性，不代取第一盘。');
  }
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
      if (!candidates.length) {
        const chart = charts[id]!;
        const four = positions.map(key => chart.pillars[key].ganZhi).join(' ');
        return `${persons[id]}：精确出生，不需要候选索引。四柱 ${four}｜司权${chart.monthCommander.stem}。`;
      }
      const selected = data.input[id].candidateIndex;
      return `${persons[id]}：${selected === undefined ? '未选定' : `当前索引 ${selected}`}；候选如下（北京时间，终点不含）：\n${candidates.map((item) =>
        `索引 ${item.index}｜${formatBeijingTimestamp(new Date(item.startTimestamp).toISOString())} 至 ${formatBeijingTimestamp(new Date(item.endTimestamp).toISOString())}｜${positions.map((position) => item.pillars[position]).join(' ')}｜司权${item.monthCommander}`).join('\n')}`;
    };
    const isMinorCand = isMinorSynastryCase(data, question, currentTime);
    const taskRel = isMinorCand && (data.input.relationship === 'marriage' || data.input.relationship === 'inlaws') ? 'children' : data.input.relationship;
    const task = relationTasks[taskRel];
    return { hasAutoTiming: false, text: formatSections([
      { title: '八字双盘候选比较', lines: [tables.awaitingCandidates] },
      { title: '出生候选', lines: personIds.map(candidateText) },
      { lines: [formatComparison(comparison, persons, options?.detailMode === 'full')] },
      { title: '资料缺口', lines: [tables.candidateLimits] },
      { title: '解读口径', lines: schools },
      { lines: [classics] },
      ...(taskRel !== 'general' ? [{ title: `${task.label}重点`, lines: [task.focus] }] : []),
      { lines: [`【问题】\n${question}`] },
    ]) };
  }
  const isFull = options?.detailMode === 'full';
  const effectiveRelationship = resolveSynastryRelationship(data.input.relationship, question);
  const isMinorSyn = isMinorSynastryCase(data, question, currentTime);
  const isChildren = effectiveRelationship === 'children' || isMinorSyn;
  const chartText = (id: PersonId) => {
    const chart = charts[id];
    const pillars = positions.map((p) => { const item = chart.pillars[p]; return `${labels[p]}${item.ganZhi}（${item.tenGod}，藏${item.hiddenStems.map((hidden) => `${hidden.stem}${hidden.tenGod}`).join('、')}）`; });
    const birth = chart.candidate ? `候选时段 ${chart.candidate.index + 1}/${chart.candidate.total}：${formatBeijingTimestamp(new Date(chart.candidate.startTimestamp).toISOString())} 至 ${formatBeijingTimestamp(new Date(chart.candidate.endTimestamp).toISOString())}（终点不含），当地起点${chart.basis.localDateTime.replace('T', ' ')}；${chart.candidate.nextIndex === null ? '已是最后一个候选' : `下一候选索引${chart.candidate.nextIndex}`}；不能当作确定出生时刻或代表全部候选` : `出生钟表${chart.basis.localDateTime.replace('T', ' ')}`;
    const specialParts = [
      chart.transformation ? `化气${chart.transformation.pattern}（${chart.transformation.status}）` : isFull ? '化气未见日干配合' : '',
      chart.quzhi && (isFull || chart.quzhi.status === '条件成立') ? `曲直${chart.quzhi.route}（${chart.quzhi.status}）` : isFull ? '曲直未命中' : '',
      chart.conger && ((chart.conger.route && (isFull || chart.conger.status === '条件成立')) || chart.conger.competingWealth)
        ? (chart.conger.competingWealth ? `从财优先${chart.conger.competingWealth}` : `从儿${chart.conger.route}（${chart.conger.status}）`)
        : isFull ? '从儿/从财未命中' : '',
    ].filter(Boolean);
    const genderLabel = formatBaziGenderLabel(data.input[id].gender);
    const tzLabel = chart.basis.timeZoneId ?? formatCompactUtcOffset(chart.basis.timezone);
    const adjusted = 'calculationClock' in chart.basis && (chart.basis.trueSolar || chart.basis.usedChinaDstCorrection)
      ? `；排盘钟表${formatCivilDateTime(chart.basis.calculationClock).replace('T', ' ')}${chart.basis.usedChinaDstCorrection ? '（已扣夏令时）' : ''}`
      : '';
    const showClockMeta = isFull || chart.basis.timezone !== 8 || Boolean(chart.basis.timeZoneId) || chart.basis.timeStandard === 'true-solar';
    const boundaryNotice = (() => {
      if (chart.basis.timeStandard === 'true-solar' || data.input[id].clock.kind !== 'exact') return '';
      const m = chart.basis.localDateTime.match(/T(\d{2}):(\d{2})/);
      if (!m) return '';
      const { hour, minute } = 'calculationClock' in chart.basis
        ? chart.basis.calculationClock : { hour: Number(m[1]), minute: Number(m[2]) };
      const { minDist, distToPrevOdd } = shichenBoundaryMinutes(hour, minute);
      if (minDist <= 35) {
        return `（临界提示：距邻近换时仅${minDist}分钟，未经出生地真太阳时校正）`;
      }
      if (distToPrevOdd <= 75) {
        const bTs = 'utcTimestamp' in chart.basis && typeof chart.basis.utcTimestamp === 'number'
          ? chart.basis.utcTimestamp
          : Date.parse(`${chart.basis.localDateTime}Z`) - chart.basis.timezone * HOUR_MS;
        const sec = new Date(bTs).getUTCSeconds();
        const win = shichenLongitudeWindow(bTs, chart.basis.timezone, hour, minute, sec);
        return `（未经真太阳时校正：约${win.west.label}以西折真太阳时将退入前一时辰，约${win.east.label}以东进入下一时辰${win.crossesDateLine ? '；跨日界线' : ''}）`;
      }
      return '';
    })();
    const rawDst = 'chinaDstWarning' in chart.basis && chart.basis.chinaDstWarning ? chart.basis.chinaDstWarning : '';
    const cleanDst = rawDst.replace(/[，,]?请核对后在出生地选择中国城市[^。]*。?/gu, '').trim();
    const dstBoundaryAddon = (() => {
      if (!cleanDst || chart.basis.timeStandard === 'true-solar') return '';
      const alternative = alternateDstClock(chart.basis.localDateTime);
      if (!alternative) return '';
      const { shifted: { hour: h, minute: min, second }, adjacent, crosses, timestamp } = alternative;
      // 子初退至亥时时需重新取日干。早子与晚子是否同日还取决于用户的换日规则。
      const { day: altDayGz, hour: altHourGz } = resolveBaziDayHour(adjacent, data.input.rules ?? {});
      const targetBranch = altHourGz[1]!;
      const win = crosses ? null : shichenLongitudeWindow(timestamp, chart.basis.timezone, h, min, second);
      const cutLon = win ? `（约${win.west.label}以西，已计均时${win.eot >= 0 ? '+' : ''}${win.eot.toFixed(1)}分）` : '';
      const oldHourEl = getBranchWuxing(chart.pillars.hour.zhi);
      const newHourEl = getBranchWuxing(targetBranch);
      const partnerId: PersonId = id === 'person1' ? 'person2' : 'person1';
      const partner = charts[partnerId];
      const altDayPillar = altDayGz !== chart.pillars.day.ganZhi
        ? buildPillarFact(altDayGz, altDayGz[0]!, true, data.input.rules?.earthRule)
        : chart.pillars.day;
      const altHourPillar = buildPillarFact(altHourGz, altDayPillar.gan, false, data.input.rules?.earthRule);
      const altPillars = { ...chart.pillars, day: altDayPillar, hour: altHourPillar };
      const altStrength = buildDayMasterStrength(altPillars, chart.monthCommander.stem);
      const altUseful = determineUsefulGod({
        pillars: altPillars,
        strength: altStrength,
        patternOverview: chart.patternOverview,
        patternEvidence: chart.patternEvidence,
        transformation: chart.transformation,
        climate: chart.climate,
        climateDecision: chart.climateDecision,
        monthCommander: chart.monthCommander,
      });
      const oldCrossDay = comparePillars(chart.pillars.hour, partner.pillars.day).map((r) => r.name).join('/') || '平';
      const newCrossDay = comparePillars(altHourPillar, partner.pillars.day).map((r) => r.name).join('/') || '平';
      const oldCrossMonth = comparePillars(chart.pillars.hour, partner.pillars.month).map((r) => r.name).join('/') || '平';
      const newCrossMonth = comparePillars(altHourPillar, partner.pillars.month).map((r) => r.name).join('/') || '平';
      const relDiffParts = [
        oldCrossDay !== newCrossDay ? `时×对方日${oldCrossDay}→${newCrossDay}` : '',
        oldCrossMonth !== newCrossMonth ? `时×对方月${oldCrossMonth}→${newCrossMonth}` : '',
      ].filter(Boolean);
      const usefulChanged = altUseful.useful !== chart.usefulGod.useful
        || altUseful.favorableWuxing.join('') !== chart.usefulGod.favorableWuxing.join('');
      const favShift = `去${chart.pillars.hour.zhi}${oldHourEl}添${targetBranch}${newHourEl}`
        + `${altDayGz !== chart.pillars.day.ganZhi ? `，日柱改${altDayGz}` : ''}`
        + `，${usefulChanged ? `用神${chart.usefulGod.useful}→${altUseful.useful}(喜${altUseful.favorableWuxing.join('')})` : '用神不变'}`
        + `${relDiffParts.length ? `，双盘跨柱合刑破同步重构：${relDiffParts.join('；')}` : '，时×对方日月关系不变'}`;
      return `；减1小时约${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}${crosses ? '已退' : `紧邻换时分界${cutLon}，若偏西退`}入${targetBranch}时，时柱改「${altHourGz}」（${favShift}）`;
    })();
    const dstNote = cleanDst ? `（⚠️ ${cleanDst}${dstBoundaryAddon}）` : '';
    const climateStatus = chart.usefulGod.tradeoffAnalysis?.climateVsBalance.status;
    const climateNote = climateStatus === '冲突'
      ? `${summarizeClimate(chart.climate)}（调候与扶抑分歧时以最终用神裁定为纲）`
      : summarizeClimate(chart.climate);
    const weakCommanderClarify = ['偏弱', '身弱', '极弱'].includes(chart.strength.status) && chart.usefulGod.primaryReason === '司令'
      ? `（月令${chart.monthCommander.stem}司权助身但原局克泄偏重，故仍判${chart.strength.status}，仍按扶抑取用）`
      : '';
    const usefulLine = `最终用神裁定：主用${chart.usefulGod.useful}${weakCommanderClarify}（喜${chart.usefulGod.favorableWuxing.join('、') || '随运平衡'}，忌${chart.usefulGod.unfavorableWuxing.join('、') || '无定'}）；调候参考：${climateNote}`;
    return `${persons[id]}：${genderLabel ? `性别${genderLabel}；` : ''}${birth}${showClockMeta ? `；时区${tzLabel}；日时依据${chart.basis.timeStandard === 'true-solar' ? '真太阳时' : '民用时间'}` : ''}${adjusted}${dstNote}${boundaryNotice}。\n${pillars.join('；')}；月令司权${chart.monthCommander.stem}；日主${chart.pillars.day.gan}${chart.pillars.day.stemElement}；旺衰模型${chart.strength.status}${isFull ? `（月令${chart.strength.tendencies.month}、根气${chart.strength.tendencies.root}、结构${chart.strength.tendencies.structure}）` : ''}；普通取格候选${chart.ordinaryPattern.candidate}（${chart.ordinaryPattern.source}）；${specialParts.length ? `${specialParts.join('；')}；` : ''}已核算路线优先${chart.patternOverview.pattern}；${usefulLine}。\n通根：${chart.natalFacts.roots.map((root) => `${labels[root.position]}${root.stem}${root.status}`).join('、')}。`;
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
    const spImpact = sp.isTianDeHe
      ? '天地德合：日柱天干五合兼地支六合，主默契吸附与家庭重心易共振。'
      : sp.isTianKeDiChong
        ? '天克地冲：日柱干克支冲并行，主核心相处节奏与底线碰撞显著，宜借各自印食通关。'
        : '';
    const p1Hits = compatibility.tenGodMappings
      .filter((item) => item.observer === 'person1' && (item.pillar === 'month' || item.pillar === 'day'))
      .map((item) => `${labels[item.pillar]}呈${item.stemTenGod}/${item.branchMainTenGod}`);
    const p2Hits = compatibility.tenGodMappings
      .filter((item) => item.observer === 'person2' && (item.pillar === 'month' || item.pillar === 'day'))
      .map((item) => `${labels[item.pillar]}呈${item.stemTenGod}/${item.branchMainTenGod}`);
    const mutualTenGodLine = `互视十神要点：${persons.person1}见${persons.person2}日主为${dm.person2AsPerson1TenGod}（${p1Hits.join('、') || '无'}）；${persons.person2}见${persons.person1}日主为${dm.person1AsPerson2TenGod}（${p2Hits.join('、') || '无'}）。`;
    const spouseStarSummary = (id: PersonId) => {
      const gender = data.input[id].gender;
      if (!gender) return '';
      const targetGods = getSpouseTenGods(gender);
      const roleName = gender === 'male' ? '妻星（财星）' : '夫星（官杀）';
      const dist = charts[id].natalFacts.tenGodDistribution;
      const hits = targetGods.flatMap((god) => {
        const item = dist.find((d) => d.tenGod === god);
        if (!item || (!item.visible.length && !item.hidden.length)) return [];
        const v = item.visible.map((p) => labels[p].slice(0, 1)).join('');
        const h = item.hidden.map((x) => labels[x.position].slice(0, 1)).join('');
        return [`${god}(${[v ? `透${v}` : '', h ? `藏${h}` : ''].filter(Boolean).join('·')})`];
      });
      return `${persons[id]}${roleName}：${hits.join('、') || '原局明暗皆缺'}`;
    };
    const spouseStarLine = isChildren ? '' : [spouseStarSummary('person1'), spouseStarSummary('person2')].filter(Boolean).join('；');
    const spouseCrossLine = isChildren ? '' : (() => {
      const checkPartnerRole = (ownerId: PersonId, partnerId: PersonId) => {
        const gender = data.input[ownerId].gender;
        if (!gender) return '';
        const targets = getSpouseTenGods(gender);
        const roleLabel = gender === 'male' ? '妻星' : '夫星';
        const partnerHits = compatibility.tenGodMappings
          .filter((item) => item.observer === ownerId && (targets.includes(item.stemTenGod) || targets.includes(item.branchMainTenGod)))
          .map((item) => `${labels[item.pillar].slice(0, 1)}${targets.includes(item.stemTenGod) ? `${item.stem}(${item.stemTenGod})` : `${item.branch}(${item.branchMainTenGod})`}`);
        const dayStar = partnerHits.find((x) => x.startsWith('日'));
        if (!partnerHits.length) return `${persons[partnerId]}四柱明面无${persons[ownerId]}${roleLabel}`;
        return `${persons[partnerId]}盘见${persons[ownerId]}${roleLabel}${dayStar ? `（直落日柱${dayStar.slice(1)}）` : `（${partnerHits.slice(0, 2).join('、')}）`}`;
      };
      const parts = [checkPartnerRole('person1', 'person2'), checkPartnerRole('person2', 'person1')].filter(Boolean);
      return parts.length ? `配偶星与夫妻宫交叉印证：${parts.join('；')}。` : '';
    })();
    return [
      mutualTenGodLine,
      ...(spouseStarLine ? [`配偶星底盘：${spouseStarLine}。`] : []),
      ...(spouseCrossLine ? [spouseCrossLine] : []),
      ...(isFull ? [`年命纳音合参：${persons.person1}年柱${y1.ganZhi}（${y1.naYin}）与${persons.person2}年柱${y2.ganZhi}（${y2.naYin}），纳音五行（${nyEl1}与${nyEl2}）供传统年命参考。`] : [`年命纳音：${y1.naYin} vs ${y2.naYin}。`]),
      `${isChildren ? '日柱（日支）专论' : '夫妻宫（日支）专论'}${spBadge}：${persons.person1}日支${d1.zhi}（本气${d1.hiddenStems[0]?.tenGod ?? ''}，自坐${d1.selfLifeStage}）与${persons.person2}日支${d2.zhi}（本气${d2.hiddenStems[0]?.tenGod ?? ''}，自坐${d2.selfLifeStage}），两盘日柱关系为：${dayRelText}；${sp.judgment}${spImpact ? ` ${spImpact}` : ''}`,
    ].join('\n');
  })();
  const relations = compatibility.comparisons.filter((pair) => pair.relations.length).map((pair) => `${persons.person1}${labels[pair.person1Pillar]}${pair.person1GanZhi}与${persons.person2}${labels[pair.person2Pillar]}${pair.person2GanZhi}：${pair.relations.map((r) => r.name).join('、')}`);
  const groups = compatibility.combinations.map((item) => `${item.members.map((m) => m.branch).join('')}${item.name}${item.element}；${item.members.map((m) => `${m.branch}来自${m.sources.map((s) => `${persons[s.person]}${labels[s.pillar]}`).join('、')}`).join('；')}`);
  const mappings = (['person1', 'person2'] as const).map((obs) => {
    const tgt = obs === 'person1' ? 'person2' : 'person1';
    const items = compatibility.tenGodMappings
      .filter((item) => item.observer === obs)
      .map((item) => isFull
        ? `${labels[item.pillar]}（干${item.stem}${item.stemTenGod}/支${item.branch}${item.branchMainTenGod}）`
        : `${labels[item.pillar].slice(0, 1)}${item.stem}${item.stemTenGod}/${item.branch}${item.branchMainTenGod}`);
    return `${persons[obs]}视${persons[tgt]}：${items.join('、')}`;
  });
  const taskRel = isMinorSyn && (data.input.relationship === 'marriage' || data.input.relationship === 'inlaws') ? 'children' : data.input.relationship;
  const task = relationTasks[taskRel];
  const situationLines = digestBaziSynastry(data as unknown as DigestRecord, parseQuestionContext(question));
  const comparison = data.candidateComparison;
  const fc = compatibility.fortuneComparison;
  const fortuneText = fc ? [
    `【双方岁运合参】`,
    `参考时刻：${formatBeijingTimestamp(fc.referenceTime)}；流年：${fc.sharedYear}，流月：${fc.sharedMonth}。`,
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
  const syncText = sync ? (() => {
    let prevCrossKey = '';
    const rows = sync.years.map((item) => {
      if ('reason' in item) return `${item.year} 年：${item.reason}`;
      const details = personIds.map((id) => {
        const pInfo = item[id];
        const { dayun, yearTendency, spousePalaceRelations } = pInfo;
        const hiddenSpouse = 'hiddenSpouseNote' in pInfo && pInfo.hiddenSpouseNote ? `，${pInfo.hiddenSpouseNote}` : '';
        const branches = spousePalaceRelations.length ? `，日柱${spousePalaceRelations.join('、')}` : '';
        return `${persons[id]}[${dayun === '童限' ? dayun : `大运${dayun}`}，流年${yearTendency}${branches}${hiddenSpouse}]`;
      });
      const crossKey = `${item.person1.dayun}|${item.person2.dayun}|${item.crossDayunRelations.join('、')}`;
      const showCycleRel = item.crossDayunRelations.length > 0 && crossKey !== prevCrossKey;
      if (item.crossDayunRelations.length > 0) prevCrossKey = crossKey;
      const cycleRelations = showCycleRel ? `；大运关系：${item.crossDayunRelations.join('、')}` : '';
      const crossForm = 'crossFormations' in item && Array.isArray(item.crossFormations) && item.crossFormations.length
        ? `；跨盘引动：${item.crossFormations.join('、')}` : '';
      const resTag = 'resonanceWindow' in item && item.resonanceWindow ? `｜${item.resonanceWindow}` : '';
      return `${item.year} ${item.yearGanZhi}年${item.span}（${item.syncAssessment}${resTag}）：${details.join('；')}${cycleRelations}${crossForm}。`;
    });
    const winSummary = 'syncWindowsSummary' in sync && sync.syncWindowsSummary ? [`共振窗口提示：${sync.syncWindowsSummary}`] : [];
    return [`【双方多年流年同步（${sync.startYear}–${sync.endYear}）】`, ...winSummary, ...rows, sync.limitation].join('\n');
  })() : '';
  const { text: autoFortuneText, hasTiming: hasAutoTiming } = renderBaziSynastryAutoFortune(data, persons, question, currentTime, isChildren);
  const safeSyncText = (isChildren || (effectiveRelationship !== 'marriage' && effectiveRelationship !== 'general')) && syncText
    ? sanitizeMinorRomanceWording(syncText.replace(/同步动婚引动期/g, '双盘日柱岁运共振期').replace(/同步动婚引动|单边婚动引动/g, '日柱岁运引动'))
    : syncText;
  const safeAutoFortuneText = isChildren && autoFortuneText
    ? sanitizeMinorRomanceWording(autoFortuneText.replace(/同步动婚引动（双造同引配偶星或合动夫妻宫）/g, '双盘日柱与财官岁运共振引动'))
    : autoFortuneText;
  const relationshipBlock = buildBaziSynastryRelationshipBlock(data, question, currentTime);
  const hasTimingReq = Boolean(data.input.referenceTime || data.input.syncYears);
  const missingGender = !data.input.person1.gender || !data.input.person2.gender;
  const hasCandidate = Boolean(charts.person1.candidate || charts.person2.candidate);
  const timingGapNote = fc
    ? '双方大运与流年已按参考时刻比较。'
    : sync ? '双方动态岁运已按所选流年逐段核对共同区间。'
    : autoFortuneText
      ? ''
      : hasTimingReq
        ? `已提供参考时刻或同步年份，但因${[
            hasCandidate ? '至少一方非精确出生（当前仅选定候选时段）' : '',
            missingGender ? '至少一方缺少性别（无法确定大运顺逆）' : '',
          ].filter(Boolean).join('且') || '岁运计算条件未齐'}，未展开双方动态岁运对比。`
        : '未提供参考时刻时未展开双方动态岁运对比。';
  const renderCoverageLine = (owner: PersonId, partner: PersonId, coverage: Parameters<typeof formatUsefulGodCoverage>[0]) => {
    const ownerChart = charts[owner];
    const formatted = formatUsefulGodCoverage(coverage);
    const body = ['偏弱', '身弱', '极弱'].includes(ownerChart.strength.status) && ownerChart.usefulGod.primaryReason === '司令'
      ? formatted.replace('（司令，', '（扶抑·兼参月令司权，')
      : formatted;
    return `${persons[owner]}用神在${persons[partner]}盘中：${body}`;
  };
  const coverageSummaryLines = [
    `互补等级：${compatibility.usefulGodComplementarity.level}（${substituteSynastryNames(compatibility.usefulGodComplementarity.judgment, persons)}）`,
    renderCoverageLine('person1', 'person2', compatibility.finalUsefulGodCoverage.person1FromPerson2),
    renderCoverageLine('person2', 'person1', compatibility.finalUsefulGodCoverage.person2FromPerson1),
  ].join('\n');
  const text = [
    `【八字双盘合盘】\n${chartText('person1')}\n${chartText('person2')}`,
    situationLines.length ? `【局势要点】\n${situationLines.join('\n')}` : '',
    isFull ? `【双方取用条件候选】\n${persons.person1}：${summarizeUsefulStrategy(charts.person1.usefulStrategy)}\n${persons.person2}：${summarizeUsefulStrategy(charts.person2.usefulStrategy)}` : '',
    isFull ? `【双方条件候选与对方盘面】\n${persons.person1}的条件候选在${persons.person2}盘中：${formatDirectionCoverage(compatibility.directionCoverage.person1FromPerson2)}\n${persons.person2}的条件候选在${persons.person1}盘中：${formatDirectionCoverage(compatibility.directionCoverage.person2FromPerson1)}` : '',
    isFull
      ? `【双方用神裁定与跨盘覆盖】\n${coverageSummaryLines}`
      : `【双方用神互补与盘面制衡】\n${coverageSummaryLines}\n${formatBaziSynastryBalance(compatibility.synastryBalance, persons, { compact: true })}`,
    isFull ? `【双盘喜忌互补与干支制衡关系】\n${formatBaziSynastryBalance(compatibility.synastryBalance, persons)}` : '',
    isFull ? `【双方格局透干条件】\n${persons.person1}：${formatPatternEvidence(charts.person1.patternEvidence)}\n${persons.person2}：${formatPatternEvidence(charts.person2.patternEvidence)}` : '',
    `【双方日主】\n${persons.person1}日主${dm.person1Stem}${dm.person1Element}对${persons.person2}日主${dm.person2Stem}${dm.person2Element}：${dm.person1ToPerson2}；反向：${dm.person2ToPerson1}。对方日干相对各自日主分别为${dm.person2AsPerson1TenGod}、${dm.person1AsPerson2TenGod}。\n${nayinAndSpousePalaceSummary}`,
    `【跨柱关系】\n${relations.join('；') || '未命中所列跨柱关系。'}`,
    `【跨盘三合三会】\n${groups.join('\n') || '未见所列跨盘三合三会成员齐备。'}`,
    `【双向十神】\n${mappings.join('\n')}`,
    relationshipBlock,
    fortuneText,
    safeAutoFortuneText,
    safeSyncText,
    comparison ? formatComparison(comparison, persons, options?.detailMode === 'full') : '',
    (() => {
      const missingGenderOwners = [
        charts.person1.shensha.unavailable.length ? persons.person1 : '',
        charts.person2.shensha.unavailable.length ? persons.person2 : '',
      ].filter(Boolean);
      const compactGenderNote = !isFull && missingGenderOwners.length
        ? `\n${missingGenderOwners.join('、')}：元辰、铁扫帚因未提供性别未计算`
        : '';
      const p1ShenshaOpts = isFull ? { excludeRomantic: isMinorSyn } : { commonOnly: true, pillars: charts.person1.pillars, excludeRomantic: isMinorSyn };
      const p2ShenshaOpts = isFull ? { excludeRomantic: isMinorSyn } : { commonOnly: true, pillars: charts.person2.pillars, excludeRomantic: isMinorSyn };
      const ruleText = isMinorSyn ? charts.person1.shensha.rule.replace(/红鸾天喜、/gu, '') : charts.person1.shensha.rule;
      return `【双方本命神煞】\n${persons.person1}：${formatBaziShenshaHits(charts.person1.shensha, isFull, undefined, p1ShenshaOpts)}\n${persons.person2}：${formatBaziShenshaHits(charts.person2.shensha, isFull, undefined, p2ShenshaOpts)}${isFull ? `\n${ruleText}\n${persons.person1}：${charts.person1.shensha.limitation}\n${persons.person2}：${charts.person2.shensha.limitation}` : compactGenderNote}`;
    })(),
    hasTimingReq && !fc && !sync && !autoFortuneText ? `【资料缺口】\n${timingGapNote}` : '',
    `【解读口径】\n${schools.join('\n')}`,
    classics,
    taskRel !== 'general'
      ? `【${task.label}重点】\n${task.focus}${/创业|合伙|股权/.test(question) ? '\n涉及创业合伙/股权分配：须重点核对双盘比劫分利、印食护持、大运同步与财库制衡，明确主控权责与退出边界。' : ''}`
      : /创业|合伙|股权/.test(question)
        ? '【合伙股权焦点】\n涉及创业合伙/股权分配：须重点核对双盘比劫分利、印食护持、大运同步与财库制衡，明确主控权责与退出边界。'
        : '',
    `【问题】\n${question}`,
  ].filter(Boolean).join('\n\n');
  return { text, hasAutoTiming };
}
