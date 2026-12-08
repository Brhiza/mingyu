import type { QizhengData } from '../qizheng';
import type { RenderableHoraryData } from '../horary/prompt';
import type { VedicData } from '../vedic';
import { isKe, isSheng } from '../ganzhi-foundation';
import { formatAstroHouseSystem } from '../prompt-format';
import { qizhengBranchOffset, qizhengStarElement, qizhengStarName } from '../qizheng/tradition';
import { evaluateSchoolRules, clampScore, signals } from './shared';

type Point = { id?: string; name: string; sign: string; house: number; retrograde?: boolean };
const outerPlanets = ['天王星', '海王星', '冥王星'];
const classicalPlanets = ['太阳', '月亮', '水星', '金星', '火星', '木星', '土星'];
const names = (rows: readonly { name: string }[]) => rows.map((item) => item.name);

export function evaluateAstrolabeSchoolAlgorithms(
  data: { basis: { dayChart: boolean; houseSystem: string }; points: Point[]; derived?: Point[]; aspects: readonly unknown[];
    distributions: { retrograde: Array<{ name: string }> }; flow?: unknown },
  schools: readonly ('modern' | 'traditional' | 'hellenistic' | 'timing')[] | undefined,
) {
  const { points, derived, basis } = data;
  return evaluateSchoolRules('astrolabe', schools, 'timing', {
    modern: () => ({ data, retrograde: names(data.distributions.retrograde).join('、') || '无',
      outer: points.filter((p) => outerPlanets.includes(p.name)).map((p) => `${p.name}落${p.sign}${p.house}宫`).join('、') || '未列' }),
    traditional: () => ({ data, dayNight: basis.dayChart ? '昼盘' : '夜盘',
      houseSystemLabel: formatAstroHouseSystem(basis.houseSystem),
      classical: points.filter((p) => classicalPlanets.includes(p.name)).map((p) => `${p.name}(${p.sign}${p.house}宫${p.retrograde ? '逆' : ''})`).join('、') }),
    hellenistic: () => ({
      data,
      fortune: derived?.find((p) => p.id === 'fortune' || p.name.includes('福点'))
        ?? points.find((p) => p.id === 'fortune' || p.name.includes('福点')),
    }),
    timing: () => ({ data }),
  });
}

