import { shortPillarLabels as pillarLabels } from './pillar-labels';
import tables from './data/school-algorithms-tables.json';
import { kvLines, fillTemplate } from '../shared/declarative';
import rules from './data/school-rules.json';
import definitions from '../school-algorithms/definitions.json';
import { getStemWuxing, getTenStar } from '../ganzhi-foundation';
import { clampScore, type SchoolAlgorithmEvaluation } from '../school-algorithms/shared';
import {
  bodyTenGods,
  collectVisibleAndMainTenGods,
  getDayMasterElement,
  getElementGroups,
  hostPositions,
  positions,
  supportTenGods,
  targetTenGods,
  type BaziChartForSchoolEval,
  type BaziSchoolId,
  type SchoolVerdict,
} from './school-eval-shared';
import {
  buildTraditionalTriadSynthesis,
  evaluateGejuAlgorithm,
  evaluateTiaohouAlgorithm,
  evaluateZipingAlgorithm,
} from './school-traditional';

export {
  buildTraditionalTriadSynthesis,
  evaluateGejuAlgorithm,
  evaluateTiaohouAlgorithm,
  evaluateZipingAlgorithm,
  resolveGejuRule,
  type GejuRuleSpec,
} from './school-traditional';

const tombStems: Partial<Record<string, string>> = rules.tombStems;
const tombClashPartner: Record<string, string> = rules.tombClashPartner;

function classifyTombTenGods(dayStem: string, tombStem: string): string {
  const tenGod = getTenStar(dayStem, tombStem);
  return tables.tombTenGods.find(({ gods }) => gods.includes(tenGod))?.tag ?? '比劫库';
}

type WorkGroup = keyof typeof rules.workRelationGroups;
const workGroupByRelation = new Map(Object.entries(rules.workRelationGroups)
  .flatMap(([group, names]) => names.map((name) => [name, group as WorkGroup] as const)));
type WorkRule = { when: string[]; score: number; captures?: boolean; finding?: string; warning?: string };
const workRules: Record<WorkGroup, readonly WorkRule[]> = tables.mangpaiRelations;

