import { dingDuOrbText } from '../qizheng/degree-text';
import { formatOrb, formatZodiacDegree, wholeSignHouse } from '../astronomy/circle-math';
import { TRADITIONAL_RULER_BY_SIGN, WESTERN_PLANET_NAMES_ZH as PLANET_ZH } from '../astrology/constants';
import { buildDispositorChain, type calculateClassicalReceptions } from '../astrology/dignities';
import { arabicPartRule, CLASSICAL_FIXED_STARS, FIXED_STAR_RULE } from '../astrology/lots-and-stars';
import type { AstrolabeIndependentData } from '../astrolabe';
import type { AstrolabeClassicalDignities } from '../astrolabe/classical-dignities';
import { uniqueFlowAxisContacts } from '../astrolabe/synastry-axes';
import { solarContactText } from '../qizheng/solar-state';
import type { QizhengData } from '../qizheng';
import { evaluateQizhengDingDuAndFlanking, qizhengBranchOffset, qizhengStarElement, qizhengStarName } from '../qizheng/tradition';
export { evaluateHorarySchoolAlgorithms } from './astrology-horary';
import { isKe, isSheng } from '../ganzhi-foundation';
import { formatAstroHouseSystem } from '../prompt-format';
import { evaluateVedicSchoolAlgorithms } from './astrology-vedic';
import { evaluateSchoolRules, clampScore, signals } from './shared';

export { evaluateVedicSchoolAlgorithms };

const outerPlanets = ['天王星', '海王星', '冥王星'];
const classicalPlanets = ['太阳', '月亮', '水星', '金星', '火星', '木星', '土星'];
const dignityZh: Record<string, string> = { domicile: '入庙', exaltation: '曜升', triplicity: '三分', term: '界', face: '面' };
const names = (rows: readonly { name: string }[]) => rows.map((item) => item.name);
const planetName = (id: string) => (PLANET_ZH as Record<string, string>)[id] ?? id;

function formatReceptionLine(
  receptions: ReturnType<typeof calculateClassicalReceptions>,
  minorReceptions: ReturnType<typeof calculateClassicalReceptions>,
): string {
  const fmtEntry = (r: (typeof receptions)[number]) => {
    const dirs = r.directions.map(({ host, guest, by }) => `${planetName(host)}以${by.map((b) => dignityZh[b] ?? b).join('/')}接纳${planetName(guest)}`);
    return r.mutual ? `${planetName(r.first)}↔${planetName(r.second)}(${r.mutualTypes.map((t) => dignityZh[t] ?? '混合').join('/')})` : dirs.join('；');
  };
  const majors = receptions.filter((r) => r.mutual || r.hasAspect).slice(0, 3).map(fmtEntry);
  const minors = minorReceptions.filter((r) => r.mutual || r.hasAspect).slice(0, 2).map(fmtEntry);
  const all = [...majors, ...minors];
  return all.length ? `五层互容接纳：${all.join('；')}` : '五层互容接纳：七星未见显著互容或相位接纳';
}

function formatDispositorSummary(chain: ReturnType<typeof buildDispositorChain>): string {
  if (!chain) return '';
  const finalStr = chain.finalDispositors.length === 1
    ? `终局定位星${planetName(chain.finalDispositors[0]!)}`
    : chain.selfRulers.length
      ? `多中心自守(${chain.selfRulers.map(planetName).join('、')})`
      : '无单一终局定位星';
  const loops = chain.cycles.map((c) => c.map(planetName).join('→') + `→${planetName(c[0]!)}`);
  return `定位星链：${finalStr}${loops.length ? `；闭环(${loops.join('、')})` : ''}；日链${chain.sunPath.map(planetName).join('→')}；月链${chain.moonPath.map(planetName).join('→')}`;
}

