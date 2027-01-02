import { EARTHLY_BRANCHES, LIUHE_MAP, LIUCHONG_MAP, SANXING_MAP, type EarthlyBranch } from '../ganzhi-foundation';
import { evaluateSchoolRules, clampScore, compareWuxing, formatCappedList, BRANCH_ELEMENT, STEM_ELEMENT, signals, schoolNotes, renderNote } from './shared';

const LIUREN_AUSPICIOUS_GODS = new Set(['贵人', '青龙', '六合', '太常', '太阴', '天后']);
const LIUREN_CHALLENGE_GODS = new Set(['白虎', '玄武', '螣蛇', '腾蛇', '朱雀', '勾陈', '天空']);

const EQUAL_STEP_LABELS: Record<number, string> = {
  0: '同支独足(步长0)',
  1: '顺进连茹(步长+1)',
  11: '逆退连茹(步长-1)',
  2: '顺间传(步长+2)',
  10: '逆间传(步长-2)',
  4: '三合顺转(步长+4)',
  8: '三合逆转(步长-4)',
  6: '返吟对冲往复(步长6)',
};

function describeTransmissionSteps(transmissions: ReadonlyArray<{ branch: string }>): string {
  if (transmissions.length !== 3) return '';
  const [c, z, m] = transmissions;
  const i1 = EARTHLY_BRANCHES.indexOf(c!.branch as EarthlyBranch);
  const i2 = EARTHLY_BRANCHES.indexOf(z!.branch as EarthlyBranch);
  const i3 = EARTHLY_BRANCHES.indexOf(m!.branch as EarthlyBranch);
  if (i1 < 0 || i2 < 0 || i3 < 0) return '';
  const s1 = (i2 - i1 + 12) % 12;
  const s2 = (i3 - i2 + 12) % 12;
  const label = s1 === s2 ? (EQUAL_STEP_LABELS[s1] ?? `等步递传(步长${s1})`) : `非等步递传(步长${s1}/${s2})`;
  return `三传步长：${c!.branch}→${z!.branch}→${m!.branch}·${label}`;
}

function describeFuyinTurnClash(
  rule: string | undefined,
  pattern: string | undefined,
  transmissions: ReadonlyArray<{ branch: string }>,
): string {
  if (pattern !== '伏吟' && !rule?.includes('伏吟')) return '';
  if (transmissions.length !== 3) return '';
  const [chu, zhong, mo] = transmissions.map((t) => t.branch);
  const chuSelf = (SANXING_MAP as Record<string, string>)[chu!] === chu;
  const zhongToMoClash = (LIUCHONG_MAP as Record<string, string>)[zhong!] === mo;
  const chuToZhongClash = (LIUCHONG_MAP as Record<string, string>)[chu!] === zhong;
  const parts = signals(
    chuSelf ? `初传${chu}自刑借他课` : `初传${chu}依三刑递传`,
    zhongToMoClash && `中传${zhong}转冲末传${mo}（伏吟转冲）`,
    !zhongToMoClash && chuToZhongClash && `初传${chu}转冲中传${zhong}（伏吟转冲）`,
  );
  return `伏吟转冲核验：${parts.join('，')}`;
}

