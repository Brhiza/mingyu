import { shortPillarLabels as pillarLabels } from './pillar-labels';
import tables from './data/school-algorithms-tables.json';
import { kvLines, fillTemplate } from '../shared/declarative';
import rules from './data/school-rules.json';
import definitions from '../school-algorithms/definitions.json';
import { getSanxingPairType, getStemWuxing, isKe, LIUCHONG_MAP } from '../ganzhi-foundation';
import { clampScore, evaluateSelectedSchools, type SchoolAlgorithmEvaluation } from '../school-algorithms/shared';
import { bodyTenGods, collectVisibleAndMainTenGods, hostPositions, positions, targetTenGods, type BaziChartForSchoolEval, type BaziSchoolId, type SchoolVerdict, } from './school-eval-shared';
import { buildTraditionalTriadSynthesis, evaluateGejuAlgorithm, evaluateTiaohouAlgorithm, evaluateZipingAlgorithm, } from './school-traditional';
import { evaluateXinpaiFacts } from './school-xinpai';

function pendingStorehouseOpeners(branch: string): string {
  const clash = LIUCHONG_MAP[branch as keyof typeof LIUCHONG_MAP];
  const xings = (['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const).filter((other) => {
    if (other === branch) return false;
    const t = getSanxingPairType(branch, other);
    return Boolean(t && t !== '自刑');
  });
  return [clash ? `${clash}冲` : '', ...xings.map((b) => `${b}刑`)].filter(Boolean).join('/');
}

/** 先按库所在柱分宾主，再读该库的开闭事实。一次冲刑可能牵涉两库，
 * 同一库被多柱冲动只读一次，避免把损根累计成反复得用。 */
