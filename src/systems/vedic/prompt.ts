import { formatSandhiNotice } from './sandhi-notice';
import { ingressLordComparison } from './ingress-lords';
import { comparisonText } from '../shared/comparison-text';
import { promptInlineValue } from '../../prompt/prompt-question';
import { vedicDegree as degree } from './degree-precision';
import { classifyVedicCombustion } from './yoga-evidence';
import { formatPanchangaElongation, formatPanchangaYoga } from './panchanga';
import type { z } from 'zod';
import { formatSchoolGuidance } from '../../prompt/prompt-selection';
import type { vedicInput } from '../../schemas/index';
import vedicData from '../classics/data/vedic.json';
import { formatClassicExcerpts, type ClassicExcerpt } from '../classics/types';
import { evaluateVedicSchoolAlgorithms } from '../school-algorithms/astrology-vedic';
import { formatSchoolAlgorithmSection } from '../school-algorithms/format';
import { bulletList, formatGenderLabel, formatSections, kvLines } from '../shared/declarative';
import { formatSkyInstant } from '../shared/sky-clock';
import { chinaDstAdvisory } from '../birth-time';
import { sanitizeMinorRomanceWording } from '../minor-guard';
import { parseQuestionContext } from '../question-context';
import { digestVedic } from '../situation-digest/vedic';
import type { DigestRecord } from '../situation-digest/types';
import { stripNegatedClauses, stripQuestionBackground } from '../question-context';
import { ASTROLOGY_TOPIC_LABELS } from '../situation-digest/astrology-topic-labels';
import { ASHTAKAVARGA_PLANETS } from './ashtakavarga';
import { rashiDrishtiSigns } from './jaimini';
import { ASHTAKOOTA_PERSPECTIVE_LABELS } from './ashtakoota';
import { GRAHA_NAMES, RASHIS, VEDIC_SCHOOL_LABELS, type GrahaKey } from './constants';
import { formatHigherVargaSummary, type ShodashavargaKey } from './vargas';
import copy from './data/vedic-interpretation.json';
import { KALA_SARPA_STATUS_LABELS, MANGALIK_SEVERITY_LABELS } from './dosha';
import {
  buildVedicD9ShiftTags,
  buildVedicD9SeventhLine,
  buildVedicDashaAdjudication,
  buildVedicGocharaSection,
  buildVedicYogasAndCounterevidence,
  evaluateD9DignityState,
  resolveVedicFocus,
  type VedicChartData,
} from './adjudication';
import { buildVedicTopicFocusBlock } from './topic-focus';

type VedicPromptOptions = z.infer<typeof vedicInput>['prompt'];

const VEDIC_CLASSICS = vedicData as readonly ClassicExcerpt[];

export function formatVedicClassics(
  include?: boolean,
  data?: Pick<VedicChartData, 'yogas' | 'shadbala' | 'vargottama' | 'doshas' | 'dashas'>,
  schools?: readonly string[],
): string {
  if (!include) return '';
  if (!data) {
    return formatClassicExcerpts(VEDIC_CLASSICS.slice(0, 4), '典籍片段', copy.classics);
  }
  const hasViparita = data.yogas.verifiedList.some((y) => /Viparita|逆转/i.test(y.zhName) || /Viparita/i.test(y.id ?? ''));
  const hasMoonYoga = data.yogas.verifiedList.some((y) => /Kemadruma|Gajakesari/i.test(y.id ?? y.zhName));
  const hasDebilitated = Object.values(data.yogas.verifiedList).some((y) => /Neecha/i.test(y.id ?? y.zhName)) || data.vargottama.matches.some((m) => m.dignityState === 'debilitated');
  const hasManglik = data.doshas.manglik.rawSeverity !== 'none' || data.doshas.manglik.exemptions.length > 0;
  const wantJaimini = schools?.includes('jaimini');
  const picked = VEDIC_CLASSICS.filter((entry) => {
    const title = entry.title ?? '';
    if (title.includes('行星尊贵、庙旺')) return true;
    if (title.includes('二十七宿起运')) return Boolean(data.dashas.active || schools?.includes('timing'));
    if (title.includes('方向力量')) return data.shadbala.ranking.length > 0;
    if (title.includes('凶宫主互落凶宫')) return hasViparita;
    if (title.includes('D1 舞台、D9 成色')) return data.vargottama.matches.length > 0 || Boolean(data.dashas.active);
    if (title.includes('Kemadruma')) return hasMoonYoga;
    if (title.includes('落陷化解')) return hasDebilitated;
    if (title.includes('火星煞')) return hasManglik;
    if (title.includes('Rashi Drishti')) return Boolean(wantJaimini);
    return false;
  }).slice(0, 5);
  return formatClassicExcerpts(picked.length ? picked : VEDIC_CLASSICS.slice(0, 4), '典籍片段', copy.classics);
}

