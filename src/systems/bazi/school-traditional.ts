import { JIN_SHEN_USEFUL_RULE } from './special-patterns';
import { shortPillarLabels as pillarLabels } from './pillar-labels';
import tables from './data/school-algorithms-tables.json';
import rules from './data/school-rules.json';
import { fillTemplate } from '../shared/declarative';
import { getStemWuxing, KE_MAP, SHENG_MAP } from '../ganzhi-foundation';
import { clampScore } from '../school-algorithms/shared';
import {
  collectChartElements,
  collectVisibleAndMainTenGods,
  getElementGroups,
  positions,
  summarizeMingGongCalibers,
  wealthTenGods,
  type BaziChartForSchoolEval,
  type SchoolVerdict,
} from './school-eval-shared';

// ==================== 3. 《子平真诠》格局派：独立相神/破格/成败等级 ====================

interface GejuRuleSpec {
  mode: '顺用' | '逆用' | '月外取用' | '顺势特殊格';
  xiangshen: string[];
  breakers: string[];
  rescues: string[];
}

const specialGejuRule: GejuRuleSpec = rules.specialGejuRule as GejuRuleSpec;
const gejuRules = new Map(rules.gejuRules.flatMap(({ names, rule }) => names.map(name => [name, rule as GejuRuleSpec] as const)));

function monthlySelection(chart: BaziChartForSchoolEval) {
  return chart.patternOverview.mode === 'main-qi-first'
    ? { pattern: chart.patternOverview.pattern, basis: `月令本气·${chart.pillars.month.hiddenStems[0].stem}` }
    : { pattern: chart.ordinaryPattern.candidate, basis: `${chart.ordinaryPattern.source}·${chart.ordinaryPattern.selectedStem}` };
}

const usesJinShenControl = ({ patternOverview }: BaziChartForSchoolEval) =>
  patternOverview.source === '外格优先条件模型' && patternOverview.pattern === '金神格';

export function buildTraditionalTriadSynthesis(chart: BaziChartForSchoolEval) {
  const isSpecial = chart.patternOverview.source !== '普通月令取格候选';
  const tradeoff = chart.usefulGod.tradeoffAnalysis;
  const climate = tradeoff?.climateVsBalance;
  const edge = tradeoff?.followEdgeAssessment;

  const patternStatus = chart.patternEvidence?.decision?.status;
  const patternReason = chart.patternEvidence?.decision?.reason;
  const patternView = isSpecial
    ? `特殊成格路线「${chart.patternOverview.pattern}」（${chart.patternOverview.source}）`
    : `月令立格「${chart.patternOverview.pattern}」${patternStatus ? `（当前条件：${patternStatus}${patternReason ? `，${patternReason}` : ''}）` : ''}`;

  const { special, conflict, broken, neutral, aligned, ordinary } = tables.triad;
  const result = (priorityRule: string, conflictSummary: string) => ({ patternView, priorityRule, conflictSummary });
  if (usesJinShenControl(chart)) return result(JIN_SHEN_USEFUL_RULE.basis, '金神火制按外格取用，月令调候单独列为参考。');
  if (isSpecial) return result(special.priority, edge?.kind === '假从/从格边缘'
    ? fillTemplate(special.edge, { summary: edge.summary }) : special.summary);
  if (climate?.status === '冲突') return result(fillTemplate(conflict.priority, { advice: climate.priorityAdvice }),
    climate.summary + (patternStatus === '破格' ? conflict.broken : ''));
  if (patternStatus === '破格') return result(broken.priority, broken.summary);
  if (chart.strength.status === '中和') return result(neutral.priority, tradeoff?.neutralGuidance?.tendencyNote ?? neutral.summary);
  if (climate?.status === '一致') return result(aligned.priority, climate.summary);
  return result(ordinary.priority, tradeoff?.mediationPaths.length
    ? fillTemplate(ordinary.mediation, { paths: tradeoff.mediationPaths.map(({ conflictType }) => conflictType).join('、') })
    : ordinary.summary);
}

