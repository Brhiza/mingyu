import { pillarPositions as positions, pillarLabels as labels } from './pillar-labels';
import { getTenStar, KE_MAP, TIAN_GAN_CHONG, TIAN_GAN_HE, type HeavenlyStem, type Wuxing } from '../ganzhi-foundation';
import type { BaziPillar, PillarName } from './pillars';
import { ordinaryPatternRuleFromLabel, type summarizePattern } from './pattern';
import { collectTraditionalRoots } from './strength';
import { buildPatternPaths } from './pattern-paths';
import { decideOrdinaryPattern } from './pattern-decision';

type Pillars = Record<PillarName, BaziPillar>;

/** 透干可用性只供后续格局路径核验，不独自推导成败。 */
export function buildPatternEvidence(pillars: Pillars, pattern: ReturnType<typeof summarizePattern>, commanderStem: string, strength?: string) {
  const harmonies = positions.flatMap((left, i) => positions.slice(i + 1).flatMap((right) => {
    const a = pillars[left].gan, b = pillars[right].gan;
    if (TIAN_GAN_HE[a as HeavenlyStem]?.partner !== b) return [];
    const adjacent = positions[i + 1] === right;
    const clashA = TIAN_GAN_CHONG[a as HeavenlyStem], clashB = TIAN_GAN_CHONG[b as HeavenlyStem];
    const clashSources = positions.filter((position) => position !== left && position !== right && (pillars[position].gan === clashA || pillars[position].gan === clashB))
      .map((position) => ({ position, stem: pillars[position].gan }));
    return [{ participants: [{ position: left, stem: a }, { position: right, stem: b }], adjacent,
      clashSources, blocked: adjacent && clashSources.length === 0 }];
  }));
  const roots = new Map<string, ReturnType<typeof collectTraditionalRoots>>();
  const rootsFor = (element: string) => { if (!roots.has(element)) roots.set(element, collectTraditionalRoots(pillars, element)); return roots.get(element)!; };
  const visible = positions.filter((position) => position !== 'day').map((position) => {
    const pillar = pillars[position], rootFacts = rootsFor(pillar.stemElement), effectiveRoots = rootFacts.filter((root) => root.actionable && root.kind !== '弱藏');
    const principal = pillars.month.hiddenStems[0].stem, principalElement = pillars.month.branchElement;
    const monthControlled = position === 'month' && principal !== pillar.gan && KE_MAP[principalElement as Wuxing] === pillar.stemElement;
    const actionable = effectiveRoots.length > 0 && (!monthControlled || effectiveRoots.some((root) => root.kind === '本气'));
    const harmony = harmonies.filter((item) => item.participants.some((participant) => participant.position === position) && item.blocked);
    return { position, stem: pillar.gan, tenGod: pillar.tenGod, element: pillar.stemElement, rooted: rootFacts.length > 0,
      rootType: rootFacts.some((root) => root.stem === pillar.gan) ? '本根' : rootFacts.length ? '同类根' : '无根',
      roots: rootFacts.map((root) => ({ ...root, clashSources: root.clashSources.map((clash) => ({ ...clash })) })), monthControlled, ...(monthControlled ? { controller: principal } : {}), actionable, harmony, effective: actionable && harmony.length === 0 };
  });
  const rule = 'ordinaryRule' in pattern ? pattern.ordinaryRule : ordinaryPatternRuleFromLabel(pattern.pattern);
  const target = rule && ['正官', '七杀', '正财', '偏财', '正印', '偏印', '食神', '伤官'].includes(rule) ? rule : undefined;
  const monthGods = pillars.month.hiddenStems.filter((item) => item.tenGod === target);
  const commanderGod = getTenStar(pillars.day.gan, commanderStem);
  const gate = pattern.source === '普通月令取格候选' && target ? { target, status: monthGods.length || commanderGod === target ? '满足' : '不满足',
    monthHiddenStems: monthGods.map((item) => item.stem), commanderStem, commanderGod, commanderMatches: commanderGod === target } : null;
  const paths = buildPatternPaths(pillars, pattern.pattern, pattern.source, visible, harmonies, rule);
  const decision = decideOrdinaryPattern(pillars, pattern.pattern, pattern.source, commanderStem, visible, paths, strength);
  return { visible, harmonies, monthGate: gate, paths, decision,
    limitation: '以上按月令取格、透干根气与制化路径直接裁定，终局喜忌并见用神层。' };
}

export function formatPatternEvidence(data: ReturnType<typeof buildPatternEvidence>, includeLimitation = true) {
  const visible = data.visible.map((item) => `${labels[item.position]}${item.stem}${item.tenGod}（${item.rootType}${item.monthControlled ? `，受月支本气${item.controller}克` : ''}${item.harmony.length ? '，存在合绊' : ''}，${item.effective ? '可用' : item.harmony.length ? '合绊受阻' : item.monthControlled ? '受月令克制减力' : '无可用强根'}）`);
  const gate = data.monthGate ? `${data.monthGate.target}月令条件${data.monthGate.status}；月支藏干${data.monthGate.monthHiddenStems.join('、') || `无${data.monthGate.target}`}；司权${data.monthGate.commanderStem}${data.monthGate.commanderGod}${data.monthGate.commanderMatches ? '符合' : '不符'}。` : data.decision ? `${data.decision.target}月令条件${data.decision.monthGate}。` : '当前格局不适用普通格神月令门槛。';
  const formatPath = (path: ReturnType<typeof buildPatternPaths>[number]) => {
    if (path.pairs.length) {
      return `${path.label}：${path.status}（${path.pairs.map(({ source, via, target }) => `${labels[source.position]}${source.stem}→${via ? `${labels[via.position]}${via.stem}→` : ''}${labels[target.position]}${target.stem}`).join('、')}）`;
    }
    if (path.status === '暗藏待透' || path.status === '遥隔力缓' || path.status === '根浅受制') {
      const compactChain = path.reason.includes('：') ? `（${path.reason}）` : '';
      return `${path.label}：${path.status}${compactChain}`;
    }
    return `${path.label}：${path.status}（${path.reason}）`;
  };
  const paths = data.paths.map(formatPath);
  const decision = data.decision ? (() => {
    const d = data.decision;
    const cleanReason = d.reason
      ? d.reason.replace(/（([^）]+)）(?=[^）]*$)/u, '，$1').replace(/[（(]([^）)]+)[）)]/gu, '，$1')
      : '';
    const reasonPart = cleanReason && !cleanReason.includes(d.targetCondition) ? `（${cleanReason}）` : '';
    const targetPart = d.status.includes(d.targetCondition) ? '' : `；格神条件${d.targetCondition}`;
    const wealthPart = d.wealthBearing ? `；身承财条件${d.wealthBearing === '满足' ? '满足' : '偏弱待扶'}` : '';
    const breakersPart = d.breakers.map((item) => `${item.label}：${item.status}，救应${item.repairStatus}`).join('；');
    return `普通格局条件模型：${d.status}${reasonPart}${targetPart}${wealthPart}。${breakersPart}\n`;
  })() : '';
  const body = `${gate}\n透干：${visible.join('；')}\n${paths.length ? `制化路径：${paths.join('；')}\n` : ''}${decision}`;
  return includeLimitation ? `${body}${data.limitation}` : body.trimEnd();
}
