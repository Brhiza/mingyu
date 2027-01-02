import { numberEvidence } from './school-algorithms/oracle-evidence';
import { lookupStarTier, magneticPositionRule, magneticPositionScore, type MagneticStarTier } from './number-energy/weights';
import tables from './data/number-energy.json';
import { normalizeNumberEnergyInput, validateNumberEnergyInput } from '../core/number-energy-input';
import { promptInlineValue } from '../prompt/prompt-question';
import { createPromptDocument, documentPrompt, promptSectionsFromCopy } from '../prompt/prompt-document';
import type { z } from 'zod';
import type { numberEnergyInput } from '../schemas/index';
import { inputError } from '../core/domain-error-base';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import { bazhaiPalaces } from './bazhai/palaces';
import { trigrams } from './trigrams';
import numerology from './number-numerology.json';
import { digestNumberEnergy } from './situation-digest/naming';
import { buildNumberEnergyTopicFocus } from './number-energy/topic-focus';

type Input = z.infer<typeof numberEnergyInput>;
type Source = Pick<Input, 'value' | 'purpose' | 'prompt'>;
const gua: Record<string, string> = tables.gua;
const definitions: Record<string, { nature: '助益' | '守成' | '考验'; star: string; keywords: string[]; meaning: string }> = tables.definitions as typeof definitions;
const tradition = tables.tradition;
const labels = tables.labels;
const reduce = (value: bigint) => Number(value % 80n) || 80;

export function numberEnergyPair(left: string, right: string) {
  const fromGua = gua[left], toGua = gua[right];
  if (!fromGua || !toGua) throw new Error('八星卦数须为 1、2、3、4、6、7、8、9。');
  const trigram = (digit: string, name: string) => {
    const item = Object.values(trigrams).find((value) => value.name === name)!;
    return { digit: Number(digit), name, symbol: item.symbol, element: item.element, lines: [...item.lines] };
  };
  const from = trigram(left, fromGua), to = trigram(right, toGua), name = bazhaiPalaces(fromGua).find((item) => item.gua === toGua)!.label;
  const definition = definitions[name];
  if (!definition) throw new Error('八宅卦变缺少对应的八星资料。');
  const changedLines = from.lines.flatMap((line, index) => line === to.lines[index] ? [] : [index + 1]);
  const changedLineText = changedLines.length ? `${changedLines.map((line) => ['下爻', '中爻', '上爻'][line - 1]).join('、')}变化` : '三爻相同';
  return { from, to, name, starName: definition.star, changedLines, changedLineText,
    explanation: `${left}为${from.name}${from.symbol}，${right}为${to.name}${to.symbol}；${changedLineText}，大游年对应${name}、${definition.star}。` };
}

