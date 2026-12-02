import { TAIYI_GATE_PALACE_ORDER, TAIYI_EYE_RING, TAIYI_EYE_PRESSURE_BASIS, TAIYI_GUEST_EYE_HIT_BASIS, type TaiyiRuleConditions } from './conditions';

const PALACE_RING = [...TAIYI_GATE_PALACE_ORDER];
const EYE_POSITIONS = [...TAIYI_EYE_RING];
const SOURCES = [
  '《太乙金镜式经》卷三·掩迫囚击与卷四·三门五将阴阳和',
  '《太乙金镜式经》卷五·三才算及重阴重阳',
  '《太乙统宗宝鉴》卷五·长短算、主客比较',
  '《武备志》卷一百六十九·太乙庙算',
] as const;

const LIMITATION =
  '本盘依《统宗宝鉴》十一为长算的口径。三才缺项、二目与太乙的和算、格局制约分别核对。主客制约交错时保留待审，定算作客方复审。数齐关与五将所用的主客四将同宫关分别记录。';

function countProfile(count: number) {
  const units = count % 10;
  const missingThreePowers = [
    ...(count < 10 ? ['无天算'] : []),
    ...(count === 0 || units > 0 && units < 5 ? ['无地算'] : []),
    ...(units === 0 ? ['无人算'] : []),
  ];
  return {
    count,
    length: count === 0 ? '无算' : count >= 11 ? '长算' : '短算',
    parity: count === 0 ? null : count % 2 === 0 ? '偶' : '奇',
    missingThreePowers,
  } as const;
}

interface AdjudicationInput {
  conditions: TaiyiRuleConditions;
  taiyiPosition: string;
  wenChangPosition: string;
  shiJiPosition: string;
  lordCount: number;
  guestCount: number;
  setCount: number;
}

export function evaluateTaiyiAdjudication(data: AdjudicationInput) {
  const { threeGates, fiveGenerals, yinYangHarmony } = data.conditions;
  const formations = fiveGenerals.relations.map((fact) => {
    const eyePosition = fact.left === '文昌' ? data.wenChangPosition
      : fact.left === '始击' ? data.shiJiPosition : undefined;
    const points = eyePosition !== undefined;
    const targetPosition = points ? data.taiyiPosition : undefined;
    const positions: readonly (string | number)[] = points ? EYE_POSITIONS : PALACE_RING;
    const left = positions.indexOf(eyePosition ?? fact.leftPalace);
    const right = positions.indexOf(targetPosition ?? fact.rightPalace);
    const offset = left < 0 || right < 0 ? null : (left - right + positions.length) % positions.length;
    // 《金镜》卷三：环序前一辰、前一宫为外，后一辰、后一宫为内。
    const direction = offset === null || offset === 0 || offset === positions.length / 2
      ? null : offset < positions.length / 2 ? '外' : '内';
    const kind = fact.kind === '主客同宫关' ? '关'
      : fact.relation === '同宫' ? fact.left === '始击' ? '掩' : '囚'
      : fact.kind === '文昌对' ? '对' : fact.relation;
    const granularity = points && left % 2 !== 0 ? '间辰' : '宫';
    const classification = kind === '击'
      ? granularity === '间辰' ? direction === '外' ? '前辰击' : '后辰击' : direction === '外' ? '外宫击' : '内宫击'
      : kind === '迫' ? `${direction}${granularity === '间辰' ? '辰' : '宫'}迫` : kind;
    return { ...fact, kind, eyePosition, targetPosition, offset, direction, granularity, classification };
  });

  const sideProfile = (side: '主' | '客', count: number) => {
    const profile = countProfile(count);
    const pairs = yinYangHarmony.pairFacts.filter((fact) => fact.role.endsWith(side + '算')).map((fact) => ({
      ...fact,
      status: count === 0 ? '无算' : fact.matched ? '和算' : fact.polarity === '阳' ? '重阳' : '重阴',
    }));
    const eye = side === '主' ? '文昌' : '始击';
    const constraints = formations.filter((fact) => fact.kind === '关' || fact.left === eye || fact.left.startsWith(side));
    const center = fiveGenerals.blockedInCenterPalace?.filter((fact) => fact.role.startsWith(side)) ?? [];
    return {
      ...profile, pairs, constraints, center,
      harmonized: pairs.every((fact) => fact.status === '和算'),
      clear: constraints.length === 0 && center.length === 0,
    };
  };
  const host = sideProfile('主', data.lordCount);
  const guest = sideProfile('客', data.guestCount);
  const shared = {
    threeGates: threeGates.complete,
    fiveGenerals: fiveGenerals.launched,
    equalCountGuan: host.count > 0 && host.count === guest.count,
  };
  const hostFavorable = host.harmonized && host.clear;
  const guestFavorable = guest.harmonized && guest.clear;
  let outcome: '主占优' | '客占优' | '同势' | '待审' = '待审';
  let reason = '和算、格局与共用门将条件需要并看';
  if (host.length === '无算' || guest.length === '无算') {
    reason = '有一方无算，缺少可比策数';
  } else if (hostFavorable !== guestFavorable) {
    outcome = hostFavorable ? '主占优' : '客占优';
    reason = '一方两处和算且无所列格局阻滞';
  } else if (host.harmonized === guest.harmonized && host.clear === guest.clear) {
    const countDifference = host.count - guest.count;
    outcome = countDifference === 0 ? '同势' : countDifference > 0 ? '主占优' : '客占优';
    reason = '所列和算与将目条件相同，依策数多寡比较';
  }
  const initiative = hostFavorable && guestFavorable && shared.threeGates && shared.fiveGenerals
    ? '俱善取先' : !hostFavorable && !guestFavorable && !shared.threeGates && !shared.fiveGenerals
      && !host.harmonized && !guest.harmonized ? '俱恶取后' : '先后待审';
  return { host, guest, set: countProfile(data.setCount), shared, formations, outcome, reason, initiative, sources: [...SOURCES], ruleBasis: [TAIYI_EYE_PRESSURE_BASIS, TAIYI_GUEST_EYE_HIT_BASIS], limitation: LIMITATION };
}

export function formatTaiyiAdjudication(data: ReturnType<typeof evaluateTaiyiAdjudication>) {
  const side = (label: string, facts: typeof data.host) =>
    `${label}${facts.count}${facts.length}${facts.parity ?? ''}（${facts.pairs.map((pair) => `${pair.role}${pair.status}`).join('、')}${facts.missingThreePowers.length ? '，' + facts.missingThreePowers.join('、') : ''}）`;
  const formations = data.formations.map((fact) => `${fact.left}${fact.eyePosition ?? fact.leftPalace}与${fact.right}${fact.targetPosition ?? fact.rightPalace}成${fact.classification}`);
  if (data.shared.equalCountGuan) formations.push('主客同算成数齐关');
  return `${side('主', data.host)}；${side('客', data.guest)}。传统比较为${data.outcome}（${data.reason}），${data.initiative}。${formations.length ? `格局：${formations.join('、')}。` : ''}${data.ruleBasis.join('')}${data.limitation}`;
}
