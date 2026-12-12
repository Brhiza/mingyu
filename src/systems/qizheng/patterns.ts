import patternsData from './patterns-tables.json';
import { isKe, isSheng } from '../calendar';
import {
  QIZHENG_PALACE_RULERS,
  qizhengAngularDistance,
  qizhengBranchOffset,
  qizhengStarElement,
  qizhengStarInDignity,
  qizhengStarName,
  type QizhengStarPlacement,
  type qizhengTenStemTransforms,
} from './tradition';

export interface PatternResult {
  id: string;
  name: string;
  category: 'auspicious' | 'malefic';
  matched: boolean;
  grade: 'high' | 'medium' | 'low';
  evidence: string[];
}

const fivePlanets = ['木星', '火星', '土星', '金星', '水星'] as const;
const ordinaryPlanets = ['太阳', '太阴', ...fivePlanets];
const sameElementRemainder: Record<string, string> = patternsData.sameElementRemainder;
const isTrine = (offset: number) => offset === 4 || offset === 8;
const meets = (offset: number) => offset === 0 || offset === 6 || isTrine(offset);
const describes = (star: QizhengStarPlacement) => `${qizhengStarName(star.name)}在${star.signBranch}宫`;
const samePalace = (first: QizhengStarPlacement, second: QizhengStarPlacement) => first.signBranch === second.signBranch;

