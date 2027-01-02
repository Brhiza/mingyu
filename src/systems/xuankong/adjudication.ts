import tables from './data/prompt.json';
import {
  DOUBLE_STAR_META,
  DOUBLE_STAR_REMEDY_GUIDANCE,
  evaluatePalaceFiveTwoSha,
  hasFiveSha,
  hasTwoSha,
  isGoodStarTime,
  starTimeliness,
} from './rules';
import {
  buildXuankongFlowAlerts,
  detectFengshuiScenario,
  earthSetForRole,
  evaluateZhaoPalaceWaterBlock,
  formatPairLabel,
  formatXuankongCombinationName,
  formatYearStarTag,
  isXuankongOfficeScenario,
  resolveXuankongEvaluationYun,
  summarizeHourlyFlowHints,
  type FengshuiScenario,
  type XuankongData,
} from './flow-alerts';
import { buildXuankongZoneVerdicts } from './zone-verdicts';

export {
  buildXuankongFlowAlerts,
  buildXuankongZoneVerdicts,
  detectFengshuiScenario,
  earthSetForRole,
  evaluateZhaoPalaceWaterBlock,
  formatPairLabel,
  formatXuankongCombinationName,
  formatYearStarTag,
  isXuankongOfficeScenario,
  resolveXuankongEvaluationYun,
  summarizeHourlyFlowHints,
  type FengshuiScenario,
  type XuankongData,
};

