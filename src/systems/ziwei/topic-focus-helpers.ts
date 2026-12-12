import type { ZiweiExactData } from '../ziwei';
import {
  getMutagensByStem,
  HIDDEN_COMBINE_BRANCH_MAP,
  resolveHiddenCombinePalaceIndex,
  type HeavenlyStem,
} from './index';

export type ZiweiPalace = ZiweiExactData['natal']['palaces'][number];

export const ZIWEI_TOPIC_REALITY_CUE: Record<
  'relationship' | 'children' | 'career' | 'wealth' | 'travel' | 'study' | 'health' | 'social' | 'family' | 'emotion',
  string
> = {
  career: '职场起步早晚、贵人提携或独自摸索、变动及承压年份',
  study: '学业考运起伏、专注度与师长/考学支撑',
  wealth: '正偏财积累方式、置业或大额破耗节点',
  relationship: '亲密关系互动节奏、伴侣气质与磨合起伏',
  health: '体质强弱与作息易受牵动部位（传统取象，不作医学诊断）',
  children: '亲子/晚辈缘分厚薄与管教互动模式',
  family: '原生家庭氛围、长辈助力与家宅变动',
  travel: '外地发展/迁徙频率与落脚适应度',
  social: '人际合作顺逆、团队契合度或纷扰节点',
  emotion: '内在压力承托、情绪波动与自我调节方式',
};

export function safeZiweiPalaceName(name: string, isMinor: boolean): string {
  return isMinor && name === '夫妻' ? '人际互动位' : name;
}

const B_YANG = 1 << 0;
const B_TUO = 1 << 1;
const B_HUO = 1 << 2;
const B_LING = 1 << 3;
const B_KONG = 1 << 4;
const B_JIE = 1 << 5;
const B_TAIYANG = 1 << 6;
const B_TAIYIN = 1 << 7;
const B_ZUOFU = 1 << 8;
const B_YOUBI = 1 << 9;
const B_WENCHANG = 1 << 10;
const B_WENQU = 1 << 11;
const B_TIANKUI = 1 << 12;
const B_TIANYUE = 1 << 13;
const B_LUCUN = 1 << 14;
const B_TIANLIANG = 1 << 15;
const B_TIANXIANG = 1 << 16;
const B_TIANXING = 1 << 17;
const B_MUT_LU = 1 << 18;
const B_MUT_JI = 1 << 19;
const B_SUN_XIAN = 1 << 20;
const B_MOON_XIAN = 1 << 21;
const B_CQ_JI = 1 << 22;

const MINOR_FLANK_BITS: Record<string, number> = {
  擎羊: B_YANG, 陀罗: B_TUO, 火星: B_HUO, 铃星: B_LING, 地空: B_KONG, 地劫: B_JIE,
  左辅: B_ZUOFU, 右弼: B_YOUBI, 文昌: B_WENCHANG, 文曲: B_WENQU,
  天魁: B_TIANKUI, 天钺: B_TIANYUE, 禄存: B_LUCUN,
};

function scanFlankMask(palace: ZiweiPalace): number {
  let mask = 0;
  for (let i = 0; i < palace.majorStars.length; i++) {
    const s = palace.majorStars[i]!;
    if (s.name === '太阳') {
      mask |= B_TAIYANG;
      if (s.brightness === '陷') mask |= B_SUN_XIAN;
    } else if (s.name === '太阴') {
      mask |= B_TAIYIN;
      if (s.brightness === '陷') mask |= B_MOON_XIAN;
    } else if (s.name === '天梁') mask |= B_TIANLIANG;
    else if (s.name === '天相') mask |= B_TIANXIANG;
    if (s.mutagen === '禄') mask |= B_MUT_LU;
    else if (s.mutagen === '忌') mask |= B_MUT_JI;
  }
  for (let i = 0; i < palace.minorStars.length; i++) {
    const s = palace.minorStars[i]!;
    const bit = MINOR_FLANK_BITS[s.name];
    if (bit) {
      mask |= bit;
      if ((s.name === '文昌' || s.name === '文曲') && s.mutagen === '忌') mask |= B_CQ_JI;
    }
    if (s.mutagen === '禄') mask |= B_MUT_LU;
    else if (s.mutagen === '忌') mask |= B_MUT_JI;
  }
  for (let i = 0; i < palace.adjectiveStars.length; i++) {
    if (palace.adjectiveStars[i]!.name === '天刑') mask |= B_TIANXING;
  }
  return mask;
}