function evaluateMangpaiWorkPaths(chart: BaziChartForSchoolEval): SchoolVerdict {
  const hostItems: string[] = [];
  const guestItems: string[] = [];
  const tiList: string[] = [];
  const yongList: string[] = [];
  const hostTargets: string[] = [];

  for (const pos of positions) {
    const p = chart.pillars[pos];
    const mainGod = p.hiddenStems[0]?.tenGod ?? '';
    const desc = `${pillarLabels[pos]}柱${p.ganZhi}(${p.tenGod}${mainGod ? `/支${mainGod}` : ''})`;
    if (hostPositions.has(pos)) {
      hostItems.push(desc);
      if (pos !== 'day' && targetTenGods.has(p.tenGod)) hostTargets.push(`${pillarLabels[pos]}干${p.tenGod}`);
      if (targetTenGods.has(mainGod)) hostTargets.push(`${pillarLabels[pos]}支${mainGod}`);
    } else {
      guestItems.push(desc);
    }

    if (pos !== 'day' && bodyTenGods.has(p.tenGod)) tiList.push(`${pillarLabels[pos]}干${p.tenGod}`);
    if (pos !== 'day' && targetTenGods.has(p.tenGod)) yongList.push(`${pillarLabels[pos]}干${p.tenGod}`);
    if (bodyTenGods.has(mainGod)) tiList.push(`${pillarLabels[pos]}支${mainGod}`);
    if (targetTenGods.has(mainGod)) yongList.push(`${pillarLabels[pos]}支${mainGod}`);
  }

  const workRelations: string[] = [];
  const zhiYongList: string[] = [];
  const heYongList: string[] = [];
  const chuanZhiList: string[] = [];
  const tombWorkList: string[] = [];
  const openedTombPairs = new Set<string>();
  let hasHostWealthOfficerTomb = false;
  const antiWorkWarnings: string[] = [];
  let hostGuestLinkCount = 0;
  let hostCapturesGuestTarget = false;
  let workScore = 30; // 基础分

  for (const rel of chart.natalFacts.relations) {
    const group = workGroupByRelation.get(rel.name);
    if (!group) continue;
    const hasHost = rel.positions.some((pos) => hostPositions.has(pos));
    const hasGuest = rel.positions.some((pos) => !hostPositions.has(pos));
    const mixed = hasHost && hasGuest;
    const scope = mixed ? '主宾联动' : hasHost ? '主位内做功' : '宾位互作用';
    if (mixed) hostGuestLinkCount++;
    const isStemRel = rel.name === '天干五合' || rel.name === '天干相冲';
    const gods = rel.positions.map((pos) => ({
      isHost: hostPositions.has(pos),
      god: isStemRel ? chart.pillars[pos].tenGod : chart.pillars[pos].hiddenStems[0]?.tenGod ?? '',
    }));
    const targets = gods.filter(({ god }) => targetTenGods.has(god));
    const hostYong = targets.filter(({ isHost }) => isHost);
    const guestYong = targets.filter(({ isHost }) => !isHost);
    const flags: Record<string, boolean> = {
      mixed, host: hasHost, yong: targets.length > 0,
      hostYong: hostYong.length > 0, guestYong: guestYong.length > 0,
      ti: gods.some(({ god }) => bodyTenGods.has(god)),
      hostTi: gods.some(({ isHost, god }) => isHost && bodyTenGods.has(god)),
    };
    const relPositions = rel.positions.map((pos) => pillarLabels[pos]).join('') + rel.values.join('');
    const relation = relPositions + rel.name;
    const tombTag = rel.name === '六冲' && rel.values.some((value) => tombStems[value]) ? '·冲开墓库' : '';
    workRelations.push(`${relation}(${scope}${tombTag})`);
    const rule = workRules[group].find(({ when }) => when.every((flag) => flags[flag]));
    if (rule) {
      const copy = { positions: relPositions, relation, scope,
        host: hostYong.map(({ god }) => god).join('、'), guest: guestYong.map(({ god }) => god).join('、') };
      const findings = group === 'combine' ? heYongList : group === 'harm' ? chuanZhiList : zhiYongList;
      workScore += rule.score;
      hostCapturesGuestTarget ||= Boolean(rule.captures);
      if (rule.finding) findings.push(fillTemplate(rule.finding, copy));
      if (rule.warning) antiWorkWarnings.push(fillTemplate(rule.warning, copy));
    }

    if (group !== 'control' || (rel.name !== '六冲' && rel.name !== '相刑')) continue;
    const pairKey = [...rel.positions].sort().join(':');
    for (const pos of rel.positions) {
      const { zhi } = chart.pillars[pos];
      const tombStem = tombStems[zhi];
      if (!tombStem) continue;
      const tombPairKey = `${pos}@${pairKey}`;
      if (openedTombPairs.has(tombPairKey)) continue;
      openedTombPairs.add(tombPairKey);
      const tomb = classifyTombTenGods(chart.pillars.day.gan, tombStem);
      const wealthOrOffice = tomb === '财库' || tomb === '官杀库';
      const isHost = hostPositions.has(pos);
      workScore += wealthOrOffice ? hasHost ? 20 : 10 : 8;
      if (wealthOrOffice && hasHost) {
        hostCapturesGuestTarget = true;
        hasHostWealthOfficerTomb = true;
      }
      const actionLabel = wealthOrOffice
        ? (hasHost ? '开库得财官' : '开库引动（宾位互冲，非主位直取）')
        : '开库引动';
      tombWorkList.push(`${pillarLabels[pos]}支${zhi}(${isHost ? '主位' : '宾位'}${getStemWuxing(tombStem)}库/${tomb})逢${rel.name}${actionLabel}`);
    }
  }

  // 检查闭藏墓库（未逢冲刑）
  const closedTombs: string[] = [];
  for (const pos of positions) {
    const zhi = chart.pillars[pos].zhi;
    const tombStem = tombStems[zhi];
    if (!tombStem) continue;
    const isOpened = chart.natalFacts.relations.some(
      (r) => (r.name === '六冲' || r.name === '相刑') && r.positions.includes(pos),
    );
    if (!isOpened) {
      const tombType = classifyTombTenGods(chart.pillars.day.gan, tombStem);
      const ownerTag = hostPositions.has(pos) ? '主位' : '宾位';
      workScore += 3;
      closedTombs.push(
        `${pillarLabels[pos]}支${zhi}(${ownerTag}${tombType}闭藏，待岁运见${tombClashPartner[zhi]}冲开)`,
      );
    }
  }

  // 化用做功检测（连续相生链）
  const { all: allGods } = collectVisibleAndMainTenGods(chart);
  const huaYongList = rules.workChains.filter(({ groups }) =>
    groups.every((group) => group.some((god) => allGods.has(god)))).map(({ score, label }) => {
    workScore += score;
    return label;
  });

  if (hostTargets.length > 0) workScore += 8;
  const finalScore = clampScore(workScore, 10, 98);

  const methods = [
    ['制用', zhiYongList, 3], ['穿制', chuanZhiList, 2], ['合用', heYongList, 3],
    ['化用', huaYongList, undefined], ['开库', [...new Set(tombWorkList)], 3], ['闭库待开', closedTombs, 2],
  ] as const;
  const methodSummaries = kvLines(methods.map(([label, hits, limit]) => [label, hits.slice(0, limit).join('、')]));

  const hasWealthOfficerTomb = hasHostWealthOfficerTomb;
  const workAxisType = (() => {
    if (antiWorkWarnings.length >= 2 && !hostCapturesGuestTarget) return '宾反制主（防损耗）';
    if (hasWealthOfficerTomb) return '主位开财官库做功';
    if (zhiYongList.length > 0 || chuanZhiList.length > 0) return '以体冲穿制用做功';
    if (heYongList.some((h) => h.includes('主位合取') || h.includes('自合得用'))) return '以体合用做功';
    if (huaYongList.length > 0) return '化用流通做功';
    if (antiWorkWarnings.length > 0) return '宾反制主（局部受扰）';
    return '平缓流通/待岁运引动';
  })();

  const activeWorkTypes = methods.slice(0, 5).filter(([, hits]) => hits.length > 0).length;

  let efficiency = '偏低';
  if ((hostCapturesGuestTarget || hasWealthOfficerTomb) && activeWorkTypes >= 2 && antiWorkWarnings.length === 0) {
    efficiency = '高';
  } else if (hostCapturesGuestTarget || hostTargets.length > 0 || activeWorkTypes >= 2 || hostGuestLinkCount > 0) {
    efficiency = '中';
  }

  const tierLabel = tables.mangpaiTiers.find(({ min }) => finalScore >= min)?.label
    ?? tables.mangpaiTiers.at(-1)!.label;

  const hostGainText = hostTargets.length
    ? `主位自坐${hostTargets.slice(0, 3).join('、')}${hostCapturesGuestTarget ? '且主宾联动取宾位财官' : ''}`
    : hostCapturesGuestTarget
      ? '主位虽未自坐财官，但通过合冲穿开库将宾位财官收归主位'
      : '主位暂未直接占财官，亦乏强力收宾路径，须借大运流年合冲引动做功';

  const warningText = antiWorkWarnings.length ? `；反制警示：${antiWorkWarnings.slice(0, 2).join('、')}` : '';

  const favorableSignals: string[] = [];
  if (hasWealthOfficerTomb) favorableSignals.push('冲刑开财官墓库做功');
  if (zhiYongList.length) favorableSignals.push(`制用路径${zhiYongList.length}条`);
  if (chuanZhiList.length) favorableSignals.push(`穿制路径${chuanZhiList.length}条`);
  if (heYongList.some((h) => !h.includes('防分夺'))) favorableSignals.push('合用收宾/自合得用');
  if (huaYongList.length) favorableSignals.push(huaYongList.join('、'));
  if (hostTargets.length) favorableSignals.push(`主位坐${hostTargets.slice(0, 2).join('、')}`);

  return {
    findings: [
      `宾位[年月]：${guestItems.join('、')}；主位[日时]：${hostItems.join('、')}`,
      `体用归属：体（日主/印/比/食伤）=${tiList.slice(0, 6).join('、') || '无显'}；用（财/官杀）=${yongList.slice(0, 6).join('、') || '无显'}`,
      `做功路径候选：${workRelations.slice(0, 8).join('；') || '未见典型合冲穿刑做功，宜察生克流通'}`,
      `做功方式与墓库：${methodSummaries.join('；') || '未见明显制化合穿开库，属平缓流通结构'}`,
      `盲派断语要点：做功效率「${efficiency}」；主位得用判断：${hostGainText}${warningText}；做功量化：${finalScore}/100（主轴：${workAxisType}）`,
    ],
    structuredVerdict: {
      stance: `盲派做功·${workAxisType}（效率${efficiency}）`,
      primaryFocus: tables.schoolFocus.mangpai,
      favorableSignals: favorableSignals.length ? favorableSignals : ['原局做功平缓，待岁运合冲引动'],
      riskSignals: antiWorkWarnings.length ? antiWorkWarnings : (closedTombs.length ? [`墓库闭藏待冲：${closedTombs[0]}`] : []),
      score: finalScore,
      keyConclusion: `做功分${finalScore}/100，主轴「${workAxisType}」，层次定性：${tierLabel}。`,
      signals: { workAxis: workAxisType },
    },
  };
}

