import { buildXuankongFlowAlerts, detectFengshuiScenario, resolveXuankongEvaluationYun, type FengshuiScenario } from '../xuankong';
import { extractSanYaoAndCourtsFromQuestion, formatYangZhaiSanYaoPromptLines } from '../bazhai/sanyao-prompt';
import {
  BAZHAI_LUCKY_SET,
  computeAnnualFengShuiSha,
  DOUBLE_STAR_META,
  DOUBLE_STAR_REMEDY_GUIDANCE,
  evaluatePalaceFiveTwoSha,
  starTimeliness,
  ZHENG_LING_TABLE,
  type AnnualFengShuiSha,
} from '../xuankong/rules';
import type { EvaluatedLinkDir, ResidentialLink, ResidentialLinksContext, XuanKongData } from './types';

function zhengLingRoleForEarth(yun: number, earth: number): string {
  const entry = ZHENG_LING_TABLE[yun] ?? ZHENG_LING_TABLE[9]!;
  if (!('zheng' in entry) || typeof entry.zheng !== 'number') {
    return earth === 2 || earth === 8 ? '正/零神' : earth === 1 || earth === 9 ? '照神' : '';
  }
  if (entry.zheng === earth) return '正神';
  if (entry.ling === earth) return '零神';
  if (entry.zhao === earth) return '照神';
  return '';
}

function scoreTime(t: string): number {
  return t === '旺' ? 3 : t === '生' ? 2 : t === '进气' ? 1 : 0;
}

function evaluateResidentialLinkDirs(
  link: ResidentialLink,
  chart: XuanKongData['charts'][number] | undefined,
  yun: number,
  annualSha: AnnualFengShuiSha | null,
): EvaluatedLinkDir[] {
  const trueGates = new Set<number>(chart?.castleGate.candidates.filter((c) => c.classification === '真城门候选').map((c) => c.gong) ?? []);
  const fakeGates = new Set<number>(chart?.castleGate.candidates.filter((c) => c.classification === '假城门候选').map((c) => c.gong) ?? []);
  return link.directions.map((d) => {
    const palace = chart?.palaces.find((p) => p.direction === d.direction);
    const earth = palace?.earth ?? 0;
    const mingLucky = BAZHAI_LUCKY_SET.has(d.ming);
    const houseLucky = BAZHAI_LUCKY_SET.has(d.house);
    const bothBazhaiLucky = mingLucky && houseLucky;
    const anyBazhaiLucky = mingLucky || houseLucky;
    const shanTime = starTimeliness(d.shanStar, yun);
    const xiangTime = starTimeliness(d.xiangStar, yun);
    const shanScore = scoreTime(shanTime);
    const xiangScore = scoreTime(xiangTime);
    const xkGood = shanScore > 0 || xiangScore > 0;
    const { pair, hasFive, hasTwo, riskLabels } = evaluatePalaceFiveTwoSha(
      { mountain: d.shanStar, water: d.xiangStar, year: d.yearStar, month: d.monthStar, day: d.dayStar },
      yun,
      'short',
      { ignoreNineYunNatal: true },
    );
    const hasFlowSha = [d.yearStar, d.monthStar].some((fs) => fs !== undefined && (
      DOUBLE_STAR_META[`${fs}${d.shanStar}`]?.kind === 'bad' || DOUBLE_STAR_META[`${fs}${d.xiangStar}`]?.kind === 'bad'
    ));
    const hasFireRisk = pair?.remedyElement === '土' || pair?.highRisk === true;
    const isWenchang = pair?.kind === 'good' && pair.label.includes('文昌');
    // evaluatePalaceFiveTwoSha(..., { ignoreNineYunNatal: true }) 已放行九运本命二黑，仅保留九运流年/流月二黑病符
    const hasHardSha = hasFive || hasTwo || Boolean(pair?.residentialLabel) || hasFlowSha;
    const trueGate = trueGates.has(earth);
    const fakeGate = fakeGates.has(earth);
    const zlRole = zhengLingRoleForEarth(yun, earth);
    const annualTags = annualSha ? [
      earth === annualSha.taiSui.earth ? '太岁' : '',
      earth === annualSha.suiPo.earth ? '岁破' : '',
      earth === annualSha.sanSha.earth ? '三煞' : '',
    ].filter(Boolean) : [];
    const tier: EvaluatedLinkDir['tier'] = (bothBazhaiLucky && xkGood && !hasHardSha)
      ? 'safe'
      : (hasFive || hasTwo || (!anyBazhaiLucky && hasHardSha))
        ? 'avoid'
        : 'conflict';
    const specialTags = [
      trueGate ? '真城门' : fakeGate ? '假城门' : '',
      zlRole,
      ...annualTags,
    ].filter(Boolean).join('/');
    const summaryTag = `${d.direction}${specialTags ? `(${specialTags})` : ''}`;
    return {
      direction: d.direction, ming: d.ming, house: d.house,
      mingLucky, houseLucky, bothBazhaiLucky, anyBazhaiLucky,
      shanStar: d.shanStar, xiangStar: d.xiangStar, shanScore, xiangScore, xkGood, isWenchang,
      hasFive, hasTwo, riskLabels, pair, hasHardSha, hasFireRisk, hasFlowSha,
      trueGate, fakeGate, zlRole, annualTags, tier, summaryTag,
    };
  });
}

