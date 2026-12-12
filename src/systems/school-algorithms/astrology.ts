import { WESTERN_PLANET_NAMES_ZH as PLANET_ZH } from '../astrology/constants';
import { buildDispositorChain, calculateClassicalReceptions, type ClassicalPlanet } from '../astrology/dignities';
import { evaluateFixedStarConjunctions, type ArabicPartEntry, type FixedStarConjunction } from '../astrology/lots-and-stars';
import { angularSeparation } from '../astrology/aspects';
import type { QizhengData } from '../qizheng';
import { evaluateQizhengDingDuAndFlanking, qizhengBranchOffset, qizhengStarElement, qizhengStarName } from '../qizheng/tradition';
import type { RenderableHoraryData } from '../horary/prompt';
import { ASPECT_NAME_ZH } from '../horary/radicality-dignity';
import { isKe, isSheng } from '../ganzhi-foundation';
import { formatAstroHouseSystem } from '../prompt-format';
import { evaluateVedicSchoolAlgorithms } from './astrology-vedic';
import { evaluateSchoolRules, clampScore, signals } from './shared';

export { evaluateVedicSchoolAlgorithms };

type Point = { id?: string; name: string; sign: string; house: number; retrograde?: boolean; signIndex?: number; longitude?: number };
type AstroAspectLike = { first: string; second: string; type: string };
type DistBucket = { label: string; members: Array<{ name: string }> };
type ClassicalDignitiesLike = {
  sect?: 'day' | 'night';
  receptions?: ReturnType<typeof calculateClassicalReceptions>;
  minorReceptions?: ReturnType<typeof calculateClassicalReceptions>;
  dispositorChain?: ReturnType<typeof buildDispositorChain>;
  arabicParts?: Record<'fortune' | 'spirit' | 'marriage' | 'career', ArabicPartEntry>;
  fixedStars?: FixedStarConjunction[];
  almutenFiguris?: { winners: string[]; score: number };
};
type AstroFlowLike = {
  firdaria?: { summaryText?: string };
  profection?: { status: string; summaryText?: string };
  zodiacalReleasing?: {
    status: string;
    summaryText?: string;
    spirit?: { releasingStartSignZh?: string; peakSummary?: string[]; loosingOfBondEvents?: Array<{ lbJumpDate: string; l1SignZh: string; jumpFromSignZh: string; jumpToSignZh: string }> };
    fortune?: { releasingStartSignZh?: string; peakSummary?: string[]; loosingOfBondEvents?: Array<{ lbJumpDate: string; l1SignZh: string; jumpFromSignZh: string; jumpToSignZh: string }> };
    schedule?: {
      spirit?: { activeL1?: { signZh: string; startDate: string; endDate: string } | null; activeL2?: { signZh: string; startDate: string; endDate: string; isPostBond?: boolean } | null };
      fortune?: { activeL1?: { signZh: string; startDate: string; endDate: string } | null; activeL2?: { signZh: string; startDate: string; endDate: string; isPostBond?: boolean } | null };
    };
  };
};

