import type {
  LiurenClassicalRule,
  LiurenData,
  LiurenGuaTiFact,
  LiurenLesson,
  LiurenTransmission,
} from './types';
import { describeRelation, isBranchKe } from './plate';
import { getXunHead } from './relations';

export function buildTransmissionNote(stage: LiurenTransmission['stage'], relation: string) {
  const comparedPosition: Record<LiurenTransmission['stage'], string> = {
    初传: '日干',
    中传: '初传',
    末传: '中传',
  };
  return `${stage}与${comparedPosition[stage]}的五行关系为${relation}。`;
}

export function getTransmissionPattern(
  chu: string,
  _zhong: string,
  mo: string,
  transmissionRule = '',
): LiurenData['transmissionPattern'] {
  if (transmissionRule.includes('伏吟')) {
    return '伏吟';
  }
  if (transmissionRule.includes('返吟')) {
    return '反吟';
  }
  if (chu === mo) {
    return '回环';
  }

  return '递传';
}

export function getPatternTag(pattern: LiurenData['transmissionPattern']) {
  if (pattern === '伏吟') {
    return '伏吟';
  }
  if (pattern === '反吟') {
    return '反吟';
  }
  if (pattern === '回环') {
    return '回环';
  }

  return '递传';
}

const LIUREN_GUIDE_VOLUME_ONE_URL =
  'https://zh.wikisource.org/w/index.php?title=六壬指南/1&oldid=854504';
const LIUREN_DAQUAN_VOLUME_SEVEN_URL =
  'https://zh.wikisource.org/w/index.php?title=六壬大全/7&oldid=854575';
const LIUREN_DAQUAN_SKQS_VOL7_URL =
  'https://zh.wikisource.org/zh/六壬大全_(四庫全書本)/卷07';
const LIUREN_DAQUAN_VOL8_URL =
  'https://zh.wikisource.org/zh-hant/六壬大全/8';
const LIUREN_DAQUAN_VOL10_URL =
  'https://zh.wikisource.org/zh-hans/六壬大全/10';

export interface LiurenGuaTiContext {
  transmissionBranches: string[];
  initialGroundBranch?: string;
  initialGod?: string;
  yearBranch?: string;
  monthBranch?: string;
  transmissionGods?: readonly string[];
  monthLeader?: string;
  noblemanBranch?: string;
  noblemanGroundBranch?: string;
  fourLessons?: Array<Pick<LiurenLesson, 'upper' | 'lower'>>;
  dayStem?: string;
  dayStemResidence?: string;
  dayBranch?: string;
}

type LiurenGuaTiRule = Omit<LiurenGuaTiFact, 'stableKey' | 'branches' | 'matchedConditions'> & {
  detect: (
    context: LiurenGuaTiContext,
  ) => { branches: string[]; matchedConditions: string[] } | null;
};

function hasSameBranchSet(actualBranches: string[], expectedBranches: string[]) {
  return (
    actualBranches.length === expectedBranches.length &&
    expectedBranches.every((branch) => actualBranches.includes(branch))
  );
}

function matchThreeOfBranchClass(
  context: LiurenGuaTiContext,
  expectedBranches: string[],
  condition: string,
) {
  const uniqueBranches = Array.from(new Set(context.transmissionBranches));
  return uniqueBranches.length === 3 &&
    uniqueBranches.every((branch) => expectedBranches.includes(branch))
    ? { branches: uniqueBranches, matchedConditions: [condition] }
    : null;
}

function matchSanhe(context: LiurenGuaTiContext, expectedBranches: string[], condition: string) {
  const uniqueBranches = Array.from(new Set(context.transmissionBranches));
  return hasSameBranchSet(uniqueBranches, expectedBranches)
    ? { branches: [...context.transmissionBranches], matchedConditions: [condition] }
    : null;
}

export function isLiurenCardinalBranch(branch: string) {
  return branch === '子' || branch === '午' || branch === '卯' || branch === '酉';
}

function allCardinalTransmissions(branches: readonly string[]) {
  return branches.length === 3 && branches.every(isLiurenCardinalBranch);
}

