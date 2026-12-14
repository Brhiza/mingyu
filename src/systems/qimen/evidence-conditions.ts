import { fillText } from './rule-text';
import descriptorData from './data/evidence-descriptors.json';
import { LIUCHONG_MAP, type EarthlyBranch } from '../ganzhi-foundation';
import type { QimenData } from './types';
import { TIMING_FACT_LIMITATION, DIRECTION_FACT_LIMITATION } from './evidence-types';
import type { QimenPalaceEvidence, QimenTimingFact, QimenDirectionFact } from './evidence-types';
import { unique } from './evidence-palaces';

type TimingKey = 'void' | 'horse' | 'fuyin' | 'fanyin';
const timingResolvers: Record<TimingKey, (data: QimenData) => string | undefined> = {
  void: (data) => {
    if (!data.voidPalaces?.length) return undefined;
    const byPalace = new Map<string, string[]>();
    for (const item of data.voidPalaces) {
      const list = byPalace.get(item.name) ?? [];
      if (item.branch && !list.includes(item.branch)) list.push(item.branch);
      byPalace.set(item.name, list);
    }
    return [...byPalace.entries()]
      .map(([name, bs]) => {
        const clashes = bs.map((b) => LIUCHONG_MAP[b as EarthlyBranch]).filter(Boolean);
        const monthB = data.ganzhi?.month?.[1];
        const dayB = data.ganzhi?.day?.[1];
        const active = clashes.filter((c) => c === monthB || c === dayB);
        if (!bs.length) return name;
        if (active.length) {
          const tags = [
            active.some((c) => c === monthB) ? '月' : '',
            active.some((c) => c === dayB) ? '日' : '',
          ].filter(Boolean).join('/');
          return `${name}(${bs.join('')}空，已值${tags}${active.join('/')}冲空，待${bs.join('/')}填实出空)`;
        }
        return `${name}(${bs.join('')}空·${bs.join('/')}填实${clashes.length ? `/${clashes.join('/')}冲空` : ''})`;
      })
      .join('、');
  },
  horse: (data) => data.horseStar
    ? (() => {
        const b = data.horseStar.branch as EarthlyBranch | undefined;
        const cl = b && Object.hasOwn(LIUCHONG_MAP, b) ? LIUCHONG_MAP[b] : undefined;
        return b ? `${data.horseStar.name}(${b}，待${b}值/${cl ?? ''}冲动)` : data.horseStar.name;
      })()
    : undefined,
  fuyin: (data) => data.patternTags?.some((tag) => tag.includes('伏吟')) ? '' : undefined,
  fanyin: (data) => data.patternTags?.some((tag) => tag.includes('反吟')) ? '' : undefined,
};
const derivedTimingRules = descriptorData.timingRules.map(({ key, type, sources, promptText }) => ({
  key: `qimen:timing:${key}`,
  type: type as QimenTimingFact['type'],
  sources,
  message: timingResolvers[key as TimingKey],
  template: promptText,
}));

export function buildTimingFacts(data: QimenData): QimenTimingFact[] {
  const rhythm = data.yingQi?.rhythm ?? null;
  const timingFacts: QimenTimingFact[] = [];
  const seen = new Set<string>();
  let inputOrder = 0;
  for (const text of data.yingQi?.triggerConditions ?? []) {
    if (text.startsWith('结合问题期限，观察值符')) continue;
    inputOrder++;
    if (seen.has(text)) continue;
    seen.add(text);
    timingFacts.push({
      key: `qimen:timing:input:${inputOrder}`,
      type: '原应期条件',
      sourceStatus: '原结果提供',
      rhythm,
      rawText: text,
      promptText: text,
      sources: data.yingQi?.sources.length ? [...data.yingQi.sources] : ['当前应期触发条件字段'],
      limitation: TIMING_FACT_LIMITATION,
    });
  }
  for (const rule of derivedTimingRules) {
    const value = rule.message(data);
    if (value === undefined) continue;
    const promptText = fillText(rule.template, [value]);
    if (seen.has(promptText)) continue;
    seen.add(promptText);
    timingFacts.push({ key: rule.key, type: rule.type, sourceStatus: '由盘面补齐', rhythm,
      promptText, sources: [...rule.sources], limitation: TIMING_FACT_LIMITATION });
  }
  return timingFacts.length ? timingFacts : [{
    key: 'qimen:timing:deadline-boundary',
    type: '期限边界',
    sourceStatus: '统一边界',
    rhythm,
    promptText: '未给目标期限时不把宫数、局数或盘内快慢换算成唯一日期',
    sources: [...descriptorData.sources.timingFacts],
    limitation: TIMING_FACT_LIMITATION,
  }];
}

type DirectionAdvice = NonNullable<QimenData['directions']>['goodDirections'][number];
const directionRules = descriptorData.directionTemplates;

function directionFact(
  type: keyof typeof directionRules, item: {
    gong: number; name: string; direction: string; use: string | null; reasons: string[];
  }, candidate?: QimenPalaceEvidence,
): QimenDirectionFact {
  const { gong, name, direction, use, reasons } = item;
  const rule = directionRules[type];
  const isCandidate = type === 'candidate';
  const candidateSources = candidate?.sources ?? [];
  const raw = (isCandidate ? candidateSources : reasons).join('、');
  const basis = type === 'avoid' ? raw.replaceAll('凶格:', '') : raw;
  return {
    key: `qimen:direction:${type}:${gong}`,
    kind: rule.kind as QimenDirectionFact['kind'],
    sourceStatus: isCandidate ? '由候选宫补齐' : '原结果提供',
    gong, palaceName: name, palaceFactKey: candidate?.palaceFactKey ?? `九宫:${gong}:${name}`,
    direction, use, candidateSources: isCandidate ? [...candidateSources] : candidateSources,
    reasons: [...reasons],
    promptText: fillText(rule.text, [direction, name, String(use), isCandidate ? basis : basis || '未列']),
    sources: [...descriptorData.sources[rule.sources as keyof typeof descriptorData.sources]],
    limitation: DIRECTION_FACT_LIMITATION,
  };
}

export function buildDirectionFacts(
  type: 'recommended' | 'avoid',
  advice: DirectionAdvice[] | undefined,
  candidates: Map<number, QimenPalaceEvidence>,
): QimenDirectionFact[] {
  return (advice ?? []).map((item) => directionFact(type, item, candidates.get(item.gong)));
}

export function buildCandidateDirectionFacts(candidates: QimenPalaceEvidence[]) {
  // 全部外宫均可作为方位映射；飞盘实落中宫仍属宫位证据，不指定外部方向。
  return candidates.filter(item => item.gong !== 5).map((item) => directionFact('candidate', {
    gong: item.gong, name: item.name, direction: item.direction, use: null,
    reasons: item.sources.map((source) => `候选来源：${source}`),
  }, item));
}
