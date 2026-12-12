import tables from './data/prompt-data.json';
import type { generateMeihuaChart } from './chart';
import type { analyzeMeihuaEvidence } from './evidence';
import { findHexagramByTrigrams } from './hexagram';
import { getSeasonState, getSolarTermBoundaries, getSolarTermPillarsAt, isKe, isSheng } from '../calendar';
import { getBranchWuxing, getStemWuxing, getYearMonthGanZhi, SHENG_BY_MAP, WUXING } from '../ganzhi-foundation';
import { parseQuestionContext, stripNegatedClauses, stripQuestionBackground } from '../question-context';
import { bulletList } from '../shared/declarative';

type MeihuaData = ReturnType<typeof generateMeihuaChart>;
type Evidence = ReturnType<typeof analyzeMeihuaEvidence>;

const trigramImagery: Record<string, string> = tables.trigramImagery;
const domainTrigramImagery: Record<string, Record<string, string>> = tables.domainTrigramImagery;
const reverseIndex: Partial<Record<number, number>> = tables.reverseIndex;

function resolveMeihuaImageryDomain(question: string): 'health' | 'business' | 'career' | 'relationship' | 'general' {
  if (!question) return 'general';
  const ctx = parseQuestionContext(question);
  if (ctx.inferredTopic === 'guaishen') return 'health';
  if (ctx.inferredTopic === 'caifu' || /(?:开店|开新店|选址|商圈|盈利|生意|合伙|投资|回本)/u.test(stripNegatedClauses(stripQuestionBackground(question)))) {
    return 'business';
  }
  if (ctx.inferredTopic === 'shiye') return 'career';
  if (ctx.inferredTopic === 'ganqing' || ctx.inferredTopic === 'social') return 'relationship';
  return 'general';
}

export function buildMeihuaExtendedImagery(data: MeihuaData, includeClassics?: boolean, question = ''): string {
  const upIdx = data.calculation.upperTrigramIndex;
  const lowIdx = data.calculation.lowerTrigramIndex;
  const cuoHex =
    upIdx && lowIdx ? findHexagramByTrigrams(9 - upIdx, 9 - lowIdx) : undefined;
  const zongHex =
    upIdx && lowIdx
      ? findHexagramByTrigrams(reverseIndex[lowIdx] ?? lowIdx, reverseIndex[upIdx] ?? upIdx)
      : undefined;

  const activeTrigrams = new Set([
    data.tiGua.name, data.yongGua.name, data.interHexagram.upper, data.interHexagram.lower,
    data.changedHexagram.upper, data.changedHexagram.lower,
  ]);

  const domain = resolveMeihuaImageryDomain(question);
  const shortImagery = (name: string) => {
    if (domain !== 'health') {
      return domainTrigramImagery[domain]?.[name] ?? domainTrigramImagery.general[name] ?? '';
    }
    const raw = trigramImagery[name] ?? '';
    const body = raw.split('：')[1]?.split('；')[0] ?? raw;
    return body.split('、').slice(0, 3).join('·');
  };

  if (!includeClassics) {
    const hasLvWarning = [data.originalName, data.interName, data.changedName].includes('天泽履');
    const hasJiarenCue = data.interName === '风火家人';
    const hexCue = `${hasJiarenCue ? '（互风火家人：主内部协作磨合、自家人/老客口碑渗透与由内而外规整）' : ''}${hasLvWarning ? '（天泽履涉“履虎尾”险中求全之象，谨守规矩、防口舌失察）' : ''}`;
    return `核心体用卦象：体卦${data.tiGua.name}（${shortImagery(data.tiGua.name)}）｜主用${data.yongGua.name}（${shortImagery(data.yongGua.name)}）→ 变用${data.changedYongGua.name}（${shortImagery(data.changedYongGua.name)}）${hexCue}。`;
  }

  const lines = [
    cuoHex && zongHex
      ? `错卦（旁通）：${cuoHex.name}（${cuoHex.symbol}）；综卦（反对）：${zongHex.name}（${zongHex.symbol}）。`
      : '',
    `本局涉卦八卦万物属类类象：\n${bulletList(Array.from(activeTrigrams, (name) => trigramImagery[name])).join('\n')}`,
  ].filter(Boolean);

  return lines.join('\n');
}

