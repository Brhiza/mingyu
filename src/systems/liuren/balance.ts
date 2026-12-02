import { getVoidBranches, isKe, isSheng } from '../calendar';
import { DIZHI, getGanZhiWuxing, getUnderByUpper } from './plate';
import { getLiurenGuaTiFacts } from './transmission';
import { getLiurenNetRules } from './shensha';
import type { LiurenData } from './types';

const SOURCES = [
  '《六壬大全》重审、知一、三交诸课',
  '《六壬指南》卷一·三传课体',
  '《御定六壬直指》论旬空及丙辰日第十二课',
  '《六壬粹言》卷三·逢罗网',
] as const;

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
  const checks = [];
  if (data.transmissionPattern === '伏吟') {
    checks.push({ name: '伏吟', conditions: ['天地盘同位', rule], reading: '沿实取三传核验刑冲与是否仍落原支' });
  }
  if (data.transmissionPattern === '反吟') {
    checks.push({ name: '返吟', conditions: ['天地盘对冲', rule], reading: '分别核验有克承取、无克井栏及初末是否回环' });
  }
  if (rule.includes('重审')) {
    checks.push({ name: '重审', conditions: ['下贼上取用'], reading: '审下贼上之后，须看发用及中末能否递生日干，或有克制与空亡' });
  }
  if (rule.includes('比用')) {
    const remote = rule.startsWith('遥克');
    checks.push({
      name: remote ? '遥克内比用' : '知一',
      conditions: [remote ? '遥克候选内按日干阴阳比用' : '直接克候选内按日干阴阳比用'],
      reading: '取用后再审传克、旺衰与空亡',
    });
  }
  const threeCrossings = getLiurenGuaTiFacts({
    dayBranch, fourLessons: data.fourLessons,
    transmissionBranches: data.threeTransmissions.map(({ branch }) => branch),
    transmissionGods: data.threeTransmissions.map(({ god }) => god),
  }).filter(({ id }) => id === 'san-jiao' || id === 'san-jiao-daquan');
  for (const fact of threeCrossings) {
    checks.push({
      ruleId: fact.id,
      name: fact.id === 'san-jiao' ? '三交' : fact.name,
      conditions: fact.matchedConditions,
      reading: fact.id === 'san-jiao' ? '《指南》按三传支类记三交卦' : '《大全》三交课三层同时命中，仍须参月令与年命',
    });
  }
  const { residence, heavenNet, earthDayAhead, earthOpposite } = getLiurenNetRules(dayBranch, dayStem);
  const upperStem = data.fourLessons[0].upper, upperBranch = data.fourLessons[2].upper;
  const net = [
    { name: '天罗', ruleId: undefined, uppers: [upperStem], target: heavenNet, condition: `${heavenNet}临${residence}前一辰` },
    { name: '地网', uppers: [upperBranch], ...earthDayAhead, condition: `${earthDayAhead.target}临${dayBranch}前一辰` },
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
    limitation: '旬空看传支，陷空看地盘落点；二者同见可叠列。旺衰、德合、冲克、类神与年命会改变解释条件，未提供年命时只列盘内事实。',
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