export function detectQizhengPatterns(input: {
  stars: ReadonlyArray<QizhengStarPlacement & { dignity?: string }>;
  palaces: ReadonlyArray<{ palace: string; signBranch: string }>;
  daylight: boolean;
  monthBranch?: string;
  mingZhu: string;
  mingDu: { duZhu: string; xiu: string; signBranch: string };
  transforms: ReturnType<typeof qizhengTenStemTransforms>['transforms'];
  shensha: ReadonlyArray<{ name: string; value: string }>;
  voidBranches: readonly string[];
}): PatternResult[] {
  const { stars, palaces, mingDu, daylight } = input;
  const byName = new Map(stars.map((star) => [qizhengStarName(star.name), star]));
  const get = (name: string) => byName.get(qizhengStarName(name));
  const pick = (...names: string[]) => names.map(get).filter((star): star is QizhengStarPlacement & { dignity?: string } => Boolean(star));
  const palaceBranch = (name: string) => palaces.find((palace) => palace.palace === name)?.signBranch ?? '';
  const ming = mingDu.signBranch, mingZhu = get(input.mingZhu), duZhu = get(mingDu.duZhu);
  const palaceRuler = (branch: string) => get(QIZHENG_PALACE_RULERS[branch] ?? '');
  const official = palaceRuler(palaceBranch('官禄')), fortune = palaceRuler(palaceBranch('福德'));
  const transform = (role: string) => get(input.transforms.find((item) => item.role === role)?.star ?? '');
  const branchOf = (name: string) => input.shensha.find((item) => item.name === name)?.value;
  const fromMing = (star: QizhengStarPlacement) => qizhengBranchOffset(star.signBranch, ming);
  const offset = (first: QizhengStarPlacement, second: QizhengStarPlacement) => qizhengBranchOffset(first.signBranch, second.signBranch);
  const close = (first: QizhengStarPlacement, second: QizhengStarPlacement, degrees: number) => qizhengAngularDistance(first.longitude, second.longitude) <= degrees;
  const paired = (first: QizhengStarPlacement, second: QizhengStarPlacement, sides: readonly number[]) =>
    !samePalace(first, second) && sides.includes(fromMing(first)) && sides.includes(fromMing(second));
  const sharesWith = (target: QizhengStarPlacement, ...names: string[]) => pick(...names).some((star) => samePalace(star, target));
  const canControl = (target: QizhengStarPlacement, other: QizhengStarPlacement) => {
    const first = qizhengStarElement(target.name), second = qizhengStarElement(other.name);
    return Boolean(first && second && isKe(second, first));
  };
  const relatedToMing = (relation: typeof isSheng) => {
    const mingEl = qizhengStarElement(input.mingZhu);
    return mingEl ? pick(...ordinaryPlanets).filter((star) => relation(qizhengStarElement(star.name)!, mingEl)) : [];
  };
  const relatedToDegree = (relation: typeof isSheng) => {
    const degreeElement = qizhengStarElement(mingDu.duZhu);
    return degreeElement ? pick(...ordinaryPlanets).filter((star) => relation(qizhengStarElement(star.name)!, degreeElement)) : [];
  };
  const enStars = relatedToMing(isSheng);
  const nanStars = relatedToMing(isKe);
  const keDuStars = relatedToDegree(isKe);

  const results: PatternResult[] = [];
  const add = (id: keyof typeof patternsData.names, evidence: string[], grade: PatternResult['grade'] = 'medium', category: PatternResult['category'] = 'auspicious') =>
    results.push({ id, name: patternsData.names[id], category, matched: evidence.length > 0, grade: evidence.length ? grade : 'low', evidence });
  const sun = get('太阳'), moon = get('太阴'), metal = get('金星'), water = get('水星'), wood = get('木星'), fire = get('火星'), lilith = get('月孛');

  const clearLuminaries = sun && moon && ![sun, moon].some((star) => sharesWith(star, '土星', '计都', '罗睺'));
  const bright = clearLuminaries && daylight === true &&
    (qizhengStarInDignity(sun) || '巳午未卯辰'.includes(sun.signBranch)) &&
    (qizhengStarInDignity(moon) || '未酉戌亥子丑'.includes(moon.signBranch)) &&
    qizhengAngularDistance(sun.longitude, moon.longitude) >= 15;
  add('sun_moon_bright', bright ? ['昼生日月得位且相距至少十五度', describes(sun), describes(moon)] : [], 'high');
  add('sun_moon_flank', clearLuminaries && paired(sun, moon, [1, 11])
    ? ['日月分居两邻宫夹命', describes(sun), describes(moon)] : [], 'high');
  add('sun_moon_trine', clearLuminaries && paired(sun, moon, [4, 8])
    ? ['日月分居三合两翼拱命', describes(sun), describes(moon)] : [], 'high');

  const direct = pick(...fivePlanets).filter((star) => !star.retrograde);
  const nearSun = sun ? direct.filter((star) => close(star, sun, 60)) : [];
  // fromMing 按地支顺数（逆十二宫：0命/1相貌/2福德/3官禄/4迁移/6妻妾/8男女）。
  const facingMing = direct.filter((star) => [0, 1, 2, 3, 4, 6, 8].includes(fromMing(star)));
  const gathering = nearSun.length >= facingMing.length ? nearSun : facingMing;
  const gatheringEvidence = [`${gathering.length}颗顺行纬星${gathering === nearSun ? '聚朝太阳' : '向命或向官禄'}`, ...gathering.map(describes)];
  add('five_planets_gathering', gathering.length === 5 ? gatheringEvidence : [], 'high');
  add('four_planets_gathering', gathering.length === 4 ? gatheringEvidence : []);

  const assistants = metal && water && sun && [metal, water].every((star) =>
    !star.retrograde && [0, 1, 11].includes(offset(star, sun)) && !(lilith && close(star, lilith, 5)));
  add('metal_water_assist_sun', assistants ? ['金水顺行近太阳', describes(metal), describes(water), describes(sun)] : [],
    [mingZhu, official, fortune].some((star) => star && (star === metal || star === water)) ? 'high' : 'medium');

  const clear = water && wood && ([0, 4, 8].includes(offset(water, wood)) ||
    [water, wood].every((star) => ['命宫', '官禄', '福德'].includes(star.palace))) &&
    [water, wood].every((star) => !star.retrograde && !sharesWith(star, '土星', '计都', '金星', '火星'));
  add('water_wood_pure', clear ? [
    samePalace(water, wood) ? '水木同宫' : isTrine(offset(water, wood)) ? '水木三合' : '水木同守命、官、福诸宫',
    describes(water), describes(wood),
  ] : []);

  const mingElement = qizhengStarElement(input.mingZhu);
  const woodFire = wood && fire && (
    samePalace(wood, fire) || meets(offset(wood, fire)) && [wood, fire].some((star) => meets(fromMing(star))) ||
    [wood, fire].every((star) => '寅卯巳午'.includes(star.signBranch))
  ) && [wood, fire].some((star) => {
    const element = qizhengStarElement(star.name)!;
    return star === mingZhu || star === official || Boolean(mingElement && (isSheng(mingElement, element) || isSheng(element, mingElement)));
  }) && [wood, fire].every((star) => !sharesWith(star, '水星', '月孛'));
  add('wood_fire_bright', woodFire ? ['木火相会且有命主、官禄主或恩用星参与', describes(wood), describes(fire)] : [],
    daylight || (input.monthBranch && '寅卯辰巳午未'.includes(input.monthBranch)) ? 'high' : 'medium');

  const flankers = pick('火星', '罗睺', '计都', '月孛');
  const rescuers = [...pick('太阳', '木星', '金星'), transform('天禄'), transform('天贵')].filter(
    (star): star is QizhengStarPlacement & { dignity?: string } => Boolean(star && !flankers.includes(star) && [0, 1, 11, 4, 8].includes(fromMing(star))),
  );
  const relief = [...new Set(rescuers.map((star) => `${describes(star)}可解`))];
  const flankGrade = rescuers.length ? 'medium' : 'high';
  const rahu = get('罗睺');
  const specificFlank = fire && rahu && paired(fire, rahu, [1, 11]) ? [fire, rahu] : [];
  const otherFlanks = flankers.filter((star) => fromMing(star) === 1).flatMap((first) =>
    flankers.filter((second) => fromMing(second) === 11 && !(specificFlank.includes(first) && specificFlank.includes(second)))
      .map((second) => `${describes(first)}、${describes(second)}分占命宫两邻`));
  add('fire_rahu_flank_ming', specificFlank.length ? ['火星与罗睺分占命宫两邻', ...specificFlank.map(describes), ...relief] : [], flankGrade, 'malefic');
  add('double_malefics_flank_ming', otherFlanks.length ? [...otherFlanks, ...relief] : [], flankGrade, 'malefic');

  const obscurers = moon ? pick('土星', '计都').filter((star) =>
    samePalace(star, moon) || offset(star, moon) === 6 && 180 - qizhengAngularDistance(star.longitude, moon.longitude) < 10) : [];
  const moonRescued = moon && pick('木星', '紫炁', '火星').some((star) => [0, 4, 8].includes(offset(star, moon)));
  add('saturn_ketu_obscure_moon', moon && !moonRescued ? obscurers.map((star) =>
    `${describes(star)}，与太阴${samePalace(star, moon) ? '同宫' : '对冲偏离不足十度'}`) : [], daylight ? 'medium' : 'high', 'malefic');

  const supportive = enStars.filter((star) => {
    const linked = [0, 4, 8].includes(fromMing(star)) || Boolean(moon && star !== moon && samePalace(star, moon));
    const notFall = !star.dignityStates?.includes('fall');
    return linked && notFall &&
      !stars.some((other) => samePalace(star, other) && canControl(star, other));
  });
  add('en_star_guard_ming', supportive.map((star) =>
    `${describes(star)}生扶命主，${fromMing(star) === 0 ? '守命' : isTrine(fromMing(star)) ? '三合拱命' : '与太阴同宫'}`));

  const keDuSet = new Set(keDuStars);
  const nanEvidence = nanStars.flatMap((star) => {
    const sameDegree = duZhu && samePalace(star, duZhu) && close(star, duZhu, 5);
    const facesMing = fromMing(star) === 0 || fromMing(star) === 6;
    if (enStars.some((en) => samePalace(en, star)) || !(sameDegree || facesMing)) return [];
    const roleTag = keDuSet.has(star) ? '克命兼克度主' : '克命主（难星）';
    return [`${describes(star)}${roleTag}，${sameDegree ? '同宫相距五度以内' : fromMing(star) === 0 ? '直守命宫' : '正冲命宫'}`];
  });
  const remainder = get(sameElementRemainder[qizhengStarElement(mingDu.duZhu) ?? ''] ?? '');
  if (remainder && !remainder.name.includes('紫炁') && (remainder.xiu === mingDu.xiu || duZhu && samePalace(remainder, duZhu) && remainder.xiu === duZhu.xiu) &&
    !stars.some((other) => samePalace(remainder, other) && canControl(remainder, other))) {
    nanEvidence.push(`${describes(remainder)}，躔${remainder.xiu}宿，与命度或度主同宿`);
  }
  add('nan_star_offend_du', nanEvidence, 'high', 'malefic');

  const doublePairs = [[official, fortune, '官禄主与福德主'], [transform('天禄'), transform('天贵'), '天禄与天贵'],
    [transform('天禄'), transform('天福'), '天禄与天福']] as const;
  add('double_benefics_flank_ming', doublePairs.flatMap(([first, second, roles]) => {
    if (!first || !second) return [];
    const form = paired(first, second, [1, 11]) ? '夹命' : paired(first, second, [4, 8]) ? '三合拱命' : '';
    return form ? [`${roles}${form}，${describes(first)}、${describes(second)}`] : [];
  }));

  const bladeBranches = [...new Set([branchOf('阳刃'), branchOf('唐符')])].filter(
    (branch): branch is string => Boolean(branch && (branch === ming || branch === duZhu?.signBranch)),
  );
  const judges = [...new Set([...pick('火星', '罗睺', '金星'), transform('天刑')])];
  const bladeEvidence: string[] = [];
  let unrestrained = false;
  for (const branch of bladeBranches) {
    const attackers = judges.filter((star): star is QizhengStarPlacement => Boolean(star && [0, 6].includes(qizhengBranchOffset(star.signBranch, branch))));
    for (const attacker of attackers) {
      const restraints = [...new Set([wood, transform('天印')])].filter((star): star is QizhengStarPlacement => Boolean(star && star !== attacker && samePalace(star, attacker)));
      if (restraints.length || branchOf('国印') === attacker.signBranch) {
        bladeEvidence.push(`${branch}宫临刃，${describes(attacker)}遇${[...restraints.map((star) => qizhengStarName(star.name)), ...(branchOf('国印') === attacker.signBranch ? ['国印'] : [])].join('、')}同宫制煞`);
      } else if ([input.mingZhu, mingDu.duZhu].some((name) => {
        const target = qizhengStarElement(name);
        return target && isKe(qizhengStarElement(attacker.name)!, target);
      })) {
        bladeEvidence.push(`${branch}宫临刃，${describes(attacker)}克命主或度主，无同宫制煞`);
        unrestrained = true;
      }
    }
  }
  add('yangren_with_sha', bladeEvidence, 'high', unrestrained ? 'malefic' : 'auspicious');

  const lu = branchOf('禄勋'), horse = branchOf('驿马'), robbery = branchOf('劫煞');
  const eligible = (branch: string) => branch !== robbery && !input.voidBranches.includes(branch);
  let luHorseEvidence: string[] = [];
  if (lu && horse && eligible(lu) && eligible(horse)) {
    const luRuler = palaceRuler(lu), horseRuler = palaceRuler(horse);
    const anchor = [mingZhu, duZhu].find((star) => star && luRuler && horseRuler &&
      [luRuler, horseRuler].every((ruler) => eligible(ruler.signBranch) && meets(offset(ruler, star))));
    if (anchor && luRuler && horseRuler) {
      luHorseEvidence = [`禄勋宫主${describes(luRuler)}，驿马宫主${describes(horseRuler)}，同会${qizhengStarName(anchor.name)}`];
    } else {
      const directGuards = pick('太阳', '木星').filter((star) =>
        ['禄勋', '驿马'].some((name) => branchOf(name) === star.signBranch) && [0, 4, 8].includes(fromMing(star)));
      if ([lu, horse].every((branch) => directGuards.some((star) => star.signBranch === branch))) {
        luHorseEvidence = ['日木守禄勋与驿马，位于命宫三方', ...directGuards.map(describes)];
      }
    }
  }
  add('lu_ma_chao_yuan', luHorseEvidence, 'high');
  return results;
}
