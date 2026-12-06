import catalog from './data/balance-catalog.json';
import { matchRules, type DeclarativeRule } from '../shared/declarative';
import { getVoidBranches, isKe, isSheng } from '../calendar';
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
  const direction = steps.every((n) => n === 0) ? '三传同支'
    : steps.every((n) => n === 1) ? '连茹进'
    : steps.every((n) => n === 11) ? '连茹退'
    : initial.branch === final.branch ? '回到初传'
    : steps[0] === steps[1] && steps[0] < 6 ? '顺隔'
    : steps[0] === steps[1] && steps[0] > 6 ? '逆隔' : '交错';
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

export function formatLiurenBalance(data: ReturnType<typeof analyzeLiurenBalance>) {
  const describe = (from: string, to: string, link: ReturnType<typeof relation>) =>
    link === '比和' ? `${from}与${to}比和` : link === '被生' ? `${to}生${from}` : link === '被克' ? `${to}克${from}` : `${from}${link}${to}`;
  const { changes } = data;
  return [
    `发用${describe(data.initial.branch, '日干' + data.dayStem, data.initial.stemRelation)}；末传${describe(data.final.branch, '日干' + data.dayStem, data.final.stemRelation)}。`,
    `初末进退为${changes.direction}，${describe('初传', '中传', changes.initialToMiddle)}、${describe('中传', '末传', changes.middleToFinal)}、${describe('初传', '末传', changes.initialToFinal)}。`,
    data.stages.map((item) => `${item.stage}${item.branch}坐${item.ground}（${item.voidStatus}）`).join('、') + '。',
    ...data.restraints.map((item) => `${item.stage}${item.branch}克制发用${data.initial.branch}（月令${item.seasonState ?? '未定'}、${item.voidStatus}），列为制鬼条件。`),
    ...data.checks.map((check) => `${check.name}（${check.conditions.join('、')}）：${check.reading}。`),
    data.limitation,
  ].join('\n');
}
