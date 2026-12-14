import { isGenericOverviewOnly, parseQuestionContext, stripNegatedClauses, stripQuestionBackground } from '../question-context';
import type { MagneticChainRelations } from '../number-energy';

export interface NumberEnergyFocusData {
  input: { value: string; purpose: 'phone' | 'plate' | 'general' };
  energySequence: string;
  primaryIndex: number;
  primaryNumerology: { level: string; keywords: string };
  energyPairs: Array<{
    pair: string;
    span: string;
    name: string;
    nature: '助益' | '守成' | '考验';
    modifiers: Array<{ digit: 0 | 5; effect: '隐藏' | '增强' }>;
  }>;
  modifiers: Array<{
    digit: 0 | 5;
    placement: string;
    effect: '隐藏' | '增强';
    relatedPair: { pair: string; span: string; name: string } | null;
  }>;
}

type ThemeKey = 'wealth' | 'career' | 'relationship' | 'travel' | 'health' | 'house' | 'academic' | 'social' | 'litigation' | 'decision';

interface ThemeRule {
  title: string;
  focusStars: readonly string[];
  riskStars: readonly string[];
  starRole: string;
  riskRole: string;
  boundary?: string;
}

const THEME_RULES: Record<ThemeKey, ThemeRule> = {
  wealth: {
    title: '求财',
    focusStars: ['天医', '延年', '生气'],
    riskStars: ['绝命', '五鬼'],
    starRole: '天医主正财资源、延年主守财理财、生气主贵人财路',
    riskRole: '绝命主冲动破耗漏财、五鬼主暗耗变动',
  },
  career: {
    title: '事业',
    focusStars: ['延年', '生气', '天医'],
    riskStars: ['五鬼', '绝命', '祸害'],
    starRole: '延年主专业统筹抗压、生气主贵人开拓、天医主成果落袋',
    riskRole: '五鬼主变动起伏、绝命主激进冒进、祸害主口舌消耗',
  },
  relationship: {
    title: '感情',
    focusStars: ['天医', '延年', '生气'],
    riskStars: ['六煞', '五鬼', '绝命'],
    starRole: '天医主正缘融洽、延年主责任稳固、生气主沟通亲和',
    riskRole: '六煞主情绪敏感与人际桃花波折、五鬼/绝命主聚散起伏',
  },
  travel: {
    title: '出行车牌',
    focusStars: ['天医', '延年', '生气', '伏位'],
    riskStars: ['绝命', '五鬼'],
    starRole: '天医/生气/延年承接制化可稳节奏，伏位主平稳守成',
    riskRole: '连续绝命、五鬼无制化段易现急躁冲动与突发行车干扰',
  },
  health: {
    title: '健康',
    focusStars: ['天医', '生气', '延年'],
    riskStars: ['祸害', '五鬼'],
    starRole: '天医主休养复元气韵、生气主疏朗舒缓、延年主作息自律',
    riskRole: '连续祸害、五鬼无制化段易现劳神口舌与作息失衡倾向',
    boundary: '（注：数字能量属民俗取象参考，不构成医疗诊断或健康评估依据）',
  },
  house: {
    title: '家宅门牌',
    focusStars: ['天医', '延年', '生气', '伏位'],
    riskStars: ['六煞', '五鬼', '祸害'],
    starRole: '天医/延年/生气/伏位利于居处和顺安稳',
    riskRole: '六煞/五鬼/祸害未制化段主邻里口舌或情绪烦扰',
  },
  academic: {
    title: '学业',
    focusStars: ['生气', '延年', '天医'],
    riskStars: ['六煞', '五鬼'],
    starRole: '生气启悟思维、延年专注入定、天医利考运成果',
    riskRole: '六煞易分心情绪波动、五鬼易思绪跳脱',
  },
  social: {
    title: '人际决策',
    focusStars: ['生气', '延年', '天医'],
    riskStars: ['祸害', '六煞', '绝命'],
    starRole: '生气拓人脉、延年立信用、天医促互利',
    riskRole: '祸害易口舌是非、六煞易牵绊纠结、绝命易决断过刚',
  },
  litigation: {
    title: '官非文书',
    focusStars: ['延年', '天医', '伏位'],
    riskStars: ['绝命', '祸害', '五鬼'],
    starRole: '延年主法理定力、天医利调解收官、伏位宜稳守证据',
    riskRole: '绝命主官讼对立、祸害主口舌争讼、五鬼防突生枝节',
  },
  decision: {
    title: '抉择止损',
    focusStars: ['延年', '生气', '伏位'],
    riskStars: ['绝命', '五鬼', '六煞'],
    starRole: '延年助理性定夺、生气开新机、伏位利审慎观望',
    riskRole: '绝命易冲动冒进、五鬼易反复摇摆、六煞易瞻前顾后',
  },
};

function detectCarrier(question: string, purpose: NumberEnergyFocusData['input']['purpose']): string {
  if (/银行卡|储蓄卡|收款|卡号/u.test(question)) return '银行卡';
  if (/工号|员工号/u.test(question)) return '工号';
  if (/门牌|房号|楼层|住宅/u.test(question)) return '门牌';
  if (/车牌/u.test(question) || purpose === 'plate') return '车牌';
  if (/手机/u.test(question) || purpose === 'phone') return '手机号';
  return '号码';
}

