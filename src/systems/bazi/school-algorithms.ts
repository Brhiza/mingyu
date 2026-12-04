import { shortPillarLabels as pillarLabels } from './pillar-labels';
import tables from './data/school-algorithms-tables.json';
import { indexBy, kvLines, fillTemplate } from '../shared/declarative';
import rules from './data/school-rules.json';
import definitions from '../school-algorithms/definitions.json';
import {
  BRANCH_WUXING,
  KE_BY_MAP,
  KE_MAP,
  SHENG_BY_MAP,
  SHENG_MAP,
  STEM_WUXING,
} from '../ganzhi-foundation';
import type { PillarName } from './pillars';
import type { baziSchoolIds } from './prompt-options';
import type { SchoolAlgorithmEvaluation, SchoolStructuredVerdict } from '../school-algorithms';
import type { UsefulGodTradeoffAnalysis } from './useful-god';

type BaziSchoolId = (typeof baziSchoolIds)[number];

const positions = Object.keys(pillarLabels) as PillarName[];
const hostPositions = new Set(tables.hostPositions);
const bodyTenGods = new Set(tables.bodyTenGods);
const targetTenGods = new Set(tables.targetTenGods);
const supportTenGods = new Set(tables.supportTenGods);
const wealthTenGods = new Set(tables.wealthTenGods);
const tombBranches = new Set(tables.tombBranches);
const tombElementLabel: Record<string, string> = rules.tombElementLabel;
const tombClashPartner: Record<string, string> = rules.tombClashPartner;

const STEM_ELEMENT: Record<string, string> = STEM_WUXING;
const BRANCH_ELEMENT: Record<string, string> = BRANCH_WUXING;
const WUXING_GENERATE: Record<string, string> = SHENG_MAP;
const WUXING_GENERATED_BY: Record<string, string> = SHENG_BY_MAP;
const WUXING_CONTROL: Record<string, string> = KE_MAP;
const WUXING_CONTROLLED_BY: Record<string, string> = KE_BY_MAP;

function clampScore(value: number, min = 10, max = 98): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function getDayMasterElement(chart: BaziChartForSchoolEval): string {
  return chart.strength.element || chart.pillars.day.stemElement || STEM_ELEMENT[chart.pillars.day.gan] || '木';
}

function getElementGroups(dayElement: string): { support: string[]; drain: string[] } {
  const support = [WUXING_GENERATED_BY[dayElement], dayElement].filter(Boolean);
  const drain = [WUXING_GENERATE[dayElement], WUXING_CONTROL[dayElement], WUXING_CONTROLLED_BY[dayElement]].filter(Boolean);
  return { support, drain };
}

function collectChartElements(chart: BaziChartForSchoolEval): Set<string> {
  const elems = new Set<string>();
  for (const pos of positions) {
    const p = chart.pillars[pos];
    const sElem = p.stemElement || STEM_ELEMENT[p.gan];
    const bElem = p.branchElement || BRANCH_ELEMENT[p.zhi];
    if (sElem) elems.add(sElem);
    if (bElem) elems.add(bElem);
  }
  return elems;
}

function collectVisibleAndMainTenGods({ pillars }: BaziChartForSchoolEval) {
  const stems = new Set(positions.filter((pos) => pos !== 'day').map((pos) => pillars[pos].tenGod).filter(Boolean));
  const all = new Set([...stems, ...positions.map((pos) => pillars[pos].hiddenStems[0]?.tenGod)]
    .filter((god): god is string => Boolean(god) && god !== '日主'));
  return { stems, all };
}

interface BaziChartForSchoolEval {
  pillars: Record<
    PillarName,
    {
      ganZhi: string;
      gan: string;
      zhi: string;
      stemElement?: string;
      branchElement?: string;
      tenGod: string;
      hiddenStems: Array<{ stem: string; tenGod: string }>;
      voidBranches: string[];
    }
  >;
  monthCommander: { branch: string; stem: string };
  natalFacts: {
    relations: Array<{ name: string; positions: PillarName[]; values: string[]; element?: string; subtype?: string }>;
    roots: Array<{ position: PillarName; stem: string; status: string }>;
  };
  strength: {
    status: string;
    element?: string;
    hasRoot?: boolean;
    strongRoot?: boolean;
    month: { season: string; commanderStem: string; commanderEffect: string };
  };
  ordinaryPattern: { candidate: string; source: string; selectedStem: string };
  patternOverview: { pattern: string; source: string };
  patternEvidence?: {
    decision?: {
      status: string;
      reason: string;
      breakers?: Array<{ label: string; effective: boolean; repairStatus: string }>;
    } | null;
  };
  climate: {
    currentJieqi?: string | null;
    candidates: Array<{ label: string; status: string; mode: string; usefulElement?: string; favorableOrder?: string[] }>;
  };
  usefulGod: {
    useful: string;
    avoid?: string;
    primaryReason?: string;
    favorableWuxing: string[];
    unfavorableWuxing: string[];
    incrementStatus: string;
    tradeoffAnalysis?: UsefulGodTradeoffAnalysis;
  };
}