function evaluateLinksForResidential(data: ResidentialLinksContext) {
  const evaluationYun = resolveXuankongEvaluationYun(data.xuankong?.flow?.year.year);
  const annualSha = data.xuankong?.flow?.year.year !== undefined ? computeAnnualFengShuiSha(data.xuankong.flow.year.year) : null;
  return data.links.map((link) => {
    const yun = evaluationYun ?? (link.yun === 8 ? 9 : link.yun);
    const chart = data.xuankong?.charts[link.xuanChartIndex];
    const evalDirs = evaluateResidentialLinkDirs(link, chart, yun, annualSha);
    return { link, yun, chart, evalDirs };
  });
}

function summarizeLinkCrossMatrix(dirs: EvaluatedLinkDir[]): string {
  const safe = dirs.filter((d) => d.tier === 'safe').map((d) => d.summaryTag);
  const conflict = dirs.filter((d) => d.tier === 'conflict').map((d) => d.summaryTag);
  const avoid = dirs.filter((d) => d.tier === 'avoid').map((d) => `${d.summaryTag}${d.hasFive || d.annualTags.length ? '·忌动土' : ''}`);
  return `- 八方交叉定性：共吉安全［${safe.join('、') || '无'}］；冲突/调和［${conflict.join('、') || '无'}］；必避凶煞［${avoid.join('、') || '无'}］。`;
}

