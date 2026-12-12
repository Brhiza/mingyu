import catalog from './data/balance-catalog.json';
import { matchRules, type DeclarativeRule } from '../shared/declarative';
import { getVoidBranches, isChong, isKe, isSheng } from '../calendar';
import { isLiuhai } from '../ganzhi-foundation';
import { DIZHI, getGanZhiWuxing, getUnderByUpper } from './plate';
import { getLiurenGuaTiFacts } from './transmission';
import { getLiurenNetRules } from './shensha';
import type { LiurenData } from './types';

const SOURCES = catalog.SOURCES;

function relation(from: string, to: string) {
  const a = getGanZhiWuxing(from);
  const b = getGanZhiWuxing(to);
  return a === b ? '比和' : isSheng(a, b) ? '生' : isSheng(b, a) ? '被生' : isKe(a, b) ? '克' : '被克';
}

function branchStep(from: string, to: string) {
  return (DIZHI.indexOf(to) - DIZHI.indexOf(from) + 12) % 12;
}

type BalanceInput = Pick<LiurenData, 'ganzhi' | 'heavenlyPlate' | 'fourLessons' | 'threeTransmissions' |
  'xunKong' | 'dayStemResidence' | 'transmissionRule' | 'transmissionPattern' | 'guaTiFacts'>;

type BalanceCheck = { name: string; conditions: string[]; reading: string; ruleId?: string };
type RuleContext = { rule: string; pattern: BalanceInput['transmissionPattern'] };
const balanceChecks: DeclarativeRule<RuleContext, BalanceCheck>[] = catalog.checks.map((check) => ({
  when: ({ rule, pattern }) => check.pattern ? pattern === check.pattern
    : rule.includes(check.includes!) && (check.remote === undefined || check.remote === rule.startsWith('遥克')),
  produce: ({ rule }) => ({
    name: check.name, reading: check.reading,
    conditions: check.pattern ? [...check.conditions, rule] : [...check.conditions],
  }),
}));
const crossings: Record<string, { name?: string; reading: string } | undefined> = catalog.crossings;

export function analyzeLiurenBalance(data: BalanceInput) {
  const [dayStem, dayBranch] = data.ganzhi.day;
  const xunKong = data.xunKong ?? getVoidBranches(data.ganzhi.day);
  const stages = data.threeTransmissions.map((item) => {
    const ground = getUnderByUpper(data.heavenlyPlate, item.branch);
    const heavenVoid = xunKong.includes(item.branch);
    const groundVoid = xunKong.includes(ground);
    return {
      stage: item.stage,
      branch: item.branch,
      ground,
      stemRelation: relation(item.branch, dayStem),
      seasonState: item.seasonState,
      heavenVoid,
      groundVoid,
      voidStatus: heavenVoid && groundVoid ? '空上乘空' : heavenVoid ? '旬空' : groundVoid ? '陷空' : '实',
    } as const;
  });
  const [initial, middle, final] = stages;
  const rule = data.transmissionRule ?? '';
  const steps = [branchStep(initial.branch, middle.branch), branchStep(middle.branch, final.branch)];
  const reverseStep2Label = ['寅', '巳', '申', '亥'].includes(initial.branch)
    ? '逆隔二（玄胎/四孟）'
    : ['子', '卯', '午', '酉'].includes(initial.branch)
      ? '逆隔二（四仲）'
      : '逆隔二（四季）';
  const direction = steps.every((n) => n === 0) ? '三传同支'
    : steps.every((n) => n === 1) ? '连茹进'
    : steps.every((n) => n === 11) ? '连茹退'
    : initial.branch === final.branch ? '回到初传'
    : steps[0] === steps[1] && steps[0] === 2 ? '顺间传'
    : steps[0] === steps[1] && steps[0] === 3 ? '顺隔二（四孟/仲/季）'
    : steps[0] === steps[1] && steps[0] === 4 ? '三合顺传'
    : steps[0] === steps[1] && steps[0] === 5 ? '顺隔四'
    : steps[0] === steps[1] && steps[0] === 10 ? '逆间传'
    : steps[0] === steps[1] && steps[0] === 9 ? reverseStep2Label
    : steps[0] === steps[1] && steps[0] === 8 ? '三合逆传'
    : steps[0] === steps[1] && steps[0] === 7 ? '逆隔四' : '交错';
  const changes = {
    direction, steps,
    initialToMiddle: relation(initial.branch, middle.branch),
    middleToFinal: relation(middle.branch, final.branch),
    initialToFinal: relation(initial.branch, final.branch),
  } as const;
  const restraints = initial.stemRelation === '克' ? stages.slice(1)
    .filter((item) => relation(item.branch, initial.branch) === '克')
    .map((item) => ({
      stage: item.stage,
      branch: item.branch,
      seasonState: item.seasonState,
      voidStatus: item.voidStatus,
      grounded: item.voidStatus === '实',
    })) : [];
  const checks = matchRules({ rule, pattern: data.transmissionPattern }, balanceChecks);
  const threeCrossings = getLiurenGuaTiFacts({
    dayBranch, fourLessons: data.fourLessons,
    transmissionBranches: data.threeTransmissions.map(({ branch }) => branch),
    transmissionGods: data.threeTransmissions.map(({ god }) => god),
  });
  for (const { id, name, matchedConditions } of threeCrossings) {
    const entry = Object.hasOwn(crossings, id) ? crossings[id] : undefined;
    if (entry) checks.push({ ruleId: id, name: entry.name ?? name, conditions: matchedConditions, reading: entry.reading });
  }
  const { residence, heavenNet, earthDayAhead, earthOpposite } = getLiurenNetRules(dayBranch, dayStem);
  const upperStem = data.fourLessons[0].upper, upperBranch = data.fourLessons[2].upper;
  const net = [
    { name: '天罗', ruleId: undefined, uppers: [upperStem], target: heavenNet, condition: `${heavenNet}（${residence}前一辰）临${residence}` },
    { name: '地网', uppers: [upperBranch], ...earthDayAhead, condition: `${earthDayAhead.target}（${dayBranch}前一辰）临${dayBranch}` },
    { name: '地网（天罗对冲）', uppers: [upperStem, upperBranch], ...earthOpposite, condition: `${earthOpposite.target}与天罗${heavenNet}对冲` },
  ];
  for (const { name, uppers, target, condition, ruleId } of net) {
    const stage = stages.find((item) => item.branch === target);
    if (!uppers.includes(target) && !(ruleId === earthOpposite.ruleId && stage)) continue;
    checks.push({
      name, ...(ruleId ? { ruleId } : {}),
      conditions: [condition, ...(stage ? [`${stage.stage}见${target}（${stage.voidStatus}）`] : [])],
      reading: `${stage?.stage === '初传' ? '罗网发用，察进退阻滞' : '核对罗网所临宫位'}，兼看旬空、坐空与年命冲解条件`,
    });
  }

  return {
    dayStem, initial, final, stages, changes, restraints, checks, sources: [...SOURCES],
    limitation: catalog.limitation,
  };
}

