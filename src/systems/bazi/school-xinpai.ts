import { shortPillarLabels as pillarLabels } from './pillar-labels';
import rules from './data/school-rules.json';
import { clampScore } from '../school-algorithms/shared';
import {
  getElementGroups,
  positions,
  supportTenGods,
  type BaziChartForSchoolEval,
  type SchoolVerdict,
} from './school-eval-shared';

/** 新派：月令空亡反断重算与紧贴三字虚实算法。 */
export function evaluateXinpaiFacts(chart: BaziChartForSchoolEval): SchoolVerdict {
  const dayVoids = new Set(chart.pillars.day.voidBranches);
  // 读盘上已经采用的查空依据，避免把仅按日柱查空的结果暗中改成年日互查。
  const useYearVoids = chart.shensha?.entries?.some(entry => entry.name === '空亡'
    && entry.basis.some(({ pillar }) => pillar === 'year'));
  const yearVoids = new Set(useYearVoids ? chart.pillars.year.voidBranches : []);
  const voidHits: string[] = [];
  const monthVoidByDay = dayVoids.has(chart.pillars.month.zhi);
  const yearVoidByDay = dayVoids.has(chart.pillars.year.zhi);
  const hourVoidByDay = dayVoids.has(chart.pillars.hour.zhi);

  for (const pos of positions) {
    const zhi = chart.pillars[pos].zhi;
    if (dayVoids.has(zhi)) voidHits.push(`${pillarLabels[pos]}支${zhi}(日空)`);
    if (yearVoids.has(zhi)) voidHits.push(`${pillarLabels[pos]}支${zhi}(年空)`);
  }

  const rootStatusByPos = new Map(chart.natalFacts.roots.map((r) => [r.position, r.status]));
  const floatingStems = chart.natalFacts.roots
    .filter((r) => r.status.includes('无根') || r.status.includes('虚浮'))
    .map((r) => `${pillarLabels[r.position]}干${r.stem}(${r.status})`);

  const dayElement = chart.pillars.day.stemElement;
  const { support: supportElems, drain: drainElems } = getElementGroups(dayElement);
  const baseStrengthStatus = chart.strength.transformationFeedback?.originalStatus ?? chart.strength.status;
  const tradStrong = ['身强', '偏强', '极强'].includes(baseStrengthStatus);
  const tradWeak = ['身弱', '偏弱', '极弱'].includes(baseStrengthStatus);

  const monthStemFloat = (rootStatusByPos.get('month') ?? '').includes('无根');
  const hourStemFloat = (rootStatusByPos.get('hour') ?? '').includes('无根');
  const dayBranchVoid = yearVoids.has(chart.pillars.day.zhi);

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
    voidImpactNotes.push(`日支${chart.pillars.day.zhi}落年空（以年查日）：配偶宫与日主坐下之气带虚象，易触发反断`);
  }

  const isXinpaiStrong = xinpaiStrengthStatus === '新派身旺';
  const isXinpaiWeak = xinpaiStrengthStatus === '新派身弱';

  const followDominant = !monthVoidByDay && baseStrengthStatus === '极强';
  const followWeak = !monthVoidByDay && baseStrengthStatus === '极弱';
  const xinpaiFavElements = followDominant
    ? supportElems
    : followWeak
      ? drainElems
      : isXinpaiStrong ? drainElems : isXinpaiWeak ? supportElems : [...supportElems.slice(0, 1), ...drainElems.slice(0, 1)];
  const follow = followDominant || followWeak;
  const adjacentUsefulList: string[] = [];
  const adjacentAvoidList: string[] = [];
  const adjacentReverseList: string[] = [];

  const judgeAdjacent = (label: string, tenGod: string, isVoidBranch: boolean, isFloating: boolean) => {
    const isSupport = supportTenGods.has(tenGod);
    const effect = isSupport ? '生扶日主' : '克泄耗日主';
    // 月令未空且极强、极弱时，本模型已切换顺势，紧贴三字也必须用同一取向。
    const followRole = isSupport === followDominant ? '用神' : '忌神';
    const [baseTag, role] = follow
      ? [followRole, `紧贴为${followRole}（${baseStrengthStatus}顺势）`]
      : rules.adjacentRoles[xinpaiStrengthStatus][isSupport ? 'support' : 'drain'];
    const modifier: string[] = [];
    if (isVoidBranch) modifier.push('坐空减力/防反断');
    if (isFloating) modifier.push('虚浮无根/待岁运变实');

    if ((baseTag === '用神' || baseTag === '忌神') && (isVoidBranch || isFloating)) {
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

  const xinpaiScore = clampScore(
    56 + adjacentUsefulList.length * 10 - adjacentAvoidList.length * 9 - adjacentReverseList.length * 4 + (xinpaiRecomputedReversed ? -3 : 3),
  );

  const stance = `${xinpaiStrengthStatus}${follow ? `（本模型${baseStrengthStatus}顺势）` : ''}·喜${xinpaiFavElements.join('、')}${monthVoidByDay ? '（月空改看年支）' : ''}`;
  const clarity = chart.usefulGod.clarityProfile;
  const primaryUsefulWuxing = chart.usefulGod.primaryFavorableWuxing ?? chart.usefulGod.favorableWuxing[0];
  const primaryAvoidWuxing = chart.usefulGod.primaryUnfavorableWuxing ?? chart.usefulGod.unfavorableWuxing[0];
  const clarityLine = clarity
    ? [`原盘用神真假与制忌参验：${clarity.truthStatus}·${clarity.clarityStatus}·${clarity.avoidControlStatus}（${clarity.evidence.slice(0, 2).join('；')}）`]
    : [];

  return {
    findings: [
      `紧贴作用链：月干${chart.pillars.month.gan}(${chart.pillars.month.tenGod})、日支${chart.pillars.day.zhi}(${dayMainGod})、时干${chart.pillars.hour.gan}(${chart.pillars.hour.tenGod})直接紧贴日主`,
      `紧贴三字喜忌：${adjacentJudgments.join('；')}`,
      `旬空落支：${voidHits.join('、') || '按本盘查空口径未见落空'}（${voidImpactNotes.join('；')}）`,
      `天干虚实（百神论参考）：${floatingStems.join('、') || '所透天干均见同气藏干'}；反断提示：${reverseHints.join('；')}`,
      ...clarityLine,
    ],
    structuredVerdict: {
      stance,
      primaryFocus: monthVoidByDay ? '月令空亡改看年支重算与紧贴三字反断' : '紧贴三字用忌与天干虚实转换',
      favorableSignals: [
        `新派喜用五行：${xinpaiFavElements.join('、')}`,
        ...adjacentUsefulList,
        ...(clarity?.avoidControlStatus === '忌神受制' && primaryAvoidWuxing && !xinpaiFavElements.includes(primaryAvoidWuxing) ? ['原盘主忌神受制（参验）'] : []),
      ],
      riskSignals: [
        ...adjacentAvoidList,
        ...adjacentReverseList,
        ...(xinpaiRecomputedReversed ? [`月空改看年支导致旺衰与传统「${chart.strength.status}」反转`] : []),
        ...(clarity && primaryUsefulWuxing && xinpaiFavElements.includes(primaryUsefulWuxing) && (clarity.truthStatus === '虚浮无根' || clarity.truthStatus === '原局缺位') ? [`主用神${clarity.truthStatus}待岁运引实`] : []),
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