export function evaluateGejuAlgorithm(
  chart: BaziChartForSchoolEval,
  triad: ReturnType<typeof buildTraditionalTriadSynthesis>,
): SchoolVerdict {
  const key = 'ordinaryRule' in chart.patternOverview ? chart.patternOverview.ordinaryRule : undefined;
  const isSpecial = key === undefined;
  const targetPattern = chart.patternOverview.pattern;
  const { pattern: monthlyPattern, basis: monthlyBasis } = monthlySelection(chart);
  const { stems, all } = collectVisibleAndMainTenGods(chart);
  const rawSpec = isSpecial ? specialGejuRule : gejuRules.get(key);
  if (!rawSpec) throw new Error(`格局派缺少${targetPattern}的取用规则。`);
  // 偏印无食神时依印绶顺用；见食神成枭神夺食方转财制枭逆用口径。
  const spec = key === '偏印' && all.has('食神') ? (rules.xiaoDuoShiRule as GejuRuleSpec) : rawSpec;
  const external = usesJinShenControl(chart);
  const mode = external ? '外格火制' : spec.mode;
  const route = external ? '制神' : '顺势';

  // 顺势取向不是明透事实。与普通格的十神口径一样，只在年、月、时干查透。
  const exposedElements = new Set<string>(isSpecial ? positions.filter(pos => pos !== 'day').map(pos => getStemWuxing(chart.pillars[pos].gan)) : []);
  const hiddenElements = new Set<string>(isSpecial ? positions.flatMap(pos => chart.pillars[pos].hiddenStems.map(h => getStemWuxing(h.stem))) : []);
  const presentXiangshen = isSpecial
    ? chart.usefulGod.favorableWuxing.filter(w => exposedElements.has(w) || hiddenElements.has(w)).map(w => `${route}${w}`)
    : spec.xiangshen.filter((g) => all.has(g));
  const exposedXiangshen = isSpecial
    ? chart.usefulGod.favorableWuxing.filter(w => exposedElements.has(w)).map(w => `${route}${w}`)
    : spec.xiangshen.filter((g) => stems.has(g));

  // 破格忌神检测（结合独立规则与 patternEvidence）
  const strongSealExempt = (key === '正印' || key === '偏印')
    && ['极强', '身强', '偏强'].includes(chart.strength.status);
  const metalWaterShangGuanExempt = key === '伤官'
    && chart.pillars.day.stemElement === '金'
    && (chart.pillars.month.branchElement === '水' || '亥子'.includes(chart.pillars.month.zhi));
  const evidenceBreakers = chart.patternEvidence?.decision?.breakers?.filter((b) => b.effective) ?? [];
  const ruleBreakersHit = isSpecial
    ? []
    : spec.breakers.filter((g) => {
        if (!all.has(g)) return false;
        // 建禄/月刃格只有在缺少财官食伤护格时才将比劫视为破格
        if (spec.mode === '月外取用' && presentXiangshen.length > 0) return false;
        // 身强印旺见财抑太过，不以破印论
        if (strongSealExempt && wealthTenGods.has(g)) return false;
        // 金水伤官见官暖局调候，不按普通伤官见官破格
        if (metalWaterShangGuanExempt && g === '正官') return false;
        // 七杀格见财：若同时见印化杀则财不算直接破格
        if (key === '七杀' && wealthTenGods.has(g) && (all.has('正印') || all.has('偏印'))) {
          return false;
        }
        return true;
      });

  const rescueHit = isSpecial
    ? []
    : [...new Set(
        ruleBreakersHit.flatMap((breaker) => {
          const officerRescues: Record<string, string[]> = rules.officerRescues;
          const dedicated = key === '正官' ? officerRescues[breaker] : undefined;
          if (dedicated) return dedicated.filter((god) => all.has(god));
          return spec.rescues.filter((g) => all.has(g) && !ruleBreakersHit.includes(g));
        }),
      )];

  const ordinaryStatus = isSpecial ? undefined : chart.patternEvidence?.decision?.status;
  const hasUnrepairedEvidenceBreaker = ordinaryStatus === '破格' || evidenceBreakers.some((b) => b.repairStatus === '不满足');
  const hasPendingEvidenceBreaker = evidenceBreakers.some((b) => b.repairStatus === '暗藏或遥隔待引');
  const hasRepairedEvidenceBreaker = evidenceBreakers.length > 0 && evidenceBreakers.every(b => b.repairStatus === '满足');

  let grade: '上格清纯' | '成格微瑕' | '破格有救' | '破格有救意' | '破格待救' | '格神暗藏待透' | '偏成待运引透' | '格成待扶承财' | '轻度破格偏破' | '平常';
  let score: number;
  if (hasUnrepairedEvidenceBreaker || (ruleBreakersHit.length > 0 && rescueHit.length === 0)) {
    grade = '破格待救';
    score = clampScore(38 - ruleBreakersHit.length * 5 - evidenceBreakers.length * 4 + (exposedXiangshen.length > 0 ? 6 : 0));
  } else if (hasPendingEvidenceBreaker || hasRepairedEvidenceBreaker || (ruleBreakersHit.length > 0 && rescueHit.length > 0)) {
    grade = hasPendingEvidenceBreaker ? '破格有救意' : '破格有救';
    score = clampScore(62 + rescueHit.length * 4 - ruleBreakersHit.length * 3 - (hasPendingEvidenceBreaker ? 4 : 0));
  } else if (ordinaryStatus === '格神暗藏待透' || ordinaryStatus === '偏成待运引透' ||
    ordinaryStatus === '格成待扶承财' || ordinaryStatus === '轻度破格偏破' || ordinaryStatus === '平常') {
    // 相神明透不代表格神本身已透、已成。沿用未达上格的权重，直接标明原盘条件。
    grade = ordinaryStatus;
    score = clampScore(68 + presentXiangshen.length * 3);
  } else if (exposedXiangshen.length > 0 || (isSpecial && chart.usefulGod.tradeoffAnalysis?.followEdgeAssessment?.kind !== '假从/从格边缘')) {
    grade = '上格清纯';
    score = clampScore(84 + Math.min(10, exposedXiangshen.length * 4));
  } else {
    grade = '成格微瑕';
    score = clampScore(68 + presentXiangshen.length * 3);
  }

  const breakerText = evidenceBreakers.length
    ? `有效破格项：${evidenceBreakers.map((b) => `${b.label}(救应${b.repairStatus})`).join('、')}`
    : ruleBreakersHit.length
      ? `格局破忌：见${ruleBreakersHit.join('、')}${rescueHit.length ? `（幸有${rescueHit.join('、')}救应）` : '（缺显性救应）'}`
      : '未见明透有效破格项';

  const xiangshenText = presentXiangshen.length
    ? `相神护格：${presentXiangshen.join('、')}${exposedXiangshen.length ? `（明透${exposedXiangshen.join('、')}）` : '（藏支待透）'}`
    : `相神（需${spec.xiangshen.slice(0, 3).join('/')}）原局未显，待岁运引出`;

  const clarity = chart.usefulGod.clarityProfile;
  const storehouse = chart.usefulGod.storehouseProfile;
  const caliber = summarizeMingGongCalibers(chart);
  const storehouseGejuLine = storehouse?.entries.length
    ? [`四库开闭与格局护神：${storehouse.entries.map((e) => `${pillarLabels[e.position]}${e.branch}(${e.tenGodRole}·${e.openState}·${e.wuxingTone})`).join('；')}`]
    : [];
  const clarityGejuLine = clarity
    ? [`格神与用神清浊：${clarity.truthStatus}·${clarity.clarityStatus}·${clarity.avoidControlStatus}${clarity.evidence.length ? `（${clarity.evidence.slice(0, 2).join('；')}）` : ''}`]
    : [];
  const caliberGejuLine = caliber ? [`三垣命宫三口径参考：${caliber.summary}`] : [];

  return {
    findings: [
      `月令${isSpecial ? '候选' : '取格'}：${monthlyPattern}（${monthlyBasis}${isSpecial ? '' : `；${mode}`}）`,
      `路线总序：${targetPattern}（${chart.patternOverview.source}${isSpecial ? `；${mode}` : ''}）；${breakerText}`,
      `格局成败等级「${grade}」（${score}/100）：${xiangshenText}`,
      `格局与扶抑调候权衡：${triad.patternView}；${triad.priorityRule}`,
      ...clarityGejuLine,
      ...storehouseGejuLine,
      ...caliberGejuLine,
    ],
    structuredVerdict: {
      stance: `${targetPattern}（${mode}）·${grade}`,
      primaryFocus: tables.schoolFocus.geju,
      favorableSignals: [
        ...(presentXiangshen.length ? [`格局相神：${presentXiangshen.join('、')}`] : []),
        ...(rescueHit.length && ruleBreakersHit.length ? [`救应之神：${rescueHit.join('、')}`] : []),
        ...(clarity?.clarityStatus === '清纯' && grade !== '破格待救' ? [`用神成色：${clarity.truthStatus}·清纯`] : []),
      ],
      riskSignals: [
        ...(ruleBreakersHit.length ? [`破格忌神：${ruleBreakersHit.join('、')}`] : []),
        ...evidenceBreakers.map((b) => `${b.label}(${b.repairStatus})`),
        ...(clarity?.clarityStatus === '混浊待清' ? ['用神混浊待清'] : []),
        ...(clarity?.avoidControlStatus === '忌神肆虐' ? ['主忌神肆虐待制'] : []),
      ],
      score,
      keyConclusion: `立「${targetPattern}」按${mode}定为「${grade}」（${score}/100）；${xiangshenText}。`,
      signals: { patternGrade: grade },
    },
  };
}