type MeihuaRelationTone = 'support' | 'control' | 'drain';

function classifyMeihuaToTi(otherElem: string, tiElem: string): { label: string; tone: MeihuaRelationTone } {
  if (otherElem === tiElem) return { label: '比和', tone: 'support' };
  if (isSheng(otherElem, tiElem)) return { label: '生体', tone: 'support' };
  if (isKe(tiElem, otherElem)) return { label: '体克', tone: 'control' };
  if (isKe(otherElem, tiElem)) return { label: '克体', tone: 'drain' };
  return { label: '体生泄气', tone: 'drain' };
}

export function buildMeihuaPatternRelations(data: MeihuaData): string {
  const tiElem = data.tiGua.element;
  const startRel = classifyMeihuaToTi(data.yongGua.element, tiElem);
  const interTiRel = classifyMeihuaToTi(data.interTiGua.element, tiElem);
  const interYongRel = classifyMeihuaToTi(data.interYongGua.element, tiElem);
  const endRel = classifyMeihuaToTi(data.changedYongGua.element, data.changedTiGua.element);

  const startOk = startRel.tone !== 'drain';
  const midHasDrain = interTiRel.tone === 'drain' || interYongRel.tone === 'drain';
  const midAllOk = !midHasDrain;

  const partySlots = [
    { role: '主用', gua: data.yongGua, rel: startRel },
    { role: '体互', gua: data.interTiGua, rel: interTiRel },
    { role: '用互', gua: data.interYongGua, rel: interYongRel },
    { role: '变用', gua: data.changedYongGua, rel: endRel },
  ];
  const supportParty = partySlots.filter((s) => s.rel.tone === 'support');
  const drainParty = partySlots.filter((s) => s.rel.tone === 'drain');
  const controlParty = partySlots.filter((s) => s.rel.tone === 'control');
  const fmtSlots = (items: typeof partySlots) =>
    items.length ? items.map((s) => `${s.role}${s.gua.name}${s.gua.element}(${s.rel.label})`).join('、') : '无';

  const tiSeason = data.analysis.tiSeasonState;
  const yongSeason = data.analysis.yongSeasonState;
  const tiStrong = tiSeason === '旺' || tiSeason === '相';
  const yongStrong = yongSeason === '旺' || yongSeason === '相';
  const supCount = supportParty.length;
  const drnCount = drainParty.length;
  const endEffectiveOk = endRel.tone === 'support' || (endRel.tone === 'control' && tiStrong && supCount >= drnCount);

  const trajectory = startOk && midAllOk && endEffectiveOk ? '全程顺势'
    : !startOk && endRel.tone === 'control' && !endEffectiveOk ? '先阻后耗'
    : startOk && endRel.tone === 'control' && !endEffectiveOk ? '先顺后耗'
    : startOk && !endEffectiveOk ? '先顺后阻'
    : !startOk && endEffectiveOk ? '先阻后通'
    : !startOk && midHasDrain && !endEffectiveOk ? '全程受制'
    : '波动拉锯';
  const trajectoryNote = trajectory === '先阻后耗' || trajectory === '先顺后耗'
    ? '（体衰克旺用·阻力加剧）'
    : '';

  const stageLine = `- 三阶段体用轨迹：本卦${data.tiGua.name}（体/${tiElem}）与${data.yongGua.name}（用/${data.yongGua.element}）为${data.analysis.tiYongRelation} → 互卦体互${data.interTiGua.name}（${data.interTiGua.element}，${data.analysis.inter1Relation}）、用互${data.interYongGua.name}（${data.interYongGua.element}，${data.analysis.inter2Relation}） → 变卦${data.changedTiGua.name}（体/${data.changedTiGua.element}）与${data.changedYongGua.name}（用/${data.changedYongGua.element}）为${data.analysis.changedTiYongRelation}；走势定性：${trajectory}${trajectoryNote}。`;

  const changedYongSeason = getSeasonState(data.changedYongGua.element, data.analysis.monthBranch);
  const changedYongStrong = changedYongSeason === '旺' || changedYongSeason === '相';
  const ctlLabel = tiStrong ? '体克掌控' : '耗体';
  const ctlSuffix = controlParty.length ? `·${ctlLabel}${controlParty.length}位` : '';
  const partyBalance =
    supportParty.length > drainParty.length
      ? !tiStrong && endRel.tone === 'drain' && changedYongStrong
        ? `卦数生扶占优（助体${supportParty.length}位 vs 克泄${drainParty.length}位${ctlSuffix}），但体及生扶失令，终局变用旺相${endRel.label}（虚众实寡）`
        : `时序主→互→变（${trajectory}）为主纲，静态生扶占优（助体${supportParty.length}位 vs 克泄${drainParty.length}位${ctlSuffix}，仅作旁参）`
      : drainParty.length > supportParty.length
        ? `时序主→互→变（${trajectory}）为主纲，静态克泄偏重（克泄${drainParty.length}位 vs 助体${supportParty.length}位${ctlSuffix}，仅作旁参）`
        : `时序主→互→变（${trajectory}）为主纲，静态生扶与克泄势均（助体${supportParty.length}位 vs 克泄${drainParty.length}位${ctlSuffix}）`;
  const tiI = data.interTiGua.element;
  const yongI = data.interYongGua.element;
  const interInternal = tiI === yongI
    ? `体互${data.interTiGua.name}${tiI}与用互${data.interYongGua.name}${yongI}比和`
    : isSheng(tiI, yongI)
      ? `体互${data.interTiGua.name}${tiI}生用互${data.interYongGua.name}${yongI}${isKe(yongI, tiElem) ? `（反克原体${tiElem}）` : ''}`
      : isSheng(yongI, tiI)
        ? `用互${data.interYongGua.name}${yongI}生体互${data.interTiGua.name}${tiI}`
        : isKe(tiI, yongI)
          ? `体互${data.interTiGua.name}${tiI}克用互${data.interYongGua.name}${yongI}`
          : `用互${data.interYongGua.name}${yongI}克体互${data.interTiGua.name}${tiI}`;
  const interReversalNote = isSheng(tiI, yongI) && isKe(yongI, tiElem) ? '（互卦内部暗生克体用神，防中段反耗）' : '';
  const hasInterWoodFireFeedback = Boolean(isSheng(tiI, yongI) && isKe(yongI, tiElem));
  const controlLabel = tiStrong
    ? (hasInterWoodFireFeedback ? '体克可制但暗生克体用互（非纯利）' : '体克可制（财象/主动）')
    : '体克耗力';
  const partyLine = `- 体用生扶对比：${partyBalance}；生扶侧［${fmtSlots(supportParty)}］，克泄侧［${fmtSlots(drainParty)}］${controlParty.length ? `，${controlLabel}［${fmtSlots(controlParty)}］` : ''}；互卦内链：${interInternal}${interReversalNote}。`;

  const mainDrain = startRel.tone === 'drain';
  const changedDrain = !endEffectiveOk;
  const hasAnyDrain = mainDrain || midHasDrain || changedDrain;
  const drainStages = [
    mainDrain ? '主卦' : '',
    midHasDrain ? '互卦' : '',
    changedDrain ? '变卦' : '',
  ].filter(Boolean);
  const drainRoles = [
    ...(mainDrain ? [startRel] : []),
    ...(midHasDrain ? [interTiRel, interYongRel].filter((r) => r.tone === 'drain') : []),
    ...(changedDrain ? [endRel] : []),
  ];
  const hasKeDrain = drainRoles.some((r) => r.label === '克体');
  const hasXieDrain = drainRoles.some((r) => r.label === '体生泄气');
  const drainVerb = hasKeDrain && hasXieDrain ? '克泄' : hasKeDrain ? '克体' : hasXieDrain ? '泄体' : '耗力';

  let seasonBalance: string;
  if (tiStrong && hasAnyDrain) {
    seasonBalance = `体卦${data.tiGua.name}${tiElem}月令${tiSeason}（旺相），虽遇${drainStages.join('、')}${drainVerb}，但体旺足以抗克/承泄${!yongStrong && mainDrain ? '，且主用月令休囚死，克体之力偏轻' : ''}`;
  } else if (!tiStrong && hasAnyDrain) {
    seasonBalance = !mainDrain && !midHasDrain && changedDrain
      ? `体卦${data.tiGua.name}${tiElem}月令${tiSeason}（休囚死），虽主用与互卦未见克泄，但终局变卦${data.changedYongGua.name}${data.changedYongGua.element}（月令${changedYongSeason}）${drainVerb}，后期阻力明显加剧`
      : `体卦${data.tiGua.name}${tiElem}月令${tiSeason}（休囚死），又遇${drainStages.join('、')}${drainVerb}，阻力与消耗明显加剧${yongStrong || (changedDrain && changedYongStrong) ? '，克体之卦月令旺相更增压力' : ''}`;
  } else if (tiStrong && supportParty.length >= 2) {
    seasonBalance = `体卦${data.tiGua.name}${tiElem}月令${tiSeason}（旺相），且互变多见生扶比和，体气充实、推力顺畅`;
  } else if (!tiStrong && supportParty.length >= 2) {
    seasonBalance = `体卦${data.tiGua.name}${tiElem}月令${tiSeason}（休囚死），但互变多见生扶比和可补体气，须待体卦旺相之期发力`;
  } else {
    seasonBalance = `体卦${data.tiGua.name}${tiElem}月令${tiSeason}、用卦${data.yongGua.name}${data.yongGua.element}月令${yongSeason}；${data.analysis.tiYongSeasonEvaluation}`;
  }

  const seasonLine = `- 月令旺衰与体用制衡：月建${data.analysis.monthBranch}（${data.analysis.monthElement}）；${seasonBalance}。`;

  return [stageLine, partyLine, seasonLine].join('\n');
}