const REGISTERED_GUA_TI_RULES: LiurenGuaTiRule[] = [
  {
    id: 'san-jiao',
    name: '三交卦',
    category: '三传支类',
    sourceTitle: '《六壬指南》卷一·三传课体',
    sourceUrl: LIUREN_GUIDE_VOLUME_ONE_URL,
    sourceQuote: '子午卯酉仲神全见于三传曰三交。',
    detect: ({ transmissionBranches }) => allCardinalTransmissions(transmissionBranches)
      ? { branches: transmissionBranches, matchedConditions: ['三传各为子午卯酉四仲之一'] }
      : null,
  },
  {
    id: 'san-jiao-daquan',
    name: '三交课',
    category: '三传支类',
    sourceTitle: '《六壬大全》卷九·三交课',
    sourceUrl: 'https://zh.wikisource.org/wiki/六壬大全/9',
    sourceQuote: '四仲日，支辰阴阳见仲，三传皆仲，仲神乘太阴或六合。',
    detect: ({ dayBranch, fourLessons, transmissionBranches, transmissionGods }) => {
      if (!dayBranch || !isLiurenCardinalBranch(dayBranch) || !fourLessons?.slice(2, 4).some((lesson) => isLiurenCardinalBranch(lesson.upper))
        || !allCardinalTransmissions(transmissionBranches) || transmissionGods?.length !== 3
        || !transmissionGods.some((god) => god === '太阴' || god === '六合')) return null;
      return { branches: transmissionBranches, matchedConditions: ['四仲日且支辰阴阳见仲', '三传皆仲', '传乘太阴或六合'] };
    },
  },
  {
    id: 'xuan-tai',
    name: '玄胎卦',
    category: '三传支类',
    sourceTitle: '《六壬指南》卷一·三传课体',
    sourceUrl: LIUREN_GUIDE_VOLUME_ONE_URL,
    sourceQuote: '寅申巳亥全在三传曰玄胎卦。',
    detect: (context) =>
      matchThreeOfBranchClass(context, ['寅', '申', '巳', '亥'], '三传各为寅申巳亥四孟之一'),
  },
  {
    id: 'jia-se',
    name: '稼穑卦',
    category: '三传支类',
    sourceTitle: '《六壬指南》卷一·三传课体',
    sourceUrl: LIUREN_GUIDE_VOLUME_ONE_URL,
    sourceQuote: '辰戌丑未全在三传曰稼穑卦。',
    detect: (context) =>
      matchThreeOfBranchClass(context, ['辰', '戌', '丑', '未'], '三传各为辰戌丑未四季之一'),
  },
  {
    id: 'qu-zhi',
    name: '曲直卦',
    category: '三合成局',
    sourceTitle: '《六壬指南》卷一·三传课体',
    sourceUrl: LIUREN_GUIDE_VOLUME_ONE_URL,
    sourceQuote: '三传亥卯未曰曲直卦。',
    detect: (context) => matchSanhe(context, ['亥', '卯', '未'], '三传亥卯未全'),
  },
  {
    id: 'cong-ge',
    name: '从革卦',
    category: '三合成局',
    sourceTitle: '《六壬指南》卷一·三传课体',
    sourceUrl: LIUREN_GUIDE_VOLUME_ONE_URL,
    sourceQuote: '三传巳酉丑全者曰从革卦。',
    detect: (context) => matchSanhe(context, ['巳', '酉', '丑'], '三传巳酉丑全'),
  },
  {
    id: 'yan-shang',
    name: '炎上卦',
    category: '三合成局',
    sourceTitle: '《六壬指南》卷一·三传课体',
    sourceUrl: LIUREN_GUIDE_VOLUME_ONE_URL,
    sourceQuote: '三传寅午戌全者曰炎上卦。',
    detect: (context) => matchSanhe(context, ['寅', '午', '戌'], '三传寅午戌全'),
  },
  {
    id: 'run-xia',
    name: '润下卦',
    category: '三合成局',
    sourceTitle: '《六壬指南》卷一·三传课体',
    sourceUrl: LIUREN_GUIDE_VOLUME_ONE_URL,
    sourceQuote: '三传申子辰全者曰润下卦。',
    detect: (context) => matchSanhe(context, ['申', '子', '辰'], '三传申子辰全'),
  },
  {
    id: 'long-de',
    name: '龙德课',
    category: '岁将贵人',
    sourceTitle: '《六壬大全》卷七·课经集一·龙德课',
    sourceUrl: LIUREN_DAQUAN_VOLUME_SEVEN_URL,
    sourceQuote: '凡太岁月将乘贵人发用，为龙德课。\n如太岁乘贵人发用，传中见月将亦是。',
    detect(context) {
      const initial = context.transmissionBranches[0];
      const yearAndNoblemanUse =
        !!initial && initial === context.yearBranch && initial === context.noblemanBranch;
      const monthLeaderInTransmission =
        !!context.monthLeader && context.transmissionBranches.includes(context.monthLeader);
      return yearAndNoblemanUse && (initial === context.monthLeader || monthLeaderInTransmission)
        ? {
            branches: [initial, context.monthLeader!],
            matchedConditions: [
              initial === context.monthLeader
                ? `初传${initial}同时为太岁、月将并乘贵人`
                : `太岁${initial}乘贵人发用，月将${context.monthLeader}另见于三传`,
            ],
          }
        : null;
    },
  },
  {
    id: 'zhuo-lun',
    name: '斫轮卦',
    category: '发用临地',
    sourceTitle: '《六壬指南》卷一·三传课体',
    sourceUrl: LIUREN_GUIDE_VOLUME_ONE_URL,
    sourceQuote: '卯加申发用曰斫轮卦。',
    detect: (context) =>
      context.transmissionBranches[0] === '卯' && context.initialGroundBranch === '申'
        ? { branches: ['卯', '申'], matchedConditions: ['初传卯加临地盘申发用'] }
        : null,
  },
  {
    id: 'zhu-yin',
    name: '铸印卦',
    category: '发用临地',
    sourceTitle: '《六壬指南》卷一·三传课体',
    sourceUrl: LIUREN_GUIDE_VOLUME_ONE_URL,
    sourceQuote: '戌加巳发用曰铸印卦。',
    detect: (context) =>
      context.transmissionBranches[0] === '戌' && context.initialGroundBranch === '巳'
        ? { branches: ['戌', '巳'], matchedConditions: ['初传戌加临地盘巳发用'] }
        : null,
  },
  {
    id: 'gao-gai-cheng-xuan',
    name: '高盖乘轩卦',
    category: '三传支类',
    sourceTitle: '《六壬指南》卷一·三传课体',
    sourceUrl: LIUREN_GUIDE_VOLUME_ONE_URL,
    sourceQuote: '午卯子三传曰高盖乘轩卦。',
    detect: (context) =>
      context.transmissionBranches.join('') === '午卯子'
        ? { branches: ['午', '卯', '子'], matchedConditions: ['三传依次为午、卯、子'] }
        : null,
  },
  {
    id: 'wu-lu',
    name: '无禄卦',
    category: '四课关系',
    sourceTitle: '《六壬指南》卷一·三传课体',
    sourceUrl: LIUREN_GUIDE_VOLUME_ONE_URL,
    sourceQuote: '凡四上克下曰无禄卦。',
    detect(context) {
      return context.fourLessons?.length === 4 &&
        context.fourLessons.every((lesson) => isBranchKe(lesson.upper, lesson.lower))
        ? {
            branches: context.fourLessons.flatMap((lesson) => [lesson.upper, lesson.lower]),
            matchedConditions: ['四课均为上神克下位'],
          }
        : null;
    },
  },
  {
    id: 'li-de',
    name: '励德卦',
    category: '贵人临地',
    sourceTitle: '《六壬指南》卷一·三传课体',
    sourceUrl: LIUREN_GUIDE_VOLUME_ONE_URL,
    sourceQuote: '贵人当卯酉之上曰励德卦。',
    detect: (context) =>
      context.noblemanGroundBranch && ['卯', '酉'].includes(context.noblemanGroundBranch)
        ? {
            branches: [context.noblemanGroundBranch],
            matchedConditions: [`贵人临地盘${context.noblemanGroundBranch}`],
          }
        : null,
  },
  {
    id: 'bi-kou',
    name: '闭口课',
    category: '闭口发用',
    sourceTitle: '《六壬大全》·闭口课',
    sourceUrl: 'https://www.shidianguji.com/book/SK1599/chapter/1k1lqkvtq89hm',
    sourceQuote: '凡旬尾加旬首，或旬首乘玄武，或旬首位上神乘玄武，发用者，为闭口课。',
    detect(context) {
      if (!context.dayStem || !context.dayBranch) return null;
      const chu = context.transmissionBranches[0];
      if (!chu) return null;
      const ganZhi = `${context.dayStem}${context.dayBranch}`;
      let xunHead: string;
      try {
        xunHead = getXunHead(ganZhi);
      } catch {
        return null;
      }
      const xunTailMap: Record<string, string> = {
        甲子: '酉',
        甲戌: '未',
        甲申: '巳',
        甲午: '卯',
        甲辰: '丑',
        甲寅: '亥',
      };
      const xunTailBranch = xunTailMap[xunHead];
      const xunHeadBranch = xunHead.charAt(1);
      if (chu === xunTailBranch && context.initialGroundBranch === xunHeadBranch) {
        return {
          branches: [chu, xunHeadBranch],
          matchedConditions: [`初传${chu}为${xunHead}旬尾，临地盘旬首${xunHeadBranch}发用`],
        };
      }
      if (context.initialGod === '玄武' && chu === xunHeadBranch) {
        return {
          branches: [chu],
          matchedConditions: [`初传${chu}为${xunHead}旬首，乘玄武发用`],
        };
      }
      if (context.initialGod === '玄武' && context.initialGroundBranch === xunHeadBranch) {
        return {
          branches: [chu, xunHeadBranch],
          matchedConditions: [`初传${chu}为地盘旬首${xunHeadBranch}上神，乘玄武发用`],
        };
      }
      return null;
    },
  },
  {
    id: 'jue-si',
    name: '绝嗣卦',
    category: '四课关系',
    sourceTitle: '《六壬大全》四库全书本卷七·無祿絶嗣課（《课经集》口径）',
    sourceUrl: LIUREN_DAQUAN_SKQS_VOL7_URL,
    sourceQuote: '四课皆下贼上，依《课经集》口径立绝嗣课。',
    sourceQuoteType: 'paraphrase',
    sourceNote:
      '见维基文库四库全书本《六壬大全》卷七「無祿絶嗣課」：此处采用《课经集》「四下俱贼上」口径；同卷另录《订讹》记有「无禄」「绝嗣」名称互换异说。实断须并查贵人、天德月德、禄马与解神等救应，不得仅凭四下贼上径作凶断。',
    detect(context) {
      return context.fourLessons?.length === 4 &&
        context.fourLessons.every((lesson) => isBranchKe(lesson.lower, lesson.upper))
        ? {
            branches: context.fourLessons.flatMap((lesson) => [lesson.upper, lesson.lower]),
            matchedConditions: ['四课均为下位克上神（四下贼上，依《课经集》口径）'],
          }
        : null;
    },
  },
  {
    id: 'zhan-guan',
    name: '斩关课',
    category: '发用临地',
    sourceTitle: '《六壬大全》卷八·斬關課',
    sourceUrl: LIUREN_DAQUAN_VOL8_URL,
    sourceQuote: '魁罡（辰/戌）加临日干寄宫或日支发用，依卷八「斬關課」（原段开头含「凡卦魁罡」）口径立格。',
    sourceQuoteType: 'paraphrase',
    sourceNote:
      '见维基文库《六壬大全》卷八「斬關課」（原段开头含「凡卦魁罡」）。此处以算法条件作释义表述，非整段逐字原典；实断宜结合所占事类（利突破出行、忌守稳涣散）与三传空破合参。',
    detect(context) {
      const chu = context.transmissionBranches[0];
      if (!chu || (chu !== '辰' && chu !== '戌')) return null;
      const ground = context.initialGroundBranch;
      if (!ground) return null;
      const hitsDayStem = Boolean(context.dayStemResidence && ground === context.dayStemResidence);
      const hitsDayBranch = Boolean(context.dayBranch && ground === context.dayBranch);
      if (!hitsDayStem && !hitsDayBranch) return null;
      const role = chu === '戌' ? '河魁戌' : '天罡辰';
      const target =
        hitsDayStem && hitsDayBranch
          ? `日干寄宫兼日支${ground}`
          : hitsDayStem
            ? `日干寄宫${ground}`
            : `日支${ground}`;
      return {
        branches: [chu, ground],
        matchedConditions: [`初传${role}加临地盘${target}发用`],
      };
    },
  },
  {
    id: 'lian-ru',
    name: '连茹课',
    category: '三传递进',
    sourceTitle: '《六壬大全》卷十·连珠课',
    sourceUrl: LIUREN_DAQUAN_VOL10_URL,
    sourceQuote: '三传依次相连三支，顺行进连茹、逆行退连茹（卷十「连珠课」并列进退之例）。',
    sourceQuoteType: 'paraphrase',
    sourceNote:
      '见维基文库《六壬大全》卷十「连珠课」，节内并列进连茹与退连茹。此处为算法口径释义，非逐字原典；实断须合参三传空亡、月令旺衰与日干生克。',
    detect(context) {
      const order = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
      const [a, b, c] = context.transmissionBranches;
      if (!a || !b || !c) return null;
      const i0 = order.indexOf(a);
      const i1 = order.indexOf(b);
      const i2 = order.indexOf(c);
      if (i0 < 0 || i1 < 0 || i2 < 0) return null;
      const isForward = (i0 + 1) % 12 === i1 && (i1 + 1) % 12 === i2;
      const isBackward = (i0 + 11) % 12 === i1 && (i1 + 11) % 12 === i2;
      if (!isForward && !isBackward) return null;
      return {
        branches: [a, b, c],
        matchedConditions: [
          isForward
            ? `三传${a}→${b}→${c}顺行连支（进连茹）`
            : `三传${a}→${b}→${c}逆行连支（退连茹）`,
        ],
      };
    },
  },
  {
    id: 'jian-chuan',
    name: '间传课',
    category: '三传递进',
    sourceTitle: '《六壬大全》卷十·间传课',
    sourceUrl: LIUREN_DAQUAN_VOL10_URL,
    sourceQuote: '盖间一位递作三传',
    sourceQuoteType: 'verbatim',
    sourceNote:
      '见维基文库《六壬大全》卷十「间传课」，原典以「盖间一位递作三传」立义。释义：算法按三传隔一位顺行作顺间传、隔一位逆行作逆间传，主事有间隔、中转或曲折推进，须并参中传阻隔、空亡与日干生克。',
    detect(context) {
      const order = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
      const [a, b, c] = context.transmissionBranches;
      if (!a || !b || !c) return null;
      const i0 = order.indexOf(a);
      const i1 = order.indexOf(b);
      const i2 = order.indexOf(c);
      if (i0 < 0 || i1 < 0 || i2 < 0) return null;
      const isForward = (i0 + 2) % 12 === i1 && (i1 + 2) % 12 === i2;
      const isBackward = (i0 + 10) % 12 === i1 && (i1 + 10) % 12 === i2;
      if (!isForward && !isBackward) return null;
      return {
        branches: [a, b, c],
        matchedConditions: [
          isForward
            ? `三传${a}→${b}→${c}隔一位顺行（顺间传）`
            : `三传${a}→${b}→${c}隔一位逆行（逆间传）`,
        ],
      };
    },
  },
];