const outerPlanets = ['天王星', '海王星', '冥王星'];
const classicalPlanets = ['太阳', '月亮', '水星', '金星', '火星', '木星', '土星'];
const classicalIds = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn']);
const qizhengFivePlanets = new Set(['水星', '金星', '火星', '木星', '土星', '辰星(水)', '太白(金)', '荧惑(火)', '岁星(木)', '镇星(土)']);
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
  data: {
    basis: { dayChart: boolean; houseSystem: string; julianDay?: number };
    input?: { options?: { termsMode?: 'egyptian' | 'ptolemaic' } };
    points: Point[];
    derived?: Point[];
    aspects: readonly unknown[];
    distributions: { retrograde: Array<{ name: string }>; elements?: DistBucket[]; modalities?: DistBucket[] };
    flow?: unknown;
    classicalDignities?: ClassicalDignitiesLike;
  },
  schools: readonly ('modern' | 'traditional' | 'hellenistic' | 'timing')[] | undefined,
) {
  const { points, derived, basis, classicalDignities: dig } = data;
  const hasSignIdx = points.every((p) => typeof p.id === 'string' && typeof p.signIndex === 'number');
  const chain = dig?.dispositorChain ?? (hasSignIdx ? buildDispositorChain(points as Array<{ id: string; signIndex: number }>) : null);
  const hasLon = points.every((p) => typeof p.id === 'string' && typeof p.longitude === 'number');
  const aspects = data.aspects as AstroAspectLike[];
  const termsMode = data.input?.options?.termsMode ?? 'egyptian';
  const majorRecs = dig?.receptions ?? (hasLon
    ? calculateClassicalReceptions(
        points.filter((p) => classicalIds.has(p.id!)).map((p) => ({ id: p.id as ClassicalPlanet, longitude: p.longitude! })),
        aspects,
        { dayChart: basis.dayChart, termsMode },
      )
    : []);
  const minorRecs = dig?.minorReceptions ?? (hasLon
    ? calculateClassicalReceptions(
        points.filter((p) => classicalIds.has(p.id!)).map((p) => ({ id: p.id as ClassicalPlanet, longitude: p.longitude! })),
        aspects,
        { dayChart: basis.dayChart, termsMode, includeMinor: true },
      ).filter((r) => r.directions.some((d) => d.by.some((b) => b === 'triplicity' || b === 'term' || b === 'face')))
    : []);
  const fixedStars = dig?.fixedStars ?? (typeof basis.julianDay === 'number' && hasLon
    ? evaluateFixedStarConjunctions(basis.julianDay, points.map((p) => ({ id: p.id!, name: p.name, longitude: p.longitude! })))
    : []);
  const fixedStarLine = fixedStars.length
    ? `经典恒星(50.29″/年岁差)：${fixedStars.slice(0, 3).map((s) => `${s.starNameZh}(${s.starSign}${s.starDegreeInSign.toFixed(1)}°)合${s.bodyNameZh}(${s.orbDeg.toFixed(2)}°)`).join('；')}`
    : typeof basis.julianDay === 'number' || dig
      ? '经典恒星(50.29″/年岁差)：六星1.5°容许度内无紧合'
      : '';
  const chainLine = formatDispositorSummary(chain);
  const flow = data.flow as AstroFlowLike | undefined;

  return evaluateSchoolRules('astrolabe', schools, 'timing', {
    modern: () => {
      const topEl = data.distributions.elements?.slice().sort((a, b) => b.members.length - a.members.length)[0];
      const zeroEl = data.distributions.elements?.filter((e) => e.members.length === 0).map((e) => e.label) ?? [];
      const outerDisp = chain?.outerDispositors
        ? Object.entries(chain.outerDispositors).map(([o, d]) => `${planetName(o)}→${planetName(d!)}`).join('、')
        : '';
      return {
        data,
        retrograde: names(data.distributions.retrograde).join('、') || '无',
        outer: points.filter((p) => outerPlanets.includes(p.name)).map((p) => `${p.name}落${p.sign}${p.house}宫`).join('、') || '未列',
        extra: signals(
          topEl && `元素重心：${topEl.label}(${topEl.members.length}星)${zeroEl.length ? `；缺${zeroEl.join('、')}` : ''}`,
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
        formatReceptionLine(majorRecs, minorRecs),
        chainLine,
        dig?.almutenFiguris ? `命盘总主星(Almuten)：${dig.almutenFiguris.winners.map(planetName).join('、')}(${dig.almutenFiguris.score}分)` : '',
        fixedStarLine,
      ),
    }),
    hellenistic: () => {
      const fortune = derived?.find((p) => p.id === 'fortune' || p.name.includes('福点'))
        ?? points.find((p) => p.id === 'fortune' || p.name.includes('福点'));
      const parts = dig?.arabicParts;
      const partsLine = parts
        ? `阿拉伯点(${basis.dayChart ? '昼式' : '夜式翻转'})：${(['fortune', 'spirit', 'marriage', 'career'] as const)
            .map((k) => `${parts[k].name}${parts[k].sign}${parts[k].house ? `第${parts[k].house}宫` : ''}[${parts[k].dayFormulaApplied ? '昼式' : '夜式'}]`)
            .join('、')}`
        : derived?.length
          ? `阿拉伯点(${basis.dayChart ? '昼式' : '夜式翻转'})：${derived.map((p) => `${p.name}${p.sign}第${p.house}宫`).join('、')}`
          : '';
      return {
        data,
        fortune,
        extra: signals(partsLine, chainLine, fixedStarLine),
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
      return { data, extra: zrLines };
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
  const sunStar = stars.find((s) => s.name === '太阳');
  const fiveMotions: string[] = [];
  const fiveRisks: string[] = [];
  for (const star of stars) {
    if (!qizhengFivePlanets.has(star.name)) continue;
    const m = (star as { motionState?: string }).motionState;
    const sunSep = sunStar && typeof star.longitude === 'number' && typeof sunStar.longitude === 'number'
      ? angularSeparation(star.longitude, sunStar.longitude) : undefined;
    const fuTag = sunSep !== undefined && sunSep <= 5 ? (sunSep <= 3 ? `伏日焦伤(${sunSep.toFixed(1)}°)` : `近伏日(${sunSep.toFixed(1)}°)`) : '';
    const mTag = star.retrograde ? (m === '留' ? '逆留' : '逆') : m && m !== '顺' ? m : '';
    if (mTag || fuTag) {
      const label = `${star.name}[${signals(mTag, fuTag).join('·')}]`;
      fiveMotions.push(label);
      if (mTag === '逆留' || mTag === '留' || mTag === '逆' || fuTag.includes('焦伤')) fiveRisks.push(label);
    }
  }
  const dingDuHits = dingDuFlanking?.dingDuHits ?? [];
  const dingDuSupport = dingDuHits.filter((h) => h.polarity === 'supportive').map((h) => `${h.star}顶${h.targetLabel}(${h.orbDeg.toFixed(2)}°·${h.relationToDuZhu})`);
  const dingDuRisk = dingDuHits.filter((h) => h.polarity === 'afflicting').map((h) => `${h.star}伤${h.targetLabel}(${h.orbDeg.toFixed(2)}°·${h.relationToDuZhu})`);
  const flankLine = dingDuFlanking
    ? `邻宫夹辅(${dingDuFlanking.flanking.isFlanked ? '成夹' : '未成夹'})：前${dingDuFlanking.flanking.prevPalace.join('、') || '无'}／后${dingDuFlanking.flanking.nextPalace.join('、') || '无'}；三方朝拱${dingDuFlanking.chaoGong.trineStars.join('、') || '无'}`
    : '';
  const dingDuLine = dingDuHits.length
    ? `顶度紧贴(≤3°)：${dingDuHits.slice(0, 4).map((h) => `${h.star}顶${h.targetLabel}${h.orbDeg.toFixed(2)}°(${h.polarity === 'afflicting' ? '克伤' : h.polarity === 'supportive' ? '扶助' : '中性'})`).join('、')}`
    : dingDuFlanking ? '顶度紧贴(≤3°)：命度与度主3°内无紧贴顶度' : '';
  const motionLine = fiveMotions.length ? `五星伏留疾迟：${fiveMotions.join('、')}` : '五星伏留疾迟：五星均顺行无伏留';

  return evaluateSchoolRules('qizheng', schools, 'qintang', {
    guolao: () => {
      const { transforms, yearStem } = tenStemTransforms;
      const describe = (item: typeof transforms[number]) => item.role + item.star + '入' + item.palace;
      const support = [...transforms.filter((item) => item.protectsMing).map(describe), ...dingDuSupport.slice(0, 2)];
      const risk = [...transforms.filter((item) => item.harmsMing || item.turnsDifficult || item.remainderOffends).map(describe), ...dingDuRisk.slice(0, 2), ...fiveRisks.slice(0, 2)];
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

export function evaluateHorarySchoolAlgorithms(
  data: Pick<
    RenderableHoraryData,
    'sect' | 'houseSystem' | 'strictures' | 'voidOfCourse' | 'significatorAspects' | 'lightTransfers' | 'mutualReceptions' | 'planets'
  > & Partial<Pick<RenderableHoraryData, 'querentLord' | 'quesitedLord' | 'moonFlow'>>,
  schools: readonly ('lilly' | 'modern-horary')[] | undefined,
) {
  if (!schools?.length) return [];
  const sectLabel = data.sect === 'day' ? '日生盘' : '夜生盘';
  const houseSystemLabel = data.houseSystem === 'alcabitius'
    ? '阿尔卡比图斯宫位制' : data.houseSystem === 'whole_sign' ? '整宫制' : '雷格蒙塔努斯宫位制';
  const warnCount = data.strictures.filter((s) => s.severity === 'warning').length;
  const cautionCount = data.strictures.length - warnCount;
  const stricturesText = data.strictures.map((s) => s.messageZh.split('：')[0]).slice(0, 3).join('、');
  const mainAsp = data.significatorAspects.querentToQuesited;
  const moonAsp = data.significatorAspects.moonToQuesited;
  const perfects = [mainAsp, moonAsp].some((a) => a?.perfection?.status === 'perfects');
  const blocked = [mainAsp, moonAsp].some((a) => a?.perfection && ['prohibited', 'frustrated', 'refranation'].includes(a.perfection.status));
  const hasRelay = data.lightTransfers.length > 0;
  const fallbackPairs = mainAsp ? [mainAsp.from, mainAsp.to] : [];
  const coreSigs = new Set<string>(
    [...(data.querentLord || data.quesitedLord ? [data.querentLord, data.quesitedLord] : fallbackPairs),
      'moon', ...data.lightTransfers.map((t) => t.carrier)].filter(Boolean) as string[],
  );
  const coreMutuals = data.mutualReceptions.filter((m) => coreSigs.has(m.planetA) && coreSigs.has(m.planetB));
  const hasMutual = coreMutuals.length > 0;
  const moonSign = data.planets.moon.sign;
  const vocException = data.voidOfCourse.isVoid && ['taurus', 'cancer', 'sagittarius', 'pisces'].includes(moonSign);
  const combustPlanets = Object.values(data.planets).filter((p) => p.solarCondition === 'combust').map((p) => p.nameZh);
  const cazimiPlanets = Object.values(data.planets).filter((p) => p.solarCondition === 'cazimi').map((p) => p.nameZh);
  const nextMoon = data.moonFlow?.nextAspectBeforeSignExit;
  const extraMoon = nextMoon
    ? `月亮出座前下相：${ASPECT_NAME_ZH[nextMoon.aspect] ?? nextMoon.aspect}${planetName(nextMoon.other)}(容许${Math.abs(nextMoon.orbDeg).toFixed(1)}°)`
    : '';

  const perfectionSummary = perfects
    ? '核心征象星呈有效入相成事（且优先级高于月亮空亡警示）'
    : hasRelay ? `经第三星${data.lightTransfers.map((t) => t.kind === 'translation' ? '光线传递' : '光线收集').join('/')}成局`
    : blocked ? '入相途中见阻挠或停驻折返' : '未见主要征象星直接入相成事';
  const favSignals = signals(perfects && '征象星入相成事', hasRelay && '光线传递/收集成局',
    hasMutual && `庙旺互容(${coreMutuals.length}组)`, cazimiPlanets.length && `日核加力(${cazimiPlanets.join('、')})`,
    vocException && '月亮空亡落金牛/巨蟹/射手/双鱼例外减免区');
  const riskSignals = signals(warnCount && `审盘高警${warnCount}项`,
    data.voidOfCourse.isVoid && (vocException ? '月亮空亡(属例外星座仍缓)' : '月亮空亡(后劲停滞)'),
    blocked && '成事遇第三方禁止或折返', combustPlanets.length && `日灼受掩(${combustPlanets.join('、')})`);
  const score = clampScore(54 + (perfects ? 20 : 0) + (hasRelay ? 12 : 0) + (hasMutual ? 10 : 0)
    - warnCount * 8 - (data.voidOfCourse.isVoid && !vocException && !perfects ? 14 : 0) - (blocked ? 12 : 0));
  const stance = perfects || hasRelay
    ? (warnCount || data.voidOfCourse.isVoid ? '成局在望·审慎推进' : '征象成事有力')
    : blocked || data.voidOfCourse.isVoid ? '推进受阻·暂欠外缘' : '线索中性·仍须接纳补足';

  return evaluateSchoolRules('horary', schools, 'lilly', {
    lilly: () => ({
      sectLabel, houseSystemLabel,
      strictureSummary: data.strictures.length ? `审盘警示 ${data.strictures.length} 项（高警 ${warnCount} / 提示 ${cautionCount}：${stricturesText}）` : '盘面清澈，未触审盘警示',
      vocSummary: data.voidOfCourse.isVoid ? `月亮空亡${vocException ? '（落 Lilly 例外减免星座，仍可有限成事）' : '（常规无后续入相，行动力偏弱）'}` : '月亮未空亡，行度尚有后续交涉',
      perfectionSummary, extra: signals(extraMoon),
      favSignals: favSignals.length ? favSignals : ['未见显性成事吉兆'],
      riskSignals: riskSignals.length ? riskSignals : ['未见显性审盘阻滞'],
      score, stance, keyConclusion: `${perfectionSummary}；${data.voidOfCourse.isVoid ? '伴月亮空亡' : '月亮行度活跃'}，古典裁定 ${score}/100。`,
    }),
    'modern-horary': () => ({
      sectLabel, houseSystemLabel,
      descriptiveStrictures: data.strictures.length ? `Frawley 描述口径：盘面提示对应「${stricturesText}」之客观进度背景，不作禁断论` : '事态起始清晰，未见盘面前期/尾声警示',
      sameSignCombustNote: combustPlanets.length ? `同座日灼检查：${combustPlanets.join('、')}受日光遮蔽（若涉情感且互容，可兼作倾心依附象意）`
        : cazimiPlanets.length ? `日核宠护：${cazimiPlanets.join('、')}居日心(≤0°17′)` : '七星未见日灼压制',
      perfectionSummary, extra: signals(extraMoon),
      favSignals: favSignals.length ? favSignals : ['可结合接纳与现实行动创造切入点'],
      riskSignals: riskSignals.length ? riskSignals : ['现实阻塞信号较轻'],
      score, stance, keyConclusion: `${perfectionSummary}；审盘警示按现状背景参详，实务评估 ${score}/100。`,
    }),
  });
}
