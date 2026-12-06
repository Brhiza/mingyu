import tables from './data/evidence-data.json';
import { matchRules, type DeclarativeRule } from '../shared/declarative';
import { renderNote } from '../school-algorithms/shared';
import type { TaiyiEvidenceInput, TaiyiConditionFact } from './evidence-types';

const bureauStep = () => ['taiyi:calculation:bureau'];

type ImprisonmentInput = Pick<TaiyiEvidenceInput,
  'wenChangPosition' | 'taiyiPosition' | 'taiyiPalace' | 'lordGeneral' | 'lordAssistant' | 'guestGeneral' | 'guestAssistant'>;

const imprisonmentRules: DeclarativeRule<ImprisonmentInput, string>[] = [
  { when: (data) => data.wenChangPosition === data.taiyiPosition, produce: tables.imprisonedEyes },
  ...Object.entries(tables.imprisonedGenerals).map(([field, produce]): DeclarativeRule<ImprisonmentInput, string> => ({
    when: (data) => data[field as keyof typeof tables.imprisonedGenerals] === data.taiyiPalace, produce,
  })),
];

export function getImprisonedRoles(data: ImprisonmentInput): string[] {
  return matchRules(data, imprisonmentRules);
}

const conditionSources = tables.conditionSources;
const positionConditionSources = tables.positionConditionSources;
const conditionStepIds: Partial<Record<TaiyiConditionFact['kind'], string>> = tables.conditionStepIds;

export function formatYinYangPair(pair: TaiyiEvidenceInput['conditions']['yinYangHarmony']['pairFacts'][number]) {
  return `${pair.role}${pair.polarity}${pair.count}${pair.countPolarity}${pair.matched ? '和' : '不和'}`;
}

export function buildConditionFacts(
  data: TaiyiEvidenceInput, imprisonedRoles: string[], mainGateRolesText: string, guestGate: string,
): TaiyiConditionFact[] {
  const { threeGates, fiveGenerals, yinYangHarmony } = data.conditions;
  const fiveGeneralsBlockingFacts = [
    !fiveGenerals.shiJiNoCoverOrHit
      ? `始击${fiveGenerals.shiJiRelationToTaiyi === '同宫' ? '掩太乙' : '击太乙'}`
      : undefined,
    !fiveGenerals.wenChangNoImprisonOrPressure
      ? `文昌${fiveGenerals.wenChangRelationToTaiyi === '同宫' ? '囚太乙' : '迫太乙'}`
      : undefined,
    ...fiveGenerals.relations
      .filter((item) => item.kind === '主客同宫关')
      .map((item) => `${item.left}与${item.right}同在第${item.leftPalace}宫`),
    ...(fiveGenerals.blockedInCenterPalace ?? []).map(({ role }) => `${role}落中五宫杜塞`),
  ].filter((item): item is string => item !== undefined);

  const hostGuest = fiveGenerals.hostGuestElementRelation;
  const { hostPosition, hostElement = '未定', guestPosition, guestElement = '未定', dayNayinSummary } = hostGuest;
  const prose = tables.conditionText;
  const nayinNote = renderNote(hostGuest.complete && dayNayinSummary ? prose.nayinNote : prose.nonDayNote, {
    hostPosition, hostElement, guestPosition, guestElement, dayNayinSummary, relation: hostGuest.relation,
  });
  const matched = {
    掩: data.shiJiPosition === data.taiyiPosition, 囚: imprisonedRoles.length > 0,
    主将参中宫: data.lordGeneral === 5 || data.lordAssistant === 5,
    客将参中宫: data.guestGeneral === 5 || data.guestAssistant === 5,
    三门: threeGates.complete, 五将: fiveGenerals.launched, 阴阳和: yinYangHarmony.matched,
  };
  const values = {
    ...data, imprisonedRoles: imprisonedRoles.join('、'), mainGateRolesText, guestGate,
    directGate: threeGates.directGate, gateScope: threeGates.gateScope, gateStatus: threeGates.status,
    blockedRoles: threeGates.blockedRoles.join('、') || '三吉门条件', launchRule: fiveGenerals.launchRule, nayinNote,
    blocking: fiveGeneralsBlockingFacts.join('、'), pairs: yinYangHarmony.pairFacts.map(formatYinYangPair).join('；'),
    mismatched: yinYangHarmony.pairFacts.filter((item) => !item.matched)
      .map(({ role, polarity, count, countPolarity }) => `${role}为${polarity}${count}（${countPolarity}）`).join('、'),
  };
  return (Object.entries(tables.conditions) as Array<[TaiyiConditionFact['kind'], {
    calculation: string; yes: string; no: string;
  }]>).map(([kind, spec]) => {
    const active = matched[kind], step = conditionStepIds[kind];
    return {
      key: `条件:${kind}`, status: active ? '已命中' : '未命中', kind, matched: active,
      calculationStepKeys: step ? [...bureauStep(), `taiyi:calculation:${step}`] : bureauStep(),
      calculationText: renderNote(spec.calculation, values),
      promptText: renderNote(active ? spec.yes : spec.no, values),
      sources: [...(step ? conditionSources[kind as keyof typeof conditionSources] : positionConditionSources)],
      limitation: tables.factText.condition.limitation as TaiyiConditionFact['limitation'],
    };
  });
}
