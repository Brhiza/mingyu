import { parseQuestionContext, stripNegatedClauses, stripQuestionBackground, type QuestionTopic } from '../question-context';
import { civilYmdFromIso, resolveIsMinor, sanitizeMinorRomanceWording } from '../minor-guard';
import type { SynastryRelationship } from '../focus-presets';
import { CHANNELS, type CenterId } from './constants';
import type { HumanDesignData } from '../human-design';
import { centerName, zhOnly } from './prompt-boundaries';

type FocusTopic = Exclude<QuestionTopic, 'general'>;
type RelContext = 'parentChild' | 'workCollab' | 'romance' | 'general';

function detectHdMinor(data: HumanDesignData, question: string): boolean {
  const refStr = data.input.referenceTime
    ?? (data.transitOverlay.status === 'ok' ? data.transitOverlay.referenceTimeUtc : undefined);
  const refCivil = civilYmdFromIso(refStr, false)
    ?? (data.lifeReturns?.solarReturn?.year ? { year: data.lifeReturns.solarReturn.year, month: 6, day: 15 } : civilYmdFromIso(undefined, true));
  return resolveIsMinor({ births: [data.input.birth, data.input.birth2], ref: refCivil, question });
}

const TOPIC_TITLES: Record<FocusTopic, string> = {
  shiye: '事业',
  caifu: '财富',
  ganqing: '感情',
  guaishen: '健康',
  academic: '学业',
  house: '家宅',
  travel: '出行',
  lost: '失物',
  litigation: '官非',
  family: '家庭',
  social: '人际',
  decision: '抉择',
};

const TOPIC_CENTERS: Record<FocusTopic, readonly CenterId[]> = {
  shiye: ['heart', 'g', 'throat', 'sacral'],
  caifu: ['heart', 'sacral', 'root', 'spleen'],
  ganqing: ['solarPlexus', 'g', 'sacral', 'spleen'],
  guaishen: ['spleen', 'sacral', 'root', 'solarPlexus'],
  academic: ['head', 'ajna', 'throat', 'root'],
  house: ['g', 'spleen', 'sacral', 'solarPlexus'],
  travel: ['spleen', 'g', 'root', 'sacral'],
  lost: ['spleen', 'ajna', 'head', 'g'],
  litigation: ['heart', 'throat', 'solarPlexus', 'ajna'],
  family: ['solarPlexus', 'sacral', 'heart', 'spleen'],
  social: ['throat', 'solarPlexus', 'g', 'heart'],
  decision: ['solarPlexus', 'sacral', 'spleen', 'heart', 'g'],
};

const CENTER_STATE_CUE: Record<CenterId, { def: string; open: string }> = {
  head: { def: '灵感提问稳定', open: '开放头顶易为他人课题反复空转思虑' },
  ajna: { def: '概念推演模式固定', open: '开放逻辑易急于给未明之事下死结论' },
  throat: { def: '显化表达与发声出口稳定', open: '开放喉咙忌抢话刷存在感，宜等回应或邀请再发声' },
  g: { def: '自我认同与方向坐标稳固', open: '开放G中心方向随环境与同行人切换，先择对场域' },
  heart: { def: '意志兑现与价值议价力扎实', open: '开放意志力切忌靠过度承诺证明自身价值' },
  sacral: { def: '持续动能与回应底盘稳厚', open: '开放荐骨忌借他人动能透支，须见好就收及时独处回血' },
  spleen: { def: '当下直觉警觉与存续嗅觉敏锐', open: '开放直觉易因求稳而死抓不健康旧人旧事' },
  solarPlexus: { def: '自带情绪周期波，重大承诺待波平后定', open: '开放情绪易吸收放大他人波动而急于息事宁人' },
  root: { def: '内在抗压推进节律稳定', open: '开放根部易受外部催促而慌忙草率收尾' },
};

