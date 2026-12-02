import { LIUHE_MAP, LIUCHONG_MAP, type EarthlyBranch } from '../ganzhi-foundation';
import { clampScore, compareWuxing, BRANCH_ELEMENT, STEM_ELEMENT } from './shared';
import type { SchoolAlgorithmEvaluation } from './shared';

const LIUREN_AUSPICIOUS_GODS = new Set(['贵人', '青龙', '六合', '太常', '太阴', '天后']);
const LIUREN_CHALLENGE_GODS = new Set(['白虎', '玄武', '螣蛇', '腾蛇', '朱雀', '勾陈', '天空']);

export function evaluateLiurenSchoolAlgorithms(
  data: {
    transmissionRule?: string;
    transmissionPattern?: string;
    guaTi?: string[];
    patternTags?: string[];
    xunKong?: string[];
    noblemanBranch?: string;
    ganzhi?: { day?: string; month?: string; hour?: string };
    fourLessons?: Array<{ name?: string; upper: string; lower?: string; god: string }>;
    threeTransmissions: Array<{ branch: string; god: string; relative?: string; stage?: string }>;
    shenShaFacts?: Array<{ name: string; target: string }>;
  },
  schools: readonly ('keti' | 'bifafu' | 'leishen')[] | undefined,
): SchoolAlgorithmEvaluation[] {
  const unique = [...new Set(schools ?? [])];
  const [chu, zhong, mo] = data.threeTransmissions;
  const voidSet = new Set(data.xunKong ?? []);
  const dayStem = data.ganzhi?.day?.[0] ?? '';
  const dayStemElem = STEM_ELEMENT[dayStem] ?? '';
  const chuElem = chu ? (BRANCH_ELEMENT[chu.branch] ?? '') : '';
  const zhongElem = zhong ? (BRANCH_ELEMENT[zhong.branch] ?? '') : '';
  const moElem = mo ? (BRANCH_ELEMENT[mo.branch] ?? '') : '';

  // 三传初末走势推演
  const chuVoid = chu ? voidSet.has(chu.branch) : false;
  const moVoid = mo ? voidSet.has(mo.branch) : false;
  const chuZhongRel = compareWuxing(chuElem, zhongElem);
  const zhongMoRel = compareWuxing(zhongElem, moElem);
  const moVsDay = dayStemElem && moElem ? compareWuxing(dayStemElem, moElem) : '未明';
  const chuGodGood = chu ? LIUREN_AUSPICIOUS_GODS.has(chu.god) : false;
  const moGodGood = mo ? LIUREN_AUSPICIOUS_GODS.has(mo.god) : false;
  const moGodBad = mo ? LIUREN_CHALLENGE_GODS.has(mo.god) : false;

  const transmissionFlow = (() => {
    const parts: string[] = [];
    if (chuZhongRel === '主生客' && zhongMoRel === '主生客') {
      parts.push('三传顺生递进，势能由初向末汇聚');
    } else if (chuZhongRel === '客生主' && zhongMoRel === '客生主') {
      parts.push('三传逆生回护，主后段反哺起点');
    } else if (chuZhongRel === '主克客' || zhongMoRel === '主克客') {
      parts.push('传间见克，推进过程存在折损或节奏切换');
    } else {
      parts.push('三传气机平缓过渡，重初末落点定性');
    }
    if (chuVoid && moVoid) {
      parts.push('初末皆落旬空，主起止虚浮，须待出空填实方见实效');
    } else if (chuVoid) {
      parts.push(`初传${chu?.branch}落空，主开端犹豫或条件未齐，中末段渐入正轨`);
    } else if (moVoid) {
      parts.push(`末传${mo?.branch}落空，主虎头蛇尾或收口落空，须防尾段变数`);
    }
    if (moVsDay === '客生主' || moVsDay === '比和') {
      parts.push(`末传${mo?.branch}(${moElem})生扶日干${dayStem}(${dayStemElem})，终局向我得助`);
    } else if (moVsDay === '客克主') {
      parts.push(`末传${mo?.branch}(${moElem})克制日干${dayStem}(${dayStemElem})，终局承压宜早留退路`);
    } else if (moVsDay === '主克客') {
      parts.push(`日干克末传${mo?.branch}，终局可凭主动把控收束`);
    } else if (moVsDay === '主生客') {
      parts.push(`日干生末传${mo?.branch}，终局偏重持续投入与耗力`);
    }
    return parts.join('；');
  })();

  const l1 = data.fourLessons?.[0];
  const l3 = data.fourLessons?.[2];
  const lessonInteraction = l1 && l3
    ? (() => {
        const u1 = l1.upper;
        const u3 = l3.upper;
        const rel = compareWuxing(BRANCH_ELEMENT[u1] ?? '', BRANCH_ELEMENT[u3] ?? '');
        const tags: string[] = [
          rel === '比和' ? '干上支上比和（主客同气）'
            : rel === '客生主' ? '支上生干上（事来就我·偏利）'
              : rel === '主生客' ? '干上生支上（我往就事·偏耗）'
                : rel === '主克客' ? '干上克支上（我方主动控局）'
                  : rel === '客克主' ? '支上克干上（外境/对方牵制）'
                    : '干支上神平势',
        ];
        if (LIUHE_MAP[u1 as EarthlyBranch] === u3) tags.push('干支上神六合（易达成协议）');
        if (LIUCHONG_MAP[u1 as EarthlyBranch] === u3) tags.push('干支上神六冲（主客分歧或变动）');
        return `干上${u1}(${l1.god})与支上${u3}(${l3.god})：${tags.join('、')}`;
      })()
    : '';

  const goodTrans = data.threeTransmissions.filter((t) => LIUREN_AUSPICIOUS_GODS.has(t.god)).map((t) => `${t.branch}(${t.god})`);
  const badTrans = data.threeTransmissions.filter((t) => LIUREN_CHALLENGE_GODS.has(t.god)).map((t) => `${t.branch}(${t.god})`);
  const verdictLine = (() => {
    if (moVoid || (moVsDay === '客克主' && moGodBad)) return '终局偏阻或易落空，宜重防范与阶段止损';
    if ((moVsDay === '客生主' || moVsDay === '比和') && moGodGood && !moVoid) return '末传吉将生扶不空，整体走势偏吉可成';
    if (chuVoid && moGodGood) return '初空末吉，先缓后成，待出空填实发力';
    if (chuGodGood && moGodBad) return '初吉末滞，宜趁前段落实核心成果、防后段反复';
    return '三传吉凶互见，宜以中末传落点与日干生克权衡进退';
  })();

  // 三传走势量化评分
  let ketiScore = 58;
  if (chuZhongRel === '主生客' && zhongMoRel === '主生客') ketiScore += 14;
  else if (chuZhongRel === '客生主' && zhongMoRel === '客生主') ketiScore += 8;
  else if (chuZhongRel === '主克客' || zhongMoRel === '主克客') ketiScore -= 8;
  if (moVsDay === '客生主' || moVsDay === '比和') ketiScore += 14;
  else if (moVsDay === '主克客') ketiScore += 6;
  else if (moVsDay === '客克主') ketiScore -= 14;
  else if (moVsDay === '主生客') ketiScore -= 4;
  if (moGodGood) ketiScore += 8;
  if (moGodBad) ketiScore -= 8;
  if (chuVoid) ketiScore -= 6;
  if (moVoid) ketiScore -= 14;
  ketiScore = clampScore(ketiScore);

  // 毕法赋：四课干支上神交涉评分
  let bifafuScore = 56;
  if (l1 && l3) {
    const rel = compareWuxing(BRANCH_ELEMENT[l1.upper] ?? '', BRANCH_ELEMENT[l3.upper] ?? '');
    if (rel === '客生主' || rel === '比和') bifafuScore += 14;
    else if (rel === '主克客') bifafuScore += 6;
    else if (rel === '客克主') bifafuScore -= 12;
    else if (rel === '主生客') bifafuScore -= 5;
    if (LIUHE_MAP[l1.upper as EarthlyBranch] === l3.upper) bifafuScore += 10;
    if (LIUCHONG_MAP[l1.upper as EarthlyBranch] === l3.upper) bifafuScore -= 10;
  }
  if (moVoid) bifafuScore -= 10;
  if (moVsDay === '客生主' || moVsDay === '比和') bifafuScore += 8;
  else if (moVsDay === '客克主') bifafuScore -= 10;
  bifafuScore = clampScore(bifafuScore);

  // 类神神煞：三传吉凶天将净值与空亡评分
  let leishenScore = 56 + goodTrans.length * 10 - badTrans.length * 10;
  if (chuVoid) leishenScore -= 5;
  if (moVoid) leishenScore -= 12;
  if (data.noblemanBranch && !voidSet.has(data.noblemanBranch)) leishenScore += 6;
  leishenScore = clampScore(leishenScore);

  const liurenTone = (s: number, prefix: string): string =>
    s >= 70 ? `${prefix}·走势偏吉` : s >= 50 ? `${prefix}·吉凶互见` : `${prefix}·终局偏阻`;

  const liurenFav: string[] = [];
  const liurenRisk: string[] = [];
  if (moVsDay === '客生主' || moVsDay === '比和') liurenFav.push(`末传${mo?.branch ?? ''}生扶日干`);
  if (goodTrans.length) liurenFav.push(`三传吉将：${goodTrans.join('、')}`);
  if (chuZhongRel === '主生客' && zhongMoRel === '主生客') liurenFav.push('三传顺生递进');
  if (moVoid) liurenRisk.push(`末传${mo?.branch ?? ''}落旬空`);
  if (chuVoid) liurenRisk.push(`初传${chu?.branch ?? ''}落旬空`);
  if (moVsDay === '客克主') liurenRisk.push(`末传${mo?.branch ?? ''}克制日干`);
  if (badTrans.length) liurenRisk.push(`三传凶将：${badTrans.join('、')}`);

  return unique.map((school) => {
    if (school === 'keti') {
      return {
        school,
        label: '九宗门课体派口径',
        ruleFocus: '依九宗门发用传法、课体格局与三传初末走势定事态主线',
        findings: [
          `发用取法：${data.transmissionRule ?? '常规取传'}${data.transmissionPattern ? `（${data.transmissionPattern}）` : ''}`,
          `三传：${data.threeTransmissions.map((t) => `${t.branch}(${t.god}${t.relative ? `·${t.relative}` : ''}${voidSet.has(t.branch) ? '·空' : ''})`).join(' → ')}`,
          `初末走势：${transmissionFlow}`,
          ...(data.guaTi?.length ? [`课体：${data.guaTi.join('、')}`] : []),
          `断语要点：${verdictLine}`,
        ],
        structuredVerdict: {
          stance: liurenTone(ketiScore, '三传走势'),
          primaryFocus: '九宗门发用与三传递进收口',
          favorableSignals: liurenFav.length ? liurenFav : ['三传气机平缓'],
          riskSignals: liurenRisk,
          score: ketiScore,
          keyConclusion: `三传走势分${ketiScore}/100；${verdictLine}`,
        },
      };
    }
    if (school === 'bifafu') {
      return {
        school,
        label: '毕法赋百法派口径',
        ruleFocus: '重四课干支上神交涉、初末传向背与日干生克进退',
        findings: [
          `初传${chu?.branch ?? ''}至末传${mo?.branch ?? ''}，结构标签：${data.patternTags?.slice(0, 6).join('、') || '常规传序'}`,
          ...(lessonInteraction ? [lessonInteraction] : []),
          `初末向背：${transmissionFlow}；裁定：${verdictLine}`,
        ],
        structuredVerdict: {
          stance: liurenTone(bifafuScore, '干支交涉'),
          primaryFocus: '四课干支上神向背与主客关系',
          favorableSignals: [
            ...(lessonInteraction.includes('六合') ? ['干支上神六合'] : []),
            ...(lessonInteraction.includes('支上生干上') || lessonInteraction.includes('比和') ? ['支上向我生比'] : []),
            ...liurenFav.slice(0, 1),
          ],
          riskSignals: [
            ...(lessonInteraction.includes('六冲') ? ['干支上神六冲'] : []),
            ...(lessonInteraction.includes('支上克干上') ? ['支上克制干上'] : []),
            ...liurenRisk.slice(0, 2),
          ],
          score: bifafuScore,
          keyConclusion: `四课干支交涉分${bifafuScore}/100；${lessonInteraction || verdictLine}`,
        },
      };
    }
    return {
      school,
      label: '类神神煞派口径',
      ruleFocus: '重天将乘神吉凶、旬空填实、贵人及核心神煞落支',
      findings: [
        `贵人临${data.noblemanBranch ?? '未列'}，旬空${data.xunKong?.join('、') || '无'}`,
        `三传天将权重：吉将${goodTrans.join('、') || '无'}；凶将${badTrans.join('、') || '无'}`,
        ...(data.shenShaFacts?.length ? [`命中神煞：${data.shenShaFacts.slice(0, 5).map((s) => `${s.name}(${s.target})`).join('、')}`] : []),
        `类神提示：${verdictLine}`,
      ],
      structuredVerdict: {
        stance: liurenTone(leishenScore, '天将神煞'),
        primaryFocus: '三传天将吉凶权重与旬空填实',
        favorableSignals: [
          ...(goodTrans.length ? [`吉将临传(${goodTrans.length}位)：${goodTrans.join('、')}`] : []),
          ...(data.noblemanBranch && !voidSet.has(data.noblemanBranch) ? [`贵人临${data.noblemanBranch}不空`] : []),
        ],
        riskSignals: [
          ...(badTrans.length ? [`凶将临传(${badTrans.length}位)：${badTrans.join('、')}`] : []),
          ...(moVoid ? ['末传落空待填实'] : []),
        ],
        score: leishenScore,
        keyConclusion: `吉将${goodTrans.length}位 vs 凶将${badTrans.length}位，天将神煞分${leishenScore}/100；${verdictLine}`,
      },
    };
  });
}