export function renderVedicData(
  data: VedicChartData,
  question: string,
  options: VedicPromptOptions | undefined,
  normalizeGrahaName: (raw: unknown) => GrahaKey,
) {
  const { name, gender, locationName } = data.input.birth;
  const birthMeta = kvLines([
    ['称谓', promptInlineValue(name)],
    ['性别', formatGenderLabel(gender) || undefined],
    ['出生地', promptInlineValue(locationName)],
  ]);
  birthMeta.push(`坐标 (${data.basis.coordinates.latitude}, ${data.basis.coordinates.longitude})`);
  const wantKp = Boolean(options?.schools?.includes('kp'));
  const wantJaimini = Boolean(options?.schools?.includes('jaimini'));
  const isDetailed = Boolean(options?.includeClassics || wantJaimini || options?.schools?.includes('timing'));
  const {
    effectiveFocusTopic,
    hasRelCue,
    focusCfg,
    needD10,
    focusHouseSet,
    focusDisplayLabel,
    isMinor,
  } = resolveVedicFocus(data, question, options?.topic, isDetailed);
  const sandhiNotice = formatSandhiNotice(data);
  const { panchanga } = data;
  const elongation = formatPanchangaElongation(panchanga.tithi.elongationDeg, 1);
  const yogaDegrees = formatPanchangaYoga(panchanga.nityaYoga.sumDeg, 1);
  const panchangaLine = `- 五要历（Panchanga）：${panchanga.vara.zh}｜月相历元：${panchanga.tithi.pakshaZh}第${panchanga.tithi.pakshaDay}日（Tithi ${panchanga.tithi.number}·${panchanga.tithi.sanskrit}，日月黄经差${elongation}°）｜月宿${panchanga.nakshatra.zhCN}${panchanga.nakshatra.pada}足｜常瑜伽${panchanga.nityaYoga.sanskrit}(${panchanga.nityaYoga.zh}·${panchanga.nityaYoga.nature}，日月黄经和${yogaDegrees}°)｜半月相${panchanga.karana.sanskrit}(${panchanga.karana.zh}·${panchanga.karana.kindZh})`;
  const kpTag = (kp: { starLordZh: string; subLordZh: string; kpNumber: number }) =>
    (isDetailed || wantKp ? `，宿主${kp.starLordZh}·分主${kp.subLordZh}(KP${kp.kpNumber})` : '');
  const placementLines = [
    `- 上升：${data.lagna.signZh}${degree(data.lagna, 1, wantKp || isDetailed ? data.lagna.kp : undefined)}°${sandhiNotice ? '（⚠️' + sandhiNotice + '）' : ''}｜${data.lagna.nakshatra.zhCN}${data.lagna.nakshatra.pada}足${kpTag(data.lagna.kp)}｜D9 ${data.lagna.d9SignZh}${needD10 ? `｜D10 ${data.lagna.d10SignZh}` : ''}`,
    panchangaLine,
    ...Object.values(data.grahas).map((g) => {
      const d9s = evaluateD9DignityState(g);
      const d9Tag = d9s !== '平' ? `(${d9s})` : g.dignityState === 'debilitated' ? '(脱陷)' : '';
      const burn = g.isCombust ? classifyVedicCombustion(g.lon, data.grahas.sun.lon) : undefined;
      const combustFull = burn ? (burn.isMild ? `〔轻度日光·${burn.mildEvidence}〕` : '〔日灼〕') : '';
      const combustShort = burn ? (burn.isMild ? '·轻灼' : '·灼') : '';
      return isDetailed
        ? `- ${g.zhName}：本命第${g.houseD1}宫 ${g.signZh} ${degree(g, 2, g.kp)}°${g.retrograde ? '〔逆行〕' : ''}${combustFull}（${g.dignityZh}）｜${g.nakshatra.zhCN}第${g.nakshatra.pada}足，宿主${g.nakshatra.lordZh}·分主${g.kp.subLordZh}(KP${g.kp.kpNumber})｜九分盘第${g.d9House}宫${g.d9SignZh}${d9Tag}｜十分盘第${g.d10House}宫${g.d10SignZh}`
        : `- ${g.zhName}：D1 ${g.houseD1}宫${g.signZh}${degree(g, 1, wantKp ? g.kp : undefined)}°(${g.dignityZh}${g.retrograde ? '·逆' : ''}${combustShort})｜${g.nakshatra.zhCN}${g.nakshatra.pada}足(${g.nakshatra.lordZh})${wantKp ? `，宿主${g.nakshatra.lordZh}·分主${g.kp.subLordZh}(KP${g.kp.kpNumber})` : ''}｜D9 ${g.d9House}宫${g.d9SignZh}${d9Tag}${needD10 ? `｜D10 ${g.d10House}宫${g.d10SignZh}` : ''}`;
    }),
  ].join('\n');

  const visibleHouses = isDetailed ? data.houses : data.houses.filter((h) => focusHouseSet.has(h.house));
  const hiddenHouses = isDetailed ? [] : data.houses.filter((h) => !focusHouseSet.has(h.house));
  const combustLordSet = new Set(Object.values(data.grahas).filter((g) => g.isCombust).map((g) => g.zhName));
  const roles = data.lagnaFunctionalRoles;
  const roleSummaryLine = isDetailed
    ? `功能星曜：命主${GRAHA_NAMES[roles.lagnaLord].zh}；吉星(${roles.functionalBenefics.map((k) => GRAHA_NAMES[k].zh).join('、')})；凶星(${roles.functionalMalefics.map((k) => GRAHA_NAMES[k].zh).join('、') || '无'})；凶宫主6/8/12(${roles.dusthanaLords.map((k) => GRAHA_NAMES[k].zh).join('、')})；死穴Maraka(${roles.marakaLords.map((k) => GRAHA_NAMES[k].zh).join('、')})。`
    : '';
  const kpSummaryLines = (isDetailed || wantKp) ? (() => {
    const cuspSys = data.kp.cuspSystem === 'placidus' ? 'Placidus宫头' : '等宫兜底';
    const fmtCusp = (c: (typeof data.kp.cusps)[number]) =>
      `${c.house}宫(${c.signZh}${degree(c, 1, c)}°:${c.signLordZh}/${c.starLordZh}/${c.subLordZh}/${c.subSubLordZh}#${c.kpNumber})`;
    const grahasText = (['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', 'rahu', 'ketu'] as const)
      .map((k) => {
        const p = data.kp.grahas[k];
        return `${GRAHA_NAMES[k].zh}(${p.signLordZh}/${p.starLordZh}/${p.subLordZh}/${p.subSubLordZh}#${p.kpNumber})`;
      })
      .join(' ');
    return [
      `KP 1/249 宿分主（星座主/宿主/分主/细分主，${cuspSys}）：上升(${data.kp.lagna.signLordZh}/${data.kp.lagna.starLordZh}/${data.kp.lagna.subLordZh}/${data.kp.lagna.subSubLordZh}#${data.kp.lagna.kpNumber})；${grahasText}。`,
      `KP 1–6宫头分主：${data.kp.cusps.slice(0, 6).map(fmtCusp).join('｜')}。`,
      `KP 7–12宫头分主：${data.kp.cusps.slice(6, 12).map(fmtCusp).join('｜')}。`,
    ];
  })() : [];
  const karakaDegrees = data.jaimini.charakarakas8.map(c => c.effectiveDeg);
  const karakamsha8Note = data.jaimini.karakamsha8.signIndex !== data.jaimini.karakamsha.signIndex
    ? `；8星法Karakamsha ${data.jaimini.karakamsha8.signZh}(AK:${data.jaimini.karakamsha8.akZhName})`
    : '';
  const fmtRashiDrishti = (label: string, sIdx: number) =>
    `${label}(${RASHIS[sIdx].zhCN.replace('座', '')})↔${rashiDrishtiSigns(sIdx).map((t) => RASHIS[t].zhCN.replace('座', '')).join('/')}`;
  const jaiminiDrishtiLine = (isDetailed || wantJaimini)
    ? `；Rashi Drishti实算：${[
        fmtRashiDrishti('AK', data.grahas[data.atmakaraka.key as GrahaKey].signIndex),
        fmtRashiDrishti('AL', data.jaimini.arudhaLagna.signIndex),
        fmtRashiDrishti('UL', data.jaimini.upapadaLagna.signIndex),
        fmtRashiDrishti('Karakamsha', data.jaimini.karakamsha.signIndex),
      ].join('、')}`
    : '';
  const jaiminiHouseLine = (isDetailed || wantJaimini)
    ? `Jaimini 参数：Karakamsha ${data.jaimini.karakamsha.signZh}(合D1第${data.jaimini.karakamsha.houseFromD1Lagna}宫·D9第${data.jaimini.karakamsha.d9HouseFromD9Lagna}宫)${karakamsha8Note}；AL ${data.jaimini.arudhaLagna.signZh}(D1第${data.jaimini.arudhaLagna.houseD1}宫${data.jaimini.arudhaLagna.exceptionApplied ? '·BPHS例外校正' : ''})；UL ${data.jaimini.upapadaLagna.signZh}(D1第${data.jaimini.upapadaLagna.houseD1}宫${data.jaimini.upapadaLagna.exceptionApplied ? '·BPHS例外校正' : ''})；8星对照(含罗睺30-deg)：${data.jaimini.charakarakas8.map((c) => `${c.role}:${c.zhName}(${comparisonText(c.effectiveDeg, 1, 0, 30, ...karakaDegrees)}°)`).join('、')}${jaiminiDrishtiLine}。`
    : '';
  const houseLines = [
    `${!isDetailed ? `焦点(${focusDisplayLabel})：` : ''}${visibleHouses
      .map((h) => `第${h.house}宫(${h.signZh})主${h.lordZh}${combustLordSet.has(h.lordZh) ? '(日灼)' : ''}飞第${h.lordHouseD1}宫`)
      .join('；')}`,
    hiddenHouses.length
      ? `其余宫主：${hiddenHouses.map((h) => `${h.house}宫(${h.signZh})主${h.lordZh}${combustLordSet.has(h.lordZh) ? '(日灼)' : ''}→${h.lordHouseD1}宫`).join('｜')}`
      : '',
    roleSummaryLine,
    ...kpSummaryLines,
    jaiminiHouseLine,
  ].filter(Boolean).join('\n');

  const { activeYogas, afflictionCounterLine, yogakarakaPrompt } = buildVedicYogasAndCounterevidence(data);
  const strengthLine = data.shadbala.ranking.map((entry) =>
    `${entry.rank}.${GRAHA_NAMES[entry.key].zh} ${comparisonText(entry.totalVirupas, isDetailed ? 1 : 0, entry.minimumVirupas)}/${entry.minimumVirupas}${entry.meetsMinimum ? '达标' : '未达'}`).join('；');
  const vargottamaLine = data.vargottama.matches.map(({ key, zhName, signZh, dignityState }) =>
    `${key === 'lagna' ? '上升' : zhName}${signZh}${dignityState === 'debilitated' ? '（同座仍落陷）' : ''}`).join('、');
  const d9ShiftTags = buildVedicD9ShiftTags(data.grahas);
  const occupiedDrishti = data.drishtiNetwork.flatMap((edge) => (edge.targetsInHouse.length > 0 ? [edge.note] : []));
  const emptyFocusByHouse = new Map<number, string[]>();
  for (const edge of data.drishtiNetwork) {
    if (edge.targetsInHouse.length > 0 || !focusHouseSet.has(edge.toHouse)) continue;
    const list = emptyFocusByHouse.get(edge.toHouse) ?? [];
    list.push(`${edge.fromZh}(第${edge.fromHouse}宫${edge.aspectOrder}位眼)`);
    emptyFocusByHouse.set(edge.toHouse, list);
  }
  const occupiedFocusHouses = new Set(Object.values(data.grahas).map((g) => g.houseD1));
  const emptyFocusDrishti = [...focusHouseSet]
    .filter((h) => !occupiedFocusHouses.has(h))
    .sort((a, b) => a - b)
    .map((house) => {
      const casters = emptyFocusByHouse.get(house);
      return casters?.length
        ? `焦点第${house}空宫受照：${casters.join('、')}`
        : `焦点第${house}空宫：无行星投射相位（纯看宫主飞宫与D9）`;
    });
  const keyDrishti = bulletList([...occupiedDrishti, ...emptyFocusDrishti]).join('\n');

  const {
    activeDashaLine,
    vimLines,
    auxDashaSection,
    refYear,
    explicitYears,
    hasNextYear,
    futureTargetYears,
    antarWindows,
    targetYearDashaSummary,
  } = buildVedicDashaAdjudication(data, question, isDetailed, normalizeGrahaName);

  const strongSav = data.ashtakavarga.savByHouse.map((score, i) => ({ house: i + 1, score })).filter(({ score }) => score >= 30).map(({ house, score }) => `第${house}宫(${score}点)`);
  const weakSav = data.ashtakavarga.savByHouse.map((score, i) => ({ house: i + 1, score })).filter(({ score }) => score <= 25).map(({ house, score }) => `第${house}宫(${score}点)`);
  const focusSav = focusCfg.houses
    .filter((house) => {
      const score = data.ashtakavarga.savByHouse[house - 1] ?? 0;
      return score > 25 && score < 30;
    })
    .map((house) => `第${house}宫(${data.ashtakavarga.savByHouse[house - 1]}点)`);
  const savAll12 = data.ashtakavarga.savByHouse.map((score, i) => `${i + 1}宫${score}`).join('｜');
  const pinda = data.ashtakavarga.shodhyaPinda;
  const pindaPlanetsLine = ASHTAKAVARGA_PLANETS.map((p) =>
    isDetailed
      ? `${GRAHA_NAMES[p].zh}${pinda.byPlanet[p].shodhyaPinda}(宫${pinda.byPlanet[p].rashiPinda}+星${pinda.byPlanet[p].grahaPinda})`
      : `${GRAHA_NAMES[p].zh}${pinda.byPlanet[p].shodhyaPinda}`,
  ).join('、');
  const savShodhitaLine = pinda.savShodhitaBySign.map((v, i) => `${RASHIS[i].zhCN.replace('座', '')}${v}`).join('｜');
  const savLines = [
    `十二宫SAV：${savAll12}`,
    `强宫(≥30)：${strongSav.join('、') || '无'}；弱宫(≤25)：${weakSav.join('、') || '无'}`,
    ...(focusSav.length ? [`焦点中平宫(26–29)：${focusSav.join('、')}`] : []),
    `约简净积 Shodhya Pinda（Trikona/Ekadhipatya 后总净积 ${pinda.totalShodhyaPinda}）：${pindaPlanetsLine}。`,
    `十二星座约简SAV净点：${savShodhitaLine}。`,
  ].join('\n');

  const { manglik, kalaSarpa } = data.doshas;
  const REF_LABELS: Record<'lagna' | 'moon' | 'venus', string> = { lagna: '上升', moon: '月亮', venus: '金星' };
  const describeManglik = (result: typeof manglik) => {
    const hitDetail = result.hits.length
      ? `（火星落自${result.hits.map((h) => `${REF_LABELS[h.from]}第${h.house}宫`).join('、')}）`
      : '';
    return `${MANGALIK_SEVERITY_LABELS[result.effectiveSeverity]}，命中 ${result.hitCount} 个参考点${hitDetail}`
      + (result.exemptions.length ? `，原始分级${MANGALIK_SEVERITY_LABELS[result.rawSeverity]}，判定依据：${result.exemptions.map(({ label, effect }) => `${label}（${MANGALIK_SEVERITY_LABELS[effect]}）`).join('、')}` : '');
  };

  const gocharaSection = buildVedicGocharaSection(data, refYear, explicitYears, hasNextYear, futureTargetYears, antarWindows);
  const schoolSection = formatSchoolGuidance(options?.schools, VEDIC_SCHOOL_LABELS, copy.school);
  const rawDigestLines = digestVedic(data as unknown as DigestRecord, parseQuestionContext(question));
  const digestLines = targetYearDashaSummary
    ? rawDigestLines.map((line) => line.replace(/当前大运\s*[^\s；。]+/u, targetYearDashaSummary))
    : rawDigestLines;

  const { partner, synastry } = data;
  const synastrySection = partner && synastry ? (() => {
    const { symmetric, p1_as_groom: first, p2_as_groom: second } = synastry.perspectiveBreakdown;
    const differentFactors = first.varna !== second.varna || first.gana !== second.gana || first.gana !== symmetric.gana;
    const sameTotal = symmetric.totalScore === first.totalScore && first.totalScore === second.totalScore;
    const perspectiveDetail = (label: string, row: typeof first) =>
      `${label} ${row.totalScore} 分（${row.grade}，月座等级${row.varna}、月宿性情${row.gana}）`;
    const scoreLine = !differentFactors
      ? `无性别对称、${ASHTAKOOTA_PERSPECTIVE_LABELS.p1_as_groom}、${ASHTAKOOTA_PERSPECTIVE_LABELS.p2_as_groom}同为 ${first.totalScore} 分，各分项一致。`
      : [
      sameTotal ? '三口径总分相同，分项有别。' : first.grade !== second.grade ? '甲乙视角会改变评级。' : '',
      [perspectiveDetail('无性别对称', symmetric),
        perspectiveDetail(ASHTAKOOTA_PERSPECTIVE_LABELS.p1_as_groom, first),
        perspectiveDetail(ASHTAKOOTA_PERSPECTIVE_LABELS.p2_as_groom, second)].join('；') + '。',
      '对称口径的月座等级取双向较高分，月宿性情查对称表。其余六项共用，豁免与互抵不回加分数。',
    ].join('');
    const neutralPerspective = synastry.perspective === 'symmetric' ? '平等对照视角'
      : synastry.perspective === 'p1_as_groom' ? '甲方为基准' : '乙方为基准';
    const partnerBirth = data.input.birth2;
    const partnerDst = partnerBirth && chinaDstAdvisory(partnerBirth, '出生钟表可能含中国历史夏令时，请核对时区记录。');
    const lines = [
      `甲方${name?.trim() ? `（${promptInlineValue(name.trim())}）` : ''}：上升${data.lagna.signZh}，月亮${data.grahas.moon.signZh}，${data.grahas.moon.nakshatra.zhCN}第${data.grahas.moon.nakshatra.pada}足。${isMinor ? '火位参考' : '火星煞'}：${describeManglik(manglik)}。`,
      `乙方${data.input.birth2?.name?.trim() ? `（${promptInlineValue(data.input.birth2.name.trim())}）` : ''}：上升${partner.lagna.signZh}，月亮${partner.grahas.moon.signZh}，${partner.grahas.moon.nakshatra.zhCN}第${partner.grahas.moon.nakshatra.pada}足，九分盘月亮落${partner.grahas.moon.d9SignZh}。${isMinor ? '火位参考' : '火星煞'}：${describeManglik(partner.doshas.manglik)}。`,
      ...(partner.sandhi ? [`乙方校时：${formatSandhiNotice(partner)}`] : []),
      ...(partnerBirth ? [
        `乙方出生 ${formatSkyInstant(partner.basis.utcDateTime, partnerBirth)}；坐标 (${partner.basis.coordinates.latitude}, ${partner.basis.coordinates.longitude})。`,
        ...(partnerDst ? [`乙方：${partnerDst}`] : []),
      ] : []),
      `${isMinor ? '双人盘度对照' : '八部合婚'}（${isMinor ? neutralPerspective : synastry.perspectiveLabel}）：${synastry.totalScore}/${synastry.maxScore} 分，${synastry.grade}。${isMinor ? '' : scoreLine}`,
      ...(!isMinor && synastry.genderBasedPerspectiveLabel ? [`按双方填写的性别对应${synastry.genderBasedPerspectiveLabel}。本盘按所选口径计分。`] : []),
      synastry.kootas.map((item) => `${item.label} ${item.score}/${item.maxScore}`).join('；'),
      ...synastry.cancellationReasons.filter((reason) => reason !== synastry.manglikSummary),
      ...synastry.warnings.filter((warning) => warning !== synastry.manglikSummary),
      ...synastry.nadi.referenceReasons,
    ].join('\n');
    return isMinor ? sanitizeMinorRomanceWording(lines) : lines;
  })() : '';

  const relevantVargaKeys: ShodashavargaKey[] = (() => {
    if (!data.vargas) return [];
    const ALL_EXTRA_VARGAS: readonly ShodashavargaKey[] = ['d2', 'd3', 'd4', 'd7', 'd12', 'd16', 'd20', 'd24', 'd27', 'd30', 'd40', 'd45', 'd60'];
    if (isDetailed && (options?.includeClassics || wantJaimini) && effectiveFocusTopic === 'life') {
      return [...ALL_EXTRA_VARGAS];
    }
    const picked = new Set<ShodashavargaKey>();
    const semanticQ = stripNegatedClauses(stripQuestionBackground(question));
    if (effectiveFocusTopic === 'wealth' || /财富|求财|财务|赚钱|资产|收入|投资|存款/u.test(semanticQ)) picked.add('d2');
    if (effectiveFocusTopic === 'family' || /兄弟|姐妹|手足|同胞|勇气|胆识/u.test(semanticQ)) picked.add('d3');
    if (effectiveFocusTopic === 'house' || /房产|田宅|置业|买房|住所|不动产/u.test(semanticQ)) picked.add('d4');
    if (/子女|备孕|育儿|怀孕/u.test(semanticQ)) picked.add('d7');
    if (/父母|长辈|家族|宗族/u.test(semanticQ)) { picked.add('d4'); picked.add('d12'); }
    if (/修行|灵性|宗教|冥想|信仰|悟道|业力/u.test(semanticQ)) picked.add('d20');
    if (effectiveFocusTopic === 'academic' || /学业|考试|升学|论文|求学/u.test(semanticQ)) picked.add('d24');
    if (effectiveFocusTopic === 'health' || /健康|体能|精力|疾病|体质|养生/u.test(semanticQ)) picked.add('d27');
    if (effectiveFocusTopic === 'health' || /灾厄|隐疾|手术|重病|意外|风险|体检/u.test(semanticQ)) picked.add('d30');
    if (/母系|母亲|外祖|福泽|吉凶底蕴/u.test(semanticQ)) picked.add('d40');
    if (/父系|父亲|祖德|品格|德行/u.test(semanticQ)) picked.add('d45');
    return ALL_EXTRA_VARGAS.filter((k) => picked.has(k));
  })();
  const vargaHeading = relevantVargaKeys.length === 13
    ? '高阶分盘（D2/D3/D4/D7/D12/D16/D20/D24/D27/D30/D40/D45/D60）'
    : `按需高阶分盘（${relevantVargaKeys.map((k) => k.toUpperCase()).join('/')}）`;
  const placementSection = `【本命、九分盘、十分盘与月宿】\n${placementLines}\n${buildVedicD9SeventhLine(data)}\n- 十分盘参看事业与社会成就；本命第十宫主${data.dashamsha.tenthLord.nameZh}落十分盘第${data.dashamsha.tenthLord.d10House}宫${data.dashamsha.tenthLord.d10SignZh}。${relevantVargaKeys.length && data.vargas ? `\n【${vargaHeading}】\n${formatHigherVargaSummary(data.vargas, relevantVargaKeys)}` : ''}`;
  const yuddhaByPair = new Map((data.shadbala.yuddhaWars ?? []).map((w) => [`${w.winner}:${w.loser}`, w.transferVirupas]));
  const grahaYuddhaLine = data.grahaYuddha?.length
    ? `\n行星战争(<=1°)：${data.grahaYuddha.map((w) => {
        const tv = yuddhaByPair.get(`${w.winner}:${w.loser}`);
        const north = comparisonText(w.winnerLatDeg, 2, w.loserLatDeg);
        const south = comparisonText(w.loserLatDeg, 2, w.winnerLatDeg);
        return `${w.winnerZh}胜${w.loserZh}（距${comparisonText(w.separationDeg, 2, 0)}°·纬${north}°>${south}°${tv !== undefined ? `·力差转移${comparisonText(tv, 1, 0)}v` : ''}）`;
      }).join('；')}。`
    : '';
  const bhava = data.shadbala.bhavaBala;
  const bhavaStrong = bhava.houses.find((h) => h.house === bhava.strongestHouse);
  const bhavaWeak = bhava.houses.find((h) => h.house === bhava.weakestHouse);
  const bhavaLine = `\n十二宫力量（Bhava Bala）：最强第${bhava.strongestHouse}宫(${bhavaStrong ? Math.round(bhavaStrong.totalVirupas) : 0}v)、最弱第${bhava.weakestHouse}宫(${bhavaWeak ? Math.round(bhavaWeak.totalVirupas) : 0}v)；各宫：${bhava.houses.map((h) => `${h.house}宫${Math.round(h.totalVirupas)}`).join('｜')}。`;
  const pushkaraMatches = (data as { pushkaraNavamsha?: { matches: Array<{ key: string; zhName: string; signZh: string; d9SignZh: string }> } }).pushkaraNavamsha?.matches ?? [];
  const pushkaraLine = pushkaraMatches.length
    ? pushkaraMatches.map((m) => `${m.key === 'lagna' ? '上升' : m.zhName}(${m.signZh}→D9${m.d9SignZh})`).join('、')
    : '无';
  const ingress = data.shadbala.sankrantiLords;
  const lordComparison = ingress && (isDetailed || ingress.fallback)
    ? '\n' + ingressLordComparison(data.shadbala.lords, ingress, data.input.birth) : '';
  const shadbalaSection = `【七曜六力与同九分同座】\n六力（单位Virupa，60=1 Rupa；实际值/达标线）：${strengthLine}。${lordComparison}\nVargottama：${vargottamaLine || '无'}；Pushkara Navamsha（吉祥九分）：${pushkaraLine}。${d9ShiftTags.length ? `\nD1↔D9升降：${d9ShiftTags.join('；')}。` : ''}${grahaYuddhaLine}${bhavaLine}`;
  const topicNote = options?.topic && options.topic !== 'life'
    ? `；焦点：${isMinor && (options.topic === 'relationship' || options.topic === 'marriage') ? '同伴人际' : ASTROLOGY_TOPIC_LABELS[options.topic]}`
    : '';
  const dstAdvice = chinaDstAdvisory({ ...data.input.birth, minute: data.input.birth.minute ?? 0 },
    '出生时刻落于 1986–1991 年中国大陆历史夏令时区间（当前未启用校正），若为夏令时钟表，上升与分盘宫位须按减1小时核校。');
  const dstNotice = dstAdvice ? `\n⚠️ ${partner ? '甲方：' : ''}${dstAdvice}` : '';
  const suppressUntriggeredManglik = !partner
    && !hasRelCue
    && ['career', 'wealth', 'health'].includes(effectiveFocusTopic)
    && manglik.effectiveSeverity === 'none';

  return {
    text: formatSections([
      { lines: [`${synastry ? '【印度占星双盘】' : '【印度占星（Jyotish）命盘】'}\n${birthMeta.join('；')}；出生 ${formatSkyInstant(data.basis.utcDateTime, { timezone: data.input.birth.timezone, timeZoneId: data.input.birth.timeZoneId })}；岁差：${data.basis.ayanamsaLabel.replace(/^Lahiri\s*/i, '拉希里')}；交点：${data.basis.nodeModel === 'true' ? '真交点' : '平交点'}；整宫制${topicNote}。${dstNotice}`] },
      { lines: data.ephemerisNotices },
      { title: '局势要点', lines: [
        synastry
          ? (isMinor
              ? `双人盘度对照 ${synastry.totalScore}/${synastry.maxScore} 分，${synastry.grade}。${sanitizeMinorRomanceWording(synastry.manglikSummary ?? '')}`
              : `八部合婚 ${synastry.totalScore}/${synastry.maxScore} 分，${synastry.grade}。${synastry.manglikSummary}`)
          : '',
        ...(isMinor ? digestLines.map(sanitizeMinorRomanceWording) : digestLines),
      ] },
      { lines: [buildVedicTopicFocusBlock(data, question)] },
      { lines: [synastrySection ? `【${isMinor ? '双人缘分与成长互动' : '双人八部合婚'}】\n${synastrySection}` : ''] },
      { lines: [placementSection] },
      { title: '十二整宫与宫主飞宫', lines: [houseLines] },
      { title: '命格枢纽与灵魂星', lines: [`- ${yogakarakaPrompt}\n- 灵魂星：${data.atmakaraka.zhName}（${data.atmakaraka.signZh}${degree(data.grahas[data.atmakaraka.key as GrahaKey], 1)}°，D1第${data.atmakaraka.houseD1}宫·D9 ${data.atmakaraka.d9SignZh}）；AL ${data.jaimini.arudhaLagna.signZh}(第${data.jaimini.arudhaLagna.houseD1}宫)、UL ${data.jaimini.upapadaLagna.signZh}(第${data.jaimini.upapadaLagna.houseD1}宫)\n${keyDrishti || '- 本命暂未见跨宫对星照耀。'}\n- 七曜主星：${data.charakarakas.map(({ role, zhName }) => `${({ AK: '灵魂', AmK: '辅政', BK: '手足', MK: '母宅', PK: '子女', GK: '磨难', DK: isMinor ? '同伴' : '伴侣' } as Record<string, string>)[role] ?? role}${isDetailed ? '星' : ''}:${zhName}`).join('、')}；Karakamsha ${data.karakamshaLagna.signZh}(D1第${data.jaimini.karakamsha.houseFromD1Lagna}宫)${isDetailed || wantJaimini ? `；8星法${data.jaimini.charakarakas8.map((c) => `${c.role}:${c.zhName}`).join('、')}` : ''}。`] },
      { lines: [shadbalaSection] },
      { title: '古典格局实证', lines: [[activeYogas || copy.noYogas, afflictionCounterLine].filter(Boolean).join('\n')] },
      { title: 'Vimshottari 120年大运时间线', lines: [`- 出生月宿：${data.dashas.birthMoonNakshatra.zhCN}第${data.dashas.birthMoonNakshatra.pada}足，首运主星${data.dashas.birthMoonNakshatra.lordZh}（余运 ${data.dashas.birthMoonNakshatra.balanceYears} 年）\n${activeDashaLine}\n${vimLines}`] },
      { title: '辅运参考', lines: auxDashaSection ? [auxDashaSection] : [] },
      { title: '八分盘吉点', lines: [`十二宫总计 ${data.ashtakavarga.grandTotal} 点。\n${savLines}`] },
      { title: isMinor ? '火位分布与蛇局' : '火星煞与蛇局', lines: [`${partner ? '' : isMinor ? `火位参考：${sanitizeMinorRomanceWording(describeManglik(manglik))}。\n` : suppressUntriggeredManglik ? '火星煞：无显著煞格（非婚恋核心冲突项）。\n' : `火星煞：${describeManglik(manglik)}。\n`}蛇局：${KALA_SARPA_STATUS_LABELS[kalaSarpa.status]}${kalaSarpa.typeNameZh ? `，${kalaSarpa.typeNameZh}` : ''}${kalaSarpa.status === 'partial' && kalaSarpa.outsidePlanets.length ? `（轴外破格星：${kalaSarpa.outsidePlanets.map((k) => GRAHA_NAMES[k].zh).join('、')}）` : ''}，罗睺第${kalaSarpa.rahuHouse}宫、计都第${kalaSarpa.ketuHouse}宫。`] },
      { title: '土星与木星过境', lines: [gocharaSection] },
      { lines: [schoolSection] },
      { lines: [formatSchoolAlgorithmSection(evaluateVedicSchoolAlgorithms(data, options?.schools))] },
      { lines: [formatVedicClassics(options?.includeClassics, data, options?.schools)] },
      { lines: [`【问题】\n${question}`] },
    ]),
  };
}
