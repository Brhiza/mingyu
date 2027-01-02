import { formatOrb } from '../astronomy/circle-math';
import { formatZodiacDegree } from '../astronomy/circle-math';
import { formatCappedList } from '../shared/list-format';
import { buildAstrolabeClassicalExtras, selectWindowLoosingOfBond } from './natal-extras';
import { promptInlineValue } from '../../prompt/prompt-question';
import copy from './astrolabe-interpretation.json';
import astrolabeData from '../classics/data/astrolabe.json';
import { ASTROLOGY_TOPIC_LABELS } from '../situation-digest/astrology-topic-labels';
import { formatSkyInstant } from '../shared/sky-clock';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
import { formatGenderLabel, formatSections, indexBy } from '../shared/declarative';
import { type FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { timestampToJulianDay } from '../astronomy/ephemeris';
import { forecastClockNote } from '../astrology/western-clock';
import { calculateZodiacalReleasingSchedule } from '../astrology/advanced';
import { astroDignityLabels as dignityLabels } from '../astrology/constants';
import { natalAspectRules } from '../astrology/natal-aspects';
import { arabicPartRule, FIXED_STAR_RULE } from '../astrology/lots-and-stars';
import { buildClassicalDignities } from './classical-dignities';
import { CLASSICAL_DIGNITY_SCORING, calculateClassicalReceptions, formatDispositorChain } from '../astrology/dignities';
import { digestAstrolabe } from '../situation-digest/astrolabe';
import type { DigestRecord } from '../situation-digest/types';
import { formatClassicExcerpts, type ClassicExcerpt } from '../classics/types';
import { evaluateAstrolabeSchoolAlgorithms } from '../school-algorithms/astrology';
import { formatSchoolAlgorithmSection } from '../school-algorithms/format';
import { chinaDstAdvisory } from '../birth-time';
import { resolveNatalMinor } from '../shared/natal-age';
import { formatAstroChartWarnings, formatAstroHouseSystem } from '../prompt-format';
import type { z } from 'zod';
import type { astrolabeIndependentInput } from '../../schemas/index';
import { buildAstrolabeCompactProfection, classicalRulers, formatPointDignityAndSolar } from './compact-fortune';
import { buildLightweightOuterTransitSection } from './compact-transit';
import { allowsAstroSupplement } from './annual-window';
import { detailedAstroFlow } from './compact-basics';
import { buildAstrolabeTopicFocusBlock } from './topic-focus';
import { buildAstrolabePatternRelations, classicalPlacements, evaluateAstrolabeNatalBoundaries, evaluateNatalAspectAdjudication, resolveAstrolabeFocusHouses, type ClassicalDignities, type Data, } from './adjudication';
import { renderAstrolabeFlowSection } from './prompt-flow';

type Input = z.infer<typeof astrolabeIndependentInput>;

const WESTERN_ASTROLOGY_CLASSICS: readonly ClassicExcerpt[] = astrolabeData as readonly ClassicExcerpt[];
const aspectNames = new Map<string, string>(natalAspectRules.map(([type, label]) => [type, label]));

export function formatAstrolabeClassics(
  include?: boolean,
  data?: Pick<Data, 'basis' | 'aspects' | 'flow' | 'distributions'> & { classicalDignities?: ClassicalDignities },
  schools?: readonly string[],
): string {
  if (!include) return '';
  if (!data) {
    return formatClassicExcerpts(WESTERN_ASTROLOGY_CLASSICS.slice(0, 4), '典籍片段', copy.classics);
  }
  const hasReceptions = Boolean(data.classicalDignities?.receptions.length);
  const hasMaleficRetro = data.distributions.retrograde.some((p) => p.id === 'mars' || p.id === 'saturn');
  const hasFlow = Boolean(data.flow);
  const wantHellenistic = schools?.includes('hellenistic');
  const wantTraditional = schools?.includes('traditional');
  const picked = WESTERN_ASTROLOGY_CLASSICS.filter((entry) => {
    const title = entry.title ?? '';
    if (title.includes('昼夜盘')) return true;
    if (title.includes('守护接纳')) return hasReceptions || data.aspects.length > 0;
    if (title.includes('埃及界与托勒密界')) return Boolean(wantHellenistic || wantTraditional);
    if (title.includes('福点昼夜翻转')) return !data.basis.dayChart || Boolean(wantHellenistic);
    if (title.includes('时期主星')) return hasFlow || Boolean(schools?.includes('timing') || wantHellenistic);
    if (title.includes('三分主星')) return Boolean(wantHellenistic || wantTraditional);
    if (title.includes('无接纳吉相位')) return hasMaleficRetro || Boolean(wantTraditional);
    if (title.includes('Lilly 尊贵总分')) return Boolean(wantTraditional || data.classicalDignities);
    return false;
  }).slice(0, 5);
  return formatClassicExcerpts(picked.length ? picked : WESTERN_ASTROLOGY_CLASSICS.slice(0, 4), '典籍片段', copy.classics);
}

function formatClassicalDignities(
  names: Record<string, string>,
  dignities: ClassicalDignities,
  detailed: boolean,
  birthBasis?: { timezone?: number; timeZoneId?: string },
  dispositorLine?: string,
  termsMode: 'egyptian' | 'ptolemaic' = 'egyptian',
  isMinor = false,
) {
  const { planets, receptions, syzygy, almutenFiguris } = dignities;
  const labelFor = (kind: string) => (kind === 'term' && termsMode === 'ptolemaic' ? '托勒密界' : ((dignityLabels as Record<string, string>)[kind] ?? kind));
  const SOLAR_COND_ZH: Record<string, string> = { cazimi: '日核', combust: '焦伤', under_beams: '日光下' };
  const planetsText = planets.map((entry) => {
    const { planet, score, details } = entry;
    const sc = (entry as { solarCondition?: string | null }).solarCondition;
    const sect = (entry as { inSect?: boolean }).inSect;
    const stateTags = [
      sc ? SOLAR_COND_ZH[sc] ?? '' : '',
      sect === false ? '失时' : (detailed && sect === true ? '得时' : ''),
    ].filter(Boolean);
    const stateSuffix = stateTags.length ? `[${stateTags.join('·')}]` : '';
    const breakdown = detailed ? `（${details.map(({ kind, points }) => `${labelFor(kind)}${points > 0 ? '+' : ''}${points}`).join('、')}）` : '';
    return `${names[planet]}${score}分${stateSuffix}${breakdown}`;
  }).join('；');
  const almuten = `命盘总主星（Almuten Figuris）：${almutenFiguris.winners.map((planet) => names[planet]).join('、')}（${almutenFiguris.score}分${almutenFiguris.winners.length > 1 ? '，并列' : ''}；综合五点正向尊贵与日时加权，不同于单星先天分值）。`;
  const lines = ['【古典先天尊贵】', planetsText, almuten, ...(dispositorLine ? [dispositorLine] : [])];
  if (detailed) {
    const { weights, almutenDayWeight, almutenHourWeight } = CLASSICAL_DIGNITY_SCORING;
    lines.push(`采用多罗修昼夜三分主、${termsMode === 'ptolemaic' ? '托勒密界' : '埃及界'}与迦勒底十度面。Lilly 式分值为入庙 +${weights.domicile}、曜升 +${weights.exaltation}、三分 +${weights.triplicity}、界 +${weights.term}、面 +${weights.face}、失势 ${weights.detriment}、落陷 ${weights.fall}、游离 ${weights.peregrine}，分值可叠加。Ibn Ezra 式总主星五点只计正向尊贵。`);
    lines.push('昼夜盘以太阳中心几何高度划分，行星日时以上缘地平线（含标准折射与太阳半径）划分。');
    const rulers = almutenFiguris.planetaryRulers;
    lines.push(`五点投票含出生前最近${syzygy.kind === 'new' ? '新月' : '满月'}（${formatSkyInstant(syzygy.utcDateTime, birthBasis)}，月亮黄经 ${syzygy.longitude.toFixed(2)}°）。${rulers ? `行星日主 ${names[rulers.dayRuler]} +${almutenDayWeight}，行星时主 ${names[rulers.ruler]} +${almutenHourWeight}。` : '当地日出日落不足以确定行星日时权重。'}`);
    if (dignities.arabicParts) {
      const partsOrder: ReadonlyArray<'fortune' | 'spirit' | 'marriage' | 'career'> = isMinor
        ? ['fortune', 'spirit', 'career']
        : ['fortune', 'spirit', 'marriage', 'career'];
      const partsText = partsOrder.map((key) => {
        const pt = dignities.arabicParts[key];
        return `${pt.name}${pt.sign}${formatZodiacDegree(pt.degreeInSign, 2)}°${pt.house ? `(第${pt.house}宫` : '('}·${pt.formulaZh})`;
      }).join('；');
      lines.push(`阿拉伯点（${arabicPartRule(dignities.sect === 'day', dignities.arabicParts.fortune)}）：${partsText}。`);
    }
  }
  const formatReceptionEntry = (reception: ClassicalDignities['receptions'][number] | ClassicalDignities['minorReceptions'][number]) => {
    const dirDesc = reception.directions.map(({ host, guest, by }) => `${names[host]}以${by.map(labelFor).join('／')}接纳${names[guest]}`).join('；');
    const pair = reception.mutual
      ? reception.mutualTypes.includes('mixed') && !reception.mutualTypes.every((t) => t === 'domicile' || t === 'exaltation' || t === 'mixed')
        ? `${dirDesc}（混合互容）`
        : reception.mutualTypes.every((t) => t === 'domicile' || t === 'exaltation' || t === 'mixed')
          ? `${names[reception.first]}与${names[reception.second]}${reception.mutualTypes.map(labelFor).join('／')}互容`
          : `${dirDesc}（双方互容）`
      : dirDesc;
    const aspect = reception.aspect && aspectNames.get(reception.aspect);
    return `${pair}（${aspect || '无主要相位'}）`;
  };
  for (const reception of receptions) {
    if (!detailed && !reception.mutual) continue;
    lines.push(formatReceptionEntry(reception));
  }
  if (detailed && dignities.minorReceptions?.length) {
    lines.push(`次级尊贵互容/接纳：${formatCappedList(dignities.minorReceptions, 8, { sep: '；', unit: '组', render: formatReceptionEntry })}`);
  }
  const visibleStars = (dignities.fixedStars ?? []).filter((s) => detailed || s.orbDeg <= 1.0);
  if (visibleStars.length) {
    lines.push(`${FIXED_STAR_RULE}合相：${formatCappedList(visibleStars, 6, { sep: '；', unit: '颗', render: (s) => `${s.starNameZh}(${s.starSign}${formatZodiacDegree(s.starDegreeInSign, 2)}°)合${s.bodyNameZh}（偏差${formatOrb(s.orbDeg, 2)}°·${s.natureZh}）` })}。`);
  }
  return lines.join('\n');
}

export function renderAstrolabeIndependentData(
  data: Data & { classicalDignities?: ClassicalDignities },
  question: string,
  options?: Input['prompt'],
  renderOptions?: { includePeriod?: boolean; includeQuestion?: boolean; timingMode?: FortuneTimingMode; referenceTime?: string; skipAutoTransit?: boolean },
) {
  const isFullFlow = detailedAstroFlow(options);
  const referenceTime = renderOptions?.referenceTime ?? data.flow?.reference.utcDateTime;
  const sunLon = data.points.find((p) => p.id === 'sun')?.longitude ?? 0;
  const location = (item: { name: string; sign: string; degreeInSign: number; house: number }) => `${item.name}${item.sign}${formatZodiacDegree(item.degreeInSign, 2)}°，第${item.house}宫`;
  const pointLocation = (item: Data['points'][number]) => `${location(item)}${formatPointDignityAndSolar(item, sunLon)}`;
  const names = Object.fromEntries(data.points.map((item) => [item.id, item.name]));
  const ascHouse = data.houses.find((h) => h.house === 1);
  const ascRulerId = ascHouse ? classicalRulers[ascHouse.signIndex].id : undefined;

  const { aspectText } = evaluateNatalAspectAdjudication(data, names, ascRulerId, isFullFlow);
  const distribution = (items: Array<{ label: string; members: Array<{ name: string }> }>) =>
    items.map((item) => `${item.label}（${item.members.length}）：${item.members.map((member) => member.name).join('、') || '无'}`).join('；');
  // 范围盘和序列化盘没有非枚举的古典扩展。选古典取法时与单盘共用同一套界、昼夜及恒星目标。
  const wantsClassical = options?.schools?.some(id => id === 'traditional' || id === 'hellenistic');
  const dignities = wantsClassical && !data.classicalDignities?.arabicParts
    ? buildClassicalDignities(data) : data.classicalDignities;
  const dispositorLine = formatDispositorChain(data.points, names, { detailed: isFullFlow });
  const receptions = dignities?.receptions ?? calculateClassicalReceptions(classicalPlacements(data), data.aspects);
  const hasStellium = data.patterns.some((pattern) => pattern.type === 'stellium_sign' || pattern.type === 'stellium_house');
  const patternLines = [
    ...data.patterns.map((pattern) => `${pattern.label}：${pattern.members.map((member) => member.name).join('、')}${pattern.sign ? `，${pattern.sign}座` : ''}${pattern.house ? `，第${pattern.house}宫` : ''}${pattern.apex ? `，焦点${pattern.apex.name}` : ''}${pattern.aspects.length && isFullFlow ? `；${pattern.aspects.map((a) => `${names[a.first]}与${names[a.second]}${a.name}（偏差${formatOrb(a.deviation, 2)}°）`).join('、')}` : ''}`),
    ...(hasStellium ? ['（注：群星同座或同宫，不要求各星体形成合相）'] : []),
    ...(!dignities ? receptions.filter(({ mutual }) => mutual).map(({ first, second, mutualTypes }) =>
      `互溶结构：${names[first]}与${names[second]}${mutualTypes.map((type) => dignityLabels[type]).join('／')}互溶`) : []),
  ];
  const patternText = patternLines.join('\n');
  const byId = indexBy(data.points, (point) => point.id);
  const { refYmd, remainingHouseRulersLine, houseRulerText, focusHouseChainLine, windowNote, allowZrBackground } = resolveAstrolabeFocusHouses(
    data,
    dignities,
    byId,
    question,
    options,
    renderOptions,
    isFullFlow,
  );
  const schools = options?.schools?.map((school) => ({
    modern: '现代占星：结合星体、星座、宫位和相位讨论心理与生活议题。',
    traditional: '传统占星：结合昼夜盘与已列尊贵状态，不补造未计算的主星规则。',
    hellenistic: '希腊古典：结合昼夜星体阵营、整宫主星及福点等阿拉伯点定位论断。',
    timing: data.flow ? '时机：依据已列参考瞬时推运，不能将快照当作整个周期。' : '时机：本盘未附完整推运快照。仅据实际列出的运限判断，缺证时不推具体时间。',
  })[school]).join('\n');
  const flowText = renderAstrolabeFlowSection(data, question, options, renderOptions);
  const pointItems = [...data.points.map(pointLocation), ...data.derived.map(location)];
  const birthMeta = [
    data.input.birth.name?.trim() ? `称谓：${promptInlineValue(data.input.birth.name.trim())}` : '',
    formatGenderLabel(data.input.birth.gender) ? `性别：${formatGenderLabel(data.input.birth.gender)}` : '',
    data.input.birth.locationName?.trim() ? `出生地：${promptInlineValue(data.input.birth.locationName.trim())}` : '',
    `坐标 (${data.basis.coordinates.latitude}, ${data.basis.coordinates.longitude})`,
  ].filter(Boolean);
  const digestLines = digestAstrolabe(data as unknown as DigestRecord);
  const natalWarnings = formatAstroChartWarnings(data.warnings);
  const technicalLimitationNotices = data.limitations.filter((line) => /已改用整宫|高纬|真太阳时/u.test(line));
  const allAstroNotices = [...natalWarnings, ...technicalLimitationNotices, ...data.basis.solarProjection ?? []];
  const evidence = formatSections([
    { title: '本命相位', lines: [aspectText || '未发现符合阈值的相位。'] },
    { title: '十大星体分布', lines: [
      `元素：${distribution(data.distributions.elements)}`,
      `模式：${distribution(data.distributions.modalities)}`,
      `逆行：${data.distributions.retrograde.map((item) => item.name).join('、') || '无'}`,
    ] },
    ...(patternText ? [{ title: '十大星体格局', lines: [patternText] }] : []),
  ]);
  const nonDefaultModes = [
    data.input.options?.termsMode === 'ptolemaic' ? '托勒密界' : '',
    data.input.options?.lotOfFortuneMode === 'ptolemy-constant' ? '恒定昼式福点' : '',
  ].filter(Boolean).join('；');
  const topicNote = options?.topic ? `；焦点：${ASTROLOGY_TOPIC_LABELS[options.topic]}` : '';
  const dstAdvice = !(data.basis as { usedChinaDstCorrection?: boolean }).usedChinaDstCorrection
    && chinaDstAdvisory({
      year: data.input.birth.year,
      month: data.input.birth.month,
      day: data.input.birth.day,
      hour: data.input.birth.hour,
      minute: data.input.birth.minute ?? 0,
      timezone: data.basis.timezone,
      timeZoneId: data.input.birth.timeZoneId,
    }, '出生时刻落于 1986–1991 年中国大陆历史夏令时区间（当前未启用校正）；若出生记录为当时夏令时钟表，实际北京时间应减 1 小时，上升点与十二宫宫首可能偏移约 15°。');
  const dstNotice = dstAdvice ? `\n⚠️ ${dstAdvice}` : '';
  const autoTransitText = !data.flow?.period && !renderOptions?.skipAutoTransit
    ? buildLightweightOuterTransitSection(data, question, referenceTime, renderOptions?.timingMode, Boolean(flowText))
    : '';
  allAstroNotices.push(forecastClockNote);
  const { ascEdgeWarning, sectEdgeWarning, interceptedDetails, interceptionNotice, dualHouseCoord } = evaluateAstrolabeNatalBoundaries(data, dignities, byId);
  const timeBasisTag = (data.basis as { timeStandard?: string }).timeStandard === 'true-solar' ? '；真太阳时校正' : '';

  const fallbackZrText = allowZrBackground && !data.flow?.zodiacalReleasing && isFullFlow && allowsAstroSupplement(data, 'zodiacal-releasing')
    ? (() => {
        const fortunePt = data.derived.find((d) => d.id === 'fortune');
        const spiritPt = data.derived.find((d) => d.id === 'spirit');
        if (!fortunePt || !spiritPt) return '';
        const parsedRef = parseIsoTimestamp(referenceTime ?? '');
        const targetJd = Number.isFinite(parsedRef) ? timestampToJulianDay(parsedRef) : data.basis.julianDay;
        if (targetJd < data.basis.julianDay) return '';
        const maxYears = Math.max(90, Math.ceil((targetJd - data.basis.julianDay) / 360) + 1);
        const sched = calculateZodiacalReleasingSchedule({
          fortuneSignIndex: fortunePt.signIndex,
          spiritSignIndex: spiritPt.signIndex,
          natalJd: data.basis.julianDay,
          targetJd,
          maxYears,
        });
        const fmtSlot = (label: string, s: typeof sched.spirit) => {
          const l1 = s.activeL1 ? `L1 ${s.activeL1.signZh}(${s.activeL1.startDate}~${s.activeL1.endDate})` : '周期外';
          const l2 = s.activeL2 ? ` / L2 ${s.activeL2.signZh}(${s.activeL2.startDate}~${s.activeL2.endDate}${s.activeL2.isPostBond ? '·解绑后段' : ''})` : '';
          const targetYmd = Number.isFinite(parsedRef) ? new Date(parsedRef).toISOString().slice(0, 10) : data.basis.utcDateTime.slice(0, 10);
          const { shown, total } = selectWindowLoosingOfBond(s.loosingOfBondEvents, targetYmd, 1, 3);
          const lb = shown.map((e) => `${e.lbJumpDate}(${e.l1SignZh}运 ${e.jumpFromSignZh}→${e.jumpToSignZh})`).join('；');
          const lbSuffix = total > shown.length ? `（全周期共${total}处）` : '';
          return `${label}（自${s.releasingStartSignZh}释放）：${l1}${l2}${lb ? `；LB：${lb}${lbSuffix}` : ''}`;
        };
        const basis = Number.isFinite(parsedRef) ? '' : '无参考时刻，仅列出生瞬间的起始周期。\n';
        return `【黄道释放（Zodiacal Releasing L1/L2）】\n${basis}${fmtSlot('精神点', sched.spirit)}\n${fmtSlot('福点', sched.fortune)}`;
      })()
    : '';

  const isMinor = resolveNatalMinor([data.input.birth], referenceTime, question);
  const text = [`【西洋星盘本命】\n${birthMeta.length ? `${birthMeta.join('；')}；` : ''}出生 ${formatSkyInstant(data.basis.utcDateTime, { timezone: data.basis.timezone, timeZoneId: data.input.birth.timeZoneId })}；${formatAstroHouseSystem(data.basis.houseSystem)}宫位制；${data.basis.dayChart ? '昼盘' : '夜盘'}${timeBasisTag}${nonDefaultModes ? `；${nonDefaultModes}` : ''}${refYmd ? `；参考日 ${refYmd}` : ''}${topicNote}。${dstNotice}`,
    windowNote,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【星体与计算点】\n${pointItems.join('；')}`,
    dignities ? formatClassicalDignities(names, dignities, isFullFlow, { timezone: data.basis.timezone, timeZoneId: data.input.birth.timeZoneId }, dispositorLine, data.input.options?.termsMode, isMinor) : '',
    isFullFlow
      ? `【四轴与宫首】\n${data.angles.map(location).join('；')}\n${data.houses.map((item) => `${item.house}宫${item.sign}${formatZodiacDegree(item.degreeInSign, 2)}°`).join('；')}${ascEdgeWarning}${sectEdgeWarning}${interceptionNotice}${dualHouseCoord}`
      : `【四轴与宫首】\n${data.angles.map(location).join('；')}${data.houses.length === 12 ? `\n十二宫首：${data.houses.map((item) => `${item.house}宫${item.sign}${formatZodiacDegree(item.degreeInSign, 1)}°`).join('｜')}` : ''}${ascEdgeWarning}${sectEdgeWarning}${interceptionNotice}${dualHouseCoord}`,
    `【十二宫宫主星与飞宫】\n${[houseRulerText, remainingHouseRulersLine, interceptedDetails.length ? `劫夺宫主补充：${interceptedDetails.join('；')}` : '', focusHouseChainLine, !dignities && dispositorLine ? dispositorLine : ''].filter(Boolean).join('\n')}`,
    evidence,
    `【相位格局与能量制衡关系】\n${buildAstrolabePatternRelations(data, receptions, names, byId, !isFullFlow, ascRulerId)}`,
    buildAstrolabeTopicFocusBlock(data, question, options, renderOptions),
    (() => {
      const prof = buildAstrolabeCompactProfection(data, question, renderOptions?.referenceTime, renderOptions?.timingMode, Boolean(autoTransitText));
      return prof ? `【小限与年运窗口（压平精要）】\n${prof}` : '';
    })(),
    [flowText, buildAstrolabeClassicalExtras(data.basis.julianDay, data.points, data.angles, isFullFlow || Boolean(wantsClassical)), fallbackZrText, autoTransitText].filter(Boolean).join('\n\n'),
    formatSchoolAlgorithmSection(evaluateAstrolabeSchoolAlgorithms(data, options?.schools, dignities, isMinor)),
    schools ? `【解读口径】\n${schools}` : '',
    formatAstrolabeClassics(options?.includeClassics, { ...data, classicalDignities: dignities }, options?.schools),
    allAstroNotices.length ? `【星历提醒】\n${allAstroNotices.join('；')}` : '',
    renderOptions?.includeQuestion !== false ? `【问题】\n${question}` : ''].filter(Boolean).join('\n\n');
  return { text };
}