/** 零分配邻宫十类夹宫检测（供专轴与未知时辰差异聚类复用）。 */
export function evaluatePrimaryFlanks(
  prev: ZiweiPalace | undefined,
  cur: ZiweiPalace,
  next: ZiweiPalace | undefined,
): { good: string; bad: string; all: string } {
  if (!prev || !next) return { good: '', bad: '', all: '' };
  const pm = scanFlankMask(prev);
  const cm = scanFlankMask(cur);
  const nm = scanFlankMask(next);
  const hasPair = (a: number, b: number) =>
    ((pm & a) !== 0 && (nm & b) !== 0) || ((pm & b) !== 0 && (nm & a) !== 0);

  let good = '';
  let bad = '';
  let all = '';
  const add = (isGood: boolean, tag: string) => {
    if (isGood) good = good ? `${good}、${tag}` : tag;
    else bad = bad ? `${bad}、${tag}` : tag;
    all = all ? `${all}、${tag}` : tag;
  };

  if (hasPair(B_YANG, B_TUO)) {
    if ((cm & B_MUT_JI) !== 0) add(false, '羊陀夹忌');
    else if ((cm & B_LUCUN) !== 0) add(true, '羊陀夹禄');
    else if ((cm & (B_YANG | B_TUO | B_HUO | B_LING | B_KONG | B_JIE)) !== 0) add(false, '羊陀夹煞');
    else add(false, '羊陀夹');
  }
  if (hasPair(B_HUO, B_LING)) add(false, '火铃夹');
  if (hasPair(B_KONG, B_JIE)) add(false, '空劫夹');
  if (hasPair(B_TAIYANG, B_TAIYIN)) {
    const sunBad = ((pm & B_TAIYANG) !== 0 && (pm & B_SUN_XIAN) !== 0) || ((nm & B_TAIYANG) !== 0 && (nm & B_SUN_XIAN) !== 0);
    const moonBad = ((pm & B_TAIYIN) !== 0 && (pm & B_MOON_XIAN) !== 0) || ((nm & B_TAIYIN) !== 0 && (nm & B_MOON_XIAN) !== 0);
    const flaw = sunBad || moonBad || ((pm | nm) & B_MUT_JI) !== 0 || (cm & (B_KONG | B_JIE)) !== 0;
    add(!flaw, flaw ? '日月夹(见陷/忌破)' : '日月夹');
  }
  if (hasPair(B_ZUOFU, B_YOUBI)) add(true, '辅弼夹');
  if (hasPair(B_WENCHANG, B_WENQU)) {
    const flaw = ((pm | nm) & B_CQ_JI) !== 0 || (cm & (B_MUT_JI | B_KONG | B_JIE)) !== 0;
    add(!flaw, flaw ? '昌曲夹(见忌/空劫减力)' : '昌曲夹');
  }
  if (hasPair(B_TIANKUI, B_TIANYUE)) add(true, '魁钺夹');

  if ((cm & B_TIANXIANG) !== 0) {
    const prevCai = (pm & (B_LUCUN | B_MUT_LU)) !== 0;
    const nextCai = (nm & (B_LUCUN | B_MUT_LU)) !== 0;
    if ((prevCai && (nm & B_TIANLIANG) !== 0) || (nextCai && (pm & B_TIANLIANG) !== 0)) {
      const flaw = ((pm | nm | cm) & B_MUT_JI) !== 0 || (cm & (B_KONG | B_JIE)) !== 0;
      add(!flaw, flaw ? '财荫夹印(见忌/空劫减力)' : '财荫夹印');
    }
    const XING_SIDE = B_TIANLIANG | B_TIANXING | B_YANG | B_MUT_JI;
    const XING_ONLY = B_TIANXING | B_YANG;
    const anyJi = ((pm | nm | cm) & B_MUT_JI) !== 0;
    const xingJi = ((pm & XING_SIDE) !== 0 && (nm & B_MUT_JI) !== 0)
      || ((nm & XING_SIDE) !== 0 && (pm & B_MUT_JI) !== 0)
      || ((pm & XING_ONLY) !== 0 && (nm & B_TIANLIANG) !== 0 && anyJi)
      || ((nm & XING_ONLY) !== 0 && (pm & B_TIANLIANG) !== 0 && anyJi);
    if (xingJi) add(false, '刑忌夹印');
  }

  return { good, bad, all };
}

