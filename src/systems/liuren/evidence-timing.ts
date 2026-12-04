import descriptorData from './data/evidence-descriptors.json';
import type { LiurenData } from './types';
import { TIMING_FACT_LIMITATION, FOCUS_FACT_LIMITATION } from './evidence-types';
import type { LiurenTransmissionEvidence, LiurenTimingFact, LiurenFocusFact } from './evidence-types';

export function buildTimingFacts(
  data: LiurenData,
  transmissions: LiurenTransmissionEvidence[],
): { timingFacts: LiurenTimingFact[]; normalizedInput: string[] } {
  const initial = transmissions[0];
  const transmissionSequence = transmissions
    .map(
      (item) =>
        `${item.stage}${item.branch}（月令${item.seasonState ?? '未定'}${item.isVoid ? '、空' : ''}）`,
    )
    .join('→');
  const normalizedInput = Array.from(new Set(data.timingEvidence ?? [])).filter((item) => {
    if (item.startsWith('一级发用：')) {
      return item.includes(`初传${initial.branch}${initial.isVoid ? '空亡' : '不空'}`);
    }
    if (item.startsWith('二级三传：')) {
      return item === `二级三传：${transmissionSequence}`;
    }
    if (!item.includes(`初传${initial.branch}`)) return true;
    return initial.isVoid ? !item.includes('不空') : !item.includes('空亡');
  });
  const values: Record<string, string> = {
    branch: initial.branch, sequence: transmissionSequence,
    day: data.ganzhi.day.slice(-1), month: data.ganzhi.month.slice(-1),
  };
  const consumed = new Set<string>();
  const timingFacts = descriptorData.timing.map((rule, index): LiurenTimingFact => {
    const type = rule.type as LiurenTimingFact['type'];
    const boundary = type === '期限边界';
    const rawText = normalizedInput.find((text) => !consumed.has(text) &&
      (text.startsWith(rule.prefix) || (boundary && /未给出目标期限|未给期限/.test(text))));
    if (rawText) consumed.add(rawText);
    const template = initial.isVoid && rule.whenVoid ? rule.whenVoid : rule.render;
    const computed = template.replace(/\{(\w+)\}/gu, (_, key: string) => values[key]);
    return {
      key: `liuren:timing:${index + 1}:${type}`, order: index + 1, type,
      sourceStatus: rawText ? '原结果提供' : '由盘面补齐', ...(rawText ? { rawText } : {}),
      promptText: boundary || (type === '初传状态' && !initial.isVoid) ? computed : rawText ?? computed,
      sources: rawText ? ['当前大六壬结果已保存的应期条件', ...rule.sources] : [...rule.sources],
      limitation: TIMING_FACT_LIMITATION,
    };
  });
  normalizedInput
    .filter((text) => !consumed.has(text))
    .forEach((text, index) => {
      timingFacts.push({
        key: `liuren:timing:supplement:${index + 1}`,
        order: timingFacts.length + 1,
        type: '补充条件',
        sourceStatus: '原结果提供',
        rawText: text,
        promptText: text,
        sources: [...descriptorData.sources.timingFacts],
        limitation: TIMING_FACT_LIMITATION,
      });
    });
  return { timingFacts, normalizedInput };
}

export function buildFocusFacts(data: LiurenData): LiurenFocusFact[] {
  return (data.focusEvidence ?? []).map((item, index) => ({
    key: `liuren:focus:${index + 1}:${item.target}:${item.role}`,
    target: item.target,
    role: item.role,
    level: item.level,
    evidence: [...item.evidence],
    limitations: [...item.limitations],
    sourceStatus: '原结果提供',
    promptText: `${item.target}${item.role}：依据${item.evidence.join('、') || '未列独立证据'}；限制${item.limitations.join('、') || '仍须结合实际问题选择类神'}`,
    sources: [...descriptorData.sources.focusFacts],
    limitation: FOCUS_FACT_LIMITATION,
  }));
}