export function evaluateAstrolabeSchoolAlgorithms(
  data: AstrolabeIndependentData & { classicalDignities?: AstrolabeClassicalDignities },
  schools: readonly ('modern' | 'traditional' | 'hellenistic' | 'timing')[] | undefined,
  dig = data.classicalDignities,
  isMinor = false,
) {
  if (!schools?.length) return [];
  const { points, derived, basis, flow } = data;
  const chain = dig?.dispositorChain ?? buildDispositorChain(points);
  const fixedStarRule = FIXED_STAR_RULE;
  const fixedStarLine = !dig?.fixedStars ? '' : dig.fixedStars.length
    ? `${fixedStarRule}：${dig.fixedStars.slice(0, 3).map((s) => `${s.starNameZh}(${s.starSign}${formatZodiacDegree(s.starDegreeInSign, 1)}°)合${s.bodyNameZh}(${formatOrb(s.orbDeg, 2)}°)`).join('；')}`
    : `${fixedStarRule}：按各星容许度（${[...new Set(CLASSICAL_FIXED_STARS.map(s => s.maxOrbDeg))].join('°/')}°）未见紧合`;
  const chainLine = formatDispositorSummary(chain);

  return evaluateSchoolRules('astrolabe', schools, 'timing', {
    modern: () => {
      const maxCount = Math.max(...data.distributions.elements.map(e => e.members.length));
      const topEl = data.distributions.elements.filter(e => e.members.length === maxCount);
      const zeroEl = data.distributions.elements?.filter((e) => e.members.length === 0).map((e) => e.label) ?? [];
      const outerDisp = chain?.outerDispositors
        ? Object.entries(chain.outerDispositors).map(([o, d]) => `${planetName(o)}→${planetName(d!)}`).join('、')
        : '';
      return {
        data,
        retrograde: names(data.distributions.retrograde).join('、') || '无',
        outer: points.filter((p) => outerPlanets.includes(p.name)).map((p) => `${p.name}落${p.sign}${p.house}宫`).join('、') || '未列',
        extra: signals(
          topEl.length && `元素重心：${topEl.map(e => e.label).join('、')}(${topEl.length > 1 ? '并列各' : ''}${maxCount}星)${zeroEl.length ? `；缺${zeroEl.join('、')}` : ''}`,
          outerDisp && `外行星古典定位：${outerDisp}`,
        ),
      };
    },
    traditional: () => ({
      data,
      dayNight: basis.dayChart ? '昼盘' : '夜盘',
      houseSystemLabel: formatAstroHouseSystem(basis.houseSystem),
      classical: points.filter((p) => classicalPlanets.includes(p.name)).map((p) => `${p.name}(${p.sign}${p.house}宫${p.retrograde ? '逆' : ''})`).join('、'),
      extra: signals(
        dig ? formatReceptionLine(dig.receptions, dig.minorReceptions ?? []) : '未列古典接纳明细',
        chainLine,
        dig?.almutenFiguris ? `命盘总主星(Almuten)：${dig.almutenFiguris.winners.map(planetName).join('、')}(${dig.almutenFiguris.score}分)` : '',
        fixedStarLine,
      ),
    }),
    hellenistic: () => {
      const fortune = derived?.find((p) => p.id === 'fortune' || p.name.includes('福点'))
        ?? points.find((p) => p.id === 'fortune' || p.name.includes('福点'));
      const parts = dig?.arabicParts;
      const asc = data.angles?.find(p => p.id === 'asc');
      const projection = [points.find(p => p.id === 'sun'), points.find(p => p.id === 'moon'),
        parts?.fortune ?? fortune, parts?.spirit ?? derived?.find(p => p.id === 'spirit')];
      const wholeSign = asc?.signIndex === undefined ? '未列上升星座，整宫定位缺证'
        : `整宫另计：上升${asc.sign}为一宫，宫主${planetName(TRADITIONAL_RULER_BY_SIGN[asc.signIndex]!)}；` +
          projection.flatMap(p => p?.signIndex === undefined ? [] : [`${p.name}第${wholeSignHouse(p.signIndex, asc.signIndex!)}宫`]).join('、');
      const partsLine = parts
        ? `阿拉伯点(原盘${formatAstroHouseSystem(basis.houseSystem)}制，${arabicPartRule(basis.dayChart, parts.fortune)})：${(['fortune', 'spirit', 'marriage', 'career'] as const)
            .filter(k => !isMinor || k !== 'marriage')
            .map((k) => `${parts[k].name}${parts[k].sign}${parts[k].house ? `第${parts[k].house}宫` : ''}[${parts[k].dayFormulaApplied ? '昼式' : '夜式'}]`)
            .join('、')}`
        : derived?.length
          ? `阿拉伯点(原盘)：${derived.filter(p => p.id === 'fortune' || p.id === 'spirit').map((p) => `${p.name}${p.sign}第${p.house}宫`).join('、')}`
          : '';
      return {
        data,
        fortune,
        extra: signals(partsLine, wholeSign, chainLine, fixedStarLine),
      };
    },
    timing: () => {
      const zr = flow?.zodiacalReleasing;
      const zrLines: string[] = [];
      if (zr?.status === 'calculated') {
        const sL1 = zr.schedule?.spirit?.activeL1;
        const fL1 = zr.schedule?.fortune?.activeL1;
        const sL2 = zr.schedule?.spirit?.activeL2;
        const lbCount = (zr.spirit?.loosingOfBondEvents?.length ?? 0) + (zr.fortune?.loosingOfBondEvents?.length ?? 0);
        const sText = sL1 ? `精神点L1 ${sL1.signZh}(${sL1.startDate}~${sL1.endDate})${sL2 ? `/L2 ${sL2.signZh}${sL2.isPostBond ? '[解绑后]' : ''}` : ''}` : '';
        const fText = fL1 ? `福点L1 ${fL1.signZh}(${fL1.startDate}~${fL1.endDate})` : '';
        zrLines.push(`黄道释放(ZR)：${signals(sText, fText).join('；') || zr.summaryText || '已计算'}${lbCount ? `；解绑转折(LB) ${lbCount} 处` : ''}`);
      }
      if (flow?.profection?.status === 'calculated' && flow.profection.summaryText) {
        zrLines.push(`年小限：${flow.profection.summaryText}`);
      }
      if (flow?.firdaria?.summaryText) {
        zrLines.push(`法达星限：${flow.firdaria.summaryText}`);
      }
      const snapshots = signals(
        flow?.transit ? `行运${uniqueFlowAxisContacts(flow.transit.aspects).length}相位` : '',
        flow?.solarReturn?.status === 'calculated' && `太阳返照${flow.solarReturn.charts.length}盘`,
        flow?.secondary?.status === 'calculated' && `次限${uniqueFlowAxisContacts(flow.secondary.aspects).length}相位`,
        flow?.tertiary?.status === 'calculated' && `三限${uniqueFlowAxisContacts(flow.tertiary.aspects).length}相位`,
        flow?.solarArc?.status === 'calculated' && `太阳弧${uniqueFlowAxisContacts(flow.solarArc.aspects).length}相位`,
        flow?.period ? `本页扫描${flow.period.events.length}条事件` : '',
      );
      const timingStatus = !flow ? '未附指定瞬时推运快照，若另列轻量补算仅据其明示窗口'
        : snapshots.length || zrLines.length
          ? `参考${flow.reference.utcDateTime}：${snapshots.join('、') || '仅核下列周期'}`
          : '本次未取得有效推运快照或周期，不据本命或地理线推断时点';
      return { timingStatus, extra: zrLines };
    },
  });
}