function resolveRelContext(topic: QuestionTopic, semantic: string, rel?: SynastryRelationship, isMinor = false): RelContext {
  if (rel === 'children' || rel === 'parents') return 'parentChild';
  if (topic === 'family' && rel !== 'marriage' && rel !== 'inlaws' && /(?:亲子|育儿|孩子|子女|儿子|女儿|父母|长辈|带娃)/.test(semantic)) {
    return 'parentChild';
  }
  if (rel === 'workplace' || rel === 'career' || rel === 'mentor' || topic === 'shiye' || topic === 'caifu' || topic === 'social') {
    return 'workCollab';
  }
  if (!isMinor && (rel === 'marriage' || topic === 'ganqing')) return 'romance';
  return 'general';
}

function formatCenterSlice(centers: readonly CenterId[], definedSet: ReadonlySet<CenterId>): string {
  const defList = centers.filter((c) => definedSet.has(c));
  const openList = centers.filter((c) => !definedSet.has(c));
  const defText = defList.length
    ? `已定义${defList.map((c) => `${centerName(c)}(${CENTER_STATE_CUE[c].def})`).join('、')}`
    : '对应核心中心均未定义';
  const openText = openList.length
    ? `空白受制约防线：${openList.slice(0, 2).map((c) => CENTER_STATE_CUE[c].open).join('；')}`
    : '对应核心中心全数已定义（重在防固执盲区）';
  return `${defText}；${openText}`;
}

function buildSplitBridgeCue(data: HumanDesignData): string {
  const comps = data.definition.components;
  if (comps.length < 2) return `${data.definition.nameZh}（内部能量连通直接，无跨岛等待感）`;
  const compMap = new Map<CenterId, number>();
  comps.forEach((comp, idx) => comp.forEach((c) => compMap.set(c, idx)));
  const natalSet = new Set(data.activatedGates.map((g) => g.gate));
  const singleBridges = CHANNELS.filter((ch) => {
    const i0 = compMap.get(ch.centers[0]);
    const i1 = compMap.get(ch.centers[1]);
    return i0 !== undefined && i1 !== undefined && i0 !== i1 && ch.gates.filter((g) => natalSet.has(g)).length === 1;
  }).map((ch) => `${ch.id}缺${ch.gates.find((g) => !natalSet.has(g))}`);
  return singleBridges.length
    ? `${data.definition.nameZh}（${comps.length}孤岛；单门磁吸桥接点${singleBridges.slice(0, 3).join('、')}，防急于借外力补全而草率承诺）`
    : `${data.definition.nameZh}（${comps.length}孤岛；跨岛无单门桥接，切勿强求即刻融通，宜分块循序运作）`;
}

function buildAuthorityCue(data: HumanDesignData, definedSet: ReadonlySet<CenterId>): string {
  const authName = zhOnly(data.authority.nameZh);
  const strategy = data.type.id === 'manifestingGenerator' && data.authority.id === 'emotional'
    ? '等待回应→穿越情绪波达清晰→行动前告知'
    : data.type.id === 'generator' && data.authority.id === 'emotional'
      ? '等待回应→穿越情绪波达清晰后再投入'
      : zhOnly(data.type.strategyZh);
  const chain = (['solarPlexus', 'sacral', 'spleen', 'heart', 'g'] as const)
    .filter((c) => definedSet.has(c))
    .map(centerName);
  const rankNote = chain.length >= 2
    ? `；唯一主权威为${authName}（顺位${chain.join('>')}，下位中心仅作参考不可越权拍板）`
    : `；唯一内在权威为${authName}（${zhOnly(data.authority.guidanceZh)}）`;
  return `${data.type.nameZh}（策略：${strategy}）${rankNote}`;
}

function formatTransitCue(data: HumanDesignData): string {
  const t = data.transitOverlay;
  if (t.status !== 'ok') return '过境参考时刻超出星历范围';
  const em = t.electromagneticChannels.map((c) => `${c.id}${c.nameZh}`).slice(0, 2);
  const newCenters = t.transitingDefinedCenters.map(centerName);
  if (!em.length && !newCenters.length) return '流日过境暂未电磁接通新通道或新中心，守本命策略即可';
  return `流日过境${em.length ? `电磁接通${em.join('、')}` : '牵动能量'}${newCenters.length ? `（暂亮${newCenters.join('、')}，谨记属流日暂态非本命固有）` : ''}`;
}