function evaluateStorehouses(chart: BaziChartForSchoolEval) {
  const opened: string[] = [], selfOpened: string[] = [], closed: string[] = [], other: string[] = [];
  let score = 0;
  let hostWealthOfficer = false;
  const profile = chart.usefulGod.storehouseProfile;
  for (const entry of profile?.entries ?? []) {
    const { position, branch, storedElement, tenGodRole, openState } = entry;
    const host = hostPositions.has(position);
    const name = `${pillarLabels[position]}支${branch}(${host ? '主位' : '宾位'}${storedElement}库/${tenGodRole})`;
    if (openState === '刑冲开库') {
      const target = tenGodRole === '财库' || tenGodRole === '官杀库';
      score += target ? host ? 20 : 10 : 8;
      hostWealthOfficer ||= target && host;
      const action = target && host ? '开库得财官候选' : host ? '开库引动' : '宾位引动，不代作主位得用';
      opened.push(`${name}逢${entry.openMode === '六冲开库' ? '六冲' : '相刑'}${action}`);
    } else if (openState === '透干自开') {
      const target = tenGodRole === '财库' || tenGodRole === '官杀库';
      score += target ? (host ? 6 : 4) : 3;
      selfOpened.push(`${name}透干自开（待岁运冲刑放大）`);
    } else if (openState === '闭库待开') {
      score += 3;
      const openers = pendingStorehouseOpeners(branch);
      closed.push(`${name}闭藏${openers ? `（待${openers}开库）` : ''}`);
    } else {
      other.push(openState === '冲墓损根' ? `${name}逢${entry.openMode}引动衰墓（${openState}）` : `${name}${openState}`);
    }
  }
  return { opened, selfOpened, closed, other, score, hostWealthOfficer, profile };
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

    if (bodyTenGods.has(p.tenGod)) tiList.push(`${pillarLabels[pos]}干${p.tenGod}`);
    if (pos !== 'day' && targetTenGods.has(p.tenGod)) yongList.push(`${pillarLabels[pos]}干${p.tenGod}`);
    if (bodyTenGods.has(mainGod)) tiList.push(`${pillarLabels[pos]}支${mainGod}`);
    if (targetTenGods.has(mainGod)) yongList.push(`${pillarLabels[pos]}支${mainGod}`);
  }

  const workRelations: string[] = [];
  const zhiYongList: string[] = [];
  const heYongList: string[] = [];
  const chuanZhiList: string[] = [];
  const { opened: tombWorkList, selfOpened: selfOpenedTombs, closed: closedTombs, other: otherTombs, score: tombScore, hostWealthOfficer: hasWealthOfficerTomb, profile: storehouse } = evaluateStorehouses(chart);
  const antiWorkWarnings: string[] = [];
  let hostGuestLinkCount = 0;
  let hostCapturesGuestTarget = false;
  let hasCombineTarget = false;
  let workScore = 30 + tombScore;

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
    const hostStem = rel.name === '天干相冲' && mixed ? rel.positions.find(pos => hostPositions.has(pos)) : undefined;
    const guestStem = hostStem && rel.positions.find(pos => !hostPositions.has(pos));
    if (hostStem && guestStem) {
      const h = chart.pillars[hostStem].gan, g = chart.pillars[guestStem].gan;
      const guestControls = isKe(getStemWuxing(g), getStemWuxing(h));
      const direction = guestControls ? `宾${g}克主${h}` : `主${h}克宾${g}`;
      workRelations.push(`${relation}(${scope}·${direction})`);
      if (guestControls) {
        antiWorkWarnings.push(`${relation}为${direction}，不作主位制宾`);
        continue;
      }
    } else {
      workRelations.push(`${relation}(${scope})`);
    }
    const rule = workRules[group].find(({ when }) => when.every((flag) => flags[flag]));
    if (rule) {
      const copy = { positions: relPositions, relation, scope,
        host: hostYong.map(({ god }) => god).join('、'), guest: guestYong.map(({ god }) => god).join('、') };
      const findings = group === 'combine' ? heYongList : group === 'harm' ? chuanZhiList : zhiYongList;
      workScore += rule.score;
      hostCapturesGuestTarget ||= Boolean(rule.captures);
      hasCombineTarget ||= group === 'combine' && (Boolean(rule.captures) || (!mixed && hasHost && targets.length > 0));
      if (rule.finding) findings.push(fillTemplate(rule.finding, copy));
      if (rule.warning) antiWorkWarnings.push(fillTemplate(rule.warning, copy));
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
    ['制用', zhiYongList], ['穿制', chuanZhiList], ['合用', heYongList],
    ['化用', huaYongList], ['开库', tombWorkList], ['透干自开', selfOpenedTombs], ['闭库待开', closedTombs], ['透藏与损根', otherTombs],
  ] as const;
  const methodSummaries = kvLines(methods.map(([label, hits]) => [label, hits.join('、')]));

  const workAxisType = (() => {
    if (antiWorkWarnings.length >= 2 && !hostCapturesGuestTarget) return '宾反制主（防损耗）';
    if (hasWealthOfficerTomb) return '主位开财官库做功';
    if (zhiYongList.length > 0 || chuanZhiList.length > 0) return '以体冲穿制用做功';
    if (hasCombineTarget) return '以体合用做功';
    if (huaYongList.length > 0) return '化用流通做功';
    if (antiWorkWarnings.length > 0) return '宾反制主（局部受扰）';
    return '平缓流通/待岁运引动';
  })();

  const activeWorkTypes = methods.slice(0, 6).filter(([, hits]) => hits.length > 0).length;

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
      ? '主位虽未自坐财官，见取宾位财官的候选路径，须核反制和岁运'
      : hasWealthOfficerTomb ? '主位财官库有刑冲开库条件，另核喜忌、通根和岁运'
        : '主位暂未直接占财官，亦乏强力收宾路径，须借大运流年合冲引动做功';

  const warningText = antiWorkWarnings.length ? `；反制警示：${antiWorkWarnings.slice(0, 2).join('、')}` : '';

  const storehouseFavSignals = (storehouse?.entries ?? [])
    .filter((e) => e.wuxingTone === '喜用' && (e.openState === '刑冲开库' || e.openState === '透干自开'))
    .map((e) => `${pillarLabels[e.position]}支${e.branch}(${e.tenGodRole})·${e.openState}`);
  const storehouseRiskSignals = (storehouse?.entries ?? [])
    .filter((e) => e.openState === '过冲损根' || e.openState === '冲墓损根' || (e.wuxingTone === '忌神' && e.openState === '刑冲开库'))
    .map((e) => `${pillarLabels[e.position]}支${e.branch}(${e.tenGodRole}·${e.wuxingTone})·${e.openState}`);

  const favorableSignals: string[] = [];
  if (hasWealthOfficerTomb) favorableSignals.push('冲刑开财官墓库做功');
  if (zhiYongList.length) favorableSignals.push(`制用路径${zhiYongList.length}条`);
  if (chuanZhiList.length) favorableSignals.push(`穿制路径${chuanZhiList.length}条`);
  if (hasCombineTarget) favorableSignals.push('合用收宾/自合得用');
  if (huaYongList.length) favorableSignals.push(huaYongList.join('、'));
  if (hostTargets.length) favorableSignals.push(`主位坐${hostTargets.slice(0, 2).join('、')}`);
  favorableSignals.push(...storehouseFavSignals);

  return {
    findings: [
      `宾位[年月]：${guestItems.join('、')}；主位[日时]：${hostItems.join('、')}`,
      `体用归属：体（日主/印/比/食伤）=${tiList.join('、') || '无显'}；用（财/官杀）=${yongList.join('、') || '无显'}`,
      `做功路径候选：${workRelations.join('；') || '未见典型合冲穿刑做功，宜察生克流通'}`,
      `做功方式与墓库：${methodSummaries.join('；') || '未见明显制化合穿开库，属平缓流通结构'}`,
      ...(storehouse ? [`四库开闭深核：${storehouse.summary}`] : []),
      `盲派断语要点：做功效率「${efficiency}」；主位得用判断：${hostGainText}${warningText}；做功量化：${finalScore}/100（主轴：${workAxisType}）`,
    ],
    structuredVerdict: {
      stance: `盲派做功·${workAxisType}（效率${efficiency}）`,
      primaryFocus: tables.schoolFocus.mangpai,
      favorableSignals: favorableSignals.length ? favorableSignals : ['原局做功平缓，待岁运合冲引动'],
      riskSignals: [
        ...(antiWorkWarnings.length ? antiWorkWarnings : (closedTombs.length ? [`墓库闭藏待冲：${closedTombs[0]}`] : [])),
        ...storehouseRiskSignals,
      ],
      score: finalScore,
      keyConclusion: `做功分${finalScore}/100，主轴「${workAxisType}」，项目路径分级：${tierLabel}。`,
      signals: { workAxis: workAxisType },
    },
  };
}

// ==================== 2. 主入口：八字五流派算法核验 ====================

export function evaluateBaziSchoolAlgorithms(
  chart: BaziChartForSchoolEval,
  schools: readonly BaziSchoolId[] | undefined,
): SchoolAlgorithmEvaluation[] {
  let triad: ReturnType<typeof buildTraditionalTriadSynthesis> | undefined;
  const getTriad = () => triad ??= buildTraditionalTriadSynthesis(chart);
  const evaluate = {
    ziping: () => evaluateZipingAlgorithm(chart, getTriad()),
    mangpai: () => evaluateMangpaiWorkPaths(chart),
    xinpai: () => evaluateXinpaiFacts(chart),
    tiaohou: () => evaluateTiaohouAlgorithm(chart, getTriad()),
    geju: () => evaluateGejuAlgorithm(chart, getTriad()),
  };
  return evaluateSelectedSchools(schools, 'geju', evaluate, (id, verdict) => ({ ...definitions.bazi[id], ...verdict }));
}

export {
  buildSchoolConsensusSummary,
  type SchoolConsensusSummary,
  type SchoolDivergenceItem,
} from './school-algorithms-format';