export function evaluateQizhengSchoolAlgorithms(
  data: Pick<QizhengData, 'mingZhu' | 'mingDu' | 'stars' | 'enNan' | 'tenStemTransforms' | 'patterns' | 'timeLords'>
    & Partial<Pick<QizhengData, 'dingDuFlanking'>>,
  schools: readonly ('guolao' | 'qintang')[] | undefined,
) {
  if (!schools?.length) return [];
  const { mingDu, stars, tenStemTransforms, timeLords, patterns } = data;
  const matched = patterns.filter((p) => p.matched);
  const good = matched.filter((p) => p.category === 'auspicious');
  const bad = matched.filter((p) => p.category === 'malefic');
  const dingDuFlanking = data.dingDuFlanking ?? (
    typeof (mingDu as { longitude?: number }).longitude === 'number' && mingDu.duZhu && mingDu.signBranch
      ? evaluateQizhengDingDuAndFlanking({ mingZhu: data.mingZhu, mingDu: mingDu as QizhengData['mingDu'], stars })
      : undefined
  );
  const fiveMotions: string[] = [];
  const fiveRisks: string[] = [];
  for (const star of stars) {
    if (!star.solarState) continue;
    const m = (star as { motionState?: string }).motionState;
    const fuTag = solarContactText(star, 1);
    const mTag = star.retrograde ? (m === '留' ? '逆留' : '逆') : m && m !== '顺' ? m : '';
    if (mTag || fuTag) {
      const label = `${star.name}[${signals(mTag, fuTag).join('·')}]`;
      fiveMotions.push(label);
      if (mTag === '逆留' || mTag === '留' || mTag === '逆' || star.solarState === '伏日焦伤') fiveRisks.push(label);
    }
  }
  const dingDuHits = dingDuFlanking?.dingDuHits ?? [];
  const dingDuSupport = dingDuHits.filter((h) => h.polarity === 'supportive').map((h) => `${h.star}顶${h.targetLabel}(${dingDuOrbText(h)}°·${h.relationToDuZhu})`);
  const dingDuRisk = dingDuHits.filter((h) => h.polarity === 'afflicting').map((h) => `${h.star}伤${h.targetLabel}(${dingDuOrbText(h)}°·${h.relationToDuZhu})`);
  const flankLine = dingDuFlanking
    ? `邻宫夹辅(${dingDuFlanking.flanking.isFlanked ? '成夹' : '未成夹'})：前${dingDuFlanking.flanking.prevPalace.join('、') || '无'}／后${dingDuFlanking.flanking.nextPalace.join('、') || '无'}；三方朝拱${dingDuFlanking.chaoGong.trineStars.join('、') || '无'}`
    : '';
  const dingDuLine = dingDuHits.length
    ? `顶度紧贴(≤3°)：${dingDuHits.map((h) => `${h.star}顶${h.targetLabel}${dingDuOrbText(h)}°(${h.polarity === 'afflicting' ? '克伤' : h.polarity === 'supportive' ? '扶助' : '中性'})`).join('、')}`
    : dingDuFlanking ? '顶度紧贴(≤3°)：命度与度主3°内无紧贴顶度' : '';
  const motionLine = fiveMotions.length ? `五星伏留疾迟：${fiveMotions.join('、')}` : '五星伏留疾迟：五星均顺行无伏留';

  return evaluateSchoolRules('qizheng', schools, 'qintang', {
    guolao: () => {
      const { transforms, yearStem } = tenStemTransforms;
      const describe = (item: typeof transforms[number]) => item.role + item.star + '入' + item.palace;
      const support = [...transforms.filter((item) => item.protectsMing).map(describe), ...dingDuSupport];
      const risk = [...transforms.filter((item) => item.harmsMing || item.turnsDifficult || item.remainderOffends).map(describe), ...dingDuRisk, ...fiveRisks];
      const major = timeLords?.currentMajorLimit, minor = timeLords?.currentMinorLimit;
      const limit = major ? major.palace + '，本命守宫' + (names(stars.filter((star) => star.palace === major.palace)).join('、') || '无曜') : '大限资料未列';
      return {
        data, yearStem, transforms: transforms.map(describe).join('、'), support, risk, good: names(good), bad: names(bad),
        enStars: data.enNan.enStars.join('、'), nanStars: data.enNan.nanStars.join('、'),
        limit: limit + (minor ? '，小限' + minor.palace : ''), patterns: names([...good, ...bad]).join('、') || '无',
        extra: signals(dingDuLine, motionLine),
        moreSupport: support.length > risk.length,
        score: clampScore(55 + support.length * 5 - risk.length * 7 + good.length * 2 - bad.length * 3),
      };
    },
    qintang: () => {
      const duZhu = stars.find((star) => qizhengStarName(star.name) === qizhengStarName(mingDu.duZhu));
      const strong = duZhu?.dignityStates?.some((state) => state === 'temple' || state === 'exalted');
      const weak = duZhu?.retrograde || duZhu?.dignityStates?.includes('fall');
      const linked = stars.filter((star) => [0, 4, 6, 8].includes(qizhengBranchOffset(star.signBranch, mingDu.signBranch)));
      const position = duZhu ? `${duZhu.name}落${duZhu.palace}、${duZhu.xiu}宿` : mingDu.duZhu + '待定位';
      const describe = (star: typeof stars[number]) => `${star.name}在${star.palace}（${star.signBranch}）`;
      const element = qizhengStarElement(mingDu.duZhu) ?? '';
      const roles = (relates: typeof isKe) => linked.filter((star) => relates(qizhengStarElement(star.name) ?? '', element)).map(describe);
      const degreeSupport = [...roles(isSheng), ...dingDuSupport];
      const degreeRisk = [...roles(isKe), ...dingDuRisk];
      return {
        mingDu, position, strong, weak, degreeSupport, degreeRisk, degree: mingDu.xiuDegree.toFixed(2),
        linked: linked.map(describe).join('、') || '无',
        patterns: good.concat(bad).slice(0, 3).map((p) => p.name + '：' + p.evidence.slice(0, 2).join('、')),
        extra: signals(dingDuLine, flankLine, motionLine),
        score: clampScore(58 + (strong ? 12 : 0) - (weak ? 12 : 0) + 5 * (degreeSupport.length - degreeRisk.length) + (dingDuFlanking?.flanking.isFlanked ? 3 : 0)),
      };
    },
  });
}
