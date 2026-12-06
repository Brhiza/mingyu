import catalog from './data/prompt-relations-catalog.json';
import { bulletList } from '../shared/declarative';
import evolutionText from './data/prompt-evolution.json';
import { LIUCHONG_MAP, type EarthlyBranch } from '../ganzhi-foundation';
import { LIUREN_RI_DE, LU_SHEN, SANHE_SHENSHA } from '../shared/shensha-tables';
import { getBranchWuxing, getStemWuxing, isChong, isHe, isKe, isSheng, isXing } from '../calendar';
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
    .flatMap(([label, branch]) => branch ? [{
      label, branch,
      palace: data.heavenlyPlate.find((item) => item.branch === branch),
      placements: [...data.fourLessons.filter((item) => item.upper === branch).map((item) => item.name),
        ...data.threeTransmissions.filter((item) => item.branch === branch).map((item) => item.stage)],
      isVoid: data.xunKong?.includes(branch),
    }] : []);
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
    upperRelLine = `干支四课交涉：${ganZhiRel}；干上${l1.upper}（乘${l1.god}）与支上${l3.upper}（乘${l3.god}）为${tags.join('、')}。`;
  }
  const anchors = findAnchors(data, dayStem, dayBranch).map(({ label, branch, palace, placements, isVoid }) =>
    `${label}${branch}（天盘临地盘${palace?.under ?? '?'}乘${palace?.god ?? '?'}${placements.length ? `，入${placements.join('/')}` : ''}${isVoid ? '，旬空' : ''}）`);

  return [
    upperRelLine,
    anchors.length ? `禄德马落位：${anchors.join('；')}。` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function describeLiurenElementPair(fromElem: string, toElem: string): '生' | '被生' | '克' | '被克' | '比和' {
  if (fromElem === toElem) return '比和';
  if (isSheng(fromElem, toElem)) return '生';
  if (isSheng(toElem, fromElem)) return '被生';
  if (isKe(fromElem, toElem)) return '克';
  return '被克';
}

function isLiurenSeasonStrong(state: string | undefined): boolean {
  return state === '旺' || state === '相';
}

export function buildLiurenPatternRelations(data: LiurenData): string {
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
  const patternLine = `课体与干支体用格局：${data.transmissionRule}（传式：${data.transmissionPattern}）${guaTiText}；日干支呈${ganZhiPattern}${upperPattern}。`;

  // 2. 三传阶段演变与生克链
  const [chu, zhong, mo] = data.threeTransmissions;
  const elemOf = (t: LiurenData['threeTransmissions'][number] | undefined) =>
    t ? (t.wuxing ?? getBranchWuxing(t.branch)) : '';
  const chuElem = elemOf(chu);
  const zhongElem = elemOf(zhong);
  const moElem = elemOf(mo);

  const stageTokens = data.threeTransmissions.map(
    (t) => `${t.stage}${t.branch}${elemOf(t)}（月令${t.seasonState ?? '未知'}${t.isVoid ? '、旬空' : ''}，乘${t.god}）`,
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
  const chuHelpsGan = chuElem ? isSheng(chuElem, stemElem) || chuElem === stemElem : false;
  const chuHarmsGan = chuElem ? isKe(chuElem, stemElem) : false;
  const moHelpsGan = moElem ? isSheng(moElem, stemElem) || moElem === stemElem : false;
  const moHarmsGan = moElem ? isKe(moElem, stemElem) : false;

  const isForwardFlow =
    (chuToZhong === '生' || chuToZhong === '比和') &&
    (zhongToMo === '生' || zhongToMo === '比和');

  const evolutionRules: Array<[unknown, keyof typeof evolutionText]> = [
    [chu?.isVoid && mo?.isVoid, 'voidEnds'],
    [chu?.isVoid && (zhongStrong || moStrong), 'voidStart'],
    [mo?.isVoid && chuStrong, 'voidEnd'],
    [chu?.isVoid || zhong?.isVoid || mo?.isVoid, 'voidAny'],
    [isForwardFlow && chuStrong && moStrong && !moHarmsGan, 'forward'],
    [(!chuStrong || chuHarmsGan) && (moStrong || moHelpsGan || zhongToMo === '生'), 'blockedStart'],
    [(chuStrong || chuHelpsGan) && (!moStrong || moHarmsGan || zhongToMo === '被克'), 'blockedEnd'],
    [data.transmissionPattern === '伏吟', 'fuyin'],
    [data.transmissionPattern === '反吟', 'fanyin'],
  ];
  const evolution = evolutionRules.find(([match]) => match)?.[1] ?? 'other';
  const dates = evolution === 'voidAny' ? data.threeTransmissions.filter((t) => t.isVoid).map((t) => t.stage).join('、') : '';
  const evolutionLabel = evolutionText[evolution].replace('{0}', dates);

  const evolutionLine = `三传阶段演变与生克链：${stageTokens.join(' → ')}；生克走向：${chainRelText}；阶段定性：${evolutionLabel}。`;

  // 3. 关键制衡因子（三传空衰救应 + 日禄/日德/驿马受冲克空破）
  const factors: string[] = [];

  if (chu && (chu.isVoid || !isLiurenSeasonStrong(chu.seasonState))) {
    const rescuers = [zhong, mo]
      .filter((t): t is NonNullable<typeof t> => Boolean(t))
      .filter((t) => {
        const te = elemOf(t);
        return (
          !t.isVoid &&
          isLiurenSeasonStrong(t.seasonState) &&
          (isSheng(te, chuElem) || isSheng(te, stemElem) || te === stemElem)
        );
      });
    if (rescuers.length) {
      factors.push(
        `初传${chu.branch}${chu.isVoid ? '落空' : `月令${chu.seasonState}`}，但${rescuers.map((t) => `${t.stage}${t.branch}（月令${t.seasonState}）`).join('、')}旺相不空形成救应`,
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

  const factorsLine = `关键制衡因子：${factors.length ? factors.join('；') : '三传无空亡破损，禄德马未见明显冲克空亡'}。`;

  const yingQiParts: string[] = [];
  if (chu?.isVoid) yingQiParts.push(`初传${chu.branch}空亡→待${chu.branch}（填实）或${LIUCHONG_MAP[chu.branch as EarthlyBranch]}（冲空）`);
  else if (chu) yingQiParts.push(`发端看初传${chu.branch}值/合之期`);
  if (mo?.isVoid) yingQiParts.push(`末传${mo.branch}空亡→归宿待${mo.branch}出空填实`);
  else if (mo && mo.branch !== chu?.branch) yingQiParts.push(`收尾归宿看末传${mo.branch}`);
  const yimaBranch = SANHE_SHENSHA[dayBranch]?.yima;
  if (yimaBranch && data.threeTransmissions.some((t) => t.branch === yimaBranch)) {
    yingQiParts.push(`驿马${yimaBranch}入传，应期偏快`);
  }
  const yingQiLine = yingQiParts.length ? `应期地支候选窗：${yingQiParts.join('；')}。` : '';

  return bulletList([patternLine, evolutionLine, factorsLine, yingQiLine]).join('\n');
}
