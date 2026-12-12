import traditionData from './tradition-tables.json';
import { GUO_YIN, LU_SHEN, SANHE_SHENSHA, tianyiBranches, wenchangBranch, YANG_REN_GUANDAI } from '../shared/shensha-tables';
import { EARTHLY_BRANCHES, HEAVENLY_STEMS, getProlepticGregorianDaySixtyCycle, getSolarTermPillarsAt } from '../calendar';
import { birthTimezoneMinutes } from '../birth-time';
import { getCivilDateTimeAtFixedOffset } from '../shared/civil-time';
import { getTwentyEightStarSevenStar, isKe, isSheng, KE_BY_MAP, SHENG_BY_MAP, SHENG_MAP, type Wuxing } from '../ganzhi-foundation';
import { shortestArcDegrees } from '../astronomy/circle-math';

const seasonGroups = traditionData.seasonGroups;
const tangFu = traditionData.tangFu;
const tianChu = traditionData.tianChu;
const branchStars = traditionData.branchStars;

export function getDouBiaoBranch(monthBranch: string, hourBranch: string) {
  const month = EARTHLY_BRANCHES.indexOf(monthBranch), hour = EARTHLY_BRANCHES.indexOf(hourBranch);
  if (month < 0 || hour < 0) throw new Error('斗杓需要有效的月建与生时地支。');
  return EARTHLY_BRANCHES[(month + hour + 2) % 12];
}

export function getAlternateNobleNote(yearGanZhi: string, starName: string, starValue: string): string {
  const stemIndex = HEAVENLY_STEMS.indexOf(yearGanZhi[0] ?? '');
  if (stemIndex < 0) return '';
  if (starName === '玉堂贵人') {
    const dayBranch = traditionData.tianyiDay[stemIndex];
    return dayBranch && dayBranch !== starValue ? `（兼昼天乙贵人${dayBranch}）` : '';
  }
  if (starName === '天乙贵人') {
    const nightBranch = traditionData.yutangNight[stemIndex];
    return nightBranch && nightBranch !== starValue ? `（兼夜玉堂贵人${nightBranch}）` : '';
  }
  return '';
}

/** 贵人按《张果星宗·天干吉凶星例》的节气年干及昼夜定位。未传昼夜时沿用民用日干取法。 */
export function qizhengShensha(timestamp: number, civilTimezone: number, douBiao?: { monthBranch?: string; hourBranch: string }, timeZoneId?: string, daylight?: boolean) {
  const timezone = timeZoneId ? civilTimezone : birthTimezoneMinutes(civilTimezone) / 60;
  const local = getCivilDateTimeAtFixedOffset(new Date(timestamp), timezone);
  const ganzhi = { ...getSolarTermPillarsAt(timestamp), day: getProlepticGregorianDaySixtyCycle(local) };
  const [yearStem, yearBranch] = ganzhi.year;
  const stemIndex = HEAVENLY_STEMS.indexOf(yearStem), yearIndex = EARTHLY_BRANCHES.indexOf(yearBranch);
  const group = SANHE_SHENSHA[yearBranch], season = seasonGroups.find((item) => item.members.includes(yearBranch));
  const noble = daylight === undefined ? tianyiBranches(ganzhi.day[0])
    : (daylight ? traditionData.tianyiDay : traditionData.yutangNight)[stemIndex];
  if (!group || !season || !noble) throw new Error('七政神煞年干支或日干无效。');
  const nobleName = daylight === false ? '玉堂贵人' : '天乙贵人';
  const values = [noble, group.yima, group.jiesha, group.taohua, group.huagai, ...season.values];
  const extendedStars = [
    { name: '禄勋', value: LU_SHEN[yearStem] }, { name: '阳刃', value: YANG_REN_GUANDAI[yearStem] },
    { name: '唐符', value: tangFu[stemIndex] }, { name: '国印', value: GUO_YIN[yearStem] },
    { name: '文昌', value: wenchangBranch(yearStem, 'qizheng-xin-xu') ?? '' }, { name: '天厨', value: tianChu[stemIndex] },
    { name: '岁驾', value: yearBranch }, { name: '剑锋', value: yearBranch },
    { name: '地雌', value: EARTHLY_BRANCHES[(yearIndex + 2) % 12] }, { name: '天雄', value: EARTHLY_BRANCHES[(yearIndex + 8) % 12] },
    ...Object.entries(branchStars).map(([name, table]) => ({ name, value: table[yearIndex] })),
    { name: '亡神', value: group.wangshen },
    { name: '红鸾', value: EARTHLY_BRANCHES[(15 - yearIndex) % 12] }, { name: '天喜', value: EARTHLY_BRANCHES[(21 - yearIndex) % 12] },
  ];
  const douBiaoBasis = douBiao ? { monthBranch: douBiao.monthBranch ?? ganzhi.month[1], hourBranch: douBiao.hourBranch } : undefined;
  if (douBiaoBasis) extendedStars.push({ name: '斗杓', value: getDouBiaoBranch(douBiaoBasis.monthBranch, douBiaoBasis.hourBranch) });
  return { basis: { yearGanZhi: ganzhi.year, dayGanZhi: ganzhi.day, dayStandard: '出生地民用时间' as const },
    stars: [nobleName, '驿马', '劫煞', '咸池', '华盖', '孤辰', '寡宿'].map((name, index) => ({ name, value: values[index] })),
    extendedStars,
    ...(douBiaoBasis ? { douBiaoBasis } : {}),
    limitation: daylight === undefined ? '神煞按节气年干支、民用日干及可选月建生时定位。'
      : '神煞按节气年干支及可选月建生时定位，贵人按年干取昼天乙或夜玉堂。' };
}