function calculateBase(source: Source) {
  const purpose = source.purpose ?? 'general', input = { value: source.value, purpose, ...(source.prompt ? { prompt: source.prompt } : {}) };
  const normalized = normalizeNumberEnergyInput(source.value);
  const error = validateNumberEnergyInput(normalized);
  if (error) throw inputError(error, 'value');
  const chars = [...normalized], digits = chars.filter((char) => /[0-9]/.test(char)), letters = chars.filter((char) => /[A-Z]/.test(char));
  const alphanumeric = chars.filter((char) => /[0-9A-Z]/.test(char)).join('');
  const excludedCharacters = [...new Set(chars.filter((char) => !/[0-9A-Z·.()]/.test(char)))];
  const digitSum = digits.reduce((total, digit) => total + Number(digit), 0), alphanumericSum = digitSum + letters.reduce((total, letter) => total + letter.charCodeAt(0) - 64, 0);
  const primaryIndex = purpose === 'plate' ? reduce(BigInt(alphanumericSum)) : reduce(digits.length ? BigInt(digits.join('')) : BigInt(alphanumericSum)), sumIndex = reduce(BigInt(alphanumericSum));
  const letterConversions: Array<{ letter: string; value: number; digits: string }> = [], sequence: Array<{ digit: number; source: string; sourceIndex: number; energyIndex: number }> = [];
  for (const [sourceIndex, char] of [...alphanumeric].entries()) {
    const converted = /[A-Z]/.test(char) ? String(char.charCodeAt(0) - 64) : char;
    if (/[A-Z]/.test(char)) letterConversions.push({ letter: char, value: Number(converted), digits: converted });
    for (const digit of converted) sequence.push({ digit: Number(digit), source: char, sourceIndex, energyIndex: sequence.length });
  }
  const pairs: Array<{
    pair: string; span: string; start: number; end: number; sourceText: string; sourceStart: number; sourceEnd: number;
    name: string; nature: '助益' | '守成' | '考验'; keywords: string[]; meaning: string;
    tier: MagneticStarTier | null; tierLabel: string | null;
    inheritedFrom: { pair: string; name: string; nature: '助益' | '守成' | '考验'; tier: MagneticStarTier | null; tierLabel: string | null } | null;
    trigramEvidence: ReturnType<typeof numberEnergyPair>; modifiers: Array<{ digit: 0 | 5; effect: '隐藏' | '增强' }>;
  }> = [];
  let previous: typeof sequence[number] | undefined;
  let lastNonFuwei: { pair: string; name: string; nature: '助益' | '守成' | '考验'; tier: MagneticStarTier | null; tierLabel: string | null } | null = null;
  for (const item of sequence) {
    if (item.digit === 0 || item.digit === 5) continue;
    if (previous) {
      const pair = `${previous.digit}${item.digit}`, trigramEvidence = numberEnergyPair(String(previous.digit), String(item.digit)), info = definitions[trigramEvidence.name];
      const tierInfo = lookupStarTier(pair);
      const modifiers = sequence.slice(previous.energyIndex + 1, item.energyIndex).map((value) => ({ digit: value.digit as 0 | 5, effect: value.digit === 0 ? '隐藏' as const : '增强' as const }));
      const inheritedFrom = trigramEvidence.name === '伏位' ? (lastNonFuwei ? { ...lastNonFuwei } : null) : null;
      pairs.push({ pair, span: sequence.slice(previous.energyIndex, item.energyIndex + 1).map((value) => value.digit).join(''), start: previous.energyIndex, end: item.energyIndex,
        sourceText: alphanumeric.slice(previous.sourceIndex, item.sourceIndex + 1), sourceStart: previous.sourceIndex, sourceEnd: item.sourceIndex,
        name: trigramEvidence.name, nature: info.nature, keywords: [...info.keywords], meaning: info.meaning,
        tier: tierInfo?.tier ?? null, tierLabel: tierInfo?.tierLabel ?? null, inheritedFrom, trigramEvidence, modifiers });
      if (trigramEvidence.name !== '伏位') {
        lastNonFuwei = { pair, name: trigramEvidence.name, nature: info.nature, tier: tierInfo?.tier ?? null, tierLabel: tierInfo?.tierLabel ?? null };
      }
    }
    previous = item;
  }
  const pairByIndex = new Map<number, typeof pairs[number]>();
  for (const pair of pairs) {
    for (let i = pair.start + 1; i < pair.end; i++) pairByIndex.set(i, pair);
  }
  const firstEffective = sequence.findIndex(item => item.digit !== 0 && item.digit !== 5);
  const modifiers = sequence.filter((item) => item.digit === 0 || item.digit === 5).map((item) => {
    const pair = pairByIndex.get(item.energyIndex);
    const left = firstEffective >= 0 && firstEffective < item.energyIndex;
    const right = previous && previous.energyIndex > item.energyIndex;
    const placement = pair ? '组内' : left ? '尾部' : right ? '头部' : '独立', effect = item.digit === 0 ? '隐藏' as const : '增强' as const;
    const adjacentRef = !pair && pairs.length
      ? (placement === '头部' ? pairs[0] : placement === '尾部' ? pairs.at(-1) : undefined)
      : undefined;
    const adjacentPair = adjacentRef
      ? { pair: adjacentRef.pair, span: adjacentRef.span, name: adjacentRef.name, nature: adjacentRef.nature, start: adjacentRef.start, end: adjacentRef.end }
      : null;
    return { digit: item.digit as 0 | 5, position: item.energyIndex, effect, placement,
      relatedPair: pair ? { pair: pair.pair, span: pair.span, name: pair.name, start: pair.start, end: pair.end } : null,
      adjacentPair,
      meaning: pair
        ? `${pair.span} 取 ${pair.pair}，对应${pair.name}；按夹数口径，${item.digit}取${effect}象意。`
        : adjacentPair
          ? `${placement}位置，邻接${adjacentPair.span}（${adjacentPair.name}·${adjacentPair.nature}），保留${item.digit}的${placement}${effect}象意供整体阅读。`
          : `${placement}位置，两端有效数字不足，保留${item.digit}的位置供整体阅读。` };
  });
  const order = ['天医', '生气', '延年', '伏位', '绝命', '五鬼', '六煞', '祸害'];
  const distribution = order.map((name) => ({ name, nature: definitions[name].nature, count: pairs.filter((pair) => pair.name === name).length, keywords: [...definitions[name].keywords] })).filter((item) => item.count > 0);
  const maxCount = Math.max(0, ...distribution.map((item) => item.count));
  const segments: Array<{ name: string; nature: typeof pairs[number]['nature']; start: number; end: number; pairCount: number; span: string }> = [];
  for (const pair of pairs) {
    const last = segments.at(-1);
    if (last?.name === pair.name) { last.end = pair.end; last.pairCount++; last.span = sequence.slice(last.start, last.end + 1).map((item) => item.digit).join(''); }
    else segments.push({ name: pair.name, nature: pair.nature, start: pair.start, end: pair.end, pairCount: 1, span: pair.span });
  }
  return { input, normalized, alphanumeric, excludedCharacters, digitCount: digits.length, letterCount: letters.length, digitSum, alphanumericSum,
    oddCount: digits.filter((digit) => Number(digit) % 2 === 1).length, evenCount: digits.filter((digit) => Number(digit) % 2 === 0).length,
    repeatedGroups: alphanumeric.match(/(.)\1+/g) ?? [], primaryIndex, primaryNumerology: structuredClone(numerology[primaryIndex - 1]), sumIndex, sumNumerology: structuredClone(numerology[sumIndex - 1]),
    formula: purpose === 'plate' ? '数字按原值、字母按 A=1 至 Z=26 相加，再按 80 循环取数。' : digits.length ? '提取全部数字组成整数，再按 80 循环取数；整除时取 80。' : '数字与字母序号相加，再按 80 循环取数；整除时取 80。',
    tradition: { ...tradition }, letterConversions, energySequence: sequence.map((item) => item.digit).join(''), energyPairs: pairs, modifiers, magneticDistribution: distribution, magneticSegments: segments,
    dominantFields: maxCount > 1 ? distribution.filter((item) => item.count === maxCount).map((item) => item.name) : [],
    magneticSummary: { pairCount: pairs.length, supportiveCount: pairs.filter((item) => item.nature === '助益').length, steadyCount: pairs.filter((item) => item.nature === '守成').length, challengingCount: pairs.filter((item) => item.nature === '考验').length },
    limitation: '八星与数理为民俗取象；号码频次不证明现实效果、个人经历或事件结果。数理资料和古籍来源仍需独立核验。' };
}
type BaseData = ReturnType<typeof calculateBase>;
function calculateData(source: Source) {
  const data = calculateBase(source);
  return { ...data, magneticChain: analyzeMagneticChainRelations(data) };
}
export type NumberEnergyData = ReturnType<typeof calculateData>;
type Data = NumberEnergyData;