export function consolidateMeihuaTiming(data: MeihuaData, evidence: Evidence, question = ''): string {
  const elemBranches: Record<string, string> = {
    木: '甲乙干 / 寅卯月日',
    火: '丙丁干 / 巳午月日',
    土: '戊己干 / 辰戌丑未月日',
    金: '庚辛干 / 申酉月日',
    水: '壬癸干 / 亥子月日',
  };
  const tiElem = data.tiGua.element;
  const tiStrong = data.analysis.tiSeasonState === '旺' || data.analysis.tiSeasonState === '相';
  const motherElem = (SHENG_BY_MAP as Record<string, string>)[tiElem] ?? tiElem;
  const yongPool = [data.yongGua.element, data.interTiGua.element, data.interYongGua.element, data.changedYongGua.element];
  const keTiElems = [...new Set([data.yongGua.element, data.changedYongGua.element].filter((el) => isKe(el, tiElem)))];
  const isBridging = keTiElems.some((k) => isSheng(k, motherElem) && isSheng(motherElem, tiElem));
  const bridgeLabel = isBridging ? '通关生体首选之气' : '生体印气';
  const remedyWin = `转机/得力窗（生扶体卦）：首看${motherElem}气（${bridgeLabel}：${elemBranches[motherElem] ?? ''}），次看比助${tiElem}气（${elemBranches[tiElem] ?? ''}）`;
  const mainOrChangedDrains = [data.yongGua.element, data.changedYongGua.element].some((el) =>
    isKe(el, tiElem) || isSheng(tiElem, el) || (!tiStrong && isKe(tiElem, el)),
  );
  const interDrains = [data.interTiGua.element, data.interYongGua.element].some((el) =>
    isKe(el, tiElem) || isSheng(tiElem, el) || (!tiStrong && isKe(tiElem, el)),
  );
  const drainScopeLabel = !mainOrChangedDrains && interDrains ? '互卦/用卦克泄消耗之气' : '用卦克泄消耗之气';
  const yongSet = new Set(yongPool);
  const keTiAll = WUXING.filter((el) => isKe(el, tiElem));
  const xieTiAll = WUXING.filter((el) => isSheng(tiElem, el));
  const haoTiAll = WUXING.filter((el) => isKe(tiElem, el));
  const fmtDrainEl = (el: string) => `${el}（${elemBranches[el] ?? ''}）${yongSet.has(el) ? '[卦现]' : ''}`;
  const drainParts = [
    keTiAll.length ? `克体${keTiAll.map(fmtDrainEl).join('、')}` : '',
    xieTiAll.length ? `泄体${xieTiAll.map(fmtDrainEl).join('、')}` : '',
    (!tiStrong || haoTiAll.some((el) => yongSet.has(el))) && haoTiAll.length
      ? `${tiStrong ? (isSheng(data.interTiGua.element, data.interYongGua.element) && isKe(data.interYongGua.element, tiElem) ? '体克暗耗/助克(卦现)' : '体克消耗(卦现)') : '耗体'}${haoTiAll.filter((el) => !tiStrong || yongSet.has(el)).map(fmtDrainEl).join('、')}`
      : '',
  ].filter(Boolean);
  const drainWin = drainParts.length
    ? `阻力/消耗窗（${drainScopeLabel}）：${drainParts.join('｜')}`
    : '';
  const upIdx = data.calculation.upperTrigramIndex;
  const lowIdx = data.calculation.lowerTrigramIndex;
  const XIANTIAN_NUM: Record<string, number> = { 乾: 1, 兑: 2, 离: 3, 震: 4, 巽: 5, 坎: 6, 艮: 7, 坤: 8 };
  const mainSum = upIdx && lowIdx ? upIdx + lowIdx : 0;
  const interSum = (XIANTIAN_NUM[data.interHexagram.upper] ?? 0) + (XIANTIAN_NUM[data.interHexagram.lower] ?? 0);
  const chgSum = (XIANTIAN_NUM[data.changedHexagram.upper] ?? 0) + (XIANTIAN_NUM[data.changedHexagram.lower] ?? 0);
  const fullGuaSum = mainSum + interSum + chgSum;
  const timeSum = data.calculation.methodKey === 'time' && data.calculation.month && data.calculation.day && data.calculation.timeZhiIndex
    ? (data.calculation.yearZhiIndex ?? 0) + data.calculation.month + data.calculation.day + data.calculation.timeZhiIndex
    : undefined;
  const numberCue = mainSum
    ? `先天卦数参考：主卦${mainSum}${interSum ? `·互卦${interSum}` : ''}${chgSum ? `·变卦${chgSum}` : ''}·主互变全数${fullGuaSum}（加动爻${data.movingYao.position}得${fullGuaSum + data.movingYao.position}${timeSum ? `；时间起卦总数${timeSum}` : ''}；卦数作次参）`
    : '';
  const pillarRole = (el: string) =>
    el === motherElem ? '生体' : el === tiElem ? '助体' : isKe(el, tiElem) ? '克体' : isSheng(tiElem, el) ? '泄体' : tiStrong ? '被体所制' : '耗体';
  const fmtPillarBg = (label: string, gz: string) => {
    const sEl = gz[0] ? getStemWuxing(gz[0]) : '';
    const bEl = gz[1] ? getBranchWuxing(gz[1]) : '';
    return `${label}${gz}(${sEl}/${bEl}·支${pillarRole(bEl)})`;
  };
  const yearMonthCue = [
    fmtPillarBg('岁建', data.ganzhi.year),
    fmtPillarBg('月建', data.ganzhi.month),
    fmtPillarBg('日建', data.ganzhi.day),
    data.ganzhi.hour ? fmtPillarBg('时建', data.ganzhi.hour) : '',
  ].filter(Boolean).join('、');
  const dayStemEl = data.ganzhi.day[0] ? getStemWuxing(data.ganzhi.day[0]) : '';
  const dayBrEl = data.ganzhi.day[1] ? getBranchWuxing(data.ganzhi.day[1]) : '';
  const stemHelps = dayStemEl === motherElem || dayStemEl === tiElem;
  const branchHelps = dayBrEl === motherElem || dayBrEl === tiElem;
  const stemDrains = (keTiAll as readonly string[]).includes(dayStemEl) || (xieTiAll as readonly string[]).includes(dayStemEl) || (!tiStrong && (haoTiAll as readonly string[]).includes(dayStemEl));
  const branchDrains = (keTiAll as readonly string[]).includes(dayBrEl) || (xieTiAll as readonly string[]).includes(dayBrEl) || (!tiStrong && (haoTiAll as readonly string[]).includes(dayBrEl));
  const drainVerb = (el: string) => (isKe(el, tiElem) ? '克体' : isSheng(tiElem, el) ? '泄体' : '耗体');
  const dayCue = (stemHelps || branchHelps) && (stemDrains || branchDrains)
    ? `当日${data.ganzhi.day}干支吉凶并见（${stemHelps ? `干${data.ganzhi.day[0]}助` : ''}${branchHelps ? `${stemHelps ? '、' : ''}支${data.ganzhi.day[1]}助` : ''}；${stemDrains ? `干${data.ganzhi.day[0]}${dayStemEl}${drainVerb(dayStemEl)}` : ''}${branchDrains ? `${stemDrains ? '、' : ''}支${data.ganzhi.day[1]}${dayBrEl}${drainVerb(dayBrEl)}` : ''}）`
    : (stemHelps || branchHelps)
      ? `当日${data.ganzhi.day}自带生助${tiElem}之气`
      : '';
  let targetMonthEl = '';
  const targetMonthCue = (() => {
    if (!question || !Number.isFinite(data.timestamp)) return '';
    const d = new Date(data.timestamp + 8 * 3_600_000);
    const cy = d.getUTCFullYear();
    const cm = d.getUTCMonth() + 1;
    let ty = cy;
    let tm: number | undefined;
    if (/下个?月|次月/u.test(question)) {
      tm = (cm % 12) + 1;
      if (cm === 12) ty += 1;
    } else {
      const m = question.match(/(?:(\d{4})年|(明年|今年))?\s*(\d{1,2})月/u);
      if (m) {
        const parsedY = m[1] ? Number(m[1]) : undefined;
        const parsedM = Number(m[3]);
        if (parsedM >= 1 && parsedM <= 12 && (parsedY === undefined || (parsedY >= 1900 && parsedY <= 2100))) {
          tm = parsedM;
          if (parsedY !== undefined) ty = parsedY;
          else if (m[2] === '明年' || (!m[2] && parsedM < cm)) ty += 1;
        }
      }
    }
    if (!tm) return '';
    const mgz = tm === 1 ? getYearMonthGanZhi(ty - 1, 11) : getYearMonthGanZhi(ty, tm - 2);
    const relOfEl = (mEl: string) =>
      mEl === tiElem ? '比助体' : isSheng(mEl, tiElem) ? '生体得助' : isKe(mEl, tiElem) ? '克体承压' : isSheng(tiElem, mEl) ? '体生泄气' : '体克耗力';
    const fmtGzEl = (gz: string) => {
      const sEl = gz[0] ? getStemWuxing(gz[0]) : '';
      const bEl = gz[1] ? getBranchWuxing(gz[1]) : '';
      return { sEl, bEl, tag: `[${sEl}/${bEl}·干${relOfEl(sEl)}·支${relOfEl(bEl)}]` };
    };
    const mInfo = fmtGzEl(mgz);
    targetMonthEl = mInfo.bEl;
    const jieBoundary = getSolarTermBoundaries(Date.UTC(ty, tm - 1, 20), 'jie').active;
    if (jieBoundary) {
      const bd = new Date(jieBoundary.utcTimestamp + 8 * 3_600_000);
      if (bd.getUTCFullYear() === ty && bd.getUTCMonth() + 1 === tm) {
        const preMgz = getSolarTermPillarsAt(jieBoundary.utcTimestamp - 3_600_000).month;
        const preInfo = fmtGzEl(preMgz);
        return `目标月干支（${ty}年${tm}月以${bd.getUTCDate()}日${jieBoundary.term.getName()}交节分界：节前主${preMgz}${preInfo.tag}，节后主${mgz}${mInfo.tag}）`;
      }
    }
    return `目标月干支（${ty}年${tm}月节后主${mgz}${mInfo.tag}）`;
  })();
  const presentElems = new Set<string>([
    tiElem,
    data.yongGua.element,
    data.interTiGua.element,
    data.interYongGua.element,
    data.changedTiGua.element,
    data.changedYongGua.element,
    ...[data.ganzhi.year, data.ganzhi.month, data.ganzhi.day, data.ganzhi.hour].flatMap((gz) => [
      gz?.[0] ? getStemWuxing(gz[0]) : '',
      gz?.[1] ? getBranchWuxing(gz[1]) : '',
    ]),
    ...(targetMonthEl ? [targetMonthEl] : []),
  ].filter(Boolean));
  const feedEl = WUXING.find((el) => isSheng(tiElem, el));
  const hasFeedEl = Boolean(feedEl && presentElems.has(feedEl));
  const yrBrEl = data.ganzhi.year?.[1] ? getBranchWuxing(data.ganzhi.year[1]) : '';
  const hrBrEl = data.ganzhi.hour?.[1] ? getBranchWuxing(data.ganzhi.hour[1]) : '';
  const keStems = [
    ['岁干', data.ganzhi.year?.[0]],
    ['月干', data.ganzhi.month?.[0]],
    ['日干', data.ganzhi.day?.[0]],
    ['时干', data.ganzhi.hour?.[0]],
  ]
    .filter(([, s]) => s && isKe(getStemWuxing(s), tiElem))
    .map(([lbl, s]) => `${lbl}${s}`);
  const stemKeNote = keStems.length
    ? `天干${keStems[0]}${keStems.length > 1 ? `等${keStems.length}干` : ''}虽属克体五行但仅作次要背景，不喧宾夺主`
    : '四柱天干未直接克体';
  const bgPillarNote = `旺衰以月令地支为主纲、兼察日支（静态党众作次参，合看主互变与地支生克），${yrBrEl && isKe(yrBrEl, tiElem) ? `岁支${data.ganzhi.year[1]}克体，` : ''}${stemKeNote}${hrBrEl && (hrBrEl === motherElem || hrBrEl === tiElem) ? `、时支${data.ganzhi.hour[1]}兼助体` : ''}`;
  const paceNote = tiStrong
    ? `体卦${data.tiGua.name}月令${data.analysis.tiSeasonState}${haoTiAll.length ? `（体旺虽能制约${haoTiAll.join('、')}，仍须防消耗${hasFeedEl ? `及通关转泄(${tiElem}生${feedEl})` : ''}）` : ''}，应期偏快；${bgPillarNote}`
    : `体卦${data.tiGua.name}月令${data.analysis.tiSeasonState}，须待体旺或通关得力；${bgPillarNote}`;
  const directionCue = evidence.candidateTriggers.find((item) => item.kind === '方位数基数')?.condition;
  const movingCue = evidence.timingFacts.find((item) => item.promptText.includes('爻动'))?.promptText;
  return [directionCue, movingCue, numberCue, targetMonthCue, paceNote, yearMonthCue, dayCue, remedyWin, drainWin]
    .filter(Boolean)
    .map((line) => `- ${line}`)
    .join('\n');
}