function summarizeResidentialScenario(dirs: EvaluatedLinkDir[], scenario: FengshuiScenario | null): string {
  if (!scenario) return '';
  if (scenario === 'wealth') {
    const pick = dirs.slice().sort((a, b) =>
      (Number(!b.hasHardSha) - Number(!a.hasHardSha))
      || (b.xiangScore - a.xiangScore)
      || (Number(b.houseLucky || b.mingLucky) - Number(a.houseLucky || a.mingLucky))
      || (Number(b.house === '生气' || b.ming === '生气') - Number(a.house === '生气' || a.ming === '生气'))
      || (Number(b.zlRole === '零神' || b.trueGate) - Number(a.zlRole === '零神' || a.trueGate)),
    )[0];
    return pick ? `\n- 场景聚焦（催财/财位）：优选 ${pick.direction}方（向${pick.xiangStar}·命${pick.ming}/宅${pick.house}${pick.zlRole === '零神' ? '·零神' : ''}${pick.trueGate ? '·真城门' : ''}${pick.hasHardSha ? '，须先化煞' : ''}）。` : '';
  }
  if (scenario === 'academic') {
    const pick = dirs.slice().sort((a, b) =>
      (Number(!b.hasHardSha) - Number(!a.hasHardSha))
      || (Number(b.isWenchang) - Number(a.isWenchang))
      || (Number(b.shanStar === 4 || b.xiangStar === 4 || b.shanStar === 1 || b.xiangStar === 1) - Number(a.shanStar === 4 || a.xiangStar === 4 || a.shanStar === 1 || a.xiangStar === 1))
      || (Number(b.house === '生气' || b.ming === '生气') - Number(a.house === '生气' || a.ming === '生气')),
    )[0];
    const deskFacing = dirs.slice().sort((a, b) =>
      (Number(!b.hasHardSha && !b.hasFive && !b.hasTwo) - Number(!a.hasHardSha && !a.hasFive && !a.hasTwo))
      || (Number(b.tier === 'safe') - Number(a.tier === 'safe'))
      || (b.xiangScore - a.xiangScore),
    )[0];
    if (!pick) return '';
    const deskTip = deskFacing ? `；书桌宜面向${deskFacing.direction}方（向${deskFacing.xiangStar}·避朝五黄/二黑方）` : '';
    const woodTip = pick.shanStar === 3 || pick.xiangStar === 3 ? '（3碧木星失令时可用暖光/红橙点缀泄木防是非）' : '';
    return `\n- 场景聚焦（书房/学业）：优选 ${pick.direction}方（${pick.isWenchang ? '一四/四一文昌·' : ''}命${pick.ming}/宅${pick.house}·山${pick.shanStar}向${pick.xiangStar}${woodTip}${deskTip}）。`;
  }
  if (scenario === 'love') {
    const pick = dirs.slice().sort((a, b) =>
      (Number(!b.hasHardSha) - Number(!a.hasHardSha))
      || (Number(b.ming === '延年' || b.house === '延年') - Number(a.ming === '延年' || a.house === '延年'))
      || (Number(b.shanStar === 1 || b.xiangStar === 1 || b.shanStar === 9 || b.xiangStar === 9) - Number(a.shanStar === 1 || a.xiangStar === 1 || a.shanStar === 9 || a.xiangStar === 9)),
    )[0];
    return pick ? `\n- 场景聚焦（桃花/感情）：优选 ${pick.direction}方（命${pick.ming}/宅${pick.house}·山${pick.shanStar}向${pick.xiangStar}，忌独居五二煞方）。` : '';
  }
  const pick = dirs.slice().sort((a, b) =>
    (Number(!b.hasHardSha && !b.hasFive && !b.hasTwo && !b.hasFireRisk) - Number(!a.hasHardSha && !a.hasFive && !a.hasTwo && !a.hasFireRisk))
    || (Number(b.ming === '天医' || b.house === '天医') - Number(a.ming === '天医' || a.house === '天医'))
    || (b.shanScore - a.shanScore),
  )[0];
  return pick ? `\n- 场景聚焦（健康/静养）：优选 ${pick.direction}方（命${pick.ming}/宅${pick.house}·山${pick.shanStar}${pick.hasHardSha ? '，须先化煞' : ''}），避二黑病符与五黄。` : '';
}

