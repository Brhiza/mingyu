import { YOGINI_LORDS } from 'caelus';
import type { z } from 'zod';
import { formatSchoolGuidance } from '../../prompt/prompt-selection';
import type { vedicInput } from '../../schemas/index';
import vedicData from '../classics/data/vedic.json';
import { formatClassicExcerpts, type ClassicExcerpt } from '../classics/index';
import { bulletList, fillTemplate, formatSections, kvLines } from '../shared/declarative';
import { buildMethodSituationDigest } from '../situation-digest';
import { ASTROLOGY_TOPIC_LABELS } from '../situation-digest/astrology-topic-labels';
import type { calculateVedicData } from '../vedic';
import { ASHTAKOOTA_PERSPECTIVE_LABELS } from './ashtakoota';
import { SAV_GRADE_LABELS } from './ashtakavarga';
import chartTables from './chart-tables.json';
import { GRAHA_NAMES, VEDIC_SCHOOL_LABELS, type GrahaKey } from './constants';
import copy from './data/vedic-interpretation.json';
import {
  DHAIYA_LABELS,
  KALA_SARPA_STATUS_LABELS,
  MANGALIK_SEVERITY_LABELS,
  SADE_SATI_LABELS,
  TRANSIT_OUTLOOK_LABELS,
  TRANSIT_WEIGHT_LABELS,
} from './dosha';

type VedicPromptOptions = z.infer<typeof vedicInput>['prompt'];
type VedicChartData = Awaited<ReturnType<typeof calculateVedicData>>;

const VEDIC_CLASSICS = vedicData as readonly ClassicExcerpt[];

export function formatVedicClassics(include?: boolean): string {
  return include
    ? formatClassicExcerpts(VEDIC_CLASSICS, '典籍片段', copy.classics)
    : '';
}