export interface MagneticRemedyLink {
  startIndex: number;
  endIndex: number;
  pattern: string;
  spans: string;
  effect: string;
}

export interface MagneticUnrescuedRiskSegment {
  startIndex: number;
  endIndex: number;
  length: number;
  stars: string[];
  spans: string[];
  tailReason: string;
}

export interface MagneticChainRelations {
  totalPairs: number;
  supportiveCount: number;
  steadyCount: number;
  challengingCount: number;
  supportiveRatio: number;
  steadyRatio: number;
  challengingRatio: number;
  positionWeightedScore: number | null;
  tailVerdict: string;
  remedyLinks: MagneticRemedyLink[];
  unrescuedRiskSegments: MagneticUnrescuedRiskSegment[];
}

export function analyzeMagneticChainRelations(data: BaseData): MagneticChainRelations {
  const pairs = data.energyPairs;
  const totalPairs = data.magneticSummary.pairCount;
  const supportiveCount = data.magneticSummary.supportiveCount;
  const steadyCount = data.magneticSummary.steadyCount;
  const challengingCount = data.magneticSummary.challengingCount;
  const pct = (count: number) => (totalPairs > 0 ? Math.round((count / totalPairs) * 1000) / 10 : 0);

  const remedyLinks: MagneticRemedyLink[] = [];
  const bridgeNote = (modifiers: ReadonlyArray<{ digit: 0 | 5 }>) => {
    const zero = modifiers.some((m) => m.digit === 0) ? '（承接位含 0 隐藏，实效偏向隐性或偏弱）' : '';
    const five = modifiers.some((m) => m.digit === 5) ? '（承接位含 5 凸显，转换势能更显）' : '';
    return `${zero}${five}`;
  };
  const directRemedyRules: ReadonlyArray<{ from: string; to: string; effect: string }> = [
    { from: '绝命', to: '天医', effect: '天医承接绝命，化决断投入为成果资源' },
    { from: '绝命', to: '生气', effect: '生气缓和绝命起伏，转入外部协作机会' },
    { from: '五鬼', to: '生气', effect: '生气疏导五鬼变动，转为灵活机会' },
    { from: '五鬼', to: '天医', effect: '天医承接五鬼思维变化，转为实际成果' },
    { from: '五鬼', to: '延年', effect: '延年定力约束五鬼起伏，强化执行落地' },
    { from: '六煞', to: '延年', effect: '延年责任定力收束六煞人际情绪' },
    { from: '六煞', to: '生气', effect: '生气开放气场缓和六煞情绪牵绊' },
    { from: '祸害', to: '生气', effect: '生气缓和祸害口舌压力，转为协商沟通' },
    { from: '祸害', to: '延年', effect: '延年专业执行收束祸害表达消耗' },
  ];
  for (let i = 0; i < pairs.length - 1; i++) {
    const cur = pairs[i];
    const next = pairs[i + 1];
    const afterNext = pairs[i + 2];
    const modNote = bridgeNote(next.modifiers);
    if (cur.name === '五鬼' && next.name === '生气' && (afterNext?.name === '天医' || afterNext?.name === '延年')) {
      const chainNote = bridgeNote([...next.modifiers, ...afterNext.modifiers]);
      remedyLinks.push({ startIndex: i + 1, endIndex: i + 3, pattern: `五鬼→生气→${afterNext.name}`, spans: `${cur.span}→${next.span}→${afterNext.span}`, effect: `生气通关五鬼变动并落位${afterNext.name}${chainNote}` });
    } else if (cur.nature === '考验' && next.name === '伏位') {
      let k = i + 1;
      while (k < pairs.length && pairs[k].name === '伏位') k++;
      const target = pairs[k];
      const rule = target ? directRemedyRules.find((r) => r.from === cur.name && r.to === target.name) : undefined;
      if (rule && target) {
        const bridgePairs = pairs.slice(i + 1, k);
        const chainNote = bridgeNote([...bridgePairs.flatMap((p) => p.modifiers), ...target.modifiers]);
        const bridgeLabel = bridgePairs.length > 1 ? `伏位(×${bridgePairs.length})` : '伏位';
        const spanChain = [cur.span, ...bridgePairs.map((p) => p.span), target.span].join('→');
        remedyLinks.push({ startIndex: i + 1, endIndex: k + 1, pattern: `${cur.name}→${bridgeLabel}→${target.name}`, spans: spanChain, effect: `经伏位蓄势延续后，${rule.effect}${chainNote}` });
      }
    } else {
      const rule = directRemedyRules.find((r) => r.from === cur.name && r.to === next.name);
      if (rule) {
        remedyLinks.push({ startIndex: i + 1, endIndex: i + 2, pattern: `${cur.name}→${next.name}`, spans: `${cur.span}→${next.span}`, effect: `${rule.effect}${modNote}` });
      }
      if (cur.name === '绝命' && next.name === '天医' && afterNext?.name === '延年') {
        const chainNote = bridgeNote([...next.modifiers, ...afterNext.modifiers]);
        remedyLinks.push({ startIndex: i + 1, endIndex: i + 3, pattern: '绝命→天医→延年', spans: `${cur.span}→${next.span}→${afterNext.span}`, effect: `天医承接绝命并用延年守成，破局得财后稳住成果${chainNote}` });
      } else if (cur.name === '祸害' && next.name === '生气' && afterNext?.name === '延年') {
        const chainNote = bridgeNote([...next.modifiers, ...afterNext.modifiers]);
        remedyLinks.push({ startIndex: i + 1, endIndex: i + 3, pattern: '祸害→生气→延年', spans: `${cur.span}→${next.span}→${afterNext.span}`, effect: `生气缓和祸害口舌并由延年落地执行${chainNote}` });
      } else if (cur.name === '六煞' && next.name === '生气' && afterNext?.name === '延年') {
        const chainNote = bridgeNote([...next.modifiers, ...afterNext.modifiers]);
        remedyLinks.push({ startIndex: i + 1, endIndex: i + 3, pattern: '六煞→生气→延年', spans: `${cur.span}→${next.span}→${afterNext.span}`, effect: `生气疏导六煞情绪并由延年定力收束${chainNote}` });
      }
    }
  }

  const unrescuedRiskSegments: MagneticUnrescuedRiskSegment[] = [];
  let idx = 0;
  while (idx < pairs.length) {
    if (pairs[idx].nature !== '考验') {
      idx++;
      continue;
    }
    const start = idx;
    while (idx < pairs.length && pairs[idx].nature === '考验') idx++;
    const end = idx - 1;
    const length = end - start + 1;
    if (length >= 2) {
      let afterIdx = end + 1;
      while (afterIdx < pairs.length && pairs[afterIdx].name === '伏位') afterIdx++;
      const nextEffective = pairs[afterIdx];
      const nextAfter = pairs[end + 1];
      if (!nextEffective || nextEffective.nature !== '助益') {
        unrescuedRiskSegments.push({
          startIndex: start + 1,
          endIndex: end + 1,
          length,
          stars: pairs.slice(start, end + 1).map((item) => item.name),
          spans: pairs.slice(start, end + 1).map((item) => item.span),
          tailReason: nextAfter
            ? `后接${nextAfter.name}（${nextAfter.nature}），无助益星直接衔接`
            : '落于序列末尾，无助益星衔接',
        });
      }
    }
  }

  const tailMod = data.modifiers.at(-1);
  const positionWeightedScore = magneticPositionScore(pairs, tailMod?.placement === '尾部' ? tailMod.digit : undefined);
  const tailStar = pairs.at(-1);
  const tailModTag = tailMod?.placement === '尾部'
    ? (tailMod.digit === 0 ? (tailStar?.nature === '考验' ? '（尾0暗耗/负权加重）' : '（尾0隐化/泄气）') : '（尾5凸显）')
    : '';
  const tailVerdict = tailStar
    ? `尾组${tailStar.span}落${tailStar.name}(${tailStar.nature})${tailModTag}`
    : '';

  return {
    totalPairs,
    supportiveCount,
    steadyCount,
    challengingCount,
    supportiveRatio: pct(supportiveCount),
    steadyRatio: pct(steadyCount),
    challengingRatio: pct(challengingCount),
    positionWeightedScore,
    tailVerdict,
    remedyLinks,
    unrescuedRiskSegments,
  };
}