const elements = traditionData.elements;
type StarName = keyof typeof elements;
const aliases: Record<string, StarName> = traditionData.aliases as Record<string, StarName>;
export function qizhengStarName(name: string): StarName | undefined {
  const base = name.replace(/[（(].*$/, '').trim();
  return Object.hasOwn(elements, base) ? base as StarName : Object.hasOwn(aliases, base) ? aliases[base] : undefined;
}
export const QIZHENG_PALACE_RULERS: Readonly<Record<string, string>> = traditionData.QIZHENG_PALACE_RULERS;
export function qizhengStarElement(name: string) {
  const star = qizhengStarName(name);
  return star ? elements[star] : undefined;
}
const rules: Record<string, readonly number[]> = traditionData.rules;

const REMAINDER_STARS = new Set(['紫炁', '月孛', '罗睺', '计都']);

/** 命主恩难仇用按五行计算，交会须由当前星位和相位共同支持。 */
export function qizhengEnNan(input: { daylight: boolean; mingZhu: string; stars: ReadonlyArray<{ name: string; longitude: number }>; aspects: ReadonlyArray<{ star1: string; star2: string; type: string }> }) {
  const mingStar = qizhengStarName(input.mingZhu), mingElement = (mingStar ? elements[mingStar] : undefined) as Wuxing | undefined;
  if (!mingStar || !mingElement) throw new Error('七政恩难命主名称无效。');
  const en = SHENG_BY_MAP[mingElement], nan = KE_BY_MAP[mingElement],
    yong = SHENG_MAP[mingElement], chou = KE_BY_MAP[en];
  const roles = { enStars: [] as string[], nanStars: [] as string[], chouStars: [] as string[], yongStars: [] as string[], yuNuStars: [] as string[] };
  for (const [star, element] of Object.entries(elements)) {
    if (star === mingStar) continue;
    if (element === en) roles.enStars.push(star); else if (element === nan) roles.nanStars.push(star); else if (element === chou) roles.chouStars.push(star); else if (element === yong) roles.yongStars.push(star);
    else if (element === mingElement && REMAINDER_STARS.has(star)) roles.yuNuStars.push(star);
  }
  const longitudes = new Map(input.stars.map((star) => [qizhengStarName(star.name), star.longitude]));
  const interactions = input.aspects.flatMap((aspect) => {
    const first = qizhengStarName(aspect.star1), second = qizhengStarName(aspect.star2), firstAngle = longitudes.get(first), secondAngle = longitudes.get(second), rule = Object.hasOwn(rules, aspect.type) ? rules[aspect.type] : undefined;
    if (!first || !second || (first !== mingStar && second !== mingStar) || !Number.isFinite(firstAngle) || !Number.isFinite(secondAngle) || !rule) return [];
    const angle = shortestArcDegrees(firstAngle!, secondAngle!);
    if (Math.abs(angle - rule[0]) > rule[1]) return [];
    const counterpart = first === mingStar ? aspect.star2 : aspect.star1, target = first === mingStar ? second : first, element = elements[target];
    const role = element === nan ? '难星' as const : element === en ? '恩星' as const : null;
    return role ? [{ role, star: counterpart, aspect: aspect.type === '同宫' ? '合相' : aspect.type }] : [];
  });
  return { sect: input.daylight ? '昼生' as const : '夜生' as const, sectSummary: input.daylight ? '昼生以日为尊' : '夜生以月为重', mingZhu: input.mingZhu, mingElement,
    ...roles, interactions, limitation: '以本命星位和传统五行关系描述恩难交会；昼夜按当地太阳上缘升落划分，不推断现实吉凶。' };
}

export const qizhengDignityLabels = traditionData.qizhengDignityLabels;
type QizhengDignityState = keyof typeof qizhengDignityLabels;
const dignityPalaces: Record<string, readonly string[]> = traditionData.dignityPalaces;

export function qizhengDignityStates(key: string, signBranch: string): QizhengDignityState[] {
  return (Object.keys(qizhengDignityLabels) as QizhengDignityState[]).filter((_, index) => dignityPalaces[key][index].includes(signBranch));
}

export type QizhengStarPlacement = {
  name: string;
  longitude: number;
  signBranch: string;
  palace: string;
  xiu: string;
  retrograde?: boolean;
  dignityStates?: readonly QizhengDignityState[];
};

export const QIZHENG_HUAYAO_ROLES = ['天禄', '天暗', '天福', '天耗', '天荫', '天贵', '天刑', '天印', '天囚', '天权'] as const;
type HuaYaoRole = typeof QIZHENG_HUAYAO_ROLES[number];
const transformStars = ['火星', '月孛', '木星', '金星', '土星', '太阴', '水星', '紫炁', '计都', '罗睺'] as const;
export const QIZHENG_TEN_STEM_TRANSFORMS: Readonly<Record<string, Readonly<Record<HuaYaoRole, StarName>>>> = Object.fromEntries(
  HEAVENLY_STEMS.map((stem, index) => [stem, Object.fromEntries(
    QIZHENG_HUAYAO_ROLES.map((role, offset) => [role, transformStars[(index + offset) % transformStars.length]]),
  ) as Record<HuaYaoRole, StarName>]),
);

const maleficRoles = new Set<HuaYaoRole>(['天暗', '天耗', '天刑', '天囚']);
const governedPalaces: Record<HuaYaoRole, readonly string[]> = traditionData.governedPalaces as Record<HuaYaoRole, readonly string[]>;
const strongPalaces = new Set(['命宫', '官禄', '福德', '妻妾', '财帛', '男女', '田宅']);
const sensitivePalaces: Partial<Record<HuaYaoRole, readonly string[]>> = traditionData.sensitivePalaces as Partial<Record<HuaYaoRole, readonly string[]>>;
const favorablePalaces: Partial<Record<HuaYaoRole, readonly string[]>> = traditionData.favorablePalaces as Partial<Record<HuaYaoRole, readonly string[]>>;

export function qizhengBranchOffset(branch: string, target: string) {
  const first = EARTHLY_BRANCHES.indexOf(branch), second = EARTHLY_BRANCHES.indexOf(target);
  return first < 0 || second < 0 ? -1 : (first - second + 12) % 12;
}

export function qizhengAngularDistance(first: number, second: number) {
  return shortestArcDegrees(first, second);
}

export function qizhengStarInDignity(star: QizhengStarPlacement) {
  const name = qizhengStarName(star.name), ruler = QIZHENG_PALACE_RULERS[star.signBranch];
  return Boolean(name && ((ruler && qizhengStarName(ruler) === name) ||
    (star.xiu && qizhengStarName(getTwentyEightStarSevenStar(star.xiu)) === name)));
}

export function transformRelation(ruler: StarName, star: StarName) {
  const self = elements[ruler], target = elements[star];
  if (target === self) return '比和';
  if (isSheng(target, self)) return '恩';
  if (isSheng(self, target)) return '用';
  return isKe(self, target) ? '仇' : '难';
}

export function qizhengTenStemTransforms(input: {
  yearStem: string;
  mingZhu: string;
  mingDu: { duZhu: string; xiu: string; signBranch: string };
  stars: readonly QizhengStarPlacement[];
  palaces: ReadonlyArray<{ palace: string; signBranch: string }>;
}) {
  const { yearStem, mingDu, stars, palaces } = input;
  const mingZhu = qizhengStarName(input.mingZhu), duZhu = qizhengStarName(mingDu.duZhu);
  if (!Object.hasOwn(QIZHENG_TEN_STEM_TRANSFORMS, yearStem) || !mingZhu || !duZhu) throw new Error('十干化曜需要有效年干、命主与度主。');
  const row = QIZHENG_TEN_STEM_TRANSFORMS[yearStem];
  const byName = new Map(stars.map((star) => [qizhengStarName(star.name), star]));
  const rulerIsStrong = (name: StarName) => {
    const star = byName.get(name);
    return Boolean(star && strongPalaces.has(star.palace) && !star.retrograde && qizhengStarInDignity(star));
  };
  const transforms = QIZHENG_HUAYAO_ROLES.map((role) => {
    const star = row[role], placement = byName.get(star);
    const auspicious = !maleficRoles.has(role);
    const relToMingZhu = transformRelation(mingZhu, star), relToDuZhu = transformRelation(duZhu, star);
    const palace = placement?.palace ?? null, signBranch = placement?.signBranch ?? null;
    const palaceStrength = palace ? strongPalaces.has(palace) ? '七强' : '五弱' : null;
    const controlledBy = placement ? stars.filter((other) => {
      const element = qizhengStarElement(other.name);
      return other.signBranch === signBranch && element && isKe(element, elements[star]);
    }).map((other) => qizhengStarName(other.name)!) : [];
    const sharesRulerPosition = (ruler: StarName) => {
      const position = byName.get(ruler);
      return position && position.signBranch === signBranch && position.xiu === placement?.xiu;
    };
    const remainderOffends = Boolean(placement && !controlledBy.length && REMAINDER_STARS.has(star) && (
      relToMingZhu === '比和' && sharesRulerPosition(mingZhu) ||
      relToDuZhu === '比和' && (mingDu.xiu === placement.xiu || sharesRulerPosition(duZhu))
    ));
    const duRelToMing = transformRelation(mingZhu, duZhu);
    const protectsMing = Boolean(placement && auspicious && !remainderOffends &&
      [relToMingZhu, relToDuZhu].some((relation) => relation === '恩' || relation === '比和'));
    const harmsMing = Boolean(placement && relToMingZhu === '难' && (!auspicious || !rulerIsStrong(mingZhu)));
    const rescuesMingViaDu = Boolean(placement && relToMingZhu === '用' && relToDuZhu === '难' && duRelToMing === '难');
    const turnsDifficult = Boolean(placement && auspicious && harmsMing);
    const strongEffect = palaceStrength === '七强' && (auspicious
      ? placement?.retrograde === false && qizhengStarInDignity(placement)
      : controlledBy.length === 0);
    const strengthScore = placement ? (auspicious ? 1 : -1) * (strongEffect ? 2 : 0.5) : 0;
    const links = signBranch ? palaces.flatMap((target) => {
      if (!['命宫', '官禄', '财帛'].includes(target.palace)) return [];
      const offset = qizhengBranchOffset(signBranch, target.signBranch);
      const relation = offset === 0 ? '守' : offset === 6 ? '照' : offset === 4 || offset === 8 ? '拱' : offset === 3 || offset === 9 ? '刑照' : null;
      return relation ? [{ palace: target.palace, relation }] : [];
    }) : [];
    return {
      role, star, polarity: auspicious ? 'auspicious' as const : 'malefic' as const, palace, signBranch, palaceStrength,
      relToMingZhu, relToDuZhu, protectsMing, harmsMing, rescuesMingViaDu, turnsDifficult, remainderOffends, strengthScore, controlledBy, links,
      governedPalaces: [...governedPalaces[role]],
      inGovernedPalace: Boolean(palace && governedPalaces[role].includes(palace)),
      inSensitivePalace: Boolean(palace && sensitivePalaces[role]?.includes(palace)),
      favorsPalaces: signBranch ? palaces.filter((target) => {
        const offset = qizhengBranchOffset(signBranch, target.signBranch);
        return favorablePalaces[role]?.includes(target.palace) && (role === '天福' ? [0, 4, 6, 8].includes(offset) : offset === 0);
      }).map((target) => target.palace) : [],
    };
  });
  return { yearStem, mingZhu, duZhu, transforms };
}

export interface DingDuContact {
  star: StarName;
  target: 'mingDu' | 'duZhu';
  targetLabel: string;
  orbDeg: number;
  tightness: 'exact' | 'close';
  sameSign: boolean;
  relationToMingZhu: string;
  relationToDuZhu: string;
  polarity: 'supportive' | 'afflicting' | 'neutral';
}

/** 核查七政顶度伤克（与命度或度主同度紧贴）与命宫夹辅/朝拱结构。 */
export function evaluateQizhengDingDuAndFlanking(input: {
  mingZhu: string;
  mingDu: { longitude: number; duZhu: string; signBranch: string };
  stars: readonly QizhengStarPlacement[];
  orbDeg?: number;
}) {
  const mingZhu = qizhengStarName(input.mingZhu);
  const duZhu = qizhengStarName(input.mingDu.duZhu);
  if (!mingZhu || !duZhu) throw new Error('顶度伤克核查需要有效命主与度主。');
  const maxOrb = input.orbDeg ?? 3;
  const duStar = input.stars.find((s) => qizhengStarName(s.name) === duZhu);

  const dingDuHits: DingDuContact[] = [];
  for (const star of input.stars) {
    const sName = qizhengStarName(star.name);
    if (!sName) continue;
    const relMing = transformRelation(mingZhu, sName);
    const relDu = transformRelation(duZhu, sName);
    const polarity: DingDuContact['polarity'] = relDu === '难' || relMing === '难'
      ? 'afflicting'
      : (relDu === '恩' || relMing === '恩' || relDu === '用') ? 'supportive' : 'neutral';

    const distMingDu = qizhengAngularDistance(star.longitude, input.mingDu.longitude);
    if (distMingDu <= maxOrb) {
      dingDuHits.push({
        star: sName,
        target: 'mingDu',
        targetLabel: '命度',
        orbDeg: Number(distMingDu.toFixed(4)),
        tightness: distMingDu <= 1 ? 'exact' : 'close',
        sameSign: star.signBranch === input.mingDu.signBranch,
        relationToMingZhu: relMing,
        relationToDuZhu: relDu,
        polarity,
      });
    }
    if (duStar && sName !== duZhu) {
      const distDuZhu = qizhengAngularDistance(star.longitude, duStar.longitude);
      if (distDuZhu <= maxOrb) {
        dingDuHits.push({
          star: sName,
          target: 'duZhu',
          targetLabel: '度主',
          orbDeg: Number(distDuZhu.toFixed(4)),
          tightness: distDuZhu <= 1 ? 'exact' : 'close',
          sameSign: star.signBranch === duStar.signBranch,
          relationToMingZhu: relMing,
          relationToDuZhu: relDu,
          polarity,
        });
      }
    }
  }

  const flankingNext: StarName[] = [];
  const flankingPrev: StarName[] = [];
  const trineArch: StarName[] = [];
  const opposing: StarName[] = [];
  for (const star of input.stars) {
    const sName = qizhengStarName(star.name);
    if (!sName) continue;
    const off = qizhengBranchOffset(star.signBranch, input.mingDu.signBranch);
    if (off === 1) flankingNext.push(sName);
    else if (off === 11) flankingPrev.push(sName);
    else if (off === 4 || off === 8) trineArch.push(sName);
    else if (off === 6) opposing.push(sName);
  }

  return {
    dingDuHits: dingDuHits.sort((a, b) => a.orbDeg - b.orbDeg),
    flanking: { prevPalace: flankingPrev, nextPalace: flankingNext, isFlanked: flankingPrev.length > 0 && flankingNext.length > 0 },
    chaoGong: { trineStars: trineArch, opposingStars: opposing },
  };
}