export function renderVedicData(
  data: VedicChartData,
  question: string,
  options: VedicPromptOptions | undefined,
  normalizeGrahaName: (raw: unknown) => GrahaKey,
) {
  const { name, gender, locationName } = data.input.birth;
  const birthMeta = kvLines([['称谓', name], ['性别', gender === 'male' ? '男' : gender === 'female' ? '女' : undefined],
    ['出生地', locationName]]);
  const placementLines = [
    `- 上升：${data.lagna.signZh} ${data.lagna.signDeg.toFixed(2)}°｜${data.lagna.nakshatra.zhCN}第${data.lagna.nakshatra.pada}足｜九分盘${data.lagna.d9SignZh}｜十分盘${data.lagna.d10SignZh}`,
    ...Object.values(data.grahas).map((g) =>
      `- ${g.zhName}：本命第${g.houseD1}宫 ${g.signZh} ${g.signDeg.toFixed(2)}°${g.retrograde ? '〔逆行〕' : ''}${g.isCombust ? '〔日灼〕' : ''}（${g.dignityZh}）｜${g.nakshatra.zhCN}第${g.nakshatra.pada}足，宿主${g.nakshatra.lordZh}｜九分盘第${g.d9House}宫${g.d9SignZh}｜十分盘第${g.d10House}宫${g.d10SignZh}`),
  ].join('\n');
  const houseLines = data.houses
    .map((h) => `第${h.house}宫（${h.signZh}）：宫主${h.lordZh}飞第${h.lordHouseD1}宫`)
    .join('；');
  const activeYogas = data.yogas.verifiedList
    .filter((y) => y.present || y.status === 'suppressed' || y.status === 'weakened')
    .map((y) => {
      const notes = y.counterevidence.map((item) => item.text).join('、');
      return `- ${y.zhName}〔${y.cancelled ? '已破格' : !y.present && y.status === 'weakened' ? '条件性证据' : y.type + (y.status === 'suppressed' ? '格受压制' : '')}〕：${y.evidence}${notes ? `｜反证 ${notes}` : ''}`;
    })
    .join('\n');
  const strengthLine = data.shadbala.ranking.map((entry) =>
    `${entry.rank}. ${GRAHA_NAMES[entry.key].zh} ${entry.totalVirupas.toFixed(1)}/${entry.minimumVirupas}${entry.meetsMinimum ? '达标' : '未达'}`).join('；');
  const vargottamaLine = data.vargottama.matches.map(({ key, zhName, signZh, dignityState }) =>
    `${key === 'lagna' ? '上升' : zhName}${signZh}${dignityState === 'debilitated' ? '（同座仍落陷）' : ''}`).join('、');
  const keyDrishti = bulletList(data.drishtiNetwork.map((edge) => edge.targetsInHouse.length > 0 && edge.note)).join('\n');
  const vimLines = data.dashas.vimshottariTimeline
    .map((d) => `- ${d.startYearMonth} 至 ${d.endYearMonth}：${d.lordZh}大运（${d.years}年）${d.isActive ? '〔当前大运〕' : ''}`)
    .join('\n');
  const active = data.dashas.active;
  const yoginiLord = (period: string | null) => {
    const lord = period ? YOGINI_LORDS[period as keyof typeof YOGINI_LORDS] : undefined;
    return lord ? GRAHA_NAMES[normalizeGrahaName(lord)].zh : '无活跃记录';
  };
  const ashtottariSummary = (active?.ashtottari.applicable ? `${active.ashtottari.maha}／${active.ashtottari.antar}` : '本命未满足罗睺方位条件');
  const activeDashaLine = active
    ? `- 推运参考：${active.targetUtcDateTime}。大运${active.vimshottari.maha}｜中运${active.vimshottari.antar}｜小运${active.vimshottari.pratyantar}。\n- 辅运主星：三十六年制 ${yoginiLord(active.yogini.maha)}／${yoginiLord(active.yogini.antar)}；一百零八年制 ${ashtottariSummary}。`
    : '- 参考时刻无活跃大运记录。';

  const savLines = data.ashtakavarga.savByHouse
    .map((score, index) => `第${index + 1}宫 ${score} 点（${SAV_GRADE_LABELS[data.ashtakavarga.savGradesByHouse[index]]}）`)
    .join('；');
  const { manglik, kalaSarpa } = data.doshas;
  const describeManglik = (result: typeof manglik) =>
    `${MANGALIK_SEVERITY_LABELS[result.effectiveSeverity]}，命中 ${result.hitCount} 个参考点`
      + (result.exemptions.length ? `，原始分级${MANGALIK_SEVERITY_LABELS[result.rawSeverity]}，判定依据：${result.exemptions.map(({ label, effect }) => `${label}（${MANGALIK_SEVERITY_LABELS[effect]}）`).join('、')}` : '');

  const { referenceTime, saturn, jupiter, dasha } = data.gochara;
  const saturnStage = saturn.sadeSatiPhase ? `土星七年半期${SADE_SATI_LABELS[saturn.sadeSatiPhase]}`
    : saturn.dhaiyaType ? DHAIYA_LABELS[saturn.dhaiyaType] : '未处于七年半期或小土星期';
  const jupiterOutlook = jupiter.effectiveOutlook;
  const vedhaTail = '，原属吉位，效力降为调整位';
  const dashaVedhaNote = jupiter.vedhaActive && dasha.dashaTransitSynergy !== 'none'
    ? '木星阻滞削弱大运联动。'
    : '';
  const doubleTransitEvidence = dasha.doubleTransitTargets ? [
    ...(dasha.doubleTransitTargets.maha?.active ? [`大运主星${GRAHA_NAMES[dasha.doubleTransitTargets.maha.lord].zh}`] : []),
    ...(dasha.doubleTransitTargets.antar?.active ? [`分运主星${GRAHA_NAMES[dasha.doubleTransitTargets.antar.lord].zh}`] : []),
    ...dasha.doubleTransitTargets.houses.filter(({ active }) => active).map(({ house }) => `本命第${house}宫`),
  ] : [];
  const dashaEvidence = dasha.lord
    ? `- 大运联动：当前主星为${GRAHA_NAMES[dasha.lord].zh}。${dasha.natalActivation
      ? (dasha.aspectFromJupiter === 1 ? '过境木星与大运主星本命同宫。' : `过境木星以第${dasha.aspectFromJupiter}宫相位照大运主星本命。`)
      : '未见过境木星照临大运主星本命。'}${dasha.dashaTransitSynergy === 'strong_auspicious' ? '木星月宫与分盘吉点支持较强。' : ''}${dashaVedhaNote}`
    : '';
  const gocharaSection = [
    `参考时刻：${referenceTime}。以下过境以${data.partner ? '甲方' : '本命'}月亮与上升为基准。`,
    `- 土星：${saturn.signZh}，月亮起第${saturn.houseFromMoon}宫、上升起第${saturn.houseFromLagna}宫。${saturnStage}。单星吉点 ${saturn.bavBindus}、总吉点 ${saturn.savBindus}，${TRANSIT_WEIGHT_LABELS[saturn.weight]}。`,
    `- 木星：${jupiter.signZh}，月亮起第${jupiter.houseFromMoon}宫、上升起第${jupiter.houseFromLagna}宫，为${TRANSIT_OUTLOOK_LABELS[jupiterOutlook]}。单星吉点 ${jupiter.bavBindus}、总吉点 ${jupiter.savBindus}，${TRANSIT_WEIGHT_LABELS[jupiter.weight]}。${jupiter.vedhaActive ? `第${jupiter.vedhaHouse}宫见${jupiter.vedhaPlanets.map((planet) => GRAHA_NAMES[planet].zh).join('、')}形成过境阻滞${vedhaTail}。` : ''}`,
    dashaEvidence,
    doubleTransitEvidence.length ? `- 双重过境：土星与木星同时照临${doubleTransitEvidence.join('、')}。` : '',
    saturn.vedhaActive ? `- 土星${saturn.vedhaKind === 'reverse' ? '反向阻滞' : '过境阻滞'}：月亮起第${saturn.vedhaHouse}宫见${saturn.vedhaPlanets.map((planet) => GRAHA_NAMES[planet].zh).join('、')}。` : '',
    data.gochara.nodes
      ? `- 罗睺／计都轴：月亮起第${data.gochara.nodes.rahu.houseFromMoon}／${data.gochara.nodes.ketu.houseFromMoon}宫，上升起第${data.gochara.nodes.rahu.houseFromLagna}／${data.gochara.nodes.ketu.houseFromLagna}宫。`
      : '',
  ].filter(Boolean).join('\n');

  const schoolSection = formatSchoolGuidance(options?.schools, VEDIC_SCHOOL_LABELS, copy.school);
  const digestLines = buildMethodSituationDigest('vedic', data, question);
  const { partner, synastry } = data;
  const synastrySection = partner && synastry ? [
    `甲方${data.input.birth.name?.trim() ? `（${data.input.birth.name.trim()}）` : ''}：上升${data.lagna.signZh}，月亮${data.grahas.moon.signZh}，${data.grahas.moon.nakshatra.zhCN}第${data.grahas.moon.nakshatra.pada}足。火星煞${describeManglik(manglik)}。`,
    `乙方${data.input.birth2?.name?.trim() ? `（${data.input.birth2.name.trim()}）` : ''}：上升${partner.lagna.signZh}，月亮${partner.grahas.moon.signZh}，${partner.grahas.moon.nakshatra.zhCN}第${partner.grahas.moon.nakshatra.pada}足，九分盘月亮落${partner.grahas.moon.d9SignZh}。火星煞${describeManglik(partner.doshas.manglik)}。`,
    `八部合婚（${synastry.perspectiveLabel}）：${synastry.totalScore}/${synastry.maxScore} 分，${synastry.grade}。`,
    `无性别对称口径 ${synastry.perspectiveScores.symmetric} 分；${ASHTAKOOTA_PERSPECTIVE_LABELS.p1_as_groom}（p1_as_groom）${synastry.p1AsGroomTotalScore} 分；${ASHTAKOOTA_PERSPECTIVE_LABELS.p2_as_groom}（p2_as_groom）${synastry.p2AsGroomTotalScore} 分。`,
    ...(synastry.genderBasedPerspectiveLabel ? [`按双方填写的性别对应${synastry.genderBasedPerspectiveLabel}。`] : []),
    `月宿动物矩阵：${synastry.yoni.rule}`,
    synastry.kootas.map((item) => `${item.label} ${item.score}/${item.maxScore}`).join('；'),
    synastry.manglikSummary,
    ...synastry.cancellationReasons.filter((reason) => reason !== synastry.manglikSummary),
    ...synastry.warnings.filter((warning) => warning !== synastry.manglikSummary),
    ...synastry.nadi.referenceReasons,
  ].join('\n') : '';

  const placementSection = `【本命、九分盘、十分盘与月宿】\n${placementLines}\n- D10 十分盘（Dashamsha）参看事业与社会成就。本命第十宫主${data.dashamsha.tenthLord.nameZh}落十分盘第${data.dashamsha.tenthLord.d10House}宫${data.dashamsha.tenthLord.d10SignZh}。`;
  const shadbalaSection = `【七曜六力（Shadbala）与 D1/D9 同座】\n六力模型估算/门槛（Virupas，60 = 1 Rupa，${data.shadbala.shadbalaVersion}） ${strengthLine}。\n口径：${data.shadbala.coverage.join(' ')}\nVargottama ${vargottamaLine || '无'}。`;
  const yogakarakaPrompt = fillTemplate(
    data.yogakarakas.planetsZh.length ? copy.yogakarakaPrompt : copy.noYogakaraka,
    { sign: data.lagna.signZh, planets: data.yogakarakas.planetsZh.join('、') },
  );
  const promptLimitations = [
    ...chartTables.promptLimitations,
    ...(data.input.birth.coordinateAccuracy !== 'user-provided' ? [chartTables.approximateCoordinates] : []),
  ];

  return {
    text: formatSections([
      { lines: [`${synastry ? '【印度占星双盘】' : '【印度占星（Jyotish）命盘】'}\n${birthMeta.length ? `${birthMeta.join('；')}；` : ''}出生时刻 ${data.basis.utcDateTime}；岁差：${data.basis.ayanamsaLabel}；交点：${data.basis.nodeModel === 'true' ? '真交点' : '平交点'}；整宫制。`] },
      { title: '局势要点', lines: [
        synastry ? `八部合婚 ${synastry.totalScore}/${synastry.maxScore} 分，${synastry.grade}。${synastry.manglikSummary}` : '',
        ...digestLines,
      ] },
      { lines: [synastrySection ? `【双人八部合婚】\n${synastrySection}` : ''] },
      { lines: [placementSection] },
      { title: '十二整宫与宫主飞宫', lines: [houseLines] },
      { title: '命格枢纽与灵魂星', lines: [`- ${yogakarakaPrompt}\n- 灵魂星：${data.atmakaraka.zhName}（${data.atmakaraka.signZh} ${data.atmakaraka.signDeg.toFixed(2)}°，本命第${data.atmakaraka.houseD1}宫，九分盘落${data.atmakaraka.d9SignZh}）\n${keyDrishti || '- 本命暂未见跨宫对星照耀。'}\n- 七曜主星：${data.charakarakas.map(({ role, zhName }) => `${role} ${zhName}`).join('、')}。Karakamsha 上升${data.karakamshaLagna.signZh}。`] },
      { lines: [shadbalaSection] },
      { title: '古典格局实证', lines: [activeYogas || copy.noYogas] },
      { title: 'Vimshottari 120年大运时间线', lines: [`- 出生月宿：${data.dashas.birthMoonNakshatra.zhCN}第${data.dashas.birthMoonNakshatra.pada}足，首运主星${data.dashas.birthMoonNakshatra.lordZh}（余运 ${data.dashas.birthMoonNakshatra.balanceYears} 年）\n${activeDashaLine}\n${vimLines}`] },
      { title: '八分盘吉点', lines: [`十二宫总计 ${data.ashtakavarga.grandTotal} 点。\n${savLines}`] },
      { title: '火星煞与蛇局', lines: [`火星煞：${describeManglik(manglik)}。\n蛇局：${KALA_SARPA_STATUS_LABELS[kalaSarpa.status]}${kalaSarpa.typeNameZh ? `，${kalaSarpa.typeNameZh}` : ''}，罗睺第${kalaSarpa.rahuHouse}宫、计都第${kalaSarpa.ketuHouse}宫。`] },
      { title: '土星与木星过境', lines: [gocharaSection] },
      { lines: [schoolSection] },
      { lines: [options?.topic ? `【关注主题】\n${ASTROLOGY_TOPIC_LABELS[options.topic]}` : ''] },
      { lines: [formatVedicClassics(options?.includeClassics)] },
      { title: '任务', lines: [`${synastry ? copy.synastryTask : copy.natalTask}区分盘面事实与传统占星推演。`] },
      { title: '限制', lines: [promptLimitations.join('\n')] },
      { lines: [`【问题】\n${question}`] },
    ]),
  };
}