export function evaluateQizhengSchoolAlgorithms(
  data: Pick<QizhengData, 'mingZhu' | 'mingDu' | 'stars' | 'enNan' | 'tenStemTransforms' | 'patterns' | 'timeLords'>,
  schools: readonly ('guolao' | 'qintang')[] | undefined,
) {
  if (!schools?.length) return [];
  const { mingDu, stars, tenStemTransforms, timeLords, patterns } = data;
  const matched = patterns.filter((p) => p.matched);
  const good = matched.filter((p) => p.category === 'auspicious'), bad = matched.filter((p) => p.category === 'malefic');
  return evaluateSchoolRules('qizheng', schools, 'qintang', {
    guolao: () => {
      const { transforms, yearStem } = tenStemTransforms;
      const describe = (item: typeof transforms[number]) => item.role + item.star + '入' + item.palace;
      const support = transforms.filter((item) => item.protectsMing).map(describe);
      const risk = transforms.filter((item) => item.harmsMing || item.turnsDifficult || item.remainderOffends).map(describe);
      const major = timeLords?.currentMajorLimit, minor = timeLords?.currentMinorLimit;
      const limit = major ? major.palace + '，本命守宫' + (names(stars.filter((star) => star.palace === major.palace)).join('、') || '无曜') : '大限资料未列';
      return {
        data, yearStem, transforms: transforms.map(describe).join('、'), support, risk, good: names(good), bad: names(bad),
        enStars: data.enNan.enStars.join('、'), nanStars: data.enNan.nanStars.join('、'),
        limit: limit + (minor ? '，小限' + minor.palace : ''), patterns: names([...good, ...bad]).join('、') || '无',
        moreSupport: support.length > risk.length, score: clampScore(55 + support.length * 5 - risk.length * 7 + good.length * 2 - bad.length * 3),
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
      const degreeSupport = roles(isSheng), degreeRisk = roles(isKe);
      return {
        mingDu, position, strong, weak, degreeSupport, degreeRisk, degree: mingDu.xiuDegree.toFixed(2),
        linked: linked.map(describe).join('、') || '无',
        patterns: good.concat(bad).slice(0, 3).map((p) => p.name + '：' + p.evidence.slice(0, 2).join('、')),
        score: clampScore(58 + (strong ? 12 : 0) - (weak ? 12 : 0) + 5 * (degreeSupport.length - degreeRisk.length)),
      };
    },
  });
}

export function evaluateHorarySchoolAlgorithms(
  data: Pick<
    RenderableHoraryData,
    'sect' | 'houseSystem' | 'strictures' | 'voidOfCourse' | 'significatorAspects' | 'lightTransfers' | 'mutualReceptions' | 'planets'
  >,
  schools: readonly ('lilly' | 'modern-horary')[] | undefined,
) {
  if (!schools?.length) return [];
  const sectLabel = data.sect === 'day' ? '日生盘' : '夜生盘';
  const houseSystemLabel = data.houseSystem === 'alcabitius'
    ? '阿尔卡比图斯宫位制'
    : data.houseSystem === 'whole_sign'
      ? '整宫制'
      : '雷格蒙塔努斯宫位制';
  const warnCount = data.strictures.filter((s) => s.severity === 'warning').length;
  const cautionCount = data.strictures.length - warnCount;
  const stricturesText = data.strictures.map((s) => s.messageZh.split('：')[0]).slice(0, 3).join('、');
  const mainAsp = data.significatorAspects.querentToQuesited;
  const moonAsp = data.significatorAspects.moonToQuesited;
  const perfects = [mainAsp, moonAsp].some((a) => a?.perfection?.status === 'perfects');
  const blocked = [mainAsp, moonAsp].some((a) => a?.perfection && ['prohibited', 'frustrated', 'refranation'].includes(a.perfection.status));
  const hasRelay = data.lightTransfers.length > 0;
  const hasMutual = data.mutualReceptions.length > 0;
  const moonSign = data.planets.moon.sign;
  const vocException = data.voidOfCourse.isVoid && ['taurus', 'cancer', 'sagittarius', 'pisces'].includes(moonSign);
  const combustPlanets = Object.values(data.planets).filter((p) => p.solarCondition === 'combust').map((p) => p.nameZh);
  const cazimiPlanets = Object.values(data.planets).filter((p) => p.solarCondition === 'cazimi').map((p) => p.nameZh);

  const perfectionSummary = perfects
    ? '核心征象星呈有效入相成事（且优先级高于月亮空亡警示）'
    : hasRelay
      ? `经第三星${data.lightTransfers.map((t) => t.kind === 'translation' ? '光线传递' : '光线收集').join('/')}成局`
      : blocked
        ? '入相途中见阻挠或停驻折返'
        : '未见主要征象星直接入相成事';

  const favSignals = signals(
    perfects && '征象星入相成事',
    hasRelay && '光线传递/收集成局',
    hasMutual && `庙旺互容(${data.mutualReceptions.length}组)`,
    cazimiPlanets.length && `日核加力(${cazimiPlanets.join('、')})`,
    vocException && '月亮空亡落金牛/巨蟹/射手/双鱼例外减免区',
  );
  const riskSignals = signals(
    warnCount && `审盘高警${warnCount}项`,
    data.voidOfCourse.isVoid && (vocException ? '月亮空亡(属例外星座仍缓)' : '月亮空亡(后劲停滞)'),
    blocked && '成事遇第三方禁止或折返',
    combustPlanets.length && `日灼受掩(${combustPlanets.join('、')})`,
  );
  const score = clampScore(
    54 + (perfects ? 20 : 0) + (hasRelay ? 12 : 0) + (hasMutual ? 10 : 0)
    - warnCount * 8 - (data.voidOfCourse.isVoid && !vocException && !perfects ? 14 : 0) - (blocked ? 12 : 0),
  );
  const stance = perfects || hasRelay
    ? (warnCount || data.voidOfCourse.isVoid ? '成局在望·审慎推进' : '征象成事有力')
    : blocked || data.voidOfCourse.isVoid
      ? '推进受阻·暂欠外缘'
      : '线索中性·仍须接纳补足';

  return evaluateSchoolRules('horary', schools, 'lilly', {
    lilly: () => ({
      sectLabel,
      houseSystemLabel,
      strictureSummary: data.strictures.length
        ? `审盘警示 ${data.strictures.length} 项（高警 ${warnCount} / 提示 ${cautionCount}：${stricturesText}）`
        : '盘面清澈，未触审盘警示',
      vocSummary: data.voidOfCourse.isVoid
        ? `月亮空亡${vocException ? '（落 Lilly 例外减免星座，仍可有限成事）' : '（常规无后续入相，行动力偏弱）'}`
        : '月亮未空亡，行度尚有后续交涉',
      perfectionSummary,
      favSignals: favSignals.length ? favSignals : ['未见显性成事吉兆'],
      riskSignals: riskSignals.length ? riskSignals : ['未见显性审盘阻滞'],
      score,
      stance,
      keyConclusion: `${perfectionSummary}；${data.voidOfCourse.isVoid ? '伴月亮空亡' : '月亮行度活跃'}，古典裁定 ${score}/100。`,
    }),
    'modern-horary': () => ({
      sectLabel,
      houseSystemLabel,
      descriptiveStrictures: data.strictures.length
        ? `Frawley 描述口径：盘面提示对应「${stricturesText}」之客观进度背景，不作禁断论`
        : '事态起始清晰，未见盘面前期/尾声警示',
      sameSignCombustNote: combustPlanets.length
        ? `同座日灼检查：${combustPlanets.join('、')}受日光遮蔽（若涉情感且互容，可兼作倾心依附象意）`
        : cazimiPlanets.length
          ? `日核宠护：${cazimiPlanets.join('、')}居日心(≤0°17′)`
          : '七星未见日灼压制',
      perfectionSummary,
      favSignals: favSignals.length ? favSignals : ['可结合接纳与现实行动创造切入点'],
      riskSignals: riskSignals.length ? riskSignals : ['现实阻塞信号较轻'],
      score,
      stance,
      keyConclusion: `${perfectionSummary}；审盘警示按现状背景参详，实务评估 ${score}/100。`,
    }),
  });
}

export function evaluateVedicSchoolAlgorithms(
  data: Pick<
    VedicData,
    'basis' | 'lagna' | 'grahas' | 'yogas' | 'shadbala' | 'vargottama' | 'doshas' | 'atmakaraka' | 'charakarakas' | 'karakamshaLagna' | 'dashas' | 'gochara'
  >,
  schools: readonly ('parashari' | 'kp' | 'jaimini' | 'timing')[] | undefined,
) {
  if (!schools?.length) return [];
  const activeYogas = data.yogas.verifiedList.filter((y) => y.present);
  const cancelledYogas = data.yogas.verifiedList.filter((y) => y.cancelled);
  const metShadbala = data.shadbala.ranking.filter((s) => s.meetsMinimum).length;
  const vargottamaCount = data.vargottama.matches.length;
  const d9Debilitated = data.vargottama.matches.some((m) => m.dignityState === 'debilitated');
  const manglik = data.doshas.manglik;
  const dk = data.charakarakas.find((c) => c.role.startsWith('DK')) ?? data.charakarakas[data.charakarakas.length - 1];
  const active = data.dashas.active;
  const gochara = data.gochara;

  return evaluateSchoolRules('vedic', schools, 'parashari', {
    parashari: () => {
      const score = clampScore(52 + activeYogas.length * 8 + metShadbala * 4 + vargottamaCount * 5 - cancelledYogas.length * 6 - (manglik.effectiveSeverity === 'high' ? 8 : 0));
      const favSignals = signals(
        activeYogas.length && `D1成立格局${activeYogas.length}项`,
        metShadbala >= 4 && `Shadbala六力达标${metShadbala}/7星`,
        vargottamaCount && `D1/D9同座(Vargottama)${vargottamaCount}处`,
        manglik.exemptions.length && `火星煞获${manglik.exemptions.length}项豁免`,
      );
      const riskSignals = signals(
        cancelledYogas.length && `已破格格局${cancelledYogas.length}项`,
        d9Debilitated && 'Vargottama见同座落陷，须核Neecha Bhanga',
        manglik.effectiveSeverity !== 'none' && `火星煞净级=${manglik.effectiveSeverity}`,
      );
      return {
        d1Summary: `D1 成立格局 ${activeYogas.length} 项${activeYogas.length ? `（${activeYogas.slice(0, 3).map((y) => y.zhName).join('、')}）` : ''}，破格 ${cancelledYogas.length} 项`,
        shadbalaSummary: `七曜六力达标 ${metShadbala}/7 颗`,
        d9Summary: `D1/D9 同座 ${vargottamaCount} 处；核心宫主D9承托${d9Debilitated ? '含落陷警示' : '整体稳健'}`,
        manglikSummary: `火星煞净级 ${manglik.effectiveSeverity}（命中 ${manglik.hitCount} 参考点${manglik.exemptions.length ? `，豁免 ${manglik.exemptions.length} 项` : ''}）`,
        favSignals: favSignals.length ? favSignals : ['原局结构平稳'],
        riskSignals: riskSignals.length ? riskSignals : ['未见显性破格或强火星煞'],
        score,
        stance: score >= 70 ? 'D1格局与D9根基协同' : score >= 52 ? '舞台与根基并存张力' : '原局承压宜重修守',
        keyConclusion: `D1成立${activeYogas.length}格、六力达标${metShadbala}/7、同座${vargottamaCount}处，综合 ${score}/100。`,
      };
    },
    kp: () => ({
      ayanamsaLabel: `岁差口径：${data.basis.ayanamsaLabel}（交点=${data.basis.nodeModel === 'true' ? '真交点' : '平交点'}）`,
      lagnaNakshatra: `上升落${data.lagna.nakshatra.zhCN}第${data.lagna.nakshatra.pada}足（宿主=${data.lagna.nakshatra.lordZh}）`,
      moonNakshatra: `月亮落${data.grahas.moon.nakshatra.zhCN}第${data.grahas.moon.nakshatra.pada}足（宿主=${data.grahas.moon.nakshatra.lordZh}）`,
      dashaLordSummary: active
        ? `当前大运主星 ${active.vimshottari.maha} / 中运 ${active.vimshottari.antar}（提示：KP 细分 Sub-lord 对岁差和出生时刻极其敏感）`
        : '暂无活跃大运快照',
      favSignals: [`上升宿主${data.lagna.nakshatra.lordZh}`, `月亮宿主${data.grahas.moon.nakshatra.lordZh}`],
      riskSignals: data.basis.ayanamsa === 'krishnamurti' ? ['KP Sub-lord 边界对出生分钟极敏感'] : [`当前岁差非 krishnamurti（现用 ${data.basis.ayanamsa}），如需严格 KP 可切换 options.ayanamsa`],
      stance: '星宿宿主分层清晰',
      keyConclusion: `上升宿主${data.lagna.nakshatra.lordZh}、月亮宿主${data.grahas.moon.nakshatra.lordZh}，须结合宫主连结与时刻精确度裁断。`,
    }),
    jaimini: () => ({
      akSummary: `灵魂星(AK)：${data.atmakaraka.zhName}（${data.atmakaraka.signZh} ${data.atmakaraka.signDeg.toFixed(2)}°，D1第${data.atmakaraka.houseD1}宫→D9${data.atmakaraka.d9SignZh}）`,
      dkSummary: dk ? `配偶星(DK)：${dk.zhName}（${dk.role}）` : '配偶星待列',
      karakamshaSummary: `Karakamsha 上升落 ${data.karakamshaLagna.signZh}`,
      rashiDrishtiHint: 'Rashi Drishti 按基本↔固定(除邻宫)与变动互视参断，注意7星法与含罗睺8星法差异',
      favSignals: [`AK ${data.atmakaraka.zhName}落D9 ${data.atmakaraka.d9SignZh}`, `Karakamsha ${data.karakamshaLagna.signZh}`],
      riskSignals: ['7星法不含罗睺（本引擎默认7星法），解读伴侣与事业联动须防与8星法混淆'],
      stance: `AK ${data.atmakaraka.zhName} 领衔灵魂主轴`,
      keyConclusion: `灵魂星${data.atmakaraka.zhName}与Karakamsha ${data.karakamshaLagna.signZh}构成Jaimini核心参照。`,
    }),
    timing: () => {
      const saturnHeavy = Boolean(gochara.saturn.sadeSatiPhase || gochara.saturn.dhaiyaType);
      const jupFav = gochara.jupiter.effectiveOutlook === 'benefic' && !gochara.jupiter.vedhaActive;
      const doubleHits = gochara.dasha.doubleTransitTargets?.houses.filter((h) => h.active).map((h) => `第${h.house}宫`) ?? [];
      const score = clampScore(56 + (jupFav ? 14 : 0) + (gochara.dasha.natalActivation ? 10 : 0) + (doubleHits.length ? 8 : 0) - (saturnHeavy ? 10 : 0) - (gochara.jupiter.vedhaActive ? 6 : 0));
      return {
        dashaSummary: active ? `Vimshottari：${active.vimshottari.maha}大运 / ${active.vimshottari.antar}中运 / ${active.vimshottari.pratyantar}小运` : '参考时刻未处于大运内',
        yoginiSummary: active ? `辅助运限：Yogini ${active.yogini.maha ?? '无'} / Ashtottari ${active.ashtottari.applicable ? `${active.ashtottari.maha}·${active.ashtottari.antar}` : '未适用'}` : '无辅助运限',
        gocharaSummary: `土星(月起第${gochara.saturn.houseFromMoon}宫${gochara.saturn.sadeSatiPhase ? '·Sade Sati' : ''})；木星(月起第${gochara.jupiter.houseFromMoon}宫·${gochara.jupiter.effectiveOutlook}${gochara.jupiter.vedhaActive ? '·遇Vedha阻滞' : ''})`,
        doubleTransitSummary: doubleHits.length ? `木土双重过境照临：${doubleHits.join('、')}` : '本期未见木土双重过境重叠宫位',
        favSignals: signals(jupFav && '木星过境顺畅无阻滞', gochara.dasha.natalActivation && '过境木星照临大运主星本命', doubleHits.length && `双重过境激活(${doubleHits.join('、')})`),
        riskSignals: signals(saturnHeavy && '处于土星七年半期或小土星磨砺期', gochara.jupiter.vedhaActive && '木星过境受Vedha阻滞降力'),
        score,
        stance: score >= 68 ? '运限与过境协同激活' : score >= 50 ? '推进中有调整阻力' : '阶段承压宜稳守蓄势',
        keyConclusion: `${active ? `${active.vimshottari.maha}/${active.vimshottari.antar}` : '未入运'}窗口配合过境评定 ${score}/100。`,
      };
    },
  });
}