export function formatLiurenBalance(
  data: ReturnType<typeof analyzeLiurenBalance>,
  options?: { compact?: boolean; question?: string },
) {
  const describe = (from: string, to: string, link: ReturnType<typeof relation>) =>
    link === '比和' ? `${from}与${to}比和` : link === '被生' ? `${to}生${from}` : link === '被克' ? `${to}克${from}` : `${from}${link}${to}`;
  const formatVoid = (status: string) =>
    status === '空上乘空' ? '天盘旬空兼地盘陷空' : status === '旬空' ? '天盘旬空' : status === '陷空' ? '坐地盘陷空（天盘不空）' : '实';
  const { changes } = data;
  const isCareerOffer = /(?:求职|面试|定岗|晋升|升职|考公|录用|offer|薪资|薪酬|谈薪|待遇)/iu.test(options?.question ?? '');
  const middleInfo = data.stages[1];
  const initialInfo = data.stages[0];
  const finalInfo = data.stages[2];
  const HAI_SET_FN = isLiuhai;
  const hasSevereMediationBreak = Boolean(
    (initialInfo && finalInfo && isChong(initialInfo.branch, finalInfo.branch))
    || (initialInfo && finalInfo && HAI_SET_FN(initialInfo.branch, finalInfo.branch))
    || (middleInfo && finalInfo && HAI_SET_FN(middleInfo.branch, finalInfo.branch))
    || (initialInfo && middleInfo && HAI_SET_FN(initialInfo.branch, middleInfo.branch))
    || initialInfo?.voidStatus === '陷空'
    || initialInfo?.voidStatus === '空上乘空'
    || (middleInfo?.seasonState && ['囚', '死'].includes(middleInfo.seasonState)),
  );
  const middleMediates = changes.middleToFinal === '被生'
    && changes.initialToMiddle === '被生'
    && !data.stages[1]?.heavenVoid
    && !hasSevereMediationBreak;
  return [
    ...(options?.compact ? [] : [
      `发用${describe(data.initial.branch, '日干' + data.dayStem, data.initial.stemRelation)}；末传${describe(data.final.branch, '日干' + data.dayStem, data.final.stemRelation)}。`,
    ]),
    `初末进退为${changes.direction}，${describe('初传', '中传', changes.initialToMiddle)}、${describe('中传', '末传', changes.middleToFinal)}、${describe('初传', '末传', changes.initialToFinal)}。`,
    ...(options?.compact ? [] : [
      data.stages.map((item) => `${item.stage}${item.branch}坐${item.ground}（${formatVoid(item.voidStatus)}）`).join('、') + '。',
    ]),
    ...data.restraints.map((item) => isCareerOffer
      ? (middleMediates && middleInfo
          ? `末传${item.branch}虽克发用官鬼${data.initial.branch}，但中传${middleInfo.branch}（月令${middleInfo.seasonState ?? '未定'}、${formatVoid(middleInfo.voidStatus)}）得末传生而复生初传（递生通关化克为生，非直克剥官）。`
          : `${item.stage}${item.branch}克制发用官鬼${data.initial.branch}（月令${item.seasonState ?? '未定'}、${formatVoid(item.voidStatus)}；求职问官忌子孙克官，防剥官/offer受阻）。`)
      : (middleMediates && middleInfo
          ? `末传${item.branch}虽克发用${data.initial.branch}，然中传${middleInfo.branch}得末传生而复生初传（递生通关化克为生）。`
          : `${item.stage}${item.branch}克制发用${data.initial.branch}（月令${item.seasonState ?? '未定'}、${formatVoid(item.voidStatus)}），列为制鬼条件。`)),
    ...data.checks.map((check) => `${check.name}（${check.conditions.join('、')}）：${check.reading}。`),
  ].join('\n');
}