function formatCompositeFocus(data: HumanDesignData, topic: QuestionTopic, question: string, rel?: SynastryRelationship, isMinor = false): string {
  const c = data.composite;
  if (!c) return '';
  const ctx = resolveRelContext(topic, question, rel, isMinor);
  const { electromagnetic: em, companionship: comp, dominance: dom, compromise: cmp } = c.channels;
  const compLabel = ctx === 'parentChild' || ctx === 'workCollab' || isMinor ? '同频共鸣' : '伴侣共鸣';
  const chSummary = [
    em.length ? `电磁吸引${em.length}条(${em.slice(0, 2).map((x) => x.id).join('、')})` : '',
    comp.length ? `${compLabel}${comp.length}条` : '',
    dom.length ? `主导牵引${dom.length}条` : '',
    cmp.length ? `妥协磨合${cmp.length}条(${cmp.slice(0, 2).map((x) => x.id).join('、')})` : '',
  ].filter(Boolean).join('，') || '四类通道均无直接叠加（各自保持独立空间）';
  const relRule = ctx === 'parentChild'
    ? '亲子合图严守长幼界限：妥协/主导通道勿化作单向压制，新点亮中心留足孩子自主呼吸空间'
    : ctx === 'workCollab'
      ? '职场合作分工：借电磁吸引互补短板、以同频共鸣对齐目标，妥协/主导通道须明晰权责拍板人'
      : ctx === 'romance'
        ? '亲密合图磨合：电磁吸引带来火花，妥协通道易现单向将就，宜各自依自身权威与策略决定相处节奏'
        : '双人合图重在区分新点亮中心之合场效应与各自本命机械差异';
  const newly = c.newlyDefinedCenters.length ? `合图新点亮${c.newlyDefinedCenters.map(centerName).join('、')}` : '无新点亮中心';
  return `${c.centerRatioLabelZh}（${newly}）；${chSummary}。${relRule}`;
}

