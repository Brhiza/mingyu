import { LIUREN_RI_DE, LU_SHEN, MONTH_TIAN_DE, MONTH_TIAN_MA, SANHE_SHENSHA } from '../shared/shensha-tables';
import type { LiurenShenShaFact } from './types';
import { getYiMa } from './relations';
import { DAY_STEM_RESIDENCE_MAP, DIZHI } from './plate';

export function getLiurenNetRules(dayBranch: string, dayStem: string) {
  const residence = DAY_STEM_RESIDENCE_MAP[dayStem] ?? dayBranch;
  const index = DIZHI.indexOf(residence as (typeof DIZHI)[number]);
  const branchIndex = DIZHI.indexOf(dayBranch as (typeof DIZHI)[number]);
  return {
    residence,
    heavenNet: DIZHI[(index + 1) % 12],
    earthOpposite: { ruleId: 'di-wang-tian-luo-opposite', target: DIZHI[(index + 7) % 12] },
    earthDayAhead: { ruleId: 'di-wang-day-branch-ahead', target: DIZHI[(branchIndex + 1) % 12] },
  };
}

/** 卷一逐月表按四月一周排地支。 */
export function legacyLiurenMonthVirtue(monthBranch: string) {
  const index = '寅卯辰巳午未申酉戌亥子丑'.indexOf(monthBranch);
  return index < 0 ? undefined : '巳寅亥申'[index % 4];
}

/**
 * 按《六壬大全》分层计算无需本命资料即可确定的月煞和日煞。
 * 每项保留起法输入与来源，避免把八字常用的年、日支起法混入六壬逐月神煞。
 */