function summarizeLinkThreeEssentials(
  dirs: EvaluatedLinkDir[],
  question = '',
  context?: { houseGua?: string; mingGua?: string; schools?: readonly string[] },
): string {
  const doorPool = dirs.slice().sort((a, b) =>
    (Number(!b.hasHardSha) - Number(!a.hasHardSha))
    || (Number(b.houseLucky) - Number(a.houseLucky))
    || (b.xiangScore - a.xiangScore)
    || (Number(b.trueGate) - Number(a.trueGate))
    || (Number(b.zlRole === '零神') - Number(a.zlRole === '零神'))
    || (Number(b.mingLucky) - Number(a.mingLucky)),
  );
  const doorPick = doorPool[0];
  const bedPool = dirs.slice().sort((a, b) =>
    (Number(!b.hasHardSha && !b.hasFireRisk) - Number(!a.hasHardSha && !a.hasFireRisk))
    || (Number(b.mingLucky) - Number(a.mingLucky))
    || (b.shanScore - a.shanScore)
    || (Number(b.houseLucky) - Number(a.houseLucky)),
  );
  const bedPick = bedPool[0];
  const kitchenPool = dirs.slice().sort((a, b) =>
    (Number(!b.hasFive && !b.hasFireRisk) - Number(!a.hasFive && !a.hasFireRisk))
    || (Number(b.direction !== bedPick?.direction && b.direction !== doorPick?.direction) - Number(a.direction !== bedPick?.direction && a.direction !== doorPick?.direction))
    || (Number(!b.houseLucky) - Number(!a.houseLucky))
    || (Number(!b.mingLucky) - Number(!a.mingLucky))
    || (Number(a.hasFive || a.hasTwo) - Number(b.hasFive || b.hasTwo)),
  );
  const kitchenPick = kitchenPool[0];
  const stoveFacing = dirs.slice().sort((a, b) =>
    (Number(b.mingLucky && !b.hasHardSha) - Number(a.mingLucky && !a.hasHardSha))
    || (Number(b.mingLucky) - Number(a.mingLucky))
    || (b.xiangScore - a.xiangScore),
  )[0];
  const label = (x: EvaluatedLinkDir | undefined, detail: string) => x ? `${x.direction}方（${detail}）` : '暂无';
  const kitchenConflictNote = kitchenPick?.zlRole === '零神'
    ? '，该方兼玄空零神宜见水纳气，作厨灶须避开外局水口，或改取次优压凶位'
    : '';
  const scenarioLine = summarizeResidentialScenario(dirs, detectFengshuiScenario(question));
  const parsed = extractSanYaoAndCourtsFromQuestion(question);
  const includeSanYao = parsed.wantsSanYaoOrChain || Boolean(context?.schools?.some((s) => s === 'bazhaimingjing' || s === 'hecan'));
  const sanYaoText = includeSanYao && doorPick && bedPick && kitchenPick
    ? `\n  ${formatYangZhaiSanYaoPromptLines({
        baseGuaForChain: context?.houseGua,
        door: parsed.door ?? doorPick.direction,
        master: parsed.master ?? bedPick.direction,
        stove: parsed.stove ?? kitchenPick.direction,
        stoveFacing: parsed.stoveFacing ?? stoveFacing?.direction,
        house: context?.houseGua,
        mingGua: context?.mingGua,
        isTheoreticalFallback: !parsed.explicitSanYao,
        courts: parsed.courts,
      }).join('\n  ')}`
    : '';
  return `- 三要素落位：大门/纳气优选 ${label(doorPick, `宅${doorPick?.house}·向${doorPick?.xiangStar}${doorPick?.trueGate ? '·真城门' : ''}${doorPick?.zlRole ? `·${doorPick.zlRole}` : ''}${doorPick?.hasHardSha ? '，须先化煞' : ''}`)}；主卧/静室优选 ${label(bedPick, `命${bedPick?.ming}·山${bedPick?.shanStar}${bedPick?.hasHardSha ? '，须先化煞' : ''}`)}；灶座/厨卫宜 ${label(kitchenPick, `宅${kitchenPick?.house}${kitchenConflictNote}`)}（灶口宜向 ${stoveFacing?.direction}方命${stoveFacing?.ming}）。${scenarioLine}${sanYaoText}`;
}

/** 跨八宅、玄空、城门与流年岁煞生成八方交叉定性表（纯渲染期函数）。 */
export function buildResidentialCrossMatrix(data: ResidentialLinksContext): string[] {
  return evaluateLinksForResidential(data).map(({ evalDirs }) => summarizeLinkCrossMatrix(evalDirs));
}

/** 综合八宅命/宅四吉与玄空山向旺衰、真城门及煞气生成大门/主卧/灶位精确落位（纯渲染期函数）。 */
export function buildResidentialThreeEssentials(data: ResidentialLinksContext, question = ''): string[] {
  return evaluateLinksForResidential(data).map(({ evalDirs }) => summarizeLinkThreeEssentials(evalDirs, question));
}

