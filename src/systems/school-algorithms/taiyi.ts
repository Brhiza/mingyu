import type { generateTaiyi } from '../taiyi/chart';
import type { SchoolAlgorithmEvaluation } from './shared';

export function evaluateTaiyiSchoolAlgorithms(
  data: Pick<ReturnType<typeof generateTaiyi>, 'scope' | 'taiyiPalace' | 'adjudication' | 'conditions'>,
  schools: readonly ('zhuke' | 'gongwei' | 'jisuan')[] | undefined,
): SchoolAlgorithmEvaluation[] {
  const unique = [...new Set(schools ?? [])];
  if (!unique.length) return [];
  const { threeGates, fiveGenerals, yinYangHarmony } = data.conditions;
  const { host, guest, set, outcome, reason, initiative, formations, shared } = data.adjudication;
  const formationText = formations.map((f) => f.left + (f.eyePosition ?? f.leftPalace) + '与' + f.right + (f.targetPosition ?? f.rightPalace) + '成' + f.classification);
  return unique.map((school) => {
    if (school === 'zhuke') {
      return {
        school,
        label: '主客定算派口径',
        ruleFocus: '主客算、将目制约与定算复审',
        findings: [
          '主算' + host.count + '（' + host.length + '）、客算' + guest.count + '（' + guest.length + '）、定算' + set.count + '（' + set.length + '）',
          outcome + '（' + reason + '），' + initiative,
          '二目五行：' + fiveGenerals.hostGuestElementRelation.relation,
        ],
        structuredVerdict: {
          stance: outcome,
          primaryFocus: '主客策数与二目、四将制约',
          favorableSignals: [...(host.clear && host.harmonized ? ['主方和算且将目无所列阻滞'] : []),
            ...(guest.clear && guest.harmonized ? ['客方和算且将目无所列阻滞'] : [])],
          riskSignals: [...(shared.equalCountGuan ? ['主客同算成数齐关'] : []), ...formationText],
          keyConclusion: reason + '，定算仅作客方复审。',
        },
      };
    }
    if (school === 'gongwei') {
      return {
        school,
        label: '宫位神将派口径',
        ruleFocus: '太乙、文昌和始击落宫及直使门与五将发否',
        findings: [
          data.scope + '计太乙第' + data.taiyiPalace + '宫，直使' + threeGates.directGate + '，' + threeGates.status,
          threeGates.roles.map((r) => r.role + r.palace + '宫临' + (r.gate ?? '无门')).join('、'),
          '五将' + (fiveGenerals.launched ? '发' : '不发') + '，' + (formationText.join('、') || '将目未见所列格局'),
        ],
        structuredVerdict: {
          stance: threeGates.status + '·五将' + (fiveGenerals.launched ? '发' : '不发'),
          primaryFocus: '门位与将目宫格通塞',
          favorableSignals: [...(threeGates.complete ? ['太乙与文昌三门具'] : []), ...(fiveGenerals.launched ? ['五将发'] : [])],
          riskSignals: [...threeGates.blockedRoles, ...(fiveGenerals.blockedInCenterPalace ?? []).map((f) => f.role + '入中宫'), ...formationText],
          keyConclusion: '主门条件取太乙、文昌，始击落门另列；将目格局按实际宫位核验。',
        },
      };
    }
    const pairs = yinYangHarmony.pairFacts.map((pair) => pair.role + '（' + pair.polarity + '/' + pair.countPolarity + '）' + (pair.matched ? '相和' : '失和'));
    const missing = ([['主算', host], ['客算', guest], ['定算', set]] as const)
      .flatMap(([label, profile]) => profile.missingThreePowers.map((power) => label + power));
    return {
      school,
      label: '积算十六神口径',
      ruleFocus: '积数起门、三才数与二目宫辰阴阳和',
      findings: [
        threeGates.gateMethod + '，余数' + threeGates.directGateRemainder + '，门序' + threeGates.directGateNumber,
        '阴阳配算：' + pairs.join('、'),
        '三才核验：' + (missing.join('、') || '三算均无所列三才缺项'),
      ],
      structuredVerdict: {
        stance: yinYangHarmony.matched ? '阴阳和' : '阴阳待调',
        primaryFocus: '积数周期、长短三才与阴阳配算',
        favorableSignals: pairs.filter((_, i) => yinYangHarmony.pairFacts[i].matched),
        riskSignals: [...missing, ...pairs.filter((_, i) => !yinYangHarmony.pairFacts[i].matched)],
        keyConclusion: '直使' + threeGates.directGate + '，' + initiative + '，配算失和与三才缺项逐条复核。',
      },
    };
  });
}