// ==================== 4. 《穷通宝鉴》调候派：寒暖燥湿急缓引擎 ====================

export function evaluateTiaohouAlgorithm(
  chart: BaziChartForSchoolEval,
  triad: ReturnType<typeof buildTraditionalTriadSynthesis>,
): SchoolVerdict {
  const monthBranch = chart.monthCommander.branch || chart.pillars.month.zhi;
  const chartElems = collectChartElements(chart);

  const season = rules.climateSeasons.find(({ branches }) => branches.includes(monthBranch)) ?? rules.defaultClimate;
  const { nature: climateNature, urgency, risk: climateRiskTag } = season;
  if (chart.climate.applicability === '特殊格暂不套用普通调候') {
    return {
      findings: [
        `节气${chart.climate.currentJieqi ?? '按月令当季论'}，月支${monthBranch}·${climateNature}，仅列季候背景`,
        `${chart.patternOverview.pattern}：${chart.climate.applicability}。${triad.priorityRule}`,
      ],
      structuredVerdict: {
        stance: '特殊格只核季候背景', primaryFocus: '不以普通格调候倒置特殊格取用',
        favorableSignals: [], riskSignals: ['须另核格势能否维持'],
        keyConclusion: '不给普通格调候分与主药次序。', signals: {},
      },
    };
  }
  const candidate = chart.climate.candidates.find(item => item.status === '满足');
  const referenceOrder = [...new Set([...(candidate?.favorableOrder ?? []), candidate?.usefulElement]
    .filter((element): element is string => Boolean(element)))];
  const preferredElements = referenceOrder.length ? referenceOrder : season.preferred;

  const primaryElem = preferredElements[0];
  const stems = candidate?.recommendationStems ?? [];
  const specific = stems.find(stem => getStemWuxing(stem) === primaryElem);
  const visible = (stem: string) => positions.filter(pos => chart.pillars[pos].gan === stem);
  const hidden = (stem: string) => positions.filter(pos => chart.pillars[pos].hiddenStems.some(h => h.stem === stem));
  const stemEvidence = stems.map(stem => {
    const facts = [...visible(stem).map(pos => pillarLabels[pos] + '干见'), ...hidden(stem).map(pos => pillarLabels[pos] + '支藏')];
    return stem + (facts.join('、') || '不见');
  });
  const hasPrimaryInChart = specific
    ? visible(specific).length > 0 || positions.some(pos => chart.pillars[pos].hiddenStems[0]?.stem === specific)
    : chartElems.has(primaryElem);
  const hasSecondaryInChart = preferredElements[1] ? chartElems.has(preferredElements[1]) : false;

  let score = season.score;
  if (hasPrimaryInChart) score += 26;
  else if (hasSecondaryInChart) score += 10;
  else if (urgency === '极急') score -= 14;
  score = clampScore(score);

  const climateHits = chart.climate.candidates
    .slice(0, 4)
    .map((c) => `${c.label}(${c.status})`)
    .join('、');
  const climateTradeoff = chart.usefulGod.tradeoffAnalysis?.climateVsBalance;
  const hiddenOnly = !hasPrimaryInChart && (specific ? hidden(specific).length > 0 : positions.some(pos =>
    chart.pillars[pos].hiddenStems.some(({ stem }) => getStemWuxing(stem) === primaryElem)));
  const sameElementOnly = specific && !hiddenOnly && !hasPrimaryInChart && positions.some(pos =>
    chart.pillars[pos].stemElement === primaryElem || chart.pillars[pos].hiddenStems.some(({ stem }) => getStemWuxing(stem) === primaryElem));
  const presenceLabel = hasPrimaryInChart ? `原局已见调候首选「${primaryElem}」`
    : hiddenOnly ? `调候首选「${primaryElem}」仅支藏，未透干或占本气`
      : sameElementOnly ? `原局见${primaryElem}但未见所列${specific}，同五行异干不代取`
        : `原局缺调候首选「${primaryElem}」，须待岁运补足`;

  const stance = `调候${urgency}·${climateNature}（首选${primaryElem}）`;
  const clarity = chart.usefulGod.clarityProfile;
  const storehouse = chart.usefulGod.storehouseProfile;
  const climateStoreEntries = (storehouse?.entries ?? [])
    .filter((e) => (e.storedElement === '水' || e.storedElement === '火' || e.storedElement === primaryElem) && (e.clashCount > 0 || e.openState === '透干自开'));
  const clarityTiaohouLine = clarity
    ? [`调候与用神真假清浊：${clarity.truthStatus}·${clarity.clarityStatus}·${clarity.avoidControlStatus}`]
    : [];
  const storeTiaohouLine = climateStoreEntries.length
    ? [`调候库气动静：${climateStoreEntries.map((e) => `${pillarLabels[e.position]}${e.branch}(${e.storedElement}${e.role}·${e.openState})`).join('；')}`]
    : [];

  return {
    findings: [
      `节气${chart.climate.currentJieqi ?? '按月令当季论'}，月令${chart.strength.month.season}（月支${monthBranch}·${climateNature}；调候急缓：「${urgency}」，${referenceOrder.length ? '候选参考顺序' : '按月令常规参看'}：${preferredElements.join('、')}，${presenceLabel}）`,
      `调候候选：${climateHits || '未命中显性调候条目'}${stemEvidence.length ? '；候选逐干核对：' + stemEvidence.join('，') : ''}`,
      `调候与扶抑权衡：${climateTradeoff ? `[${climateTradeoff.status}] ${climateTradeoff.summary}；优先级建议：${climateTradeoff.priorityAdvice}` : triad.priorityRule}`,
      ...clarityTiaohouLine,
      ...storeTiaohouLine,
    ],
    structuredVerdict: {
      stance,
      primaryFocus: tables.schoolFocus.tiaohou,
      favorableSignals: [
        `调候首选五行：${preferredElements.join('、')}`,
        ...(hasPrimaryInChart ? [`原局见${specific ?? primaryElem}，另核调候是否得力`] : []),
        ...(clarity?.truthStatus === '真神得用' ? [`用神真神得用（${clarity.clarityStatus}）`] : []),
      ],
      riskSignals: [
        ...(urgency !== '从缓' ? [`${climateNature}（${climateRiskTag}）`] : []),
        ...(!hasPrimaryInChart ? [sameElementOnly ? presenceLabel : hiddenOnly ? `调候主药${primaryElem}仅支藏待引` : `原局缺调候主药${primaryElem}`] : []),
        ...(climateTradeoff?.status === '冲突' ? ['调候与扶抑存在冲突张力'] : []),
        ...(clarity?.truthStatus === '虚浮无根' ? ['主用神虚浮无根，调候力道偏浅'] : []),
      ],
      score,
      keyConclusion: `月支${monthBranch}属${climateNature}（急缓=${urgency}），首选${primaryElem}，${presenceLabel}（调候分${score}/100）。`,
      signals: {
        favorableElements: [...preferredElements],
        primaryClimateElement: primaryElem,
        climateUrgency: urgency,
      },
    },
  };
}