export function buildShenShaFacts(
  monthBranch: string,
  dayBranch: string,
  dayStem: string,
) {
  type Fact = LiurenShenShaFact & { ruleId?: string };
  const facts: Fact[] = [];
  const commonLimitations = [
    '只定位神煞所在干支',
    '须核对是否入课、入传或临干支',
    '不得单项定吉凶',
  ];
  const addFact = (
    fact: Omit<Fact, 'sources' | 'limitations'> & {
      source: string;
    },
  ) => {
    const { source, ...rest } = fact;
    facts.push({ ...rest, sources: [source], limitations: [...commonLimitations] });
  };

  const branchHorse = getYiMa(dayBranch);
  if (branchHorse) {
    addFact({
      name: '支马',
      target: branchHorse,
      targetType: '地支',
      category: '十二地支神煞',
      basis: '日支',
      input: dayBranch,
      rule: '日支所属三合局取支马：申子辰寅、亥卯未巳、寅午戌申、巳酉丑亥',
      source: '《六壬大全》卷一“十二地支神煞”支马表',
    });
  }

  const monthHorse = getYiMa(monthBranch);
  if (monthHorse) {
    addFact({
      name: '驿马',
      target: monthHorse,
      targetType: '地支',
      category: '逐月神煞',
      basis: '月建',
      input: monthBranch,
      rule: '按逐月神煞表取驿马：寅午戌月申、亥卯未月巳、申子辰月寅、巳酉丑月亥',
      source: '《六壬大全》卷一“逐月神煞”表',
    });
  }

  const jieSha = SANHE_SHENSHA[monthBranch]?.jiesha;
  if (jieSha) {
    addFact({
      name: '劫煞',
      target: jieSha,
      targetType: '地支',
      category: '逐月神煞',
      basis: '月建',
      input: monthBranch,
      rule: '按逐月神煞表取劫煞：寅午戌月亥、亥卯未月申、申子辰月巳、巳酉丑月寅',
      source: '《六壬大全》卷一“逐月神煞”表',
    });
  }

  const wangShen = SANHE_SHENSHA[monthBranch]?.wangshen;
  if (wangShen) {
    addFact({
      name: '亡神',
      target: wangShen,
      targetType: '地支',
      category: '逐月神煞',
      basis: '月建',
      input: monthBranch,
      rule: '按逐月神煞表取亡神：寅午戌月巳、亥卯未月寅、申子辰月亥、巳酉丑月申',
      source: '《六壬大全》卷一“逐月神煞”表',
    });
  }

  const xianChi = SANHE_SHENSHA[monthBranch]?.taohua;
  if (xianChi) {
    addFact({
      name: '咸池',
      target: xianChi,
      targetType: '地支',
      category: '逐月神煞',
      basis: '月建',
      input: monthBranch,
      rule: '按逐月神煞表取咸池：寅午戌月卯、亥卯未月子、申子辰月酉、巳酉丑月午',
      source: '《六壬大全》卷一“逐月神煞”表',
    });
  }

  const poSuiMap: Record<string, string> = {
    寅: '酉',
    申: '酉',
    巳: '酉',
    亥: '酉',

    子: '巳',
    卯: '巳',
    午: '巳',
    酉: '巳',

    辰: '丑',
    戌: '丑',
    丑: '丑',
    未: '丑',
  };
  const poSui = poSuiMap[monthBranch];
  if (poSui) {
    addFact({
      name: '破碎',
      target: poSui,
      targetType: '地支',
      category: '逐月神煞',
      basis: '月建',
      input: monthBranch,
      rule: '月建四孟在酉、四仲在巳、四季在丑',
      source: '《六壬大全》卷一“逐月神煞”表',
    });
  }

  const { residence, heavenNet, earthOpposite, earthDayAhead } = getLiurenNetRules(dayBranch, dayStem);
  if (DIZHI.some((branch) => branch === residence)) {
    const input = `${dayStem}(寄${residence})`;
    const dayBased = { targetType: '地支', category: '罗网神煞', basis: '日干', input } as const;
    addFact({
      ...dayBased, name: '天罗', target: heavenNet,
      rule: '日前一位（日干寄宫前一支）为天罗',
      source: '《六壬大全》卷七/卷九《罗网课》',
    });
    addFact({
      ...dayBased, name: '地网', ...earthOpposite,
      rule: '天罗对冲之支为地网',
      source: '《六壬大全》卷七/卷九《罗网课》',
    });
  }
  if (DIZHI.some((branch) => branch === dayBranch)) {
    addFact({
      name: '地网', ...earthDayAhead, targetType: '地支', category: '罗网神煞',
      basis: '日支', input: dayBranch, rule: '日支前一位为地网',
      source: '《六壬大全》卷九《订讹》罗网、卷十干支天罗地网',
    });
  }

  const tianDe = MONTH_TIAN_DE[monthBranch];
  if (tianDe) {
    addFact({
      name: '天德',
      target: tianDe,
      targetType: DIZHI.includes(tianDe as (typeof DIZHI)[number]) ? '地支' : '天干',
      category: '逐月神煞',
      basis: '月建',
      input: monthBranch,
      rule: '按十二月天德表定位',
      source: '《六壬大全》卷一“逐月神煞”表',
    });
  }

  // 卷一逐月表的正月巳位是地支落点。这里依卷八德庆课的干神起例，
  // 同《六壬粹言》卷三“德神会聚”所用的丙、甲、壬、庚次序。
  const yueDe = SANHE_SHENSHA[monthBranch]?.yuede;
  if (yueDe) {
    addFact({
      name: '月德',
      target: yueDe,
      targetType: '天干',
      category: '逐月神煞',
      basis: '月建',
      input: monthBranch,
      rule: '寅午戌月丙、申子辰月壬、亥卯未月甲、巳酉丑月庚（取天干；卷一逐月表正月巳为地支读法）',
      source: '《六壬大全》卷八“德庆课”月德诀',
    });
  }

  const tianMa = MONTH_TIAN_MA[monthBranch];
  if (tianMa) {
    addFact({
      name: '天马',
      target: tianMa,
      targetType: '地支',
      category: '逐月神煞',
      basis: '月建',
      input: monthBranch,
      rule: '正月午起，逐月顺行两支',
      source: '《六壬大全》卷一“逐月神煞”表',
    });
  }

  const riDe = LIUREN_RI_DE[dayStem];
  if (riDe) {
    addFact({
      name: '日德',
      target: riDe,
      targetType: '地支',
      category: '十天干神煞',
      basis: '日干',
      input: dayStem,
      rule: '甲己寅、乙庚申、丙辛巳、丁壬亥、戊癸巳',
      source: '《六壬大全》卷一“十天干神煞”日德表',
    });
  }

  const lu = LU_SHEN[dayStem];
  if (lu) {
    addFact({
      name: '日禄',
      target: lu,
      targetType: '地支',
      category: '十天干神煞',
      basis: '日干',
      input: dayStem,
      rule: '甲寅、乙卯、丙戊巳、丁己午、庚申、辛酉、壬亥、癸子',
      source: '《六壬大全》卷一“十天干神煞”日禄表',
    });
  }

  return facts;
}