export function formatMagneticChainRelations(data: BaseData, rel = analyzeMagneticChainRelations(data)): string {
  if (rel.totalPairs === 0) {
    return '有效卦数不足，未形成磁场衔接与制化关系，不计算位置加权分。';
  }
  const lines: string[] = [
    `星性占比：共 ${rel.totalPairs} 组；助益星（天医/生气/延年）${rel.supportiveCount} 组（${rel.supportiveRatio}%）、守成星（伏位）${rel.steadyCount} 组（${rel.steadyRatio}%）、考验星（绝命/五鬼/六煞/祸害）${rel.challengingCount} 组（${rel.challengingRatio}%）；位置加权净分 ${rel.positionWeightedScore}/100（${rel.tailVerdict}）。`,
  ];
  lines.push(magneticPositionRule);
  if (rel.remedyLinks.length > 0) {
    lines.push(
      `制化衔接链：${rel.remedyLinks
        .map((item) => `第${item.startIndex}→${item.endIndex}组（${item.spans}）「${item.pattern}」（${item.effect}）`)
        .join('；')}。`,
    );
  }
  if (rel.unrescuedRiskSegments.length > 0) {
    lines.push(
      `连续考验无吉星衔接风险段：${rel.unrescuedRiskSegments
        .map((seg) => `第${seg.startIndex}–${seg.endIndex}组（${seg.spans.join('→')}：${seg.stars.join('→')}，连续${seg.length}组考验星，${seg.tailReason}）`)
        .join('；')}。`,
    );
  }
  return lines.join('\n');
}

