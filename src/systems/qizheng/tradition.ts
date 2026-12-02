import { GUO_YIN, LU_SHEN, SANHE_SHENSHA, tianyiBranches, wenchangBranch, YANG_REN_GUANDAI } from '../shared/shensha-tables';
import { EARTHLY_BRANCHES, HEAVENLY_STEMS, getProlepticGregorianDaySixtyCycle, getSolarTermPillarsAt, isKe, isSheng } from '../calendar';
import { birthTimezoneMinutes } from '../birth-time';
import { getCivilDateTimeAtFixedOffset } from '../shared/civil-time';
import { getTwentyEightStarSevenStar } from '../ganzhi-foundation';

const seasonGroups = [{ members: '亥子丑', values: '寅戌' }, { members: '寅卯辰', values: '巳丑' }, { members: '巳午未', values: '申辰' }, { members: '申酉戌', values: '亥未' }];
const tangFu = '酉戌子丑子丑卯辰午未';
const tianChu = '巳午子巳午申寅午酉亥';
const branchStars = { 飞廉: '申酉戌巳午未寅卯辰亥子丑', 的杀: '巳丑酉巳丑酉巳丑酉巳丑酉' };

export function getDouBiaoBranch(monthBranch: string, hourBranch: string) {
  const month = EARTHLY_BRANCHES.indexOf(monthBranch), hour = EARTHLY_BRANCHES.indexOf(hourBranch);
  if (month < 0 || hour < 0) throw new Error('斗杓需要有效的月建与生时地支。');
  return EARTHLY_BRANCHES[(month + hour + 2) % 12];
}

/** 年支按出生真实瞬时的节气年，日干按出生地民用钟表取值。 */
export function qizhengShensha(timestamp: number, civilTimezone: number, douBiao?: { monthBranch?: string; hourBranch: string }, timeZoneId?: string) {
  const timezone = timeZoneId ? civilTimezone : birthTimezoneMinutes(civilTimezone) / 60;
  const local = getCivilDateTimeAtFixedOffset(new Date(timestamp), timezone);
  const ganzhi = { ...getSolarTermPillarsAt(timestamp), day: getProlepticGregorianDaySixtyCycle(local) };
  const dayStem = ganzhi.day[0], yearBranch = ganzhi.year[1];
  const group = SANHE_SHENSHA[yearBranch], season = seasonGroups.find((item) => item.members.includes(yearBranch)), noble = tianyiBranches(dayStem);
  if (!group || !season || !noble) throw new Error('七政神煞年支或日干无效。');
  const values = [noble, group.yima, group.jiesha, group.taohua, group.huagai, ...season.values];
  const stemIndex = HEAVENLY_STEMS.indexOf(ganzhi.year[0]), yearIndex = EARTHLY_BRANCHES.indexOf(yearBranch);
  const yearStem = ganzhi.year[0];
  const extendedStars = [
    { name: '禄勋', value: LU_SHEN[yearStem] }, { name: '阳刃', value: YANG_REN_GUANDAI[yearStem] },
    { name: '唐符', value: tangFu[stemIndex] }, { name: '国印', value: GUO_YIN[yearStem] },
    { name: '文昌', value: wenchangBranch(yearStem, 'qizheng-xin-xu') }, { name: '天厨', value: tianChu[stemIndex] },
    { name: '岁驾', value: yearBranch }, { name: '剑锋', value: yearBranch },
    { name: '地雌', value: EARTHLY_BRANCHES[(yearIndex + 2) % 12] }, { name: '天雄', value: EARTHLY_BRANCHES[(yearIndex + 8) % 12] },
    ...Object.entries(branchStars).map(([name, table]) => ({ name, value: table[yearIndex] })),
    { name: '亡神', value: group.wangshen },
    { name: '红鸾', value: EARTHLY_BRANCHES[(15 - yearIndex) % 12] }, { name: '天喜', value: EARTHLY_BRANCHES[(21 - yearIndex) % 12] },
  ];
  const douBiaoBasis = douBiao ? { monthBranch: douBiao.monthBranch ?? ganzhi.month[1], hourBranch: douBiao.hourBranch } : undefined;
  if (douBiaoBasis) extendedStars.push({ name: '斗杓', value: getDouBiaoBranch(douBiaoBasis.monthBranch, douBiaoBasis.hourBranch) });
  return { basis: { yearGanZhi: ganzhi.year, dayGanZhi: ganzhi.day, dayStandard: '出生地民用时间' as const },
    stars: ['天乙贵人', '驿马', '劫煞', '咸池', '华盖', '孤辰', '寡宿'].map((name, index) => ({ name, value: values[index] })),
    extendedStars,
    ...(douBiaoBasis ? { douBiaoBasis } : {}),
    limitation: '神煞按节气年干支、民用日干及可选月建生时定位。' };
}

const elements = { 太阳: '火', 太阴: '水', 水星: '水', 金星: '金', 火星: '火', 木星: '木', 土星: '土', 紫炁: '木', 月孛: '水', 罗睺: '火', 计都: '土' } as const;
type StarName = keyof typeof elements;
const aliases: Record<string, StarName> = { 日: '太阳', 月: '太阴', 水: '水星', 金: '金星', 火: '火星', 木: '木星', 土: '土星', 辰星: '水星', 太白: '金星', 荧惑: '火星', 岁星: '木星', 镇星: '土星',
  紫气: '紫炁', 炁: '紫炁', 气: '紫炁', 孛: '月孛', 罗: '罗睺', 计: '计都' };