// ==================== 5. 子平扶抑派：独立扶抑算法 ====================

export function evaluateZipingAlgorithm(
  chart: BaziChartForSchoolEval,
  triad: ReturnType<typeof buildTraditionalTriadSynthesis>,
): SchoolVerdict {
  const isSpecial = chart.patternOverview.source !== '普通月令取格候选';
  const dayElement = chart.pillars.day.stemElement;
  const { support, drain } = getElementGroups(dayElement);
  const isStrong = ['身强', '偏强', '极强'].includes(chart.strength.status);
  const isWeak = ['身弱', '偏弱', '极弱'].includes(chart.strength.status);

  const favElems = chart.usefulGod.favorableWuxing.length
    ? chart.usefulGod.favorableWuxing
    : isStrong
      ? drain
      : isWeak
        ? support
        : [SHENG_MAP[dayElement as keyof typeof SHENG_MAP], KE_MAP[dayElement as keyof typeof KE_MAP]].filter(Boolean);
  const avoidElems = chart.usefulGod.unfavorableWuxing.length
    ? chart.usefulGod.unfavorableWuxing
    : isStrong
      ? support
      : isWeak
        ? drain
        : [];

  const chartElems = collectChartElements(chart);
  const hasFavInChart = favElems.some((e) => chartElems.has(e));
  const mediationPaths = chart.usefulGod.tradeoffAnalysis?.mediationPaths ?? [];
  const climateConflict = chart.usefulGod.tradeoffAnalysis?.climateVsBalance.status === '冲突';

  const isTrueTransform = chart.patternOverview.source === '五合化气条件模型';
  const isAdjacentBind = !isSpecial
    && chart.transformation?.status === '合绊（合而不化）'
    && chart.transformation.adjacent;
  let score = chart.strength.status === '中和' ? 78 : isSpecial ? 74 : 62;
  if (hasFavInChart) score += 10;
  if (!isSpecial && chart.strength.strongRoot && isWeak) score += 6;
  if (climateConflict) score -= 8;
  score -= Math.min(12, mediationPaths.length * 4);
  score = clampScore(score);

  const stance = isSpecial
    ? usesJinShenControl(chart) ? JIN_SHEN_USEFUL_RULE.basis : `特殊格顺势（${chart.patternOverview.pattern}·喜${favElems.join('、')}）`
    : isStrong
      ? `扶抑抑强·喜${favElems.join('、')}`
      : isWeak
        ? `扶抑扶弱·喜${favElems.join('、')}`
        : `中和动态平衡·顺${favElems.join('、')}`;

  const mediationNote = mediationPaths.length
    ? `病药通关：${mediationPaths.map((m) => `${m.conflictType}→${m.primaryRemedy}`).join('；')}`
    : '';
  const bindPosLabel = chart.transformation?.partnerPosition === 'month'
    ? '月干'
    : chart.transformation?.partnerPosition === 'hour'
      ? '时干'
      : '年干';
  const strengthLine = isTrueTransform
    ? `月支${chart.monthCommander.branch}司权${chart.monthCommander.stem}；日主本命原气「${chart.strength.transformationFeedback?.originalStatus ?? chart.strength.status}」，但已真化成格（${chart.patternOverview.pattern}），舍原身扶抑而从化神顺势`
    : isAdjacentBind && chart.transformation
      ? `月支${chart.monthCommander.branch}司权${chart.monthCommander.stem}；日主旺衰模型为「${chart.strength.status}」（日干${chart.transformation.dayStem}与紧贴${bindPosLabel}${chart.transformation.partner}合而不化形成合绊，按正格扶抑兼辨岁运冲开解绊）`
      : `月支${chart.monthCommander.branch}司权${chart.monthCommander.stem}；日主旺衰模型为「${chart.strength.status}」`;

  const clarity = chart.usefulGod.clarityProfile;
  const storehouse = chart.usefulGod.storehouseProfile;
  const caliber = summarizeMingGongCalibers(chart);
  const monthly = monthlySelection(chart);
  const storehouseRisks = (storehouse?.entries ?? [])
    .filter((e) => e.openState === '过冲损根' || e.openState === '冲墓损根')
    .map((e) => `${pillarLabels[e.position]}${e.branch}${e.openState}`);

  return {
    findings: [
      strengthLine,
      `月令${isSpecial ? '候选' : '取格'}「${monthly.pattern}」（${monthly.basis}）；用神主用「${chart.usefulGod.useful}」（喜${favElems.join('、') || '随运平衡'}）`,
      `扶抑·调候·格局三线权衡：${triad.priorityRule}（${triad.conflictSummary}）`,
      ...(clarity ? [`用神成色（真假/清浊/制忌）：${clarity.summary}`] : []),
      ...(storehouse ? [`四库开闭（扶抑库墓）：${storehouse.summary}`] : []),
      ...(caliber ? [`三垣三口径参验：${caliber.summary}`] : []),
      ...(mediationNote ? [mediationNote] : []),
    ],
    structuredVerdict: {
      stance,
      primaryFocus: tables.schoolFocus.ziping,
      favorableSignals: [
        `扶抑喜用五行：${favElems.join('、')}`,
        ...(hasFavInChart ? ['原局已见喜用五行呼应'] : []),
        ...(chart.strength.hasRoot ? ['日主地支有根可承'] : []),
        ...(clarity?.truthStatus === '真神得用' ? [`真神得用（${clarity.clarityStatus}）`] : []),
        ...(clarity?.avoidControlStatus === '忌神受制' ? ['主忌神受制'] : []),
        ...(caliber?.alignsFav ? [`命宫${caliber.active.ganZhi}呼应喜用五行`] : []),
      ],
      riskSignals: [
        ...(avoidElems.length ? [`扶抑忌神五行：${avoidElems.join('、')}`] : []),
        ...(isAdjacentBind && chart.transformation ? [`日干${chart.transformation.dayStem}${chart.transformation.partner}合绊牵制待解`] : []),
        ...(climateConflict ? ['与寒暖调候存在张力'] : []),
        ...(clarity && (clarity.truthStatus === '虚浮无根' || clarity.truthStatus === '原局缺位') ? [`主用神${clarity.truthStatus}`] : []),
        ...(clarity?.avoidControlStatus === '忌神肆虐' ? ['主忌神肆虐'] : []),
        ...storehouseRisks,
        ...mediationPaths.slice(0, 2).map((m) => `${m.conflictType}需${m.primaryRemedy}`),
      ],
      score,
      keyConclusion: `${stance}；忌${avoidElems.join('、') || '偏枯'}（扶抑平衡分${score}/100）。`,
      signals: {
        favorableElements: [...favElems],
        avoidElements: [...avoidElems],
        strengthBias: isSpecial ? 'special' : isStrong ? 'suppress-strong' : isWeak ? 'support-weak' : 'balanced',
      },
    },
  };
}
