import catalog from './data/prompt-relations-catalog.json';
import { bulletList } from '../shared/declarative';
import evolutionText from './data/prompt-evolution.json';
import { getElementRelation as describeLiurenElementPair, getSixRelative, isLiuhai, isStem, LIUCHONG_MAP, type EarthlyBranch } from '../ganzhi-foundation';
import { LIUREN_RI_DE, LU_SHEN, SANHE_SHENSHA } from '../shared/shensha-tables';
import { getBranchWuxing, getStemWuxing, isChong, isHe, isKe, isSheng, isXing } from '../calendar';
import { getDayStemResidence } from './plate';
import { matchLiurenBifaRules } from './bifa-rules';
import { findNearestGanzhiDates, formatNearestGanzhiMatches } from '../shared/ganzhi-date-scan';
import type { LiurenData } from './types';

const dayRelationText = catalog.dayRelationText;
const dayPattern = catalog.dayPattern;
const upperPatternNames = catalog.upperPatternNames;

function branchRelations(first: string, second: string) {
  return [
    isHe(first, second) ? '六合' : '', isChong(first, second) ? '六冲' : '', isXing(first, second) ? '相刑' : '',
  ].filter(Boolean);
}

function findAnchors(data: LiurenData, dayStem: string, dayBranch: string) {
  return ([['日禄', LU_SHEN[dayStem]], ['日德', LIUREN_RI_DE[dayStem]], ['支马（日驿马）', SANHE_SHENSHA[dayBranch]?.yima]] as const)
    .flatMap(([label, branch]) => {
      if (!branch) return [];
      const palace = data.heavenlyPlate.find((item) => item.branch === branch);
      return [{
        label, branch,
        palace,
        placements: [...data.fourLessons.filter((item) => item.upper === branch).map((item) => item.name),
          ...data.threeTransmissions.filter((item) => item.branch === branch).map((item) => item.stage)],
        isVoid: Boolean(data.xunKong?.includes(branch)),
        isUnderVoid: Boolean(palace?.under && data.xunKong?.includes(palace.under)),
      }];
    });
}