export function qizhengStarName(name: string): StarName | undefined {
  const base = name.replace(/[（(].*$/, '').trim();
  return Object.hasOwn(elements, base) ? base as StarName : Object.hasOwn(aliases, base) ? aliases[base] : undefined;
}
export const QIZHENG_PALACE_RULERS: Readonly<Record<string, string>> = {
  子: '土', 丑: '土', 寅: '木', 卯: '火', 辰: '金', 巳: '水', 午: '日', 未: '月', 申: '水', 酉: '金', 戌: '火', 亥: '木',
};
export function qizhengStarElement(name: string) {
  const star = qizhengStarName(name);
  return star ? elements[star] : undefined;
}
const rules: Record<string, readonly [number, number]> = { 同宫: [0, 8], 六合: [60, 4], 四正: [90, 6], 三方: [120, 6], 对照: [180, 8] };

const REMAINDER_STARS = new Set(['紫炁', '月孛', '罗睺', '计都']);

/** 命主恩难仇用按五行计算，交会须由当前星位和相位共同支持。 */
export function qizhengEnNan(input: { daylight: boolean; mingZhu: string; stars: ReadonlyArray<{ name: string; longitude: number }>; aspects: ReadonlyArray<{ star1: string; star2: string; type: string }> }) {
  const mingStar = qizhengStarName(input.mingZhu), mingElement = mingStar ? elements[mingStar] : undefined;
  if (!mingStar || !mingElement) throw new Error('七政恩难命主名称无效。');
  const wuxing = [...'木火土金水'], en = wuxing.find((element) => isSheng(element, mingElement))!, nan = wuxing.find((element) => isKe(element, mingElement))!,
    yong = wuxing.find((element) => isSheng(mingElement, element))!, chou = wuxing.find((element) => isKe(element, en))!;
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
    const difference = Math.abs(((firstAngle! - secondAngle!) % 360 + 360) % 360), angle = Math.min(difference, 360 - difference);
    if (Math.abs(angle - rule[0]) > rule[1]) return [];
    const counterpart = first === mingStar ? aspect.star2 : aspect.star1, target = first === mingStar ? second : first, element = elements[target];
    const role = element === nan ? '难星' as const : element === en ? '恩星' as const : null;
    return role ? [{ role, star: counterpart, aspect: aspect.type === '同宫' ? '合相' : aspect.type }] : [];
  });
  return { sect: input.daylight ? '昼生' as const : '夜生' as const, sectSummary: input.daylight ? '昼生以日为尊' : '夜生以月为重', mingZhu: input.mingZhu, mingElement,
    ...roles, interactions, limitation: '以本命星位和传统五行关系描述恩难交会；昼夜按当地太阳上缘升落划分，不推断现实吉凶。' };
}

export const qizhengDignityLabels = { temple: '庙', exalted: '旺', favored: '喜', rejoicing: '乐', fall: '陷' } as const;
type QizhengDignityState = keyof typeof qizhengDignityLabels;
const dignityPalaces: Record<string, readonly [string, string, string, string, string]> = {
  日: ['戌', '巳', '寅', '午', '子辰'], 月: ['戌', '酉', '亥', '未', '卯丑'], 水: ['午', '子巳', '辰', '巳申', '寅亥'],
  金: ['辰', '午亥', '午', '辰酉', '卯戌'], 火: ['卯', '丑', '申', '卯戌', '辰酉'], 木: ['亥', '未亥', '未', '亥寅', '巳申'],
  土: ['丑', '卯辰', '午', '子丑', '午未'],
};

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
const governedPalaces: Record<HuaYaoRole, readonly string[]> = {
  天禄: ['官禄'], 天暗: ['相貌'], 天福: ['财帛', '福德', '迁移'], 天耗: ['兄弟'], 天荫: ['妻妾'],
  天贵: ['男女'], 天刑: ['奴仆'], 天印: ['田宅'], 天囚: ['疾厄'], 天权: ['命宫'],
};
const strongPalaces = new Set(['命宫', '官禄', '福德', '妻妾', '财帛', '男女', '田宅']);
const sensitivePalaces: Partial<Record<HuaYaoRole, readonly string[]>> = { 天耗: ['财帛', '田宅'], 天暗: ['命宫', '官禄'] };
const favorablePalaces: Partial<Record<HuaYaoRole, readonly string[]>> = { 天福: ['命宫', '财帛', '福德'], 天印: ['命宫', '田宅', '官禄'] };

export function qizhengBranchOffset(branch: string, target: string) {
  const first = EARTHLY_BRANCHES.indexOf(branch), second = EARTHLY_BRANCHES.indexOf(target);
  return first < 0 || second < 0 ? -1 : (first - second + 12) % 12;
}

export function qizhengAngularDistance(first: number, second: number) {
  const angle = Math.abs(first - second) % 360;
  return Math.min(angle, 360 - angle);
}

export function qizhengStarInDignity(star: QizhengStarPlacement) {
  const name = qizhengStarName(star.name), ruler = QIZHENG_PALACE_RULERS[star.signBranch];
  return Boolean(name && ((ruler && qizhengStarName(ruler) === name) ||
    (star.xiu && qizhengStarName(getTwentyEightStarSevenStar(star.xiu)) === name)));
}

function transformRelation(ruler: StarName, star: StarName) {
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
    const protectsMing = Boolean(placement && auspicious && !remainderOffends &&
      [relToMingZhu, relToDuZhu].some((relation) => relation === '恩' || relation === '比和'));
    const difficult = relToMingZhu === '难' || relToDuZhu === '难';
    const turnsDifficult = Boolean(placement && auspicious && difficult);
    const harmsMing = Boolean(placement && difficult && (!auspicious ||
      relToMingZhu === '难' && !rulerIsStrong(mingZhu) || relToDuZhu === '难' && !rulerIsStrong(duZhu)));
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
      relToMingZhu, relToDuZhu, protectsMing, harmsMing, turnsDifficult, remainderOffends, strengthScore, controlledBy, links,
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