export const REGISTERED_LIUREN_GUA_TI_COUNT = REGISTERED_GUA_TI_RULES.length;

/** 根据三传、四课及天将临地等可核对的条件标记课体。 */
export function getLiurenGuaTiFacts(context: LiurenGuaTiContext): LiurenGuaTiFact[] {
  return REGISTERED_GUA_TI_RULES.flatMap((rule) => {
    const match = rule.detect(context);
    return match
      ? [
          {
            id: rule.id,
            stableKey: `liuren:verified-guati:${rule.id}`,
            name: rule.name,
            category: rule.category,
            branches: [...new Set(match.branches)],
            matchedConditions: match.matchedConditions,
            sourceTitle: rule.sourceTitle,
            sourceUrl: rule.sourceUrl,
            sourceQuote: rule.sourceQuote,
            sourceQuoteType: rule.sourceQuoteType ?? 'paraphrase',
            ...(rule.sourceNote ? { sourceNote: rule.sourceNote } : {}),
          },
        ]
      : [];
  });
}

export function getLiurenTransmissionGuaTi(branches: string[]) {
  return getLiurenGuaTiFacts({ transmissionBranches: branches }).map((fact) => fact.name);
}

export function buildTransmissionDetail(
  rule: string,
  _pattern: LiurenData['transmissionPattern'],
  transmissions: LiurenTransmission[],
  classicalRules: LiurenClassicalRule[] = [],
) {
  const initialTransmission = transmissions[0];
  if (!initialTransmission) {
    throw new Error('buildTransmissionDetail 需要至少包含初传信息。');
  }
  const sourceText = classicalRules.length
    ? `；古籍依据依次为：${classicalRules
        .map((item) => `${item.source}之${item.rule}（${item.summary}）`)
        .join('；')}`
    : '';
  return `取传采用${rule}，以${initialTransmission.stage}${initialTransmission.branch}为初传发用${sourceText}。`;
}