export function buildLiurenGanZhiAndKeyAnchors(data: LiurenData): string {
  const dayStem = data.ganzhi.day[0] ?? '';
  const dayBranch = data.ganzhi.day[1] ?? '';
  const stemElem = getStemWuxing(dayStem);
  const branchElem = getBranchWuxing(dayBranch);
  const ganZhiRel = dayRelationText[describeLiurenElementPair(stemElem, branchElem)];
  const [l1, , l3] = data.fourLessons;
  let upperRelLine = '';
  if (l1 && l3) {
    const relation = describeLiurenElementPair(getBranchWuxing(l1.upper), getBranchWuxing(l3.upper));
    const tags = [upperPatternNames[relation], ...branchRelations(l1.upper, l3.upper).map((name) => `干支上神${name}`)];
    const home = getDayStemResidence(dayStem);
    const ganVoidTag = data.xunKong?.includes(home) ? `（日干${dayStem}寄宫${home}旬空·非十干自空）` : '';
    const tianKongTag = l3.god === '天空' ? '·天空主虚耗/画饼防失实' : '';
    upperRelLine = `干支四课交涉：${ganZhiRel}${ganVoidTag}；干上${l1.upper}（乘${l1.god}）与支上${l3.upper}（乘${l3.god}${tianKongTag}）为${tags.join('、')}。`;
  }
  const anchors = findAnchors(data, dayStem, dayBranch).map(({ label, branch, palace, placements, isVoid, isUnderVoid }) =>
    `${label}${branch}（天盘临地盘${palace?.under ?? '?'}乘${palace?.god ?? '?'}${placements.length ? `，入${placements.join('/')}` : ''}${isVoid ? '，旬空' : ''}${isUnderVoid ? `，坐地盘${palace?.under}陷空` : ''}）`);

  return [
    upperRelLine,
    anchors.length ? `禄德马落位：${anchors.join('；')}。` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function isLiurenSeasonStrong(state: string | undefined): boolean {
  return state === '旺' || state === '相';
}

export function buildLiurenPatternRelations(data: LiurenData, question = '', bifaMatches = matchLiurenBifaRules(data, question)): string {
  const dayStem = data.ganzhi.day[0] ?? '';
  const dayBranch = data.ganzhi.day[1] ?? '';
  const monthBranch = data.ganzhi.month[1] ?? '';
  const stemElem = getStemWuxing(dayStem);
  const branchElem = getBranchWuxing(dayBranch);

  // 1. 课体与干支体用格局
  const ganZhiPattern = dayPattern[describeLiurenElementPair(stemElem, branchElem)];
  const [l1, , l3] = data.fourLessons;
  let upperPattern = '';
  if (l1 && l3) {
    const relation = describeLiurenElementPair(getBranchWuxing(l1.upper), getBranchWuxing(l3.upper));
    const extra = branchRelations(l1.upper, l3.upper);
    upperPattern = `；干上${l1.upper}与支上${l3.upper}呈${upperPatternNames[relation]}${extra.length ? `兼${extra.join('、')}` : ''}`;
  }
  const guaTiText = data.guaTi?.length ? `，兼见课体：${data.guaTi.join('、')}` : '';

  // 2. 三传阶段演变与生克链
  const [chu, zhong, mo] = data.threeTransmissions;
  const elemOf = (t: LiurenData['threeTransmissions'][number] | undefined) =>
    t ? (t.wuxing ?? getBranchWuxing(t.branch)) : '';
  const yuanShouNote = data.transmissionRule?.includes('元首') && chu && isKe(elemOf(chu), stemElem)
    ? `；元首课发用${chu.branch}克日干属上克下立课正象（主事压力/考官威权所在，须核旺衰与空亡）`
    : '';
  const lessonUpperNodes = data.fourLessons.map((l) => ({ tag: `${l.name}上神`, branch: l.upper }));
  const transNodes = data.threeTransmissions.map((t) => ({ tag: t.stage, branch: t.branch }));
  const dayStemChar = data.ganzhi.day?.[0] ?? data.fourLessons[0]?.lower;
  const dayStemRes = dayStemChar && isStem(dayStemChar)
    ? getDayStemResidence(dayStemChar)
    : undefined;
  const branchNodes = [
    ...lessonUpperNodes,
    ...transNodes,
    ...(dayBranch ? [{ tag: '日支', branch: dayBranch }] : []),
  ];
  const nodeBranchSet = new Set(branchNodes.map((n) => n.branch));
  const sanhuiHits = [
    { set: ['寅', '卯', '辰'], label: '寅卯辰三会木局' },
    { set: ['巳', '午', '未'], label: '巳午未三会火局' },
    { set: ['申', '酉', '戌'], label: '申酉戌三会金局' },
    { set: ['亥', '子', '丑'], label: '亥子丑三会水局' },
    { set: ['寅', '巳', '申'], label: '寅巳申三刑' },
    { set: ['丑', '戌', '未'], label: '丑戌未三刑' },
  ].filter((g) => g.set.every((b) => nodeBranchSet.has(b))).map((g) => g.label);
  const pairTags = new Set<string>();
  const uniqByBranch = new Map<string, string>();
  for (const n of branchNodes) {
    if (!uniqByBranch.has(n.branch)) uniqByBranch.set(n.branch, n.tag);
  }
  const uniqEntries = [...uniqByBranch.entries()];
  for (let i = 0; i < uniqEntries.length; i++) {
    for (let j = i + 1; j < uniqEntries.length; j++) {
      const [b1, t1] = uniqEntries[i]!;
      const [b2, t2] = uniqEntries[j]!;
      if (isHe(b1, b2)) pairTags.add(`${b1}${b2}六合(${t1}/${t2})`);
      if (isChong(b1, b2)) pairTags.add(`${b1}${b2}六冲(${t1}/${t2})`);
      if (isLiuhai(b1, b2)) pairTags.add(`${b1}${b2}六害(${t1}/${t2})`);
      if ((b1 === '未' && b2 === '戌') || (b1 === '戌' && b2 === '未')) pairTags.add(`${b1}${b2}恃势相刑(${t1}/${t2})`);
      else if (isXing(b1, b2)
        && !(['寅', '巳', '申'].includes(b1) && ['寅', '巳', '申'].includes(b2))
        && !(['丑', '戌', '未'].includes(b1) && ['丑', '戌', '未'].includes(b2))) {
        pairTags.add(`${b1}${b2}相刑(${t1}/${t2})`);
      }
    }
  }
  const sanheDefs = [
    { members: ['申', '子', '辰'], el: '水', name: '水局' },
    { members: ['寅', '午', '戌'], el: '火', name: '火局' },
    { members: ['巳', '酉', '丑'], el: '金', name: '金局' },
    { members: ['亥', '卯', '未'], el: '木', name: '木局' },
  ];
  for (const sh of sanheDefs) {
    const present = sh.members.filter((b) => nodeBranchSet.has(b));
    if (present.length === 3) {
      const rolesText = sh.members.map((b) => uniqByBranch.get(b) ?? b).join('/');
      pairTags.add(`${sh.members.join('')}三合${sh.name}(${rolesText})`);
    } else if (present.length === 2) {
      const rolesText = present.map((b) => uniqByBranch.get(b) ?? b).join('/');
      pairTags.add(`${present.join('')}半合${sh.name}(${rolesText})`);
    }
  }
  const allPairTags = [...pairTags];
  const dayFirst = allPairTags.filter((t) => t.includes('日支'));
  const otherPairTags = allPairTags.filter((t) => !t.includes('日支'));
  const combinedBranchRels = [...sanhuiHits, ...dayFirst, ...otherPairTags];
  const branchNetText = combinedBranchRels.length
    ? `\n课传地支合会刑冲：${combinedBranchRels.join('、')}。`
    : '';
  const patTag = data.transmissionPattern && data.transmissionPattern !== '递传' ? `（传式：${data.transmissionPattern}）` : '';
  const patternLine = `课体与干支体用格局：${data.transmissionRule}${patTag}${guaTiText}；日干支呈${ganZhiPattern}${upperPattern}${yuanShouNote}。${branchNetText}`;
  const chuElem = elemOf(chu);
  const zhongElem = elemOf(zhong);
  const moElem = elemOf(mo);

  const stageTokens = data.threeTransmissions.map(
    (t) => `${t.stage}${t.branch}(${elemOf(t)}/${t.seasonState ?? '未知'}${t.isVoid ? '·空' : ''})`,
  );
  const chuToZhong = chuElem && zhongElem ? describeLiurenElementPair(chuElem, zhongElem) : '比和';
  const zhongToMo = zhongElem && moElem ? describeLiurenElementPair(zhongElem, moElem) : '比和';

  const formatStepRel = (a: string, b: string, rel: ReturnType<typeof describeLiurenElementPair>) => {
    if (rel === '生') return `${a}生${b}`;
    if (rel === '被生') return `${b}生${a}`;
    if (rel === '克') return `${a}克${b}`;
    if (rel === '被克') return `${b}克${a}`;
    return `${a}${b}比和`;
  };
  const chainRelText =
    chu && zhong && mo
      ? `${formatStepRel('初传', '中传', chuToZhong)}、${formatStepRel('中传', '末传', zhongToMo)}`
      : '';

  const chuStrong = isLiurenSeasonStrong(chu?.seasonState) && !chu?.isVoid;
  const zhongStrong = isLiurenSeasonStrong(zhong?.seasonState) && !zhong?.isVoid;
  const moStrong = isLiurenSeasonStrong(mo?.seasonState) && !mo?.isVoid;
  const moMonthBreak = Boolean(monthBranch && mo && isChong(mo.branch, monthBranch));
  const moDayBreak = Boolean(dayBranch && mo && isChong(mo.branch, dayBranch));
  const chuHelpsGan = chuElem ? isSheng(chuElem, stemElem) || chuElem === stemElem : false;
  const chuHarmsGan = chuElem ? isKe(chuElem, stemElem) : false;
  const moHarmsGan = moElem ? isKe(moElem, stemElem) : false;

  const isForwardFlow =
    (chuToZhong === '生' || chuToZhong === '比和') &&
    (zhongToMo === '生' || zhongToMo === '比和');

  const evolutionRules: Array<[unknown, keyof typeof evolutionText]> = [
    [chu?.isVoid && mo?.isVoid, 'voidEnds'],
    [chu?.isVoid && (zhongStrong || moStrong), 'voidStart'],
    [mo?.isVoid && chuStrong, 'voidEnd'],
    [chu?.isVoid || zhong?.isVoid || mo?.isVoid, 'voidAny'],
    [isForwardFlow && chuStrong && moStrong && !moHarmsGan && !moMonthBreak && !moDayBreak, 'forward'],
    [(!chuStrong || chuHarmsGan) && (moStrong && !moMonthBreak && !moDayBreak && !mo?.isVoid), 'blockedStart'],
    [(!chuStrong || chuHarmsGan) && (moMonthBreak || moDayBreak || !moStrong || mo?.isVoid), 'blockedBoth'],
    [(chuStrong || chuHelpsGan) && (!moStrong || moHarmsGan || moMonthBreak || moDayBreak || zhongToMo === '被克'), 'blockedEnd'],
    [data.transmissionPattern === '伏吟', 'fuyin'],
    [data.transmissionPattern === '反吟', 'fanyin'],
  ];
  const isCareerOffer = /(?:求职|面试|定岗|晋升|升职|考公|录用|offer|薪资|薪酬|谈薪|待遇)/iu.test(question);
  const transDamage = Boolean(
    (chu && mo && isChong(chu.branch, mo.branch))
    || (chu && zhong && isLiuhai(chu.branch, zhong.branch))
    || (zhong && mo && isLiuhai(zhong.branch, mo.branch))
    || (chu && mo && isLiuhai(chu.branch, mo.branch))
    || (zhong && !isLiurenSeasonStrong(zhong.seasonState))
    || Boolean(monthBranch && zhong && isChong(zhong.branch, monthBranch)),
  );
  const middleMediates = Boolean(
    chuElem && zhongElem && moElem && !zhong?.isVoid && isSheng(moElem, zhongElem) && isSheng(zhongElem, chuElem),
  );
  const childStripsOfficer = Boolean(
    isCareerOffer && chuHarmsGan && moElem && chuElem && isKe(moElem, chuElem) && (!middleMediates || transDamage),
  );
  const evolution = evolutionRules.find(([match]) => match)?.[1] ?? 'other';
  const dates = evolution === 'voidAny' ? data.threeTransmissions.filter((t) => t.isVoid).map((t) => t.stage).join('、') : '';
  const zhongRel = getSixRelative(stemElem, zhongElem);
  const evolutionLabel = childStripsOfficer
    ? (middleMediates && transDamage
      ? `末传子孙克初传官鬼；虽有中传${zhongRel}递生，但传间逢冲害/空衰折损，不可径作纯吉通关，仍防offer受阻`
      : '初传官鬼发用而末传子孙回克官星，求职问官须防剥官/offer受阻，非先阻后通')
    : (isCareerOffer && chuHarmsGan && moElem && chuElem && isKe(moElem, chuElem) && middleMediates)
      ? `末传子孙虽克初传官鬼，然中传${zhongRel}得气不空不害（末生中、中生初，递生通关）`
      : evolutionText[evolution].replace('{0}', dates);

  const evolutionLine = `三传阶段演变与生克链：${stageTokens.join(' → ')}；生克走向：${chainRelText}；阶段定性：${evolutionLabel}。`;

  // 3. 关键制衡因子（三传空衰救应 + 日禄/日德/驿马受冲克空破）
  const factors: string[] = [];

  if (chu && (chu.isVoid || !isLiurenSeasonStrong(chu.seasonState))) {
    const validRescuers: LiurenData['threeTransmissions'][number][] = [];
    const damagedRescuers: LiurenData['threeTransmissions'][number][] = [];
    for (const t of [zhong, mo]) {
      if (!t || t.isVoid || !isLiurenSeasonStrong(t.seasonState)) continue;
      const te = elemOf(t);
      if (!isSheng(te, chuElem) && !isSheng(te, stemElem) && te !== stemElem) continue;
      (monthBranch && isChong(t.branch, monthBranch) ? damagedRescuers : validRescuers).push(t);
    }
    if (validRescuers.length) {
      factors.push(
        `初传${chu.branch}${chu.isVoid ? '落空' : `月令${chu.seasonState}`}，但${validRescuers.map((t) => `${t.stage}${t.branch}（月令${t.seasonState}）`).join('、')}旺相不空形成救应`,
      );
    } else if (damagedRescuers.length) {
      factors.push(
        `初传${chu.branch}${chu.isVoid ? '落空' : `月令${chu.seasonState}`}；虽见${damagedRescuers.map((t) => `${t.stage}${t.branch}（月令${t.seasonState}${t.god === '玄武' ? '·乘玄武' : ''}·逢月破）`).join('、')}，但月破折损救应之力，末段须防契约或暗耗变数`,
      );
    } else if (!moStrong) {
      factors.push(
        `初传${chu.branch}${chu.isVoid ? '落空' : `月令${chu.seasonState}`}且末传${mo?.branch ?? ''}亦无旺相实气救应，推进阻力偏重`,
      );
    }
  }

  for (const { label, branch, palace, placements, isVoid } of findAnchors(data, dayStem, dayBranch)) {
    const issues = [
      isVoid && '落旬空',
      monthBranch && isChong(branch, monthBranch) && '逢月破',
      dayBranch && isChong(branch, dayBranch) && '受日冲',
      palace && isKe(getBranchWuxing(palace.under), getBranchWuxing(palace.branch)) && `临地盘${palace.under}受下贼克`,
    ].filter(Boolean);
    if (placements.length || issues.length) {
      const posText = placements.length ? `入${placements.join('/')}` : '未入课传';
      const statusText = issues.length ? `见${issues.join('、')}` : '不空不破且无下贼';
      factors.push(`${label}${branch}（${posText}，${statusText}）`);
    }
  }
  // 通用课传关系不算作赋文命中。relation 表示与前一传的五行关系，六亲必须另与日干比。
  if (chu && zhong && mo) {
    const notes: string[] = [];
    if (chu.isVoid && zhong.isVoid && mo.isVoid) notes.push('三传俱空');
    else if (chu.isVoid !== mo.isVoid) notes.push(chu.isVoid ? '初空末实' : '初实末空');
    if (isKe(chuElem, moElem) || isKe(moElem, chuElem)) notes.push('初末相克');
    const horse = SANHE_SHENSHA[dayBranch]?.yima;
    if (horse && [chu, zhong, mo].some(t => t.branch === horse) && (isChong(chu.branch, zhong.branch) || isChong(chu.branch, mo.branch))) {
      notes.push(`驿马${horse}入传兼初传逢冲`);
    }
    const solid = (role: string) => data.threeTransmissions.find(t => !t.isVoid && getSixRelative(stemElem, elemOf(t)) === role);
    const wealth = solid('妻财'), officer = solid('官鬼');
    if (wealth && officer) notes.push(`传中财${wealth.branch}生官鬼${officer.branch}，均不空`);
    if (notes.length) factors.push(`通用传象（${notes.join('、')}）`);
  }
  if (bifaMatches.length) {
    factors.push(`《毕法赋》选条（水土同墓）：${bifaMatches.map(m => `第${m.number}条${m.name}（${m.summary}）`).join('；')}`);
  }

  const factorsLine = `关键制衡因子：${factors.length ? factors.join('；') : '三传无空亡破损，禄德马未见明显冲克空亡'}。`;

  const baseTs = data.termReferenceTimestamp ?? data.timestamp;
  const nearDate = (branches: readonly string[], requireNextXun = false) => {
    const clean = [...new Set(branches.filter(Boolean))];
    if (!clean.length || !Number.isFinite(baseTs)) return '';
    const matches = findNearestGanzhiDates(baseTs, {
      branches: clean,
      timezoneOffsetMinutes: data.timezoneOffsetMinutes ?? 480,
      maxDays: 60,
      limit: 1,
      requireNextXun,
      dayGanZhi: data.ganzhi.day,
    });
    const text = formatNearestGanzhiMatches(matches);
    return text ? `(${text})` : '';
  };
  const yingQiParts: string[] = [];
  if (chu?.isVoid) {
    const clash = LIUCHONG_MAP[chu.branch as EarthlyBranch];
    yingQiParts.push(`初传${chu.branch}空亡→待${chu.branch}（填实${nearDate([chu.branch], true)}）或${clash}（冲空${nearDate([clash])}）`);
  } else if (chu) {
    const chuGround = data.heavenlyPlate.find((p) => p.branch === chu.branch)?.under;
    const chuGroundVoid = Boolean(chuGround && data.xunKong?.includes(chuGround));
    const dayResVoid = Boolean(dayStemRes && data.xunKong?.includes(dayStemRes));
    if (chuGroundVoid || dayResVoid) {
      const emptyBranches = [...new Set([dayResVoid ? dayStemRes! : '', chuGroundVoid ? chuGround! : ''].filter(Boolean))];
      const clashBranches = emptyBranches.map((b) => LIUCHONG_MAP[b as EarthlyBranch]).filter(Boolean);
      yingQiParts.push(
        `发端看初传${chu.branch}（${chuGroundVoid ? `坐地盘${chuGround}陷空` : ''}${chuGroundVoid && dayResVoid ? '兼' : ''}${dayResVoid ? `日干寄${dayStemRes}旬空` : ''}→待${emptyBranches.join('/')}出空填实${nearDate(emptyBranches, true)}或${clashBranches.join('/')}冲实${nearDate(clashBranches)}）`,
      );
    } else {
      yingQiParts.push(`发端看初传${chu.branch}值/合之期${nearDate([chu.branch])}`);
    }
  }
  if (mo?.isVoid) yingQiParts.push(`末传${mo.branch}空亡→归宿待${mo.branch}出空填实${nearDate([mo.branch], true)}`);
  else if (mo && mo.branch !== chu?.branch) {
    const moEl = getBranchWuxing(mo.branch);
    const dayStemEl = getStemWuxing(dayStem);
    const moRel = moEl && dayStemEl
      ? (isSheng(moEl, dayStemEl) ? '（生干贵人收尾）' : isKe(moEl, dayStemEl) ? '（克干官鬼收压）' : isKe(dayStemEl, moEl) ? '（日克财归）' : isSheng(dayStemEl, moEl) ? '（脱气泄耗）' : '（比和助身）')
      : '';
    yingQiParts.push(`收尾归宿看末传${mo.branch}${moRel}${nearDate([mo.branch])}`);
  }
  const yimaBranch = SANHE_SHENSHA[dayBranch]?.yima;
  if (yimaBranch && data.threeTransmissions.some((t) => t.branch === yimaBranch)) {
    const yimaClash = LIUCHONG_MAP[yimaBranch as EarthlyBranch];
    yingQiParts.push(`驿马${yimaBranch}入传，应期偏快（逢${yimaClash}冲动${nearDate([yimaClash])}）`);
  }
  const yingQiLine = yingQiParts.length ? `应期地支候选窗：${yingQiParts.join('；')}。` : '';

  return bulletList([patternLine, evolutionLine, factorsLine, yingQiLine]).join('\n');
}