function hasPalaceStar(palace: ZiweiPalace | undefined, starName: string): boolean {
  if (!palace || !starName) return false;
  for (let i = 0; i < palace.majorStars.length; i++) {
    if (palace.majorStars[i]!.name === starName) return true;
  }
  for (let i = 0; i < palace.minorStars.length; i++) {
    if (palace.minorStars[i]!.name === starName) return true;
  }
  return false;
}

function isGoodAuxName(name: string): boolean {
  return name === '左辅' || name === '右弼' || name === '文昌' || name === '文曲'
    || name === '天魁' || name === '天钺' || name === '禄存' || name === '天马';
}

function isShaAuxName(name: string): boolean {
  return name === '火星' || name === '铃星' || name === '擎羊' || name === '陀罗'
    || name === '地空' || name === '地劫';
}

function resolveHiddenCombine(palaces: readonly ZiweiPalace[], byIdx: readonly (ZiweiPalace | undefined)[], primary: ZiweiPalace): ZiweiPalace | undefined {
  const partnerBranch = HIDDEN_COMBINE_BRANCH_MAP[primary.earthlyBranch];
  const guessed = byIdx[resolveHiddenCombinePalaceIndex(primary.index)];
  if (guessed && (!partnerBranch || guessed.earthlyBranch === partnerBranch)) return guessed;
  if (!partnerBranch) return guessed;
  for (let i = 0; i < palaces.length; i++) {
    if (palaces[i]!.earthlyBranch === partnerBranch) return palaces[i];
  }
  return undefined;
}

