import descriptorData from './data/evidence-descriptors.json';
import type { LiurenData } from './types';
import { getBranchWuxing, getStemWuxing, isKe, isSheng } from '../calendar';
import { TRADITIONAL_FACT_LIMITATION } from './evidence-types';
import type { LiurenTraditionalFact } from './evidence-types';

export function getLiurenRidingRelation(dayStem: string, branch: string) {
  const dayElement = getStemWuxing(dayStem);
  const element = getBranchWuxing(branch);
  const relation: NonNullable<LiurenTraditionalFact['riding']>['relation'] =
    element === dayElement
      ? '乘神日干比和'
      : isSheng(element, dayElement)
        ? '乘神生日'
        : isKe(element, dayElement)
          ? '乘神克日'
          : isSheng(dayElement, element)
            ? '日生乘神'
            : '日克乘神';
  return { branch, element, dayStem, dayElement, relation };
}

export function buildTraditionalFacts(
  data: LiurenData,
  patternEvidence: string[],
): LiurenTraditionalFact[] {
  const classicalFacts = (data.classicalRules ?? []).map((item, index): LiurenTraditionalFact => ({
    key: `classical:${index}:${item.rule}`,
    kind: '经典取传规则',
    name: item.rule,
    originalText: item.summary,
    promptText: item.summary,
    sources: [item.source],
    limitation: TRADITIONAL_FACT_LIMITATION,
  }));
  const registeredNames = new Set((data.guaTiFacts ?? []).map((fact) => fact.name));
  const registeredPatternFacts = (data.guaTiFacts ?? []).map((fact): LiurenTraditionalFact => ({
    key: fact.stableKey,
    kind: '课体',
    name: fact.name,
    originalText: fact.sourceQuote,
    promptText: `盘面命中“${fact.name}”：${fact.matchedConditions.join('；')}。`,
    sources: [
      fact.sourceQuoteType === 'paraphrase'
        ? `${fact.sourceTitle}（释义：${fact.sourceQuote}）`
        : fact.sourceQuoteType === 'pending'
          ? `${fact.sourceTitle}（待核：${fact.sourceQuote}）`
          : `${fact.sourceTitle}：“${fact.sourceQuote}”`,
      fact.sourceUrl,
      ...(fact.sourceNote ? [fact.sourceNote] : []),
    ],
    branches: [...fact.branches],
    limitation: TRADITIONAL_FACT_LIMITATION,
  }));
  const patternFacts = patternEvidence
    .filter((name) => !registeredNames.has(name))
    .map((name, index): LiurenTraditionalFact => ({
      key: `pattern:${index}:${name}`,
      kind: '课体',
      name,
      originalText: name,
      promptText: `盘面命中“${name}”结构标签。`,
      sources: [...descriptorData.sources.patternFacts],
      limitation: TRADITIONAL_FACT_LIMITATION,
    }));
  const tianJiangFacts = Array.from(
    data.threeTransmissions
      .reduce((facts, transmission) => {
        const props = data.tianJiangProps?.[transmission.god];
        if (!props) return facts;
        const previous = facts.get(transmission.god);
        const originalText = props.description || `${props.category}类`;
        facts.set(transmission.god, {
          key: `tianjiang:${transmission.god}`,
          kind: '天将属性',
          name: transmission.god,
          originalText,
          promptText: `${props.wuxing}${props.yinYang}，传统分类为${props.category}；${originalText}`,
          sources: [...descriptorData.sources.tianJiangFacts],
          stages: [...(previous?.stages ?? []), transmission.stage],
          branches: [...(previous?.branches ?? []), transmission.branch],
          limitation: TRADITIONAL_FACT_LIMITATION,
        });
        return facts;
      }, new Map<string, LiurenTraditionalFact>())
      .values(),
  );
  const dayStem = data.ganzhi.day.charAt(0);
  const ridingFacts = data.threeTransmissions.map((transmission): LiurenTraditionalFact => {
    const isVoid = data.xunKong?.includes(transmission.branch);
    const riding = getLiurenRidingRelation(dayStem, transmission.branch);
    return {
      key: `riding:${transmission.stage}:${transmission.god}:${transmission.branch}`,
      kind: '天将乘神',
      name: `${transmission.god}乘${transmission.branch}`,
      originalText: '而用者专取天盘乘神决之',
      promptText: `${transmission.stage}${transmission.god}乘天盘${transmission.branch}${riding.element}，与日干${dayStem}${riding.dayElement}为${riding.relation}${transmission.seasonState ? `，月令${transmission.seasonState}` : ''}${typeof isVoid === 'boolean' ? `，${isVoid ? '旬空' : '不逢旬空'}` : ''}`,
      sources: [...descriptorData.sources.ridingFacts],
      stages: [transmission.stage],
      branches: [transmission.branch],
      riding,
      limitation: TRADITIONAL_FACT_LIMITATION,
    };
  });
  const shenShaFacts: LiurenTraditionalFact[] = data.shenShaFacts?.length
    ? data.shenShaFacts.map((fact, index): LiurenTraditionalFact => {
        const text = `${fact.name}在${fact.target}`;
        return {
          key: `shensha:${index}:${fact.name}:${fact.target}`,
          kind: '神煞',
          name: fact.name,
          originalText: text,
          promptText: `${fact.basis}${fact.input}，按“${fact.rule}”定位${fact.name}在${fact.target}`,
          sources: [...fact.sources],
          branches: fact.targetType === '地支' ? [fact.target] : undefined,
          limitation: TRADITIONAL_FACT_LIMITATION,
        };
      })
    : [];

  return [
    ...classicalFacts,
    ...registeredPatternFacts,
    ...patternFacts,
    ...tianJiangFacts,
    ...ridingFacts,
    ...shenShaFacts,
  ];
}