function render(data: Data, question: string, options: Input['prompt']) {
  const seenStars = new Set<string>();
  const pairs = data.energyPairs.map((item, index) => {
    const firstSeen = !seenStars.has(item.name);
    seenStars.add(item.name);
    const spanLabel = item.span === item.pair ? item.pair : `${item.span} → ${item.pair}`;
    const tierTag = item.tierLabel ? `·${item.tierLabel}` : '';
    const fuweiInherit = item.name === '伏位'
      ? (item.inheritedFrom
          ? `；伏位承前${item.inheritedFrom.pair}${item.inheritedFrom.name}(${item.inheritedFrom.nature}${item.inheritedFrom.tierLabel ? `·${item.inheritedFrom.tierLabel}` : ''})`
          : '；先天独立伏位(前无异星)')
      : '';
    const desc = firstSeen ? `${item.keywords.join('、')}：${item.meaning}` : `同取${item.name}之象`;
    return `${index + 1}. ${spanLabel}：${item.name}（${item.nature}${tierTag}）${item.modifiers.length ? `；夹数${item.modifiers.map((modifier) => `${modifier.digit}${modifier.effect}`).join('、')}` : ''}${fuweiInherit}；${desc}`;
  });
  const chainRel = data.magneticChain;
  const chainRelationsText = formatMagneticChainRelations(data, chainRel);
  const topicFocus = buildNumberEnergyTopicFocus(data, chainRel, question);
  const digestLines = digestNumberEnergy(data);
  const consecutiveBridgeNotes = data.energyPairs
    .filter((item) => item.modifiers.length >= 2)
    .map((item) => {
      const seq = item.modifiers.map((m) => m.digit).join('');
      const cue = /^0+$/u.test(seq)
        ? '连续 0 伏位隐伏延续（夹数取象，不另计伏位配对）'
        : /^5+$/u.test(seq)
          ? '连续 5 叠加强化（夹数取象，不另加配对或倍乘分数）'
          : `0 与 5 交错桥接（按序${item.modifiers.map(m => m.effect).join('→')}，跨位缓冲）`;
      return `${item.span}（${item.name}）：含连续夹数「${seq}」，${cue}`;
    });
  const tailNote = data.energySequence.endsWith('0')
    ? '；尾数以 0 收口（末位隐化/空散）'
    : data.energySequence.endsWith('5')
      ? '；尾数以 5 收口（末位凸显/外显）'
      : '';
  const numerologyText = data.primaryIndex === data.sumIndex
    ? `主数${data.primaryIndex}：${data.primaryNumerology.poem}（${data.primaryNumerology.level}），${data.primaryNumerology.keywords}。`
    : `主数${data.primaryIndex}：${data.primaryNumerology.poem}（${data.primaryNumerology.level}），${data.primaryNumerology.keywords}；数值和取数${data.sumIndex}：${data.sumNumerology.poem}（${data.sumNumerology.level}），${data.sumNumerology.keywords}。`;
  const modifierLines = [
    ...data.modifiers.map((item) => `序列第${item.position + 1}位（${item.placement}）：${item.digit}，${item.meaning}`),
    ...consecutiveBridgeNotes.map((note) => `跨位桥接：${note}`),
  ];
  const sections = promptSectionsFromCopy([
    { title: '局势要点', lines: digestLines },
    { title: '号码资料', lines: [
      `类型：${labels[data.input.purpose]}；号码：${promptInlineValue(data.input.value)}；有效序列：${data.energySequence}${data.letterConversions.length ? `（${data.letterConversions.map((item) => `${item.letter}=${item.value}`).join('、')}）` : ''}。`,
    ] },
    { title: '八星配对', lines: [
      pairs.join('\n') || '有效卦数不足，未形成八星配对。',
      pairs.length ? '注：四级强弱档与伏位承接仅作只读参考口径，不改变下方位置加权净分既有权重。' : '',
      data.magneticSegments.length ? `连续段：${data.magneticSegments.map((item) => `${item.name}${item.span}（${item.pairCount}组）`).join(' → ')}${tailNote}。` : '',
    ] },
    { title: '磁场衔接与制化关系', lines: [chainRelationsText] },
    { lines: [topicFocus] },
    { title: '0与5', lines: modifierLines },
    { title: '数理取数', lines: [data.formula, numerologyText] },
    { lines: [numberEvidence(data, options?.schools)] },
    { title: '解读选择', lines: [options?.subtopicId ? '号码能量；自定义范围。' : ''] },
  ]);
  return documentPrompt(createPromptDocument(sections, question));
}
export function numberEnergy(input: Input) {
  const data = calculateData(input);
  return { data, summary: { title: '数字能量', lines: [`${labels[data.input.purpose]}：${data.energyPairs.length} 组八星配对`, `数理主数：${data.primaryIndex}`] }, prompt: render(data, input.question, input.prompt) };
}
export function promptForSavedNumberEnergy(data: unknown, source: Source, question: string, options?: Input['prompt']) {
  const expected = calculateData(source);
  assertSavedSnapshotMatch(data, expected, '数字能量结果与输入号码或磁场链不一致，请重新排盘。');
  return render(expected, question, options ?? source.prompt);
}