/** 专轴三项确定性算子：核心宫位飞入/冲照 + 邻宫夹制与六合暗合 + 来因宫关联（零 Map/Set 分配）。 */
export function buildZiweiTopicDeepOperators(params: {
  palaces: readonly ZiweiPalace[];
  byIdx: readonly (ZiweiPalace | undefined)[];
  primary: ZiweiPalace;
  opp: ZiweiPalace | undefined;
  mingPalace: ZiweiPalace | undefined;
  bodyPalace: ZiweiPalace | undefined;
  originPalace: ZiweiPalace | undefined;
  secondaryPalaces: readonly ZiweiPalace[];
  mutagenSchool: ZiweiExactData['basis']['rules']['mutagenSchool'];
  isMinor: boolean;
}): { incomingAndOriginLine: string; flankAndHiddenLine: string } {
  const { palaces, byIdx, primary, opp, mingPalace, bodyPalace, originPalace, secondaryPalaces, mutagenSchool, isMinor } = params;

  // 1. 核心宫位向主宫飞入/冲照（位图去重）
  let seenMask = 0;
  let goodIn = '';
  let badIn = '';
  const scanSource = (src: ZiweiPalace | undefined) => {
    if (!src) return;
    const bit = 1 << src.index;
    if (src.index === primary.index || (seenMask & bit) !== 0) return;
    seenMask |= bit;

    const baseName = safeZiweiPalaceName(src.name, isMinor);
    const tag = src.isOriginalPalace
      ? (src.isBodyPalace && src.name !== '命宫' ? '身·来因' : '来因')
      : (src.isBodyPalace && src.name !== '命宫' ? '身' : '');
    const srcLabel = tag ? `${baseName}(${tag})` : baseName;
    const [lu = '', quan = '', ke = '', ji = ''] = getMutagensByStem(src.heavenlyStem as HeavenlyStem, mutagenSchool);
    if (hasPalaceStar(primary, lu)) goodIn = goodIn ? `${goodIn}、${srcLabel}禄${lu}入` : `${srcLabel}禄${lu}入`;
    if (hasPalaceStar(primary, quan)) goodIn = goodIn ? `${goodIn}、${srcLabel}权${quan}入` : `${srcLabel}权${quan}入`;
    if (hasPalaceStar(primary, ke)) goodIn = goodIn ? `${goodIn}、${srcLabel}科${ke}入` : `${srcLabel}科${ke}入`;
    if (hasPalaceStar(primary, ji)) badIn = badIn ? `${badIn}、${srcLabel}忌${ji}入` : `${srcLabel}忌${ji}入`;
    else if (hasPalaceStar(opp, ji)) badIn = badIn ? `${badIn}、${srcLabel}忌${ji}冲` : `${srcLabel}忌${ji}冲`;
  };
  scanSource(mingPalace);
  scanSource(bodyPalace);
  scanSource(originPalace);
  for (let i = 0; i < secondaryPalaces.length; i++) scanSource(secondaryPalaces[i]);

  // 2. 主宫邻宫夹制与六合暗合宫
  const prev = byIdx[(primary.index + 11) % 12];
  const next = byIdx[(primary.index + 1) % 12];
  const flanks = evaluatePrimaryFlanks(prev, primary, next);
  const hidden = resolveHiddenCombine(palaces, byIdx, primary);
  let hiddenText = '';
  if (hidden) {
    let goodAid = '';
    let badDrain = '';
    const scanStars = (stars: ZiweiPalace['majorStars']) => {
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i]!;
        if (s.mutagen === '禄' || s.mutagen === '权' || s.mutagen === '科') {
          const item = `${s.name}化${s.mutagen}`;
          goodAid = goodAid ? `${goodAid}、${item}` : item;
        } else if (s.mutagen === '忌') {
          const item = `${s.name}化忌`;
          badDrain = badDrain ? `${badDrain}、${item}` : item;
        } else if (isGoodAuxName(s.name)) {
          goodAid = goodAid ? `${goodAid}、${s.name}` : s.name;
        }
        if (isShaAuxName(s.name)) badDrain = badDrain ? `${badDrain}、${s.name}` : s.name;
      }
    };
    scanStars(hidden.majorStars);
    scanStars(hidden.minorStars);
    let adjMask = 0;
    for (let i = 0; i < hidden.adjectiveStars.length; i++) {
      const n = hidden.adjectiveStars[i]!.name;
      if (n === '天刑' && (adjMask & 1) === 0) { adjMask |= 1; badDrain = badDrain ? `${badDrain}、天刑` : '天刑'; }
      else if (n === '阴煞' && (adjMask & 2) === 0) { adjMask |= 2; badDrain = badDrain ? `${badDrain}、阴煞` : '阴煞'; }
      else if ((n === '劫煞' || n === '劫杀') && (adjMask & 4) === 0) { adjMask |= 4; badDrain = badDrain ? `${badDrain}、劫煞` : '劫煞'; }
      else if (n === '大耗' && (adjMask & 8) === 0) { adjMask |= 8; badDrain = badDrain ? `${badDrain}、大耗` : '大耗'; }
    }
    if ((hidden.boshi12 === '大耗' || hidden.suiqian12 === '大耗') && (adjMask & 8) === 0) {
      badDrain = badDrain ? `${badDrain}、大耗` : '大耗';
    }
    hiddenText = `六合暗合${safeZiweiPalaceName(hidden.name, isMinor)}(${hidden.earthlyBranch})：暗助[${goodAid || '无'}] vs 暗耗[${badDrain || '无'}]`;
  }

  // 3. 来因宫关联
  let originText = '生年来因宫：未标定';
  if (originPalace) {
    const oppIdx = (primary.index + 6) % 12;
    const triA = (primary.index + 4) % 12;
    const triB = (primary.index + 8) % 12;
    const hiddenIdx = hidden ? hidden.index : resolveHiddenCombinePalaceIndex(primary.index);
    const rel = originPalace.index === primary.index
      ? '为主宫(本位)'
      : originPalace.index === oppIdx
        ? '为对宫'
        : (originPalace.index === triA || originPalace.index === triB)
          ? '在三合位'
          : originPalace.index === hiddenIdx
            ? '在六合位'
            : '非主宫/对宫/三合/六合位';
    originText = `来因宫：${safeZiweiPalaceName(originPalace.name, isMinor)}(${originPalace.heavenlyStem}${originPalace.earthlyBranch})·${rel}`;
  }

  return {
    incomingAndOriginLine: `核心飞入：吉[${goodIn || '无'}] vs 忌[${badIn || '无'}]；${originText}。`,
    flankAndHiddenLine: `邻宫夹制：${flanks.all || '无'}${hiddenText ? `；${hiddenText}` : ''}。`,
  };
}
