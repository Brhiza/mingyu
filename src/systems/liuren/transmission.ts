import catalog from './data/transmission-catalog.json';
import rules from './data/transmission-rules.json';
import { EARTHLY_BRANCHES } from '../shared/ganzhi-constants';
import type {
  LiurenClassicalRule,
  LiurenData,
  LiurenGuaTiFact,
  LiurenLesson,
  LiurenTransmission,
} from './types';
import { describeRelation, isBranchKe } from './plate';
import { getXunHead } from './relations';

const previousPosition = catalog.previousPosition;
export function buildTransmissionNote(stage: LiurenTransmission['stage'], relation: string) {
  return `${stage}与${previousPosition[stage]}的五行关系为${relation}。`;
}

export function getTransmissionPattern(
  chu: string, _zhong: string, mo: string, transmissionRule = '',
): LiurenData['transmissionPattern'] {
  if (transmissionRule.includes('伏吟')) return '伏吟';
  if (transmissionRule.includes('返吟')) return '反吟';
  return chu === mo ? '回环' : '递传';
}

export function getPatternTag(pattern: LiurenData['transmissionPattern']) {
  return pattern === '伏吟' || pattern === '反吟' || pattern === '回环' ? pattern : '递传';
}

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

export function isLiurenCardinalBranch(branch: string) {
  return catalog.cardinal.includes(branch);
}

function allCardinalTransmissions(branches: readonly string[]) {
  return branches.length === 3 && branches.every(isLiurenCardinalBranch);
}

type Detector = LiurenGuaTiRule['detect'];
type Condition = { kind: string; branches: string; text: string };

function compileCondition({ kind, branches, text }: Condition): Detector {
  const expected = [...branches];
  const match = (branches: string[]) => ({ branches, matchedConditions: [text] });
  return ({ transmissionBranches: actual, initialGroundBranch, fourLessons }) => {
    switch (kind) {
      case 'class':
        return allCardinalTransmissions(actual) ? match(actual) : null;
      case 'distinctClass': {
        const distinct = [...new Set(actual)];
        return distinct.length === 3 && distinct.every((branch) => expected.includes(branch)) ? match(distinct) : null;
      }
      case 'set': {
        const distinct = new Set(actual);
        return distinct.size === expected.length && expected.every((branch) => distinct.has(branch)) ? match(actual) : null;
      }
      case 'ordered':
        return actual.join('') === branches ? match(expected) : null;
      case 'initialOn':
        return actual[0] === expected[0] && initialGroundBranch === expected[1] ? match(expected) : null;
      case 'upperControls':
      case 'lowerControls':
        return fourLessons?.length === 4 && fourLessons.every(({ upper, lower }) =>
          kind === 'upperControls' ? isBranchKe(upper, lower) : isBranchKe(lower, upper))
          ? match(fourLessons.flatMap(({ upper, lower }) => [upper, lower])) : null;
      default:
        throw new Error(`未知课体匹配规则：${kind}`);
    }
  };
}

const branchIndexes = new Map<string, number>(EARTHLY_BRANCHES.map((branch, index) => [branch, index]));
function matchSequence(context: LiurenGuaTiContext, step: number, forward: string, backward: string) {
  const [a, b, c] = context.transmissionBranches;
  const start = branchIndexes.get(a), middle = branchIndexes.get(b), end = branchIndexes.get(c);
  if (start === undefined || middle === undefined || end === undefined) return null;
  const distance = (middle - start + 12) % 12;
  if (distance !== (end - middle + 12) % 12 || (distance !== step && distance !== 12 - step)) return null;
  return { branches: [a, b, c], matchedConditions: [`三传${a}→${b}→${c}${distance === step ? forward : backward}`] };
}

const renderCondition = (branches: string[], text: string, values: Record<string, string>) => ({
  branches, matchedConditions: [text.replace(/\{(\w+)\}/gu, (_, field: string) => values[field])],
});
const xunTail: Record<string, string> = catalog.xunTail;
const zhanGuanRoles: Record<string, string> = catalog.zhanGuan.roles;

const detectors: Partial<Record<keyof typeof rules, Detector>> = {
  'san-jiao-daquan': ({ dayBranch, fourLessons, transmissionBranches, transmissionGods }) => {
    if (!dayBranch || !isLiurenCardinalBranch(dayBranch) || !fourLessons?.slice(2, 4).some(({ upper }) => isLiurenCardinalBranch(upper))
      || !allCardinalTransmissions(transmissionBranches) || transmissionGods?.length !== 3
      || !transmissionGods.some((god) => catalog.sanJiao.gods.includes(god))) return null;
    return { branches: transmissionBranches, matchedConditions: [...catalog.sanJiao.conditions] };
  },
  'long-de': ({ transmissionBranches, yearBranch, noblemanBranch, monthLeader }) => {
    const [initial] = transmissionBranches;
    if (!initial || initial !== yearBranch || initial !== noblemanBranch || !monthLeader
      || !transmissionBranches.includes(monthLeader)) return null;
    const text = initial === monthLeader ? catalog.longDe.initial : catalog.longDe.other;
    return renderCondition([initial, monthLeader], text, { initial, monthLeader });
  },
  'li-de': ({ noblemanGroundBranch: branch }) => branch && catalog.liDe.branches.includes(branch)
    ? renderCondition([branch], catalog.liDe.text, { branch }) : null,
  'bi-kou': ({ dayStem, dayBranch, transmissionBranches, initialGroundBranch, initialGod }) => {
    const [initial] = transmissionBranches;
    if (!dayStem || !dayBranch || !initial) return null;
    let xun: string;
    try {
      xun = getXunHead(dayStem + dayBranch);
    } catch {
      return null;
    }
    const head = xun.charAt(1);
    const fields = { initial, xun, head };
    if (initial === xunTail[xun] && initialGroundBranch === head) {
      return renderCondition([initial, head], catalog.biKou.tailOnHead, fields);
    }
    if (initialGod !== '玄武') return null;
    if (initial === head) return renderCondition([initial], catalog.biKou.headWithGod, fields);
    return initialGroundBranch === head ? renderCondition([initial, head], catalog.biKou.aboveHeadWithGod, fields) : null;
  },
  'zhan-guan': ({ transmissionBranches: [initial], initialGroundBranch: ground, dayStemResidence, dayBranch }) => {
    const role = Object.hasOwn(zhanGuanRoles, initial) ? zhanGuanRoles[initial] : undefined;
    if (!role || !ground) return null;
    const hitsDayStem = ground === dayStemResidence, hitsDayBranch = ground === dayBranch;
    if (!hitsDayStem && !hitsDayBranch) return null;
    const target = hitsDayStem ? (hitsDayBranch ? '日干寄宫兼日支' : '日干寄宫') + ground : '日支' + ground;
    return renderCondition([initial, ground], catalog.zhanGuan.text, { role, target });
  },
};
for (const [id, { step, forward, backward }] of Object.entries(catalog.sequences)) {
  detectors[id as keyof typeof rules] = (context) => matchSequence(context, step, forward, backward);
}
const REGISTERED_GUA_TI_RULES: LiurenGuaTiRule[] = (Object.keys(rules) as (keyof typeof rules)[]).map((id) => {
  const { condition, ...description } = rules[id] as Omit<LiurenGuaTiRule, 'detect'> & { condition?: Condition };
  return { ...description, detect: condition ? compileCondition(condition) : detectors[id]! };
});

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