function detectTheme(rawQuestion: string, semantic: string): ThemeKey | undefined {
  const ctx = parseQuestionContext(rawQuestion);
  if (ctx.inferredTopic === 'caifu' || /求财|财运|守财|漏财|破财|发财|赚钱|进账|银行卡|收款|资金|理财/u.test(semantic)) return 'wealth';
  if (ctx.inferredTopic === 'travel' || /车牌|出行|开车|驾驶|自驾|交通|路途|行车|上路/u.test(semantic)) return 'travel';
  if (ctx.inferredTopic === 'guaishen' || /健康|身体|养生|睡眠|调养|疾厄|体弱/u.test(semantic)) return 'health';
  if (ctx.inferredTopic === 'ganqing' || /感情|婚恋|婚姻|恋爱|桃花|配偶|夫妻|异性|脱单/u.test(semantic)) return 'relationship';
  if (ctx.inferredTopic === 'shiye' || /事业|工作|职场|工号|升职|创业|业务|商务|谈单|晋升/u.test(semantic)) return 'career';
  if (ctx.inferredTopic === 'house' || /门牌|房号|家宅|居住|搬家|租房/u.test(semantic)) return 'house';
  if (ctx.inferredTopic === 'academic' || /学业|学习|考试|升学|考证/u.test(semantic)) return 'academic';
  if (ctx.inferredTopic === 'litigation') return 'litigation';
  if (ctx.inferredTopic === 'decision') return 'decision';
  if (ctx.inferredTopic === 'social') return 'social';
  return undefined;
}

function formatStarHits(
  pairs: NumberEnergyFocusData['energyPairs'],
  stars: readonly string[],
): string {
  const grouped = stars
    .map((star) => {
      const spans = pairs.filter((p) => p.name === star).map((p) => p.span);
      return spans.length ? `${star}(${spans.join('、')})` : '';
    })
    .filter(Boolean);
  return grouped.join('、') || '未见对应星象';
}

/** 结合问句主题与号码用途生成【数能占事专轴】；空问句或纯通用泛问返回空串。 */
export function buildNumberEnergyTopicFocus(
  data: NumberEnergyFocusData,
  chainRel: MagneticChainRelations,
  question: string,
): string {
  const q = question.trim();
  if (!q) return '';
  const baseQ = stripQuestionBackground(q);
  const semantic = stripNegatedClauses(baseQ);
  if (!semantic.trim() || isGenericOverviewOnly(semantic)) return '';
  const themeKey = detectTheme(q, semantic);
  if (!themeKey) return '';

  const rule = THEME_RULES[themeKey];
  const carrier = detectCarrier(semantic, data.input.purpose);
  if (data.energyPairs.length === 0) {
    return `【数能占事专轴·${rule.title}】\n${carrier}有效卦数不足，未形成八星配对；仅见80数理主数${data.primaryIndex}（${data.primaryNumerology.level}），难以按八星制化展开专轴判定。${rule.boundary ?? ''}`;
  }

  const focusHits = formatStarHits(data.energyPairs.filter(pair => pair.nature === '助益'), rule.focusStars);
  const steady = data.energyPairs.filter(pair => pair.nature === '守成' && rule.focusStars.includes(pair.name));
  const steadyNote = steady.length ? `，守成命中 ${formatStarHits(steady, rule.focusStars)}` : '';
  const riskHits = formatStarHits(data.energyPairs, rule.riskStars);

  const relevantLinks = chainRel.remedyLinks.filter((link) =>
    rule.focusStars.some((s) => link.pattern.includes(s)) || rule.riskStars.some((s) => link.pattern.includes(s)),
  );
  const linksToShow = relevantLinks.length ? relevantLinks : chainRel.remedyLinks;
  const remedyText = linksToShow.length
    ? `制化链：${linksToShow.map((l) => `${l.pattern}[${l.spans}]`).join('；')}`
    : '制化链：未命中指定的制化组合';

  const keyRiskSegs = chainRel.unrescuedRiskSegments.filter((seg) =>
    seg.stars.some((s) => rule.riskStars.includes(s)),
  );
  const segsToShow = keyRiskSegs.length ? keyRiskSegs : chainRel.unrescuedRiskSegments;
  const riskSegText = segsToShow.length
    ? `未解连续风险段：${segsToShow.map((seg) => `第${seg.startIndex}–${seg.endIndex}组(${seg.spans.join('→')}·${seg.stars.join('→')})`).join('；')}`
    : '未解连续风险段：未见连续考验后缺少助益星衔接的段落（伏位可跨）';

  const embeddedZero = data.energyPairs.filter((p) => p.modifiers.some((m) => m.digit === 0)).map((p) => `${p.span}(${p.name})`);
  const embeddedFive = data.energyPairs.filter((p) => p.modifiers.some((m) => m.digit === 5)).map((p) => `${p.span}(${p.name})`);
  const tailEffect = data.energySequence.endsWith('0')
    ? '尾数0收口（末位隐化/能量易散）'
    : data.energySequence.endsWith('5')
      ? '尾数5收口（末位凸显/外显强化）'
      : '尾数非0/5收口';
  const modEffects = [
    embeddedZero.length ? `夹0隐藏：${embeddedZero.join('、')}` : '',
    embeddedFive.length ? `夹5增强：${embeddedFive.join('、')}` : '',
    tailEffect,
  ].filter(Boolean).join('；');

  const line1 = `${carrier}「${rule.title}」定位（${rule.starRole}；防${rule.riskRole}）：助益命中 ${focusHits}${steadyNote}，考验命中 ${riskHits}；80数理主数${data.primaryIndex}（${data.primaryNumerology.level}）。`;
  const line2 = `${remedyText}；${riskSegText}；0/5效应：${modEffects}。${rule.boundary ?? ''}`;

  return [`【数能占事专轴·${rule.title}】`, line1, line2].join('\n');
}