/** 生成人类图 12 类占事专轴与双人合图转译区块；单盘通用或空问题返回空串（合图含泛问兜底）。 */
export function buildHumanDesignTopicFocusBlock(data: HumanDesignData, question: string): string {
  const trimmed = question.trim();
  if (!trimmed) return '';
  const ctx = parseQuestionContext(trimmed);
  const isSynastry = data.mode === 'synastry' && Boolean(data.composite);
  if (ctx.inferredTopic === 'general' && !isSynastry) return '';
  const semantic = stripNegatedClauses(stripQuestionBackground(trimmed));
  const isMinor = detectHdMinor(data, trimmed);

  const definedSet = new Set<CenterId>(data.definedCenters);
  const authCue = buildAuthorityCue(data, definedSet);
  const defCue = buildSplitBridgeCue(data);
  const transitCue = formatTransitCue(data);
  const titleLabel = ctx.inferredTopic === 'general'
    ? '双人合图'
    : (isMinor && ctx.inferredTopic === 'ganqing' ? '同伴人际' : TOPIC_TITLES[ctx.inferredTopic as FocusTopic]);

  if (isSynastry && data.composite) {
    const compText = formatCompositeFocus(data, ctx.inferredTopic, semantic, ctx.synastryRelationship, isMinor);
    const line2 = `${data.composite.person1Name}（${authCue}）× ${data.composite.person2Name}（${data.composite.person2.type.nameZh}·${zhOnly(data.composite.person2.authority.nameZh)}）。`;
    const line3 = `合图格局${compText}；${transitCue}。`;
    const block = [`【人类图占事专轴·${titleLabel}】`, line2, line3].join('\n');
    return isMinor ? sanitizeMinorRomanceWording(block) : block;
  }

  const topic = ctx.inferredTopic as FocusTopic;
  const centerCue = formatCenterSlice(TOPIC_CENTERS[topic], definedSet);

  let line2 = '';
  let line3 = '';

  switch (topic) {
    case 'shiye':
      line2 = `事业推进依${authCue}；${defCue}。`;
      line3 = `事业关键中心（意志力/G/喉咙/荐骨）：${centerCue}；${transitCue}。`;
      break;
    case 'caifu':
      line2 = `财富与资源决策依${authCue}；${definedSet.has('heart') ? '意志力已定义具主动议价兑现底气' : '开放意志力切忌为证明价值而硬扛垫资或乱立承诺'}。`;
      line3 = `资源中心（意志力/荐骨/根部/直觉）：${centerCue}；${transitCue}。`;
      break;
    case 'ganqing':
      line2 = isMinor
        ? `同伴人际交互依${authCue}；${definedSet.has('solarPlexus') ? '情绪波须待平复后再作人际承诺' : '开放情绪防吸纳他人波动而过度迎合'}。`
        : `亲密关系交互依${authCue}；${definedSet.has('solarPlexus') ? '情绪波须待澄清后再定关系承诺' : '开放情绪防吸纳对方波动而过度迎合'}。`;
      line3 = `情感中心（情绪/G/荐骨/直觉）：${centerCue}；${transitCue}。`;
      break;
    case 'guaishen':
      line2 = `人类图能量节律参考（非医疗诊断）：${authCue}；${definedSet.has('sacral') ? '荐骨已定义须凭真心回应做耗能之事并留足睡眠' : '开放荐骨非持续体力型，务必在疲惫前主动收工休息'}。`;
      line3 = `身心中心（直觉/荐骨/根部/情绪）：${centerCue}；${transitCue}。`;
      break;
    case 'academic':
      line2 = `治学专注策略依${authCue}；${definedSet.has('ajna') ? '逻辑已定义利于固定框架深研' : '开放头顶/逻辑利多视角吸收，勿强迫一时想通'}。`;
      line3 = `心智中心（头顶/逻辑/喉咙/根部）：${centerCue}；${transitCue}。`;
      break;
    case 'house':
      line2 = `居所场域适配依${authCue}；${definedSet.has('g') ? 'G中心已定义对环境自带稳定坐标' : '开放G中心受环境氛围牵引极深，选址重在实地体感是否松弛归位'}。`;
      line3 = `居处中心（G/直觉/荐骨/情绪）：${centerCue}；${transitCue}。`;
      break;
    case 'travel':
      line2 = `出行节奏把握依${authCue}；${definedSet.has('spleen') ? '直觉中心敏锐可即刻察觉环境安全与变动信号' : '开放直觉与根部勿因急赶而忽略行程风险提示'}。`;
      line3 = `行止中心（直觉/G/根部/荐骨）：${centerCue}；${transitCue}。`;
      break;
    case 'lost':
      line2 = `寻物线索回溯依${authCue}；头脑勿强行瞎猜，交由直觉与身体在场域中的第一反应指引方向。`;
      line3 = `觉察中心（直觉/逻辑/头顶/G）：${centerCue}；${transitCue}。`;
      break;
    case 'litigation':
      line2 = `争端交涉定调依${authCue}；${definedSet.has('throat') ? '喉咙已定义利稳定陈词立界' : '开放喉咙切忌争先抢话辩解，待对方问及或授权再发声'}。`;
      line3 = `交涉中心（意志力/喉咙/情绪/逻辑）：${centerCue}；${transitCue}。`;
      break;
    case 'family':
      line2 = `家庭相处（严守长幼与个体边界）依${authCue}；${defCue}。`;
      line3 = `家庭核心中心（情绪/荐骨/意志力/直觉）：${centerCue}；${transitCue}。`;
      break;
    case 'social':
      line2 = `人际对接策略依${authCue}；${defCue}。`;
      line3 = `社交中心（喉咙/情绪/G/意志力）：${centerCue}；${transitCue}。`;
      break;
    case 'decision':
      line2 = `机械决策总纲：${authCue}；${defCue}。`;
      line3 = `权威与动力中心：${centerCue}（头脑仅作整理信息之用，严禁越过主权威拍板）；${transitCue}。`;
      break;
  }

  const block = [`【人类图占事专轴·${titleLabel}】`, line2, line3].join('\n');
  return isMinor ? sanitizeMinorRomanceWording(block) : block;
}