// ==================== 2. 新派：月令空亡反断重算算法 ====================

function evaluateXinpaiFacts(chart: BaziChartForSchoolEval): SchoolVerdict {
  const dayVoids = new Set(chart.pillars.day.voidBranches);
  const yearVoids = new Set(chart.pillars.year.voidBranches);
  const voidHits: string[] = [];
  const monthVoidByDay = dayVoids.has(chart.pillars.month.zhi);
  const yearVoidByDay = dayVoids.has(chart.pillars.year.zhi);
  const hourVoidByDay = dayVoids.has(chart.pillars.hour.zhi);

  for (const pos of positions) {
    const zhi = chart.pillars[pos].zhi;
    if (dayVoids.has(zhi)) voidHits.push(`${pillarLabels[pos]}支${zhi}(日空)`);
    else if (yearVoids.has(zhi)) voidHits.push(`${pillarLabels[pos]}支${zhi}(年空)`);
  }

  const rootStatusByPos = new Map(chart.natalFacts.roots.map((r) => [r.position, r.status]));
  const floatingStems = chart.natalFacts.roots
    .filter((r) => r.status.includes('无根') || r.status.includes('虚浮'))
    .map((r) => `${pillarLabels[r.position]}干${r.stem}(${r.status})`);

  const dayElement = getDayMasterElement(chart);
  const { support: supportElems, drain: drainElems } = getElementGroups(dayElement);
  const tradStrong = ['身强', '偏强', '极强'].includes(chart.strength.status);
  const tradWeak = ['身弱', '偏弱', '极弱'].includes(chart.strength.status);

  const monthStemFloat = (rootStatusByPos.get('month') ?? '').includes('无根');
  const hourStemFloat = (rootStatusByPos.get('hour') ?? '').includes('无根');
  const dayBranchVoid = dayVoids.has(chart.pillars.day.zhi) || yearVoids.has(chart.pillars.day.zhi);

  const yearMainGod = chart.pillars.year.hiddenStems[0]?.tenGod ?? '';
  const dayMainGod = chart.pillars.day.hiddenStems[0]?.tenGod ?? '';
  const monthMainGod = chart.pillars.month.hiddenStems[0]?.tenGod ?? '';

  let xinpaiStrengthStatus: '新派身旺' | '新派身弱' | '新派中和';
  let xinpaiRecomputedReversed = false;
  const voidImpactNotes: string[] = [];

  if (monthVoidByDay) {
    const yearSupport = supportTenGods.has(yearMainGod);
    const daySupport = supportTenGods.has(dayMainGod);
    const monthStemSupport = supportTenGods.has(chart.pillars.month.tenGod);
    const hourStemSupport = supportTenGods.has(chart.pillars.hour.tenGod);

    const weights = [
      [yearSupport, yearVoidByDay ? 1.1 : 2.2], [daySupport, dayBranchVoid ? 0.5 : 1.4],
      [monthStemSupport, 0.5], [hourStemSupport, hourVoidByDay ? 0.5 : 1.0],
    ] as const;
    const power = weights.reduce((total, [support, weight]) => total + (support ? weight : -weight), 0);
    xinpaiStrengthStatus = power >= 0.8 ? '新派身旺' : power <= -0.8 ? '新派身弱' : '新派中和';
    xinpaiRecomputedReversed = (tradStrong && xinpaiStrengthStatus === '新派身弱')
      || (tradWeak && xinpaiStrengthStatus === '新派身旺');

    const yearRole = yearSupport ? '生扶日主（增旺倾向）' : '克泄耗日主（减力倾向）';
    voidImpactNotes.push(
      `月支${chart.pillars.month.zhi}落日空：新派以月令空亡不决定旺衰，改以年支${chart.pillars.year.zhi}(${yearMainGod})论旺衰，年支表现为${yearRole}→新派重算旺衰为「${xinpaiStrengthStatus}」${xinpaiRecomputedReversed ? `（较传统「${chart.strength.status}」发生旺衰反转！）` : ''}`,
    );
  } else {
    const monthSupport = supportTenGods.has(monthMainGod) || chart.strength.month.commanderEffect.includes('生') || chart.strength.month.commanderEffect.includes('助');
    if (tradStrong) xinpaiStrengthStatus = '新派身旺';
    else if (tradWeak) xinpaiStrengthStatus = '新派身弱';
    else xinpaiStrengthStatus = monthSupport ? '新派身旺' : '新派中和';
    voidImpactNotes.push(
      `月支${chart.pillars.month.zhi}未落日空，旺衰仍以月令（${chart.strength.month.season}）为第一权重→新派定性为「${xinpaiStrengthStatus}」`,
    );
  }

  if (yearVoidByDay) {
    voidImpactNotes.push(`年支${chart.pillars.year.zhi}落日空：祖业/外缘根基减力，年干实效打折`);
  }
  if (hourVoidByDay) {
    voidImpactNotes.push(`时支${chart.pillars.hour.zhi}落日空：时干虚实易变，晚运与成果落位须待岁运填实`);
  }
  if (yearVoids.has(chart.pillars.day.zhi)) {
    voidImpactNotes.push(`日支${chart.pillars.day.zhi}落年空（互换空亡）：配偶宫与日主坐下之气带虚象，易触发反断`);
  }

  const isXinpaiStrong = xinpaiStrengthStatus === '新派身旺';
  const isXinpaiWeak = xinpaiStrengthStatus === '新派身弱';

  const adjacentUsefulList: string[] = [];
  const adjacentAvoidList: string[] = [];
  const adjacentReverseList: string[] = [];

  const judgeAdjacent = (label: string, tenGod: string, isVoidBranch: boolean, isFloating: boolean) => {
    const isSupport = supportTenGods.has(tenGod);
    const effect = isSupport ? '生扶日主' : '克泄耗日主';
    const [baseTag, role] = rules.adjacentRoles[xinpaiStrengthStatus][isSupport ? 'support' : 'drain'];
    const modifier: string[] = [];
    if (isVoidBranch) modifier.push('坐空减力/防反断');
    if (isFloating) modifier.push('虚浮无根/待岁运变实');

    if (isVoidBranch || isFloating) {
      adjacentReverseList.push(`${label}(${tenGod}·原判${baseTag}，因${isVoidBranch ? '坐空' : '虚浮'}带反断倾向)`);
    } else if (baseTag === '用神') {
      adjacentUsefulList.push(`${label}(${tenGod}·紧贴实用)`);
    } else if (baseTag === '忌神') {
      adjacentAvoidList.push(`${label}(${tenGod}·紧贴实忌)`);
    }
    return `${label}[${tenGod}·${effect}→${role}${modifier.length ? `；${modifier.join('，')}` : ''}]`;
  };

  const adjacentJudgments = [
    judgeAdjacent(`月干${chart.pillars.month.gan}`, chart.pillars.month.tenGod, monthVoidByDay, monthStemFloat),
    judgeAdjacent(`日支${chart.pillars.day.zhi}`, dayMainGod, dayBranchVoid, false),
    judgeAdjacent(`时干${chart.pillars.hour.gan}`, chart.pillars.hour.tenGod, hourVoidByDay, hourStemFloat),
  ];

  const reverseHints: string[] = [];
  if (floatingStems.length > 0) {
    reverseHints.push(`虚干（${floatingStems.join('、')}）在原局力弱，须待大运流年见同气实神时方显吉凶`);
  }
  if (monthVoidByDay || dayBranchVoid || hourVoidByDay) {
    reverseHints.push('空亡宫位易触发新派反断（原局忌神受制反作吉论，用神受制反作凶论）');
  }
  if (!reverseHints.length) {
    reverseHints.push('天干皆有根且紧贴宫位未落空亡，以正断生克为主，岁运再察干支虚实转换');
  }

  const xinpaiFavElements = isXinpaiStrong ? drainElems : isXinpaiWeak ? supportElems : [...supportElems.slice(0, 1), ...drainElems.slice(0, 1)];
  const xinpaiScore = clampScore(
    56 + adjacentUsefulList.length * 10 - adjacentAvoidList.length * 9 - adjacentReverseList.length * 4 + (xinpaiRecomputedReversed ? -3 : 3),
  );

  const stance = `${xinpaiStrengthStatus}·喜${xinpaiFavElements.join('、')}${monthVoidByDay ? '（月空改看年支）' : ''}`;

  return {
    findings: [
      `紧贴作用链：月干${chart.pillars.month.gan}(${chart.pillars.month.tenGod})、日支${chart.pillars.day.zhi}(${dayMainGod})、时干${chart.pillars.hour.gan}(${chart.pillars.hour.tenGod})直接紧贴日主`,
      `紧贴三字喜忌：${adjacentJudgments.join('；')}`,
      `旬空落支：${voidHits.join('、') || '四柱地支未落入日/年旬空'}（${voidImpactNotes.join('；')}）`,
      `天干虚实（百神论参考）：${floatingStems.join('、') || '所透天干均见同气藏干'}；反断提示：${reverseHints.join('；')}`,
    ],
    structuredVerdict: {
      stance,
      primaryFocus: monthVoidByDay ? '月令空亡改看年支重算与紧贴三字反断' : '紧贴三字用忌与天干虚实转换',
      favorableSignals: [
        `新派喜用五行：${xinpaiFavElements.join('、')}`,
        ...adjacentUsefulList,
      ],
      riskSignals: [
        ...adjacentAvoidList,
        ...adjacentReverseList,
        ...(xinpaiRecomputedReversed ? [`月空改看年支导致旺衰与传统「${chart.strength.status}」反转`] : []),
      ],
      score: xinpaiScore,
      keyConclusion: `${stance}；紧贴实用${adjacentUsefulList.length}字、实忌${adjacentAvoidList.length}字、虚空反断${adjacentReverseList.length}字（评分${xinpaiScore}/100）。`,
      signals: {
        favorableElements: [...xinpaiFavElements],
        xinpaiStrength: isXinpaiStrong ? 'strong' : isXinpaiWeak ? 'weak' : 'balanced',
        monthVoidFallbackToYear: monthVoidByDay,
      },
    },
  };
}

