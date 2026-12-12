import copy from './qizheng-interpretation.json';
import qizhengData from './qizheng-tables.json';
import topics from './prompt-topics.json';
import { indexBy } from '../shared/declarative';
import type { z } from 'zod';
import type { qizhengInput } from '../../schemas/index';
import { DomainError } from '../../core/domain-error-base';
import { getCivilDateTimeAtFixedOffset } from '../shared/civil-time';
import { trueSolarTime } from '../astronomy/true-solar';
import { ascendantLongitude, sampleLongitudes } from './positions';
import { locateMansion, mansionBoundaries } from './mansions';
import { solarIllumination } from '../astronomy/solar-illumination';
import { QIZHENG_PALACE_RULERS as masters, qizhengEnNan, qizhengStarName } from './tradition';
import { qizhengFocus } from './prompt-focus';
import { parseQuestionContext, type QuestionTopic } from '../question-context';
import { applyBirthSolarCorrection, chinaDstAdvisory } from '../birth-time';
import type { QizhengData } from '../qizheng';
import { buildQizhengSpouseAnalysis } from './prompt-relations';
import { isSlowAnnualStar } from './prompt-flow';
import { detectQizhengMinor } from './topic-focus';
import { sanitizeMinorRomanceWording } from '../minor-guard';

type Input = z.infer<typeof qizhengInput>;
type Data = QizhengData;
type Star = Data['stars'][number];

const signs = [...copy.signOrder];
const labels: Record<string, string> = qizhengData.labels;

const QIZHENG_QUESTION_TOPIC_MAP: Partial<Record<QuestionTopic, string>> = {
  ganqing: 'relationship',
  caifu: 'wealth',
  shiye: 'career',
  guaishen: 'health',
  family: 'family',
  house: 'family',
  academic: 'academic',
};

export function computeQizhengDstAdvisory(data: Data): string {
  const needsDst = chinaDstAdvisory({
    year: data.input.birth.year,
    month: data.input.birth.month,
    day: data.input.birth.day,
    hour: data.input.birth.hour,
    minute: data.input.birth.minute ?? 0,
    timezone: data.basis.civilTimezone ?? data.basis.timezone,
    timeZoneId: data.input.birth.timeZoneId,
    applyChinaDst: (data.input.birth as { applyChinaDst?: boolean }).applyChinaDst,
  });
  if (!needsDst) return '';

  const altTs = data.basis.utcTimestamp - 3_600_000;
  const altUseAsc = data.mingDu.method === '地平真上升点（ASC）立命';
  const altSunLon = sampleLongitudes(altTs, ['太阳'])[0]!.longitude;
  const altPalaceTs = data.basis.palaceTimeStandard === 'true-solar'
    ? applyBirthSolarCorrection(trueSolarTime(new Date(altTs), data.input.birth.longitude), data.basis.timezone).timestamp
    : altTs;
  const altPalaceWall = getCivilDateTimeAtFixedOffset(new Date(altPalaceTs), data.basis.timezone);
  const altCivilWall = getCivilDateTimeAtFixedOffset(new Date(altTs), data.basis.timezone);
  const altTimeBranch = Math.floor(((altPalaceWall.hour + 1) % 24) / 2);
  const altAscLon = altUseAsc ? ascendantLongitude(altTs, data.input.birth.latitude, data.input.birth.longitude) : undefined;
  const altMingGong = altUseAsc ? Math.floor(altAscLon! / 30) % 12 : (Math.floor(altSunLon / 30) - 3 + altTimeBranch + 12) % 12;
  const altMingZhu = masters[signs[altMingGong]];
  const altMingDuLon = altUseAsc ? altAscLon! : (altMingGong * 30 + altSunLon % 30) % 360;
  const altMingDuMansion = locateMansion(altMingDuLon, mansionBoundaries(new Date(altTs)));
  const altSolar = solarIllumination({
    timestamp: altTs,
    year: altCivilWall.year,
    month: altCivilWall.month,
    day: altCivilWall.day,
    latitude: data.input.birth.latitude,
    longitude: data.input.birth.longitude,
    timezone: data.basis.timezone,
    timeZoneId: data.input.birth.timeZoneId,
  });
  const altEnNan = qizhengEnNan({ daylight: altSolar.daylight, mingZhu: altMingZhu, stars: [], aspects: [] });
  const shiftTag = altMingGong !== data.mingGong ? '命宫改易，须重立主限' : '命宫不变，惟命度微退';
  const illumDiff = altSolar.daylight !== (data.enNan.sect === '昼生') ? `、昼夜转${altEnNan.sect}` : '';
  const enNanShift = altMingZhu !== data.mingZhu
    ? `（新恩难：恩${altEnNan.enStars.join('')}·难${altEnNan.nanStars.join('')}·用${altEnNan.yongStars.join('')}）`
    : '';
  const solarLonCutoffNote = data.basis.palaceTimeStandard !== 'true-solar' && altCivilWall.hour >= 18 && altCivilWall.hour <= 20
    ? `；若未扣夏令时而按出生地真太阳时，19:00酉/戌交界约在东经114.9°E，以西虽时支退入酉时，命宫亦同${signs[altMingGong]}宫；惟须以当地实际日出日落定昼夜（如110°E以西夏季19:25尚在日落前仍属昼生，日落后方转夜生），且恩难用仇本依命宫五行生成、昼夜主要调节日月照临与难星缓急`
    : '';
  return `\n⚠️ 出生时刻落于 1986–1991 年中国大陆历史夏令时区间（当前未扣减1h）；若属夏令时钟表，按减1小时（标准东八区 ${String(altCivilWall.hour).padStart(2, '0')}:${String(altCivilWall.minute).padStart(2, '0')}）重算：命宫${signs[altMingGong]}（命主${altMingZhu}${illumDiff}${enNanShift}）、命度${altMingDuMansion.xiu}宿${altMingDuMansion.xiuDegree.toFixed(2)}°（${shiftTag}${solarLonCutoffNote}）。`;
}