export function evaluateLiurenSchoolAlgorithms(
  data: {
    transmissionRule?: string; transmissionPattern?: string; guaTi?: string[]; patternTags?: string[];
    xunKong?: string[]; noblemanBranch?: string; ganzhi?: { day?: string; month?: string; hour?: string };
    heavenlyPlate?: Array<{ branch: string; under: string }>;
    fourLessons?: Array<{ name?: string; upper: string; lower?: string; god: string }>;
    threeTransmissions: Array<{ branch: string; god: string; relative?: string; stage?: string }>;
    shenShaFacts?: Array<{ name: string; target: string }>;
  },
  schools: readonly ('keti' | 'bifafu' | 'leishen')[] | undefined,
) {
  const transmissions = data.threeTransmissions;
  const [chu, , mo] = transmissions;
  const voidSet = new Set(data.xunKong ?? []);
  const dayStem = data.ganzhi?.day?.[0] ?? '';
  const dayStemElem = STEM_ELEMENT[dayStem] ?? '';
  const [chuElem = '', zhongElem = '', moElem = ''] = transmissions.map((item) => BRANCH_ELEMENT[item.branch] ?? '');
  const chuVoid = voidSet.has(chu?.branch), moVoid = voidSet.has(mo?.branch);
  const chuZhongRel = compareWuxing(chuElem, zhongElem), zhongMoRel = compareWuxing(zhongElem, moElem);
  const moVsDay = compareWuxing(dayStemElem, moElem);
  const moGodGood = Boolean(mo && LIUREN_AUSPICIOUS_GODS.has(mo.god));
  const moGodBad = Boolean(mo && LIUREN_CHALLENGE_GODS.has(mo.god));
  const chuGodGood = Boolean(chu && LIUREN_AUSPICIOUS_GODS.has(chu.god));
  const forward = chuZhongRel === '主生客' && zhongMoRel === '主生客';
  const reverse = chuZhongRel === '客生主' && zhongMoRel === '客生主';
  const clash = [chuZhongRel, zhongMoRel].some((relation) => relation === '主克客' || relation === '客克主');
  const balance = schoolNotes.liuren;
  const flow = forward ? balance.forward : reverse ? balance.reverse : clash ? balance.clash : balance.even;
  const empty = chuVoid && moVoid ? balance.bothVoid
    : chuVoid ? renderNote(balance.firstVoid, { branch: chu?.branch })
      : moVoid ? renderNote(balance.lastVoid, { branch: mo?.branch }) : '';
  const end = balance.outcomes[moVsDay];
  const transmissionFlow = signals(flow, empty, renderNote(end.text, { branch: mo?.branch, moElem, dayStem, dayStemElem })).join('；');
  const l1 = data.fourLessons?.[0];
  const l3 = data.fourLessons?.[2];
  const direction = compareWuxing(BRANCH_ELEMENT[l1?.upper ?? ''] ?? '', BRANCH_ELEMENT[l3?.upper ?? ''] ?? '');
  const relation = balance.lessons[direction];
  const he = l1 && l3 && LIUHE_MAP[l1.upper as EarthlyBranch] === l3.upper;
  const chong = l1 && l3 && LIUCHONG_MAP[l1.upper as EarthlyBranch] === l3.upper;
  const lessonTags = signals(relation.text, he && balance.he, chong && balance.chong);
  const lessonInteraction = l1 && l3 ? `干上${l1.upper}(${l1.god})与支上${l3.upper}(${l3.god})：${lessonTags.join('、')}` : '';
  const describe = (t: NonNullable<typeof chu>) => `${t.branch}(${t.god})`;
  const goodTrans = data.threeTransmissions.filter((t) => LIUREN_AUSPICIOUS_GODS.has(t.god)).map(describe);
  const badTrans = data.threeTransmissions.filter((t) => LIUREN_CHALLENGE_GODS.has(t.god)).map(describe);
  const supports = moVsDay === '客生主' || moVsDay === '比和';
  const resists = moVsDay === '客克主';
  const verdictLine = moVoid || (resists && moGodBad) ? balance.verdicts.blocked
    : supports && moGodGood ? balance.verdicts.supported : chuVoid && moGodGood ? balance.verdicts.delayed
      : chuGodGood && moGodBad ? balance.verdicts.lateRisk : balance.verdicts.mixed;
  const court = data.heavenlyPlate?.find(p => p.branch === data.noblemanBranch);
  const noblePosition = court ? `贵人乘${court.branch}临地盘${court.under}` : `贵人乘${data.noblemanBranch ?? '未列'}`;
  const noble = data.noblemanBranch && !voidSet.has(data.noblemanBranch);
  const ketiScore = clampScore(58 + (forward ? 14 : reverse ? 8 : clash ? -8 : 0) + end.score
    + (moGodGood ? 8 : 0) - (moGodBad ? 8 : 0) - (chuVoid ? 6 : 0) - (moVoid ? 14 : 0));
  const interactionWeights = {
    基数: 56, 两上神生克: relation.score, 六合: he ? 10 : 0, 六冲: chong ? -10 : 0,
    末空: moVoid ? -10 : 0, 末传对日干: supports ? 8 : resists ? -10 : 0,
  };
  const bifafuScore = clampScore(Object.values(interactionWeights).reduce((total, weight) => total + weight, 0));
  const leishenScore = clampScore(56 + 10 * (goodTrans.length - badTrans.length) - (chuVoid ? 5 : 0) - (moVoid ? 12 : 0) + (noble ? 6 : 0));
  const liurenTone = (score: number, prefix: string) =>
    prefix + '·' + (score >= 70 ? '走势偏吉' : score >= 50 ? '吉凶互见' : '终局偏阻');
  const liurenFav = signals(supports && `末传${mo?.branch ?? ''}生扶日干`,
    goodTrans.length && `三传吉将：${goodTrans.join('、')}`, forward && '三传顺生递进');
  const liurenRisk = signals(moVoid && `末传${mo?.branch ?? ''}落旬空`, chuVoid && `初传${chu?.branch ?? ''}落旬空`,
    resists && `末传${mo?.branch ?? ''}克制日干`, badTrans.length && `三传凶将：${badTrans.join('、')}`);
  const stepNote = describeTransmissionSteps(transmissions);
  const fuyinNote = describeFuyinTurnClash(data.transmissionRule, data.transmissionPattern, transmissions);
  const ketiExtras = signals(stepNote, fuyinNote);

  return evaluateSchoolRules('liuren', schools, 'leishen', {
    keti: () => ({
      transmissionRule: data.transmissionRule ?? '常规取传',
      transmissionPattern: data.transmissionPattern ? `（${data.transmissionPattern}）` : '',
      threeTransmissions: transmissions.map((t) =>
        `${t.branch}(${t.god}${t.relative ? '·' + t.relative : ''}${voidSet.has(t.branch) ? '·空' : ''})`).join(' → '),
      transmissionFlow, guaTi: data.guaTi?.join('、'), verdictLine, liurenFav, liurenRisk, ketiScore,
      stance: liurenTone(ketiScore, '三传走势'), extra: ketiExtras,
    }),
    bifafu: () => ({
      firstBranch: chu?.branch ?? '', lastBranch: mo?.branch ?? '',
      patterns: (data.patternTags?.length ? formatCappedList(data.patternTags, 6) : '') || '常规传序',
      lessonInteraction, transmissionFlow, verdictLine, bifafuScore,
      stance: liurenTone(bifafuScore, '干支交涉'), concord: he,
      support: direction === '客生主' || direction === '比和',
      opposition: chong, pressure: direction === '客克主',
      liurenFav: liurenFav.slice(0, 1), liurenRisk: liurenRisk.slice(0, 2), keyConclusion: lessonInteraction || verdictLine,
      extra: [...ketiExtras, `项目交涉参考分按${Object.entries(interactionWeights).filter(([, value]) => value)
        .map(([key, value]) => key + value).join('、')}合计，限10至98分，不评赋条吉凶`],
    }),
    leishen: () => ({
      noble, noblePosition, voidBranches: data.xunKong?.join('、') || '无',
      goodTrans, badTrans, goodGods: goodTrans.join('、') || '无', badGods: badTrans.join('、') || '无',
      shenSha: data.shenShaFacts?.length
        ? formatCappedList(data.shenShaFacts, 5, { render: (item) => `${item.name}(${item.target})` })
        : undefined,
      verdictLine, stance: liurenTone(leishenScore, '天将神煞'), moVoid, leishenScore,
    }),
  });
}