function appendPalaceRemedyHints(
  p: XuankongData['charts'][number]['palaces'][number],
  gongLabel: string,
  yun: number,
  mStar: number | undefined,
  hasFive: boolean,
  hasFlowTwo: boolean,
  hasNatalTwoDanger: boolean,
  pair: ReturnType<typeof evaluatePalaceFiveTwoSha>['pair'],
  risks: string[],
  isOfficePrompt: boolean,
  remedyHints: Set<string>,
) {
  const avoidFireAndWater = hasFive || hasFlowTwo || hasNatalTwoDanger;
  if (!avoidFireAndWater && p.yearStar === 3 && (p.earth === 7 || p.earth === 6)) {
    const hasEightEarth = p.mountain === 8 || p.water === 8;
    const hasNineFire = yun === 9 && (p.mountain === 9 || p.water === 9);
    remedyHints.add(hasNineFire
      ? `仅限【${gongLabel}】年3三碧是非临${p.name}金兼当令9紫火：严忌静水/黑蓝扑火，亦忌添绿植强木与利器助战火燥，宜保持洁净留白并以极少量米黄/暖白温和润土泄火护金`
      : hasEightEarth
        ? `仅限【${gongLabel}】年3三碧是非临${p.name}金兼8土：宜少量暖光/红紫微火点缀泄3木生8土（借土护兑金，严忌静水/黑蓝生木助三八木克土，忌烈火直克兑金与高大绿植利器）`
        : `仅限【${gongLabel}】年3三碧是非临${p.name}金：宜静水/黑蓝通关（金生水、水生木）化解金木相战，忌红火直克${p.name}金与高大绿植、利器`);
  }
  if (((p.yearStar === 4 && (p.mountain === 7 || p.water === 7)) || (p.yearStar === 7 && (p.mountain === 4 || p.water === 4)) || (mStar === 4 && (p.mountain === 7 || p.water === 7)) || (mStar === 7 && (p.mountain === 4 || p.water === 4))) && !avoidFireAndWater) {
    const hasTimelyNine = yun === 9 && (p.mountain === 9 || p.water === 9);
    remedyHints.add(hasTimelyNine
      ? `仅限【${gongLabel}】四七金木相战兼当令9紫旺火（${p.mountain === 9 ? '山9' : '向9'}）：严忌见水扑当令9紫火（七赤金勿以水泄），亦忌添绿木/绿植助火燥烈与金木相战，宜借洁净留白与极轻量米黄/暖白温和润土泄火护金`
      : p.mountain === 9 || p.water === 9 || p.earth === 8
        ? `仅限【${gongLabel}】四七金木相战（七赤金克四绿木）：因宫带当令火/土气，仅宜极少量静水/深蓝微调金生水涵木，忌大动水泄土`
        : `仅限【${gongLabel}】四七金木相战（七赤金克四绿木）：宜静水/黑蓝通关（金生水、水生木），忌尖锐金属叠加绿植助战`);
  }
  if (!risks.length) return;
  if (hasFive || hasFlowTwo || hasNatalTwoDanger) {
    remedyHints.add(p.earth === 9 ? `【${gongLabel}】先天离火生助五黄/二黑土煞：宜静金泄土，严忌红紫装饰与高温明火电器催煞` : '五黄/二黑属土煞：宜静金泄耗（金属器物/铜铃/白色静置，忌敲击动金），忌红黄火土与动土修造');
  }
  if (pair?.remedyElement) {
    const dispPairLabel = formatPairLabel(`${p.mountain}${p.water}`, pair.label, isOfficePrompt);
    const hasFourNineInPalace = (p.yearStar === 4 && (p.mountain === 9 || p.water === 9)) || (p.yearStar === 9 && (p.mountain === 4 || p.water === 4)) || (mStar === 4 && (p.mountain === 9 || p.water === 9)) || (mStar === 9 && (p.mountain === 4 || p.water === 4));
    if ((hasFive || hasFlowTwo || hasNatalTwoDanger) && pair.remedyElement === '土') {
      remedyHints.add(`仅限【${gongLabel}】${dispPairLabel}（兼见${hasFive && (hasFlowTwo || hasNatalTwoDanger) ? '五黄与二黑土煞' : hasFive ? '五黄土煞' : '二黑病符土煞'}）：改以静金泄土并避红黄火动，禁用土助煞`);
    } else if (pair.remedyElement === '土' && p.earth === 8 && (yun === 2 || yun === 9)) {
      remedyHints.add(`仅限【${gongLabel}】${dispPairLabel}：艮宫自带土气已具通关底色，仅宜保持洁净明亮，忌添厚重土石与动土`);
    } else if (pair.remedyElement === '土' && yun === 9 && (hasFourNineInPalace || p.mountain === 9 || p.water === 9)) {
      remedyHints.add(`仅限【${gongLabel}】${dispPairLabel}（${hasFourNineInPalace ? '兼见当令九紫/四九木火通明' : '兼见当令九紫'}）：仅宜极轻量温和陶土/米黄点缀轻度通关泄火生金，忌大土厚重压泄旺火，勿扩散至二五宫`);
    } else if (pair.remedyElement === '土' && yun === 9) {
      remedyHints.add(`仅限【${gongLabel}】${dispPairLabel}：${formatPairLabel(`${p.mountain}${p.water}`, DOUBLE_STAR_REMEDY_GUIDANCE[pair.remedyElement].xuankong, isOfficePrompt)}（限本宫点缀，切勿移入九紫/四九旺宫或二五土煞宫）`);
    } else {
      remedyHints.add(`仅限【${gongLabel}】${dispPairLabel}：${formatPairLabel(`${p.mountain}${p.water}`, DOUBLE_STAR_REMEDY_GUIDANCE[pair.remedyElement].xuankong, isOfficePrompt)}（勿扩散至二黑/五黄宫）`);
    }
  }
}