// ==================== 6. 主入口：八字五流派算法核验 ====================

export function evaluateBaziSchoolAlgorithms(
  chart: BaziChartForSchoolEval,
  schools: readonly BaziSchoolId[] | undefined,
): SchoolAlgorithmEvaluation[] {
  const unique = [...new Set(schools ?? [])];
  let triad: ReturnType<typeof buildTraditionalTriadSynthesis> | undefined;
  const getTriad = () => triad ??= buildTraditionalTriadSynthesis(chart);
  const evaluate = {
    ziping: () => evaluateZipingAlgorithm(chart, getTriad()),
    mangpai: () => evaluateMangpaiWorkPaths(chart),
    xinpai: () => evaluateXinpaiFacts(chart),
    tiaohou: () => evaluateTiaohouAlgorithm(chart, getTriad()),
    geju: () => evaluateGejuAlgorithm(chart, getTriad()),
  };
  return unique.map((school) => {
    const id = Object.hasOwn(evaluate, school) ? school : 'geju';
    const { label, ruleFocus } = definitions.bazi[id];
    return { school, label, ruleFocus, ...evaluate[id]() };
  });
}

export {
  buildSchoolConsensusSummary,
  type SchoolConsensusSummary,
  type SchoolDivergenceItem,
} from './school-algorithms-format';