/** 按已确定的课传生成焦点与应期资料，供排盘和旧盘核验共用。 */
export function buildLiurenFocusEvidence(input: {
  rule: string;
  transmissions: LiurenTransmission[];
  dayStem: string;
  dayStemResidence: string;
  dayBranch: string;
  fourLessons: LiurenLesson[];
}): NonNullable<LiurenData['focusEvidence']> {
  const first = input.transmissions[0];
  return [
    {
      target: `初传${first.branch}乘${first.god}`,
      role: '发用主轴',
      level: '主证',
      evidence: [
        `${input.rule}取为初传`,
        `月令${first.seasonState}`,
        first.dayRelation ?? describeRelation(first.branch, input.dayBranch),
      ],
      limitations: first.isVoid ? ['初传空亡，主证需待填实'] : [],
    },
    {
      target: `日干${input.dayStem}寄${input.dayStemResidence}`,
      role: '我方与求测者',
      level: '辅证',
      evidence: [
        '日干寄宫为我方定位',
        `一课${input.fourLessons[0].upper}临${input.fourLessons[0].lower}`,
      ],
      limitations: [],
    },
    {
      target: `日支${input.dayBranch}`,
      role: '所占之事与对方环境',
      level: '辅证',
      evidence: [
        `三课${input.fourLessons[2].upper}临${input.fourLessons[2].lower}`,
        '需与发用和三传同看',
      ],
      limitations: ['具体类神仍须按问题主题从明列盘面中选取'],
    },
  ];
}

export function buildLiurenTimingEvidence(input: {
  transmissions: LiurenTransmission[];
  dayBranch: string;
  monthBranch: string;
}): NonNullable<LiurenData['timingEvidence']> {
  const first = input.transmissions[0];
  return [
    `一级发用：先看初传${first.branch}${first.isVoid ? '空亡，待出空或冲实' : '不空，按月令旺衰、日支关系和事项类神核对发端条件'}`,
    `二级三传：${input.transmissions.map((item) => `${item.stage}${item.branch}（月令${item.seasonState}${item.isVoid ? '、空' : ''}）`).join('→')}`,
    `三级日月：以日支${input.dayBranch}、月支${input.monthBranch}对初传和类神的同支、冲合与旺衰作为触发条件`,
    '以问题期限、三传先后和现实触发条件核对应期',
  ];
}