export function buildXuankongPatternRelations(
  data: XuankongData,
  evaluationYun: number | undefined,
  question: string,
  showMonthFlow: boolean,
  showDayFlow: boolean,
): string {
  const isOfficePrompt = isXuankongOfficeScenario(question);
  const lines: string[] = [];
  for (const [index, chart] of data.charts.entries()) {
    const yun = evaluationYun ?? chart.period.yun;
    const prefix = data.charts.length > 1 ? `候选盘${index + 1}（${chart.period.yun}运${chart.sitMountain}山${chart.facingMountain}向）` : `${chart.period.yun}运${chart.sitMountain}山${chart.facingMountain}向`;
    const shaGates = chart.castleGate.candidates.filter((c) => c.classification !== '未成城门').flatMap((c) => {
      const palace = chart.palaces.find((p) => p.earth === c.gong)!;
      const flow = [palace.yearStar, showMonthFlow ? palace.monthStar : undefined, showDayFlow ? palace.dayStar : undefined];
      const has5 = hasFiveSha(palace, { yun, flow });
      const has2 = hasTwoSha(palace, { yun, flow, ignoreNineYunNatal: true });
      if (!has5 && !has2) return [];
      return [`${c.role}${c.mountain}方（${c.classification}${has5 && has2 ? '叠二黑五黄' : has5 ? '叠五黄' : '叠二黑'}）`];
    });
    const formationRule: Record<string, string> = tables.formationRule;
    const pendingSubstitute = chart.formationEvidence.limitation && !chart.formationEvidence.substituteSide?.verified;
    const baseDetail = pendingSubstitute ? '盘面山向原星到位，兼向例外待核' : formationRule[chart.formation] ?? '替卦变局，按各宫当令星核验';
    lines.push(`${prefix}格局定位：${chart.formation}（${yun !== chart.period.yun ? `原建${chart.period.yun}运格局今交${yun}运已过运退气，须以${yun}运当令星重定旺衰；原局口径：${baseDetail}` : baseDetail}）${shaGates.length ? `；城门叠煞提示：${shaGates.join('、')}` : ''}。`);

    const thriving: string[] = [];
    const woundedThriving: string[] = [];
    const shaZones: string[] = [];
    const remedyHints = new Set<string>();
    for (const p of chart.palaces) {
      const mStar = showMonthFlow ? p.monthStar : undefined;
      const dStar = showDayFlow ? p.dayStar : undefined;
      const mTime = starTimeliness(p.mountain, yun);
      const wTime = starTimeliness(p.water, yun);
      const { pair, hasFive, riskLabels: risks } = evaluatePalaceFiveTwoSha({ mountain: p.mountain, water: p.water, year: p.yearStar, month: mStar, day: dStar }, yun, 'detailed');
      const hasFlowTwo = p.yearStar === 2 || mStar === 2 || dStar === 2;
      const hasNatalTwoDanger = yun !== 2 && yun !== 9 && (p.mountain === 2 || p.water === 2);
      const gongLabel = p.direction === '中' && p.name === '中' ? '中宫' : `${p.direction}${p.name}宫`;
      if (p.earth !== 5 && pair?.kind !== 'bad' && (isGoodStarTime(mTime) || isGoodStarTime(wTime) || pair?.kind === 'good') && !hasFive && !hasNatalTwoDanger && !hasFlowTwo) {
        const tags = [isGoodStarTime(mTime) ? `山${p.mountain}${mTime}` : '', isGoodStarTime(wTime) ? `向${p.water}${wTime}` : '', pair?.kind === 'good' ? formatPairLabel(`${p.mountain}${p.water}`, pair.label, isOfficePrompt) : ''].filter(Boolean);
        thriving.push(`${gongLabel}（${tags.join('、')}）`);
      } else if (p.earth !== 5 && pair?.kind === 'bad' && (isGoodStarTime(mTime) || isGoodStarTime(wTime)) && !hasFive && !hasNatalTwoDanger && !hasFlowTwo) {
        const tags = [isGoodStarTime(mTime) ? `山${p.mountain}${mTime}` : '', isGoodStarTime(wTime) ? `向${p.water}${wTime}` : '', formatPairLabel(`${p.mountain}${p.water}`, pair.label, isOfficePrompt)].filter(Boolean);
        woundedThriving.push(`${gongLabel}（${tags.join('、')}）`);
      }
      if (risks.length) shaZones.push(`${gongLabel}（${risks.join('、')}）`);
      appendPalaceRemedyHints(p, gongLabel, yun, mStar, hasFive, hasFlowTwo, hasNatalTwoDanger, pair, risks, isOfficePrompt, remedyHints);
    }

    const centerPalace = chart.palaces.find((cp) => cp.earth === 5);
    const centerCleanGood = centerPalace ? (() => {
      const cPair = DOUBLE_STAR_META[`${centerPalace.mountain}${centerPalace.water}`];
      const { hasFive, hasTwo } = evaluatePalaceFiveTwoSha({
        mountain: centerPalace.mountain, water: centerPalace.water, year: centerPalace.yearStar,
        month: showMonthFlow ? centerPalace.monthStar : undefined, day: showDayFlow ? centerPalace.dayStar : undefined,
      }, yun, 'short', { ignoreNineYunNatal: true });
      const cHasSha = hasFive || hasTwo;
      return !cHasSha && cPair?.kind !== 'bad' && (cPair?.kind === 'good' || isGoodStarTime(starTimeliness(centerPalace.mountain, yun)) || isGoodStarTime(starTimeliness(centerPalace.water, yun)));
    })() : false;
    lines.push(`${prefix}旺生吉位：${thriving.join('、') || (centerCleanGood && centerPalace ? `外八宫无纯净旺生吉位（仅中宫山${centerPalace.mountain}向${centerPalace.water}${centerPalace.yearStar ? `·年${centerPalace.yearStar}` : ''}无五二重煞，宜作开阔中堂枢纽）` : '无纯净旺生吉位')}。`);
    if (woundedThriving.length) lines.push(`${prefix}旺星带煞位（须先化煞，勿作纯吉）：${woundedThriving.join('、')}。`);
    lines.push(`${prefix}五黄二黑与凶煞位：${shaZones.join('、') || '无显著五黄二黑及凶双星'}。`);
    if (remedyHints.size) lines.push(`${prefix}五行通关化解路径：${[...remedyHints].join('；')}。`);
    lines.push(...buildXuankongFlowAlerts(chart, yun, data.flow?.year.year, showMonthFlow, showDayFlow, isOfficePrompt));
    lines.push(`${prefix}${buildXuankongZoneVerdicts(chart, yun, question, showDayFlow, data.flow?.year.year, showMonthFlow)}`);

    const hasFlowFiveOnFake = (c: XuankongData['charts'][number]['combinations'][number]) =>
      c.name === '七星假打劫' && Boolean(c.palaces?.some((key) => {
        const pal = chart.palaces.find((p) => p.key === key);
        return Boolean(pal && (pal.yearStar === 5 || (showMonthFlow && pal.monthStar === 5) || (showDayFlow && pal.dayStar === 5)));
      }));
    const hasNonGeneralFiveWater = (c: XuankongData['charts'][number]['combinations'][number]) => {
      if (c.name !== '七星假打劫' || !c.palaces?.length) return false;
      const waters = new Set(c.palaces.map((key) => chart.palaces.find((p) => p.key === key)?.water).filter((n): n is number => n !== undefined));
      const is258Set = waters.size === 3 && waters.has(2) && waters.has(5) && waters.has(8);
      return !is258Set && waters.has(5);
    };
    const isOutOfPeriodFake = (c: XuankongData['charts'][number]['combinations'][number]) =>
      c.name === '七星假打劫' && yun !== chart.period.yun;
    const isTaintedFake = (c: XuankongData['charts'][number]['combinations'][number]) =>
      hasFlowFiveOnFake(c) || hasNonGeneralFiveWater(c) || isOutOfPeriodFake(c);
    const formatTaintedFakeNote = (c: XuankongData['charts'][number]['combinations'][number]) => {
      if (hasFlowFiveOnFake(c)) return '［叠流五黄煞·本阶段忌强催］';
      if (hasNonGeneralFiveWater(c)) return '［含五黄失局·忌强催］';
      return `［已过${chart.period.yun}运失令·效用减退，不宜再作当运打劫强催］`;
    };
    const rescues = chart.combinations.filter((c) => c.kind === 'auspicious' && !isTaintedFake(c)).map((c) => formatXuankongCombinationName(c, chart.palaces));
    const constraints = [
      ...chart.combinations.filter((c) => c.kind === 'inauspicious' && !('scope' in c.evidence && c.evidence.scope === '单宫')).map((c) => formatXuankongCombinationName(c, chart.palaces)),
      ...chart.combinations.filter((c) => c.kind === 'auspicious' && isTaintedFake(c)).map((c) => `${formatXuankongCombinationName(c, chart.palaces)}${formatTaintedFakeNote(c)}`),
    ];
    const robberyEv = chart.combinations.find((c) => c.evidence.rule === 'seven-star-robbery')?.evidence;
    const centerWaterStar = robberyEv?.rule === 'seven-star-robbery'
      ? robberyEv.centerWaterStar
      : chart.palaces.find((p) => p.earth === 5)?.water;
    const sittingWaterStar = robberyEv?.rule === 'seven-star-robbery'
      ? robberyEv.sittingWaterStar
      : chart.formationEvidence.sitting.water;
    const sittingConfined = robberyEv?.rule === 'seven-star-robbery'
      ? robberyEv.sittingConfined
      : (yun !== 5 && yun === sittingWaterStar);
    const centerConfined = robberyEv?.rule === 'seven-star-robbery'
      ? robberyEv.centerConfined
      : (yun !== 5 && yun === centerWaterStar);
    const nextConfinementRange = (targetYun: number, refYear: number) => {
      const refStart = Math.floor((refYear - 1864) / 20);
      const refYun = ((refStart % 9) + 9) % 9 + 1;
      const offset = (targetYun - refYun + 9) % 9;
      const startYear = 1864 + (refStart + offset) * 20;
      return `${startYear}–${startYear + 19}`;
    };
    const refYear = data.flow?.year.year ?? chart.period.year;
    const formatConfinementLabel = (star: number) => (star === 5
      ? '第5运免囚（五黄当令居中不入囚）'
      : `第${star}运入囚［${nextConfinementRange(star, refYear)}］`);
    const confinementDualNote = chart.combinations.some((c) => c.name.includes('打劫') || c.name.includes('入囚')) && centerWaterStar !== undefined && centerWaterStar !== sittingWaterStar
      ? `（注：入囚双派口径——坐宫向星${formatConfinementLabel(sittingWaterStar)}，中宫向星${formatConfinementLabel(centerWaterStar)}；${sittingConfined || centerConfined ? `当前${yun}运已值入囚运期，须验实景水口是否破囚` : yun === 5 ? '当前5运五黄当令免囚' : `当前${yun}运尚未入囚（仅作历运对照提示）`}）`
      : '';
    if (rescues.length || constraints.length) {
      lines.push(`${prefix}特殊格局制衡：${rescues.length ? `解救增益格局［${rescues.join('、')}］` : ''}${rescues.length && constraints.length ? '；' : ''}${constraints.length ? `受制风险格局［${constraints.join('、')}］` : ''}${confinementDualNote}。`);
    }
  }
  if (data.charts.length > 1) {
    const sharedSafe = data.charts[0]!.palaces.filter((p) => p.earth !== 5 && data.charts.every((ch) => {
      const match = ch.palaces.find((cp) => cp.earth === p.earth);
      if (!match) return false;
      const yun = evaluationYun ?? ch.period.yun;
      const { hasFive, riskLabels } = evaluatePalaceFiveTwoSha({ mountain: match.mountain, water: match.water, year: match.yearStar, month: showMonthFlow ? match.monthStar : undefined, day: showDayFlow ? match.dayStar : undefined }, yun, 'short', { ignoreNineYunNatal: true });
      return !hasFive && !riskLabels.length && (isGoodStarTime(starTimeliness(match.mountain, yun)) || isGoodStarTime(starTimeliness(match.water, yun)));
    })).map((p) => `${p.direction}${p.name}宫`);
    lines.push(`多候选盘共识：${sharedSafe.length ? `各候选盘一致可用吉位为 ${sharedSafe.join('、')}` : '各候选盘旺位存在分歧，须复测度数后再定门位'}。`);
  }
  return lines.join('\n');
}