function classifyTombTenGods(hiddenStems: Array<{ stem: string; tenGod: string }>): string {
  return tables.tombTenGods.filter(({ gods }) => hiddenStems.some(({ tenGod }) => gods.includes(tenGod)))
    .map(({ tag }) => tag).join('/') || '比劫土库';
}

type WorkGroup = keyof typeof rules.workRelationGroups;
const workGroupByRelation = new Map(Object.entries(rules.workRelationGroups)
  .flatMap(([group, names]) => names.map((name) => [name, group as WorkGroup] as const)));
type WorkRule = { when: string[]; score: number; captures?: boolean; finding?: string; warning?: string };
const workRules: Record<WorkGroup, readonly WorkRule[]> = tables.mangpaiRelations;
type SchoolVerdict = { findings: string[]; structuredVerdict: SchoolStructuredVerdict };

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
    const positions = rel.positions.map((pos) => pillarLabels[pos]).join('') + rel.values.join('');
    const relation = positions + rel.name;
    const tombTag = rel.name === '六冲' && rel.values.some((value) => tombBranches.has(value)) ? '·冲开墓库' : '';
    workRelations.push(`${relation}(${scope}${tombTag})`);
    const rule = workRules[group].find(({ when }) => when.every((flag) => flags[flag]));
    if (rule) {
      const copy = { positions, relation, scope,
        host: hostYong.map(({ god }) => god).join('、'), guest: guestYong.map(({ god }) => god).join('、') };
      const findings = group === 'combine' ? heYongList : group === 'harm' ? chuanZhiList : zhiYongList;
      workScore += rule.score;
      hostCapturesGuestTarget ||= Boolean(rule.captures);
      if (rule.finding) findings.push(fillTemplate(rule.finding, copy));
      if (rule.warning) antiWorkWarnings.push(fillTemplate(rule.warning, copy));
    }

    if (group !== 'control' || (rel.name !== '六冲' && rel.name !== '相刑')) continue;
    for (const pos of rel.positions) {
      const { zhi, hiddenStems } = chart.pillars[pos];
      if (!tombBranches.has(zhi)) continue;
      const tomb = classifyTombTenGods(hiddenStems);
      const wealthOrOffice = tomb.includes('财库') || tomb.includes('官杀库');
      const isHost = hostPositions.has(pos);
      workScore += wealthOrOffice ? hasHost ? 20 : 10 : 8;
      hostCapturesGuestTarget ||= wealthOrOffice && hasHost;
      tombWorkList.push(`${pillarLabels[pos]}支${zhi}(${isHost ? '主位' : '宾位'}${tombElementLabel[zhi]}/${tomb})逢${rel.name}开库${wealthOrOffice ? '得财官' : '引动'}`);
    }
  }

  // 检查闭藏墓库（未逢冲刑）
  const closedTombs: string[] = [];
  for (const pos of positions) {
    const zhi = chart.pillars[pos].zhi;
    if (!tombBranches.has(zhi)) continue;
    const isOpened = chart.natalFacts.relations.some(
      (r) => (r.name === '六冲' || r.name === '相刑') && r.positions.includes(pos),
    );
    if (!isOpened) {
      const tombType = classifyTombTenGods(chart.pillars[pos].hiddenStems);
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

  // 做功方式汇总
  const methods = [
    ['制用', zhiYongList, 3], ['穿制', chuanZhiList, 2], ['合用', heYongList, 3],
    ['化用', huaYongList, undefined], ['开库', [...new Set(tombWorkList)], 3], ['闭库待开', closedTombs, 2],
  ] as const;
  const methodSummaries = kvLines(methods.map(([label, hits, limit]) => [label, hits.slice(0, limit).join('、')]));

  // 做功主轴类型判定
  const hasWealthOfficerTomb = tombWorkList.some((t) => t.includes('财官'));
  const workAxisType = (() => {
    if (antiWorkWarnings.length >= 2 && !hostCapturesGuestTarget) return '宾反制主（防损耗）';
    if (hasWealthOfficerTomb) return '主位开财官库做功';
    if (zhiYongList.length > 0 || chuanZhiList.length > 0) return '以体冲穿制用做功';
    if (heYongList.some((h) => h.includes('主位合取') || h.includes('自合得用'))) return '以体合用做功';
    if (huaYongList.length > 0) return '化用流通做功';
    if (antiWorkWarnings.length > 0) return '宾反制主（局部受扰）';
    return '平缓流通/待岁运引动';
  })();

  // 做功效率与层次定性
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

  // 1. 新派独立旺衰重算（月令落日空时，真正切换以年支替代月令重算旺衰！）
  const yearMainGod = chart.pillars.year.hiddenStems[0]?.tenGod ?? '';
  const dayMainGod = chart.pillars.day.hiddenStems[0]?.tenGod ?? '';
  const monthMainGod = chart.pillars.month.hiddenStems[0]?.tenGod ?? '';

  let xinpaiStrengthStatus: '新派身旺' | '新派身弱' | '新派中和';
  let xinpaiRecomputedReversed = false;
  const voidImpactNotes: string[] = [];

  if (monthVoidByDay) {
    // 月令空亡不决定旺衰，改以年支为第一权重 + 紧贴三字重算
    const yearSupport = supportTenGods.has(yearMainGod);
    const daySupport = supportTenGods.has(dayMainGod);
    const monthStemSupport = supportTenGods.has(chart.pillars.month.tenGod);
    const hourStemSupport = supportTenGods.has(chart.pillars.hour.tenGod);

    const weights = [
      [yearSupport, 2.2], [daySupport, dayBranchVoid ? 0.5 : 1.4],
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
    // 月令未空，仍以月令为主、辅以紧贴三字确认新派旺衰
    const monthSupport = supportTenGods.has(monthMainGod) || chart.strength.month.commanderEffect.includes('生') || chart.strength.month.commanderEffect.includes('比');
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

  // 2. 使用新派重算后的旺衰，逐一判定紧贴三字（月干、日支、时干）的独立用忌与虚实反断状态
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

  // 3. 虚实天干与反断提示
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
    },
  };
}

// ==================== 3. 《子平真诠》格局派：独立相神/破格/成败等级 ====================

interface GejuRuleSpec {
  mode: '顺用' | '逆用' | '月外取用' | '顺势特殊格';
  xiangshen: string[];
  breakers: string[];
  rescues: string[];
}

const specialGejuRule: GejuRuleSpec = rules.specialGejuRule as GejuRuleSpec;
const defaultGejuRule: GejuRuleSpec = rules.defaultGejuRule as GejuRuleSpec;
const gejuRules = rules.gejuRules as Array<{ names: string[]; rule: GejuRuleSpec }>;

function resolveGejuRule(patternName: string, isSpecial: boolean): GejuRuleSpec {
  if (isSpecial) return specialGejuRule;
  return gejuRules.find(({ names }) => names.some((name) => patternName.includes(name)))?.rule ?? defaultGejuRule;
}

function evaluateGejuAlgorithm(
  chart: BaziChartForSchoolEval,
  triad: ReturnType<typeof buildTraditionalTriadSynthesis>,
): SchoolVerdict {
  const isSpecial = chart.patternOverview.source !== '普通月令取格候选';
  const targetPattern = isSpecial ? chart.patternOverview.pattern : chart.ordinaryPattern.candidate;
  const spec = resolveGejuRule(targetPattern, isSpecial);
  const { stems, all } = collectVisibleAndMainTenGods(chart);

  const presentXiangshen = isSpecial
    ? (chart.usefulGod.favorableWuxing.length ? chart.usefulGod.favorableWuxing.map((w) => `顺势${w}`) : ['顺势流通'])
    : spec.xiangshen.filter((g) => all.has(g));
  const exposedXiangshen = isSpecial ? presentXiangshen : spec.xiangshen.filter((g) => stems.has(g));

  // 破格忌神检测（结合独立规则与 patternEvidence）
  const evidenceBreakers = chart.patternEvidence?.decision?.breakers?.filter((b) => b.effective) ?? [];
  const ruleBreakersHit = isSpecial
    ? []
    : spec.breakers.filter((g) => {
        if (!all.has(g)) return false;
        // 建禄/月刃格只有在缺少财官食伤护格时才将比劫视为破格
        if (spec.mode === '月外取用' && presentXiangshen.length > 0) return false;
        // 七杀格见财：若同时见印化杀则财不算直接破格
        if ((targetPattern.includes('七杀') || targetPattern.includes('偏官')) && wealthTenGods.has(g) && (all.has('正印') || all.has('偏印'))) {
          return false;
        }
        return true;
      });

  const rescueHit = isSpecial
    ? []
    : [...new Set(
        ruleBreakersHit.flatMap((breaker) => {
          const officerRescues: Record<string, string[]> = rules.officerRescues;
          const dedicated = targetPattern.includes('正官') ? officerRescues[breaker] : undefined;
          if (dedicated) return dedicated.filter((god) => all.has(god));
          return spec.rescues.filter((g) => all.has(g) && !ruleBreakersHit.includes(g));
        }),
      )];

  const hasUnrepairedEvidenceBreaker = evidenceBreakers.some((b) => b.repairStatus.includes('未救') || b.repairStatus.includes('无救'));
  const hasRepairedEvidenceBreaker = evidenceBreakers.length > 0 && !hasUnrepairedEvidenceBreaker;

  let grade: '上格清纯' | '成格微瑕' | '破格有救' | '破格待救';
  let score: number;
  if (hasUnrepairedEvidenceBreaker || (ruleBreakersHit.length > 0 && rescueHit.length === 0)) {
    grade = '破格待救';
    score = clampScore(38 - ruleBreakersHit.length * 5 - evidenceBreakers.length * 4 + (exposedXiangshen.length > 0 ? 6 : 0));
  } else if (hasRepairedEvidenceBreaker || (ruleBreakersHit.length > 0 && rescueHit.length > 0)) {
    grade = '破格有救';
    score = clampScore(62 + rescueHit.length * 4 - ruleBreakersHit.length * 3);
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

  return {
    findings: [
      `月令取格：${chart.ordinaryPattern.candidate}（${chart.ordinaryPattern.source}·${chart.ordinaryPattern.selectedStem}；${spec.mode}）`,
      `路线总序：${chart.patternOverview.pattern}（${chart.patternOverview.source}）；${breakerText}`,
      `格局成败等级「${grade}」（${score}/100）：${xiangshenText}`,
      `格局与扶抑调候权衡：${triad.patternView}；${triad.priorityRule}`,
    ],
    structuredVerdict: {
      stance: `${targetPattern}（${spec.mode}）·${grade}`,
      primaryFocus: tables.schoolFocus.geju,
      favorableSignals: [
        ...(presentXiangshen.length ? [`格局相神：${presentXiangshen.join('、')}`] : []),
        ...(rescueHit.length && ruleBreakersHit.length ? [`救应之神：${rescueHit.join('、')}`] : []),
      ],
      riskSignals: [
        ...(ruleBreakersHit.length ? [`破格忌神：${ruleBreakersHit.join('、')}`] : []),
        ...evidenceBreakers.map((b) => `${b.label}(${b.repairStatus})`),
      ],
      score,
      keyConclusion: `立「${targetPattern}」按${spec.mode}定为「${grade}」（${score}/100）；${xiangshenText}。`,
    },
  };
}

// ==================== 4. 《穷通宝鉴》调候派：寒暖燥湿急缓引擎 ====================

function evaluateTiaohouAlgorithm(
  chart: BaziChartForSchoolEval,
  triad: ReturnType<typeof buildTraditionalTriadSynthesis>,
): SchoolVerdict {
  const monthBranch = chart.monthCommander.branch || chart.pillars.month.zhi;
  const chartElems = collectChartElements(chart);

  const season = rules.climateSeasons.find(({ branches }) => branches.includes(monthBranch)) ?? rules.defaultClimate;
  const { nature: climateNature, urgency, risk: climateRiskTag } = season;
  const candidateElem = chart.climate.candidates.find((candidate) => candidate.usefulElement)?.usefulElement;
  const preferredElements = candidateElem ? [candidateElem, ...season.preferred.filter((element) => element !== candidateElem)]
    : season.preferred;

  const primaryElem = preferredElements[0];
  const hasPrimaryInChart = chartElems.has(primaryElem);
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
  const presenceLabel = hasPrimaryInChart ? `原局已见调候首选「${primaryElem}」` : `原局缺调候首选「${primaryElem}」，须待岁运补足`;

  const stance = `调候${urgency}·${climateNature}（首选${primaryElem}）`;
  return {
    findings: [
      `节气${chart.climate.currentJieqi ?? '按月令当季论'}，月令${chart.strength.month.season}（月支${monthBranch}·${climateNature}；调候急缓：「${urgency}」，专属首选五行：${preferredElements.join('、')}，${presenceLabel}）`,
      `调候候选：${climateHits || '未命中显性调候条目'}`,
      `调候与扶抑权衡：${climateTradeoff ? `[${climateTradeoff.status}] ${climateTradeoff.summary}；优先级建议：${climateTradeoff.priorityAdvice}` : triad.priorityRule}`,
    ],
    structuredVerdict: {
      stance,
      primaryFocus: tables.schoolFocus.tiaohou,
      favorableSignals: [
        `调候首选五行：${preferredElements.join('、')}`,
        ...(hasPrimaryInChart ? [`原局已得${primaryElem}调候`] : []),
      ],
      riskSignals: [
        ...(urgency !== '从缓' ? [`${climateNature}（${climateRiskTag}）`] : []),
        ...(!hasPrimaryInChart ? [`原局缺调候主药${primaryElem}`] : []),
        ...(climateTradeoff?.status === '冲突' ? ['调候与扶抑存在冲突张力'] : []),
      ],
      score,
      keyConclusion: `月支${monthBranch}属${climateNature}（急缓=${urgency}），首选${primaryElem}，${presenceLabel}（调候分${score}/100）。`,
    },
  };
}

// ==================== 5. 子平扶抑派：独立扶抑算法 ====================

function evaluateZipingAlgorithm(
  chart: BaziChartForSchoolEval,
  triad: ReturnType<typeof buildTraditionalTriadSynthesis>,
): SchoolVerdict {
  const isSpecial = chart.patternOverview.source !== '普通月令取格候选';
  const dayElement = getDayMasterElement(chart);
  const { support, drain } = getElementGroups(dayElement);
  const isStrong = ['身强', '偏强', '极强'].includes(chart.strength.status);
  const isWeak = ['身弱', '偏弱', '极弱'].includes(chart.strength.status);

  const favElems = chart.usefulGod.favorableWuxing.length
    ? chart.usefulGod.favorableWuxing
    : isStrong
      ? drain
      : isWeak
        ? support
        : [WUXING_GENERATE[dayElement], WUXING_CONTROL[dayElement]].filter(Boolean);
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

  let score = chart.strength.status === '中和' ? 78 : isSpecial ? 74 : 62;
  if (hasFavInChart) score += 10;
  if (chart.strength.strongRoot && isWeak) score += 6;
  if (climateConflict) score -= 8;
  score -= Math.min(12, mediationPaths.length * 4);
  score = clampScore(score);

  const stance = isSpecial
    ? `特殊格顺势（${chart.patternOverview.pattern}·喜${favElems.join('、')}）`
    : isStrong
      ? `扶抑抑强·喜${favElems.join('、')}`
      : isWeak
        ? `扶抑扶弱·喜${favElems.join('、')}`
        : `中和动态平衡·顺${favElems.join('、')}`;

  const mediationNote = mediationPaths.length
    ? `病药通关：${mediationPaths.map((m) => `${m.conflictType}→${m.primaryRemedy}`).join('；')}`
    : '';

  return {
    findings: [
      `月支${chart.monthCommander.branch}司权${chart.monthCommander.stem}；日主旺衰模型为「${chart.strength.status}」`,
      `取格候选「${chart.ordinaryPattern.candidate}」（${chart.ordinaryPattern.source}）；用神主用「${chart.usefulGod.useful}」（喜${favElems.join('、') || '随运平衡'}）`,
      `扶抑·调候·格局三线权衡：${triad.priorityRule}（${triad.conflictSummary}）`,
      ...(mediationNote ? [mediationNote] : []),
    ],
    structuredVerdict: {
      stance,
      primaryFocus: tables.schoolFocus.ziping,
      favorableSignals: [
        `扶抑喜用五行：${favElems.join('、')}`,
        ...(hasFavInChart ? ['原局已见喜用五行呼应'] : []),
        ...(chart.strength.hasRoot ? ['日主地支有根可承'] : []),
      ],
      riskSignals: [
        ...(avoidElems.length ? [`扶抑忌神五行：${avoidElems.join('、')}`] : []),
        ...(climateConflict ? ['与寒暖调候存在张力'] : []),
        ...mediationPaths.slice(0, 2).map((m) => `${m.conflictType}需${m.primaryRemedy}`),
      ],
      score,
      keyConclusion: `${stance}；忌${avoidElems.join('、') || '偏枯'}（扶抑平衡分${score}/100）。`,
    },
  };
}

// ==================== 传统三线权衡辅助 ====================

function buildTraditionalTriadSynthesis(chart: BaziChartForSchoolEval) {
  const isSpecial = chart.patternOverview.source !== '普通月令取格候选';
  const tradeoff = chart.usefulGod.tradeoffAnalysis;
  const climate = tradeoff?.climateVsBalance;
  const edge = tradeoff?.followEdgeAssessment;

  const patternStatus = chart.patternEvidence?.decision?.status;
  const patternReason = chart.patternEvidence?.decision?.reason;
  const patternView = isSpecial
    ? `特殊成格路线「${chart.patternOverview.pattern}」（${chart.patternOverview.source}）`
    : `月令立格「${chart.ordinaryPattern.candidate}」${patternStatus ? `（当前条件：${patternStatus}${patternReason ? `，${patternReason}` : ''}）` : ''}`;

  const { special, conflict, broken, neutral, aligned, ordinary } = tables.triad;
  const result = (priorityRule: string, conflictSummary: string) => ({ patternView, priorityRule, conflictSummary });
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

// ==================== 7. 跨流派共识与分歧研判 ====================

export interface SchoolDivergenceItem {
  topic: string;
  schools: string[];
  details: string;
  rootCause: string;
}

export interface SchoolConsensusSummary {
  consensus: string[];
  divergences: SchoolDivergenceItem[];
  formattedText: string;
}

function extractElementsFromText(text: string): string[] {
  const matched = text.match(/[木火土金水]/g);
  return matched ? [...new Set(matched)] : [];
}

export function buildSchoolConsensusSummary(
  evaluations: readonly SchoolAlgorithmEvaluation[],
): SchoolConsensusSummary {
  const withVerdict = evaluations.filter((e): e is SchoolAlgorithmEvaluation & { structuredVerdict: SchoolStructuredVerdict } =>
    Boolean(e.structuredVerdict),
  );
  if (withVerdict.length < 2) {
    return { consensus: [], divergences: [], formattedText: '' };
  }

  const bySchool = indexBy(withVerdict, (evaluation) => evaluation.school);
  const ziping = bySchool.get('ziping');
  const geju = bySchool.get('geju');
  const tiaohou = bySchool.get('tiaohou');
  const mangpai = bySchool.get('mangpai');
  const xinpai = bySchool.get('xinpai');

  const consensus: string[] = [];
  const divergences: SchoolDivergenceItem[] = [];

  type Evaluation = typeof withVerdict[number];
  const elements = (evaluation: Evaluation | undefined, group: 'favorableSignals' | 'riskSignals', label: string) => {
    const verdict = evaluation?.structuredVerdict;
    if (!verdict) return [];
    return extractElementsFromText(verdict[group].find((signal) => signal.includes(label))
      ?? (group === 'favorableSignals' ? verdict.stance : ''));
  };
  const zipingFav = elements(ziping, 'favorableSignals', '喜用五行');
  const zipingAvoid = elements(ziping, 'riskSignals', '忌神五行');
  const xinpaiFav = elements(xinpai, 'favorableSignals', '喜用五行');
  const tiaohouPref = elements(tiaohou, 'favorableSignals', '调候首选');

  const divergence = (id: keyof typeof tables.divergences, values: Record<string, string | number>,
    options?: { alternate?: boolean; schools?: string[] }) => {
    const copy = tables.divergences[id];
    divergences.push({
      topic: copy.topic, schools: options?.schools ?? copy.schools.map((label) => fillTemplate(label, values)),
      details: fillTemplate(copy.details, values),
      rootCause: options?.alternate && 'alternate' in copy ? copy.alternate : copy.rootCause,
    });
  };

  const zipingVerdict = ziping?.structuredVerdict;
  const zipingStance = zipingVerdict?.stance;
  const xinpaiStance = xinpai?.structuredVerdict.stance;
  if (zipingStance !== undefined && xinpaiStance !== undefined) {
    const opposite = (zipingStance.includes('抑强') && xinpaiStance.includes('身弱'))
      || (zipingStance.includes('扶弱') && xinpaiStance.includes('身旺'));
    const common = zipingFav.filter((element) => xinpaiFav.includes(element));
    if (opposite) divergence('strength', { ziping: zipingStance, xinpai: xinpaiStance },
      { alternate: xinpaiStance.includes('月空改看年支') });
    else if (common.length) consensus.push(`子平与新派喜用方向一致（均偏向${common.join('、')}）`);
  }

  const primaryClimate = tiaohouPref[0];
  if (zipingStance !== undefined && tiaohou && primaryClimate) {
    const tiaohouStance = tiaohou.structuredVerdict.stance;
    if (zipingAvoid.includes(primaryClimate)) divergence('climate',
      { element: primaryClimate, ziping: zipingStance, tiaohou: tiaohouStance }, { alternate: tiaohouStance.includes('极急') });
    else if (zipingFav.includes(primaryClimate)) consensus.push(`扶抑与调候同向协同：均喜用「${primaryClimate}」，用神清纯度高`);
  }

  if (zipingVerdict && geju) {
    const { stance: grade, riskSignals, favorableSignals } = geju.structuredVerdict;
    const { score } = zipingVerdict;
    if (grade.includes('破格待救') && (score ?? 50) >= 65) {
      divergence('damaged', { score: String(score), grade, risk: riskSignals.join('、') || '格神受损' });
    } else if (grade.includes('上格清纯')) {
      consensus.push(`子平扶抑与格局派共振：${grade}，格局根基稳健`);
    } else {
      divergence('pattern', { ziping: zipingVerdict.stance, grade, favorable: favorableSignals[0] ?? '相神护格' });
    }
  }

  const tradRef = geju ?? ziping;
  if (mangpai && tradRef) {
    const axis = mangpai.structuredVerdict.stance, stance = tradRef.structuredVerdict.stance;
    const mScore = mangpai.structuredVerdict.score ?? 50, tScore = tradRef.structuredVerdict.score ?? 50;
    const traditional = tradRef.label.replace('口径', '');
    if (mScore >= 68 && tScore >= 68) {
      consensus.push(`盲派做功（${mScore}/100，${axis}）与${traditional}（${tScore}/100）形成正向共振`);
    } else if (Math.abs(mScore - tScore) >= 18 || axis.includes('宾反制主') || axis.includes('开财官库')) {
      divergence('work', { axis, mScore, traditional, stance, tScore });
    }
  }

  if (!consensus.length && !divergences.length) {
    const scores = withVerdict.map((e) => e.structuredVerdict.score).filter((s): s is number => typeof s === 'number');
    const spread = scores.length >= 2 ? Math.max(...scores) - Math.min(...scores) : 0;
    const labels = withVerdict.map(({ label }) => label.replace('口径', ''));
    if (spread >= 15) {
      const verdicts = withVerdict.map(({ structuredVerdict: { score, stance } }, i) =>
        `${labels[i]}(${score ?? '-'}分·${stance})`).join(' vs ');
      divergence('general', { verdicts }, { schools: labels });
    } else {
      const verdicts = withVerdict.map(({ structuredVerdict: { score } }, i) => `${labels[i]}${score ?? '-'}分`).join('／');
      consensus.push(`所选${withVerdict.length}个流派整体评估趋势相近（${verdicts}）`);
    }
  }

  const lines: string[] = ['【跨流派共识与分歧研判】'];
  if (consensus.length) {
    lines.push(`共识项：${consensus.join('；')}。`);
  }
  if (divergences.length) {
    lines.push(
      `分歧项与根因：\n${divergences.map((d, idx) => `${idx + 1}. [${d.topic}]（${d.schools.join(' vs ')}）：${d.details}｜分歧根因：${d.rootCause}`).join('\n')}`,
    );
  }

  return {
    consensus,
    divergences,
    formattedText: lines.join('\n'),
  };
}
