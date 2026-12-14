import { mountainTrigram } from '../compass';
import { castleGateStatus } from './castle-gate-status';
import { computeAnnualFengShuiSha, DOUBLE_STAR_META, evaluatePalaceFiveTwoSha, starTimeliness } from './rules';
import {
  detectFengshuiScenario,
  earthSetForRole,
  formatPairLabel,
  hasFlowDangerInPalace,
  isXuankongOfficeScenario,
  SAN_SHA_SIDE_MAP,
  timelinessScore,
  type XuankongData,
} from './flow-alerts';

/** 按当运山向星旺衰、坐向几何与五二煞、真城门/零照给出大门/主卧/书房精确落宫裁定。 */
export function buildXuankongZoneVerdicts(
  chart: XuankongData['charts'][number],
  evaluationYun: number,
  question = '',
  showDayFlow = true,
  flowYear?: number,
  showMonthFlow = true,
): string {
  const lingEarths = earthSetForRole(evaluationYun, 'ling');
  const zhaoEarths = earthSetForRole(evaluationYun, 'zhao');
  const annual = flowYear !== undefined ? computeAnnualFengShuiSha(flowYear) : undefined;
  const isOfficeScenario = isXuankongOfficeScenario(question);
  const sittingTrigram = mountainTrigram(chart.sitMountain);
  const sittingPalace = chart.palaces.find((p) => p.name === sittingTrigram);
  const sittingEarth = sittingPalace?.earth;
  const sittingLabel = sittingPalace ? `${sittingPalace.direction}${sittingPalace.name}宫` : `${chart.sitMountain}山宫`;
  const avoidDoorSitting = chart.formation === '双星到坐' || chart.formation === '上山下水';
  const gateMap = new Map(chart.castleGate.candidates.map(c =>
    [c.gong, { mountain: c.mountain, ...castleGateStatus(c.classification, c.evidence.waterStar, chart.period.yun, evaluationYun) }] as const));
  const sideShaEarths = annual
    ? new Map<number, string>((SAN_SHA_SIDE_MAP[annual.sanSha.mountains] ?? []).map((s) => [s.earth, s.shortTag]))
    : new Map<number, string>();
  const outer = chart.palaces.filter((p) => p.earth !== 5).map((p) => {
    const mStar = showMonthFlow ? p.monthStar : undefined;
    const dStar = showDayFlow ? p.dayStar : undefined;
    const mScore = timelinessScore(starTimeliness(p.mountain, evaluationYun));
    const wScore = timelinessScore(starTimeliness(p.water, evaluationYun));
    const { pair, hasFive, riskLabels } = evaluatePalaceFiveTwoSha(
      { mountain: p.mountain, water: p.water, year: p.yearStar, month: mStar, day: dStar },
      evaluationYun,
      'short',
      { ignoreNineYunNatal: true },
    );
    const twoLayers = [p.yearStar === 2 && '年', mStar === 2 && '月', dStar === 2 && '日'].filter(Boolean).join('、');
    const hasIllFlowTwo = twoLayers.length > 0;
    const hasNatalTwoDanger = evaluationYun !== 2 && evaluationYun !== 9 && (p.mountain === 2 || p.water === 2);
    const hasFlowCombo = hasFlowDangerInPalace(p, showMonthFlow, showDayFlow);
    const sideShaTag = sideShaEarths.get(p.earth);
    const annualVetoReasons = annual
      ? [
          p.earth === annual.suiPo.earth ? '岁破' : '',
          p.earth === annual.sanSha.earth ? '正三煞' : (sideShaTag ?? ''),
        ].filter(Boolean)
      : [];
    const isDoorVetoed = hasFive || p.earth === annual?.suiPo.earth || p.earth === annual?.sanSha.earth;
    const safe = !hasFive && !hasNatalTwoDanger && !hasIllFlowTwo && pair?.kind !== 'bad' && !hasFlowCombo && !annualVetoReasons.length;
    return {
      p,
      gongLabel: `${p.direction}${p.name}宫`,
      mScore,
      wScore,
      safe,
      hasFive,
      hasNatalTwoDanger,
      isDoorVetoed,
      annualVetoReasons,
      hasIllFlowTwo,
      twoLayers,
      riskLabels,
      pair,
      isWenchang: pair?.kind === 'good' && pair.label.includes('文昌'),
      gateMeta: gateMap.get(p.earth),
      gatePriority: gateMap.get(p.earth)?.priority ?? false,
      isLing: lingEarths.has(p.earth),
      isZhao: zhaoEarths.has(p.earth),
    };
  });

  const doorPool = outer.filter((x) => !(avoidDoorSitting && x.p.earth === sittingEarth) && !x.isDoorVetoed);
  const emergencyDoorPool = doorPool.length ? doorPool : outer.filter((x) => !x.hasFive);
  const doorCandidates = doorPool
    .filter((x) => (x.safe && (x.wScore > 0 || x.gatePriority || x.isZhao)) || (avoidDoorSitting && x.gatePriority && !x.hasIllFlowTwo))
    .sort((a, b) =>
      (Number(b.safe) - Number(a.safe))
      || (Number(b.gatePriority) - Number(a.gatePriority))
      || (b.wScore - a.wScore)
      || (Number(b.isZhao || b.isLing) - Number(a.isZhao || a.isLing))
      || (b.mScore - a.mScore));
  const fallbackDoor = !doorCandidates.length
    ? emergencyDoorPool.slice().sort((a, b) => (Number(b.gatePriority) - Number(a.gatePriority)) || (b.wScore - a.wScore) || (b.mScore - a.mScore)).slice(0, 1)
    : [];
  const bedCandidates = outer
    .filter((x) => !x.hasFive && x.mScore > 0 && (x.safe || (evaluationYun === 9 && x.p.mountain === 9 && x.p.earth === sittingEarth)))
    .sort((a, b) => (Number(b.safe) - Number(a.safe)) || (b.mScore - a.mScore) || (b.wScore - a.wScore));
  const fallbackBed = !bedCandidates.length
    ? outer.slice().sort((a, b) => (b.mScore - a.mScore) || (b.wScore - a.wScore)).slice(0, 1)
    : [];

  const fmtDoorTag = (x: typeof outer[number]) => {
    const tags = [`向${x.p.water}${starTimeliness(x.p.water, evaluationYun)}`];
    if (x.gateMeta?.priority) tags.push(`${x.gateMeta.label}·${x.gateMeta.mountain}方`);
    if (x.isLing) tags.push('零神');
    if (x.isZhao) tags.push('照神');
    if (x.p.yearStar === 3 && (x.p.earth === 7 || x.p.earth === 6)) tags.push('兼化年3三碧是非');
    for (const r of x.annualVetoReasons) tags.push(`${r}忌动土`);
    if (!x.safe) {
      const hasTwo = x.hasIllFlowTwo || x.hasNatalTwoDanger;
      if (x.hasFive && hasTwo) tags.push('带五黄与二黑土煞，须先静金泄土稳气，严忌见动水或动土');
      else if (x.hasFive) tags.push('带五黄土煞，须先静金泄土稳气，严忌见动水或动土');
      else if (hasTwo) tags.push('带二黑病符土煞，须先静金泄土稳气，严忌见动水或动土');
      else if (x.p.yearStar === 3 && (x.p.earth === 7 || x.p.earth === 6)) {
        const hasEightEarth = x.p.mountain === 8 || x.p.water === 8;
        tags.push(hasEightEarth
          ? '年3临金兼三八木克土，宜少量暖光微火泄木生土护金，严忌水/黑蓝助木克土后再引气'
          : '年3临金相战，宜静水/黑蓝通关化是非后再引气');
      } else {
        tags.push('流曜或原局有煞，须先依本宫五行通关化解再引气');
      }
    }
    return tags.join('·');
  };
  const chosenDoors = (doorCandidates.length ? doorCandidates : fallbackDoor).slice(0, 2);
  const doorText = chosenDoors.map((x) => {
    const tag = fmtDoorTag(x);
    const alreadyHasRemedy = /须先(?:静金|依本宫)|通关化解|再引气/.test(tag);
    return `${x.gongLabel}（${tag}${doorCandidates.length || alreadyHasRemedy ? '' : '，须先化煞再纳气'}）`;
  }).join('、');
  const sittingNote = avoidDoorSitting
    ? `〔注：${chart.sitMountain}山(${sittingLabel})属${chart.formation}，${isOfficeScenario ? '宜设核心决策位/静区、忌开正门纳大水防损人丁' : '宜静坐收山安主卧、忌开正门纳大水防损丁'}〕`
    : '';
  const fmtBedTag = (x: typeof outer[number]) => {
    const base = `山${x.p.mountain}${starTimeliness(x.p.mountain, evaluationYun)}`;
    const shaTail = x.annualVetoReasons.length ? `·${x.annualVetoReasons.join('·')}忌动土` : '';
    if (x.hasIllFlowTwo && (x.p.mountain === 9 || x.p.water === 9)) {
      return `${base}·流曜二黑叠九紫火生土，须静金（金属静件/铜铃，忌敲击动金）泄土、忌红紫动土${shaTail}`;
    }
    if (!x.safe) {
      const hasFlow = hasFlowDangerInPalace(x.p, showMonthFlow, showDayFlow);
      return x.riskLabels.length
        ? `${base}·${x.riskLabels.join('/')}${shaTail}，须先化煞`
        : hasFlow ? `${base}·流曜叠煞${shaTail}，须先化煞`
          : `${base}·${x.pair ? formatPairLabel(`${x.p.mountain}${x.p.water}`, x.pair.label, isOfficeScenario) : '原局组合煞'}${shaTail}，须先化解`;
    }
    return `${base}${shaTail}`;
  };
  const bedPicked = (bedCandidates.length ? bedCandidates : fallbackBed).slice(0, 2);
  const bedPickedNames = new Set(bedPicked.map((x) => x.gongLabel));
  const bedText = bedPicked.map((x) => {
    const tag = fmtBedTag(x);
    const alreadyHasRemedy = /(?:须先化煞|须先化解|须静金|须重金泄土)/.test(tag);
    const extra = bedCandidates.length && x.safe ? '' : alreadyHasRemedy ? `再${isOfficeScenario ? '落座' : '卧'}` : `，须先化煞再${isOfficeScenario ? '落座' : '卧'}`;
    return `${x.gongLabel}（${tag}${extra}）`;
  }).join('、');
  const wenchang = outer.filter((x) => x.safe && x.isWenchang).map((x) => x.gongLabel);
  const scenario = detectFengshuiScenario(question);
  let wealthPick: (typeof outer)[number] | undefined;
  let wealthConditionalTag = '';
  let scenarioNote = '';
  if (scenario === 'wealth') {
    const cleanWealthPool = outer.filter((x) => !x.isDoorVetoed && !x.hasIllFlowTwo && !x.hasNatalTwoDanger && x.safe && x.wScore > 0);
    const activeNinePool = outer.filter((x) => !x.isDoorVetoed && !x.hasFive && !x.hasNatalTwoDanger && x.wScore >= 3);
    const fallbackWealthPool = outer.filter((x) => !x.isDoorVetoed && !x.hasIllFlowTwo && !x.hasNatalTwoDanger && x.wScore > 0);
    const rankWealth = (arr: typeof outer) => arr.slice().sort((a, b) =>
      (b.wScore - a.wScore) || (Number(b.safe) - Number(a.safe)) || (Number(b.gatePriority) - Number(a.gatePriority)) || (Number(b.isLing) - Number(a.isLing)));
    const topClean = rankWealth(cleanWealthPool)[0];
    const topActiveNine = rankWealth(activeNinePool)[0];
    const pick = (topActiveNine && (topClean?.wScore ?? 0) < 3) ? topActiveNine : topClean ?? rankWealth(fallbackWealthPool)[0] ?? doorCandidates.find((x) => !x.isDoorVetoed) ?? fallbackDoor.find((x) => !x.isDoorVetoed);
    if (pick) {
      wealthPick = pick;
      const hasTwoFive = pick.hasFive || pick.hasIllFlowTwo || pick.hasNatalTwoDanger;
      if (!pick.safe && !pick.isDoorVetoed && pick.wScore >= 3) {
        wealthConditionalTag = `${pick.gongLabel}${pick.annualVetoReasons.length ? `(${pick.annualVetoReasons.join('·')})` : ''}`;
      }
      const flowWarn = pick.hasIllFlowTwo
        ? `·现属受限带煞财位（流${pick.twoLayers}叠二黑病符，须先以静金铜铃/金属静件泄土稳气，忌动土见动水强催，勿作无煞纯吉主财位）`
        : !pick.safe ? '·现带流曜/叠煞，须先化煞再启用，严忌贸然水动' : '';
      const actionCue = hasTwoFive
        ? (isOfficeScenario
            ? '宜作写字楼财务/主纳财静区（配合静金泄土化二黑后再评估，严忌动土与见动水，严避五黄岁破三煞位）'
            : '仅以静金化煞稳气，严忌纳动水/开门，严避五黄岁破三煞位')
        : isOfficeScenario
          ? '宜设财务核心工位/静态招财布局（商业写字楼勿擅拆改外大门，严避五黄岁破三煞位）'
          : '宜纳动水/开门，严避五黄岁破三煞位';
      scenarioNote = `；场景聚焦（催财/财位）：${pick.hasIllFlowTwo ? '受限带煞财位' : '首重'} ${pick.gongLabel}（向${pick.p.water}${starTimeliness(pick.p.water, evaluationYun)}${pick.isLing ? '·零神' : ''}${pick.gateMeta?.priority ? '·' + pick.gateMeta.label : ''}${flowWarn}，${actionCue}）`;
    }
  }
  const remainingUnsafe = outer.filter((x) => !x.safe && !bedPickedNames.has(x.gongLabel) && x.gongLabel !== wealthPick?.gongLabel);
  const isHeavyAvoid = (x: typeof outer[number]) =>
    x.hasFive || x.hasIllFlowTwo || x.hasNatalTwoDanger || x.annualVetoReasons.length > 0 || x.pair?.kind === 'bad';
  const avoid = remainingUnsafe.filter(isHeavyAvoid).map((x) => `${x.gongLabel}${x.annualVetoReasons.length ? `(${x.annualVetoReasons.join('·')})` : ''}`);
  const mildTransitionZones = remainingUnsafe.filter((x) => !isHeavyAvoid(x)).map((x) => `${x.gongLabel}(山${x.p.mountain}向${x.p.water}${x.p.yearStar ? `·年${x.p.yearStar}` : ''})`);
  if (scenario === 'academic') {
    const pick = outer.filter((x) => x.safe).sort((a, b) =>
      (Number(b.isWenchang) - Number(a.isWenchang)) || (Number(b.p.mountain === 4 || b.p.water === 4 || b.p.mountain === 1 || b.p.water === 1) - Number(a.p.mountain === 4 || a.p.water === 4 || a.p.mountain === 1 || a.p.water === 1)) || (b.wScore + b.mScore - (a.wScore + a.mScore)))[0];
    if (pick) scenarioNote = `；场景聚焦（书房/学业）：优选 ${pick.gongLabel}（${pick.isWenchang ? '一四/四一文昌位' : `向${pick.p.water}${starTimeliness(pick.p.water, evaluationYun)}`}）`;
  } else if (scenario === 'love') {
    const pick = outer.filter((x) => x.safe).sort((a, b) =>
      (Number(b.p.mountain === 1 || b.p.water === 1 || b.p.mountain === 9 || b.p.water === 9) - Number(a.p.mountain === 1 || a.p.water === 1 || a.p.mountain === 9 || a.p.water === 9)) || (b.wScore + b.mScore - (a.wScore + a.mScore)))[0];
    if (pick) {
      const signs = [pick.p.mountain, pick.p.water].filter((star) => star === 1 || star === 9);
      const reason = signs.length ? `含${[...new Set(signs)].map((star) => star === 1 ? '一白' : '九紫').join('/')}吉气` : '按山向旺衰与叠煞筛选，未见一白或九紫';
      scenarioNote = `；场景聚焦（桃花/人缘）：优选 ${pick.gongLabel}（${reason}，忌二五三七煞）`;
    }
  } else if (scenario === 'health') {
    const pick = bedCandidates[0] ?? fallbackBed[0];
    if (pick) scenarioNote = `；场景聚焦（健康/静养）：优选 ${pick.gongLabel}（${fmtBedTag(pick)}${isOfficeScenario ? '设静区' : '安床'}），避开五黄二黑位`;
  }
  const doorLabel = !doorCandidates.length && chosenDoors.every((x) => !x.safe && (x.hasFive || x.hasIllFlowTwo || x.hasNatalTwoDanger))
    ? (isOfficeScenario ? '公司大门/纳气受煞暂缓口' : '大门/纳气受煞暂缓口')
    : (isOfficeScenario ? '公司大门/前台纳气优选' : '大门/纳气优选');
  const roomLabel = isOfficeScenario ? '核心工位/决策室优选' : '主卧/静室优选';
  const studyLabel = isOfficeScenario ? '研发/策划工位优选' : '文昌书房优选';
  const shownGongSet = new Set([...chosenDoors.map((x) => x.gongLabel), ...bedPickedNames, ...wenchang]);
  const extraSafeZones = outer.filter((x) => x.safe && !shownGongSet.has(x.gongLabel) && (x.mScore > 0 || x.wScore > 0 || x.pair?.kind === 'good')).map((x) => `${x.gongLabel}(山${x.p.mountain}向${x.p.water})`);
  const center = chart.palaces.find((p) => p.earth === 5);
  const centerNote = center ? (() => {
    const cEval = evaluatePalaceFiveTwoSha({ mountain: center.mountain, water: center.water, year: center.yearStar, month: showMonthFlow ? center.monthStar : undefined, day: showDayFlow ? center.dayStar : undefined }, evaluationYun, 'short', { ignoreNineYunNatal: true });
    if (cEval.hasFive || cEval.hasTwo) return '';
    const cPair = DOUBLE_STAR_META[`${center.mountain}${center.water}`];
    if (timelinessScore(starTimeliness(center.mountain, evaluationYun)) <= 0 && timelinessScore(starTimeliness(center.water, evaluationYun)) <= 0 && cPair?.kind !== 'good' && center.yearStar !== 9 && center.yearStar !== 1) return '';
    return `；中宫枢纽提示：中宫（山${center.mountain}向${center.water}${center.yearStar ? `·年${center.yearStar}` : ''}${cPair ? `·${cPair.label}` : ''}）无五二重煞，${isOfficeScenario ? '宜作开阔中堂/协作核心区' : '宜保持开阔明净作全宅气口枢纽'}，忌堆杂压滞`;
  })() : '';
  const doorWealthCollisionNote = isOfficeScenario && !doorCandidates.length && wealthPick && chosenDoors.some((d) => d.gongLabel === wealthPick.gongLabel && wealthPick.hasIllFlowTwo)
    ? `；动静分区提示：${wealthPick.gongLabel}现叠二黑煞且为向${wealthPick.p.water}受限财位，存量写字楼若外门恰在此位须先静金化煞再低扰纳气；若可自选区位，则作财务静态纳财区，忌与喧闹大门及动水叠用`
    : '';
  const tenantDoorBranch = isOfficeScenario ? '；租户既定门分支：商业写字楼若外大门固定不可改移，须如实按现大门落宫星配五行通关，内部改以财位与决策位纳旺气' : '';
  const sittingExtraNote = sittingPalace && !shownGongSet.has(sittingLabel) && !avoid.some((a) => a.startsWith(sittingLabel)) && !mildTransitionZones.some((m) => m.startsWith(sittingLabel))
    ? `；坐宫${sittingLabel}（山${sittingPalace.mountain}向${sittingPalace.water}失令，作次要过渡/档案储物区）`
    : '';
  return `宫位落点裁定：${doorLabel} ${doorText}${sittingNote}${doorWealthCollisionNote}${tenantDoorBranch}；${roomLabel} ${bedText}${wenchang.length ? `；${studyLabel} ${wenchang.join('、')}` : ''}${extraSafeZones.length ? `；余可用吉宫 ${extraSafeZones.join('、')}` : ''}${sittingExtraNote}${mildTransitionZones.length ? `；次要过渡（先化流煞可用） ${mildTransitionZones.join('、')}` : ''}${avoid.length ? `；严忌重用 ${avoid.join('、')}` : ''}${wealthConditionalTag ? `；带煞须先化借财位 ${wealthConditionalTag}` : ''}${centerNote}${scenarioNote}。`;
}