function summarizeResidentialLinkPatterns(
  { link, yun, chart, evalDirs }: ReturnType<typeof evaluateLinksForResidential>[number],
  flowYear: number | undefined,
  question: string,
  options?: { sharedAnnualSha?: boolean; sharedPeriodNote?: boolean; sharedRemedies?: Set<string>; schools?: readonly string[] },
): string[] {
  const lines: string[] = [];
  const header = `命卦${link.mingGua}${link.personYear === null ? '' : `（${link.personYear}年）`} × ${link.sitMountain}山${link.houseGua}宅（八宅${link.mingHouseMatch}｜玄空${link.yun}运${link.xuanFormation}${yun === link.yun ? '' : `，按${yun}运评估旺衰`}）`;
  const stackedGood: string[] = [];
  const conflicts: string[] = [];
  const fiveTwoSuppressions: string[] = [];
  const remedies = options?.sharedRemedies ?? new Set<string>();
  const period8In9 = link.yun === 8 && (flowYear === undefined || flowYear >= 2024);

  for (const ev of evalDirs) {
    const anyBazhaiBad = !ev.mingLucky || !ev.houseLucky;
    const shanGood = ev.shanScore > 0;
    const xiangGood = ev.xiangScore > 0;
    const shaPair = ev.pair?.residentialLabel;
    const xkTags = [shanGood && `山${ev.shanStar}`, xiangGood && `向${ev.xiangStar}`].filter(Boolean).join('+');
    const gateOrZl = [ev.trueGate ? '真城门' : '', ev.zlRole].filter(Boolean).join('·');

    if (ev.bothBazhaiLucky && ev.xkGood && !ev.hasHardSha) {
      const bazhaiTag = `命${ev.ming}/宅${ev.house}双吉`;
      const zoneUsage = shanGood && xiangGood ? '丁财动静皆宜' : shanGood ? '唯山星当旺宜静室卧房' : '唯向星当旺宜门路客厅动用';
      const twoNote = yun === 9 && (ev.shanStar === 2 || ev.xiangStar === 2) ? '·含九运二黑进气需重通风整洁' : '';
      const yunStatus = period8In9 ? '原盘8运旺星(现9运退气余吉)' : '当令旺生';
      stackedGood.push(`${ev.direction}方（${bazhaiTag}＋玄空${xkTags}${yunStatus}${gateOrZl ? `·${gateOrZl}` : ''}，${zoneUsage}${twoNote}）`);
    }

    if (ev.anyBazhaiLucky && ev.hasHardSha) {
      const shaReasons = [
        ev.hasFive ? '五黄煞' : '',
        ev.hasTwo ? '二黑病符' : '',
        shaPair ?? '',
        ev.hasFlowSha ? '流曜叠煞' : '',
      ].filter(Boolean).join('、');
      conflicts.push(`${ev.direction}方［八宅吉（命${ev.ming}/宅${ev.house}）受玄空${shaReasons}压制］：须先化煞再启用`);
    } else if (!ev.anyBazhaiLucky && ev.xkGood) {
      conflicts.push(`${ev.direction}方［玄空${xkTags}旺生${gateOrZl ? `·${gateOrZl}` : ''}但八宅命${ev.ming}/宅${ev.house}双凶］：宜动静分层（非卧室主位；仅作采光通明等轻动辅助，禁作命主长期卧床或主门）`);
    } else if (ev.anyBazhaiLucky && anyBazhaiBad && ev.xkGood && !ev.hasHardSha) {
      conflicts.push(`${ev.direction}方［人宅异组冲突：命${ev.ming}/宅${ev.house}，玄空山${ev.shanStar}向${ev.xiangStar}旺生］：外局从宅、床桌从命`);
    }

    if (ev.hasFive || ev.hasTwo) {
      const starsText = ev.riskLabels.join('+') || (ev.hasFive ? '流曜五黄' : '二黑煞');
      const bazhaiState = !ev.mingLucky && !ev.houseLucky
        ? `叠八宅双凶（命${ev.ming}/宅${ev.house}）凶上加凶，宜静压设储物/卫浴、忌动土`
        : ev.anyBazhaiLucky
          ? `压制八宅吉位（命${ev.ming}/宅${ev.house}），先以金泄土化煞再使用`
          : `命${ev.ming}/宅${ev.house}，宜静置减动`;
      const extraCombo = ev.pair?.highRisk ? `［${shaPair}高危］` : '';
      fiveTwoSuppressions.push(`${ev.direction}方（${starsText}${extraCombo}；${bazhaiState}）`);
      remedies.add('五黄/二黑土煞化解：以金属器物/铜铃/素白金气泄耗土煞，严忌红黄火土色、明火及动土修造');
    }
    if (ev.pair?.remedyElement) remedies.add(DOUBLE_STAR_REMEDY_GUIDANCE[ev.pair.remedyElement].residential);
  }

  lines.push(header);
  lines.push(`- 同向叠加吉位：${stackedGood.join('；') || '无八宅与玄空同向纯净吉位'}。`);
  lines.push(`- 冲突争议位：${conflicts.join('；') || '未见显著跨体系冲突位'}。`);
  lines.push(`- 五黄二黑压制位：${fiveTwoSuppressions.join('；') || '八方未见非当运五黄二黑落宫'}。`);
  if (!options?.sharedRemedies && remedies.size) lines.push(`- 化解路径：${[...remedies].join('；')}。`);
  lines.push(summarizeLinkCrossMatrix(evalDirs));
  lines.push(summarizeLinkThreeEssentials(evalDirs, question, {
    houseGua: link.houseGua,
    mingGua: link.mingGua,
    schools: options?.schools,
  }));
  if (chart) {
    if (period8In9 && !options?.sharedPeriodNote) {
      lines.push('- 运期流转补充：本盘按建造 8 运立极（原盘正神艮/零神坤仅作底层参考）；2024 年起已入下元 9 运（9 紫当令，当下实际催水纳气以 9 运正神离[南]/零神坎[北]为主用，南方纳气宜通明稳重、慎见急水）。');
    }
    const primaryRoomDirs = evalDirs.filter((d) => d.bothBazhaiLucky && d.xkGood && !d.hasHardSha).map((d) => `${d.direction}方`);
    const lightUseOnlyDirs = evalDirs.filter((d) => !d.anyBazhaiLucky && d.xkGood && !d.hasHardSha).map((d) => `${d.direction}方`);
    const strictAvoidDirs = evalDirs.filter((d) => d.hasFive || d.hasTwo || (!d.anyBazhaiLucky && d.hasHardSha)).map((d) => `${d.direction}方`);
    const LUOSHU_DIR_BY_EARTH: Record<number, string> = {
      1: '正北', 2: '西南', 3: '正东', 4: '东南', 6: '西北', 7: '正西', 8: '东北', 9: '正南',
    };
    const zlEntry = ZHENG_LING_TABLE[yun] ?? ZHENG_LING_TABLE[9]!;
    const lingDirText = 'ling' in zlEntry && typeof zlEntry.ling === 'number'
      ? `${LUOSHU_DIR_BY_EARTH[zlEntry.ling] ?? '正北'}方`
      : '西南/东北方';
    const nineLingNote = period8In9
      ? `九运当下催水零神主用：${lingDirText}（原盘8运西南坤位不作当下催水）`
      : `${yun}运当下催水零神主用：${lingDirText}`;
    lines.push(
      `- 当下${yun}运用途仲裁表：主门/主卧优选[${primaryRoomDirs.join('、') || '暂无纯净双吉位，按下方次选'}]`
      + `｜仅可采光轻动(禁主卧/主门)[${lightUseOnlyDirs.join('、') || '无'}]`
      + `｜必避重煞(忌动土/主卧)[${strictAvoidDirs.join('、') || '无'}]`
      + `｜${nineLingNote}。`,
    );
    for (const alert of buildXuankongFlowAlerts(chart, yun, flowYear)) {
      if (options?.sharedAnnualSha && alert.startsWith('流年岁方（')) {
        const heavyMatch = alert.match(/重煞叠土（严禁动土）：.+$/u);
        if (heavyMatch) lines.push(`- ${heavyMatch[0]}`);
        continue;
      }
      lines.push(alert.startsWith('  · ') ? alert : `- ${alert}`);
    }
  }
  return lines;
}