export function buildQizhengFocusSection(params: {
  data: Data;
  question: string;
  options: Input['prompt'];
  scope: string;
  flowing: Data['flowing'];
  limits: Data['timeLords'];
  refSlowStars?: Data['stars'];
}) {
  const { data, question, options, scope, flowing, limits, refSlowStars } = params;
  const topic = options?.topicId ?? 'general';
  const subtopics = topics.subtopics as Record<string, { id: string; label: string }[]>;
  const subtopic = options?.subtopicId ? subtopics[topic]?.find((item) => item.id === options.subtopicId) : undefined;
  if (options?.subtopicId && !subtopic) {
    throw new DomainError('INPUT_VALIDATION_ERROR', '所选子主题不属于当前主题。', { path: 'prompt' });
  }

  const parsedQ = parseQuestionContext(question);
  const isMinor = detectQizhengMinor(data, question);
  const effectiveFocusTopic = (!options?.topicId || options.topicId === 'general')
    ? (QIZHENG_QUESTION_TOPIC_MAP[parsedQ.inferredTopic] ?? topic)
    : topic;
  const minorRelSuppressed = isMinor && effectiveFocusTopic === 'relationship';
  const secondaryTopicKey = parsedQ.secondaryTopic ? QIZHENG_QUESTION_TOPIC_MAP[parsedQ.secondaryTopic] : undefined;
  const focus = qizhengFocus[effectiveFocusTopic] ?? qizhengFocus[topic];
  const rawSecondaryFocus = secondaryTopicKey && secondaryTopicKey !== effectiveFocusTopic ? qizhengFocus[secondaryTopicKey] : undefined;
  const secondaryFocus = isMinor && secondaryTopicKey === 'relationship' ? undefined : rawSecondaryFocus;
  const primaryPalaces = minorRelSuppressed ? ['兄弟', '福德'] : focus.palaces;
  const mergedFocusPalaceNames = [...new Set([...primaryPalaces, ...(secondaryFocus?.palaces ?? [])])];
  const coreRulerPalaces = new Set([
    '命宫',
    '身宫',
    ...(mergedFocusPalaceNames.length ? mergedFocusPalaceNames : isMinor ? ['财帛', '官禄', '福德'] : ['财帛', '官禄', '妻妾']),
  ]);

  const palacesByName = indexBy(data.twelvePalaces, (item) => item.palace);
  const starsByPalace = new Map<string, Star[]>();
  for (const star of data.stars) {
    const stars = starsByPalace.get(star.palace) ?? [];
    stars.push(star);
    starsByPalace.set(star.palace, stars);
  }

  const flowStarsByPalace = new Map<string, string[]>();
  const formatFlowStarTag = (star: Star, tagNote = '') =>
    `${star.name}（${star.dignity && star.dignity !== '—' ? star.dignity : '余奴'}${star.retrograde ? '·逆' : ''}${tagNote ? `·${tagNote}` : ''}）`;
  if (flowing?.time.kind === 'year') {
    const startSlow = flowing.stars.filter((s) => isSlowAnnualStar(s.name));
    const endSlow = refSlowStars ?? [];
    const endMap = new Map(endSlow.map((s) => [s.name, s] as const));
    const startMap = new Map(startSlow.map((s) => [s.name, s] as const));
    for (const s of startSlow) {
      const refVersion = endMap.get(s.name);
      const list = flowStarsByPalace.get(s.palace) ?? [];
      list.push(refVersion && refVersion.palace !== s.palace
        ? formatFlowStarTag(s, `年初驻至换宫移出→${refVersion.palace}`)
        : formatFlowStarTag(refVersion ?? s));
      flowStarsByPalace.set(s.palace, list);
    }
    for (const rs of endSlow) {
      const startVersion = startMap.get(rs.name);
      if (!startVersion || startVersion.palace !== rs.palace) {
        const list = flowStarsByPalace.get(rs.palace) ?? [];
        list.push(formatFlowStarTag(rs, startVersion ? `参考日已由${startVersion.palace}入` : '参考日驻'));
        flowStarsByPalace.set(rs.palace, list);
      }
    }
  } else {
    for (const star of flowing?.stars ?? []) {
      const list = flowStarsByPalace.get(star.palace) ?? [];
      list.push(formatFlowStarTag(star));
      flowStarsByPalace.set(star.palace, list);
    }
  }

  const focusPalaces = mergedFocusPalaceNames.map((name) => {
    const palace = palacesByName.get(name)!;
    const stars = starsByPalace.get(name)?.map((star) =>
      (star.dignity && star.dignity !== '—' ? `${star.name}（${star.dignity}）` : star.name)) ?? [];
    const flowStars = flowStarsByPalace.get(name) ?? [];
    return `${name}${palace.signBranch}宫：${stars.join('、') || '无所列星曜'}${flowStars.length ? `｜流曜过宫：${flowStars.join('、')}` : ''}`;
  });

  const dynamicPalaceNames = [...new Set([
    ...[...mergedFocusPalaceNames, '命宫', '身宫'].flatMap((name) => {
      const p = palacesByName.get(name);
      if (!p) return [];
      const rulerRaw = masters[signs[p.signIndex]];
      const rulerCanonical = rulerRaw ? (qizhengStarName(rulerRaw) ?? rulerRaw) : undefined;
      const rulerStar = data.stars.find((s) => (qizhengStarName(s.name) ?? s.name) === rulerCanonical);
      return rulerStar ? [rulerStar.palace] : [];
    }),
    ...(flowing && limits?.annualPalace?.palace ? [limits.annualPalace.palace] : []),
    ...(flowing && limits?.currentMinorLimit?.palace ? [limits.currentMinorLimit.palace] : []),
  ])].filter((name) => !mergedFocusPalaceNames.includes(name));

  const dynamicItems = dynamicPalaceNames.map((name) => {
    const palace = palacesByName.get(name);
    if (!palace) return name;
    const flowStars = flowStarsByPalace.get(name) ?? [];
    const natalCompact = starsByPalace.get(name)?.map((s) => s.name).join('、') || '无本命星';
    return `${name}${palace.signBranch}宫（${natalCompact}${flowStars.length ? `｜流曜：${flowStars.join('、')}` : ''}）`;
  });
  const dynamicFocusLine = dynamicItems.length
    ? dynamicItems.length > 2
      ? `动态延伸核对（飞宫/太岁/小限）：\n${dynamicItems.map((item) => `- ${item}`).join('\n')}`
      : `动态延伸核对（飞宫/太岁/小限）：${dynamicItems.join('；')}。`
    : '';

  const spouseAnalysis = effectiveFocusTopic === 'relationship' ? buildQizhengSpouseAnalysis(data, { isMinor }) : '';
  const subtask = options?.subtopicId ? focus.subtopics?.[options.subtopicId] : undefined;
  const hasTimingIntent = /(?:近年|今年|明年|流年|动向|运势|大限|何时|走势)/u.test(question);
  const scopeDesc = flowing ? '本命与指定流曜时点' : hasTimingIntent ? '本命兼大限趋势（未附流曜快照）' : '本命';
  const effectiveLabel = minorRelSuppressed ? '同伴人际' : (labels[effectiveFocusTopic] ?? labels[topic]);
  const dualTopicLabel = secondaryFocus && secondaryTopicKey
    ? `${effectiveLabel}兼${labels[secondaryTopicKey] ?? secondaryTopicKey}`
    : effectiveLabel;

  const focusText = focusPalaces.length
    ? focusPalaces.length > 3
      ? `优先核对：${focusPalaces[0]}\n${focusPalaces.slice(1).map((p) => `- ${p}`).join('\n')}`
      : `优先核对：${focusPalaces.join('；')}。`
    : '';

  const headerLine = `${dualTopicLabel}${subtopic ? `（${subtopic.label}）` : ''}；范围：${scopeDesc}。`;
  const bodyLines = [
    focusText,
    dynamicFocusLine,
    spouseAnalysis,
    `${minorRelSuppressed ? '未成年人仅结合兄弟/福德两宫核对同伴互动与性格节律，不作婚恋推论。' : focus.task}${secondaryFocus ? ` ${secondaryFocus.task}` : ''}${subtask ? ` ${subtask}` : ''}${topic === 'timing' && !flowing ? ' 当前未选择流曜资料，不能据此判断具体时机。' : ''}`,
  ].filter(Boolean).join('\n');
  const sanitizeBody = (minorRelSuppressed || (isMinor && effectiveFocusTopic !== 'general'))
    ? sanitizeMinorRomanceWording(bodyLines)
    : bodyLines;
  const themeLine = sanitizeBody ? `${headerLine}\n${sanitizeBody}` : headerLine;

  return { topic, effectiveFocusTopic, effectiveLabel, coreRulerPalaces, focus, themeLine };
}