export function buildResidentialPatternRelations(data: ResidentialLinksContext, question = '', schools?: readonly string[]): string {
  if (!data.links.length) {
    return '缺少居住人命卦、住宅坐向或建造年份之一，暂仅具备单层结果，待补齐双层资料后可输出八宅×玄空叠合制衡关系。';
  }
  const flowYear = data.xuankong?.flow?.year.year;
  const evaluated = evaluateLinksForResidential(data);
  if (evaluated.length <= 1) {
    return evaluated
      .flatMap((entry) => summarizeResidentialLinkPatterns(entry, flowYear, question, { schools }))
      .join('\n');
  }
  const sharedRemedies = new Set<string>();
  const allPeriod8In9 = evaluated.every((e) => e.link.yun === 8 && (flowYear === undefined || flowYear >= 2024));
  const sharedHeader: string[] = [];
  if (flowYear !== undefined) {
    const firstChart = evaluated.find((e) => e.chart)?.chart;
    if (firstChart) {
      const annualLine = buildXuankongFlowAlerts(firstChart, evaluated[0]!.yun, flowYear)
        .find((a) => a.startsWith('流年岁方（'));
      if (annualLine) {
        sharedHeader.push(`- ${annualLine.replace(/；重煞叠土（严禁动土）：[^。]+/u, '')}`);
      }
    }
  }
  if (allPeriod8In9) {
    sharedHeader.push('- 运期流转共用：各候选均按建造 8 运立极（原盘正神艮/零神坤仅作底层参考）；2024 年起已入下元 9 运（9 紫当令，当下实际催水纳气以 9 运正神离[南]/零神坎[北]为主用，南方纳气宜通明稳重、慎见急水）。');
  }
  const bodyLines = evaluated.flatMap((entry) =>
    summarizeResidentialLinkPatterns(entry, flowYear, question, {
      sharedAnnualSha: flowYear !== undefined,
      sharedPeriodNote: allPeriod8In9,
      sharedRemedies,
      schools,
    }),
  );
  if (sharedRemedies.size) {
    sharedHeader.push(`- 共用化解路径：${[...sharedRemedies].join('；')}。`);
  }
  const dedupedEvaluated: typeof evaluated = [];
  const seenMings = new Set<string>();
  for (const item of evaluated) {
    if (!seenMings.has(item.link.mingGua)) {
      seenMings.add(item.link.mingGua);
      dedupedEvaluated.push(item);
    }
  }
  if (dedupedEvaluated.length >= 2) {
    const commonSafe = dedupedEvaluated[0]!.evalDirs
      .filter((d) => dedupedEvaluated.every((e) => e.evalDirs.some((ed) => ed.direction === d.direction && ed.tier === 'safe')))
      .map((d) => `${d.direction}方`);
    const usedDirs = new Set<string>();
    const roomAlloc: string[] = [];
    const BAZHAI_TOP_STARS = new Set(['生气', '延年', '天医']);
    dedupedEvaluated.forEach((e, idx) => {
      const ranked = e.evalDirs.slice().sort((a, b) =>
        (Number(!b.hasHardSha) - Number(!a.hasHardSha))
        || (Number(b.tier === 'safe') - Number(a.tier === 'safe'))
        || (Number(b.bothBazhaiLucky) - Number(a.bothBazhaiLucky))
        || (Number(b.mingLucky) - Number(a.mingLucky))
        || (Number(BAZHAI_TOP_STARS.has(b.ming)) - Number(BAZHAI_TOP_STARS.has(a.ming)))
        || (b.shanScore - a.shanScore),
      );
      const pick = ranked.find((d) => !d.hasHardSha && d.mingLucky && !usedDirs.has(d.direction))
        ?? ranked.find((d) => !d.hasHardSha && d.mingLucky)
        ?? ranked.find((d) => !d.hasHardSha);
      if (pick) usedDirs.add(pick.direction);
      roomAlloc.push(`${e.link.mingGua}命${idx === 0 ? '主卧' : '次卧'}宜${pick ? `${pick.direction}方` : '无纯净位'}`);
    });
    const studyPick = dedupedEvaluated[0]!.evalDirs.find((d) => !d.hasHardSha && d.isWenchang)
      ?? dedupedEvaluated[0]!.evalDirs.find((d) => !d.hasHardSha && !usedDirs.has(d.direction));
    sharedHeader.push(`- 多人命卦协调与分房：共同安全吉位[${commonSafe.join('、') || '暂无，须按成员分房'}]；${roomAlloc.join('，')}${studyPick ? `，书房宜${studyPick.direction}方` : ''}。`);
  }
  return [...sharedHeader, ...bodyLines].join('\n');
}
