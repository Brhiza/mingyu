import { solarContactText } from './solar-state';
import { aspectOrbText, qizhengMotionText } from './degree-text';
import { comparisonText } from '../shared/comparison-text';
import { lunarNodeLabel } from '../shared/sky-rule-labels';
import { createPromptDocument, documentPrompt, promptSectionsFromCopy } from '../../prompt/prompt-document';
import { QIZHENG_SIGN_BRANCHES as signs } from './sign-order';
import qizhengData from './qizheng-tables.json';
import { formatGenderLabel, kvLine } from '../shared/declarative';
import type { FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import type { z } from 'zod';
import type { qizhengInput } from '../../schemas/index';
import { DomainError } from '../../core/domain-error-base';
import { civilDateAtReference } from '../shared/civil-time';
import { formatSkyInstant } from '../shared/sky-clock';
import { formatCivilDate } from '../shared/fixed-offset-time';
import { resolveOffsetAtInstant } from '../shared/resolved-instant';
import { resolveFlowWindow } from './flow-time';
import { timeLords } from './time-lords';
import { getAlternateNobleNote, qizhengStarName } from './tradition';
import { renderQizhengStarMeanings } from './star-meanings';
import { formatSchoolGuidance, type SchoolGuidanceEntry } from '../../prompt/prompt-selection';
import { formatSchoolAlgorithmSection } from '../school-algorithms/format';
import { evaluateQizhengSchoolAlgorithms } from '../school-algorithms/qizheng';
import { digestQizheng } from '../situation-digest/qizheng';
import type { DigestRecord } from '../situation-digest/types';
import { selectQizhengClassics } from '../classics/qizheng';
import { formatClassicExcerpts } from '../classics/types';
import type { QizhengData } from '../qizheng';
import { buildQizhengCoreRulers, buildQizhengPatternRelations, fmtCrossSafeAspect, formatQizhengClock, formatTenStemTransformTag, qizhengUpgradeHighlights, resolveDuRelToMing, } from './prompt-relations';
import { buildQizhengCompactFortune, buildQizhengFlowAndLimits, isNodeOppositionPair, } from './prompt-flow';
import { extraSextileFacts } from './transit-evidence';
import { buildQizhengFocusSection, computeQizhengDstAdvisory } from './prompt-focus-render';
import { buildQizhengTopicFocusBlock, detectQizhengMinor } from './topic-focus';
import { sanitizeMinorRomanceWording } from '../minor-guard';

const ROMANTIC_QIZHENG_SHENSHA = new Set(['咸池', '桃花', '红鸾', '天喜']);

export { formatQizhengClock, qizhengUpgradeHighlights };

type Input = z.infer<typeof qizhengInput>;
type Data = QizhengData;
type Star = Data['stars'][number];

const qizhengSchools: Record<'guolao' | 'qintang', SchoolGuidanceEntry> =
  qizhengData.qizhengSchools as Record<'guolao' | 'qintang', SchoolGuidanceEntry>;
const patternGrades = qizhengData.patternGrades;

function formatQizhengSchools(data: Data, schools: NonNullable<Input['prompt']>['schools']) {
  const rows = evaluateQizhengSchoolAlgorithms(data, schools);
  if (rows.length < 2) return formatSchoolAlgorithmSection(rows);
  const shared = rows[0].findings.filter(line => rows.every(r => r.findings.includes(line)));
  return formatSchoolAlgorithmSection(rows.map(row => ({
    ...row, findings: row.findings.filter(line => !shared.includes(line)),
  })), shared.length ? '两派共用实证：' + shared.join('；') : undefined);
}

export function renderQizhengData(data: Data, question: string, options: Input['prompt'], referenceTime?: string, timingMode?: FortuneTimingMode, presentation: 'standalone' | 'embedded' = 'standalone') {
  return documentPrompt(buildQizhengPromptDocument(data, question, options, referenceTime, timingMode, true, presentation));
}

export function buildQizhengPromptDocument(data: Data, question: string, options: Input['prompt'], referenceTime?: string, timingMode?: FortuneTimingMode, includeDigest = true,
  presentation: 'standalone' | 'embedded' = 'standalone',
  renderFlags?: { isRange?: boolean }) {
  const scope = options?.scope ?? (data.flowing ? 'full' : 'natal');
  if (scope !== 'natal' && !data.flowing) throw new DomainError('INPUT_VALIDATION_ERROR', '所选流曜范围需要原始流曜时点。', { path: 'prompt' });
  if (options?.eventDetail && (scope === 'natal' || !data.flowing?.period)) throw new DomainError('INPUT_VALIDATION_ERROR', '事件明细需要启用周期扫描并选择流曜范围。', { path: 'prompt' });
  const requiredKind = scope === 'yearly' ? 'year' : scope === 'monthly' ? 'month' : scope === 'daily' ? 'day' : undefined;
  if (requiredKind && data.flowing && (requiredKind === 'day' ? !['day', 'instant'].includes(data.flowing.time.kind) : data.flowing.time.kind !== requiredKind)) {
    throw new DomainError('INPUT_VALIDATION_ERROR', '提示词范围与流曜时点类型不一致。', { path: 'prompt' });
  }

  const detailedStars = Boolean(options?.includeStarMeanings);
  const fmtStarDig = (star: Star) => (star.dignity && star.dignity !== '—' ? star.dignity : '余奴');
  const widthByXiu = new Map(data.mansionBoundaries.map((b) => [b.mansion, b.widthDegrees]));
  const natalStarSignByName = new Map(data.stars.map((s) => [s.name, s.signIndex]));

  const starLines = data.stars.map((star) => {
    const width = widthByXiu.get(star.xiu);
    const nearEdge = star.nearMansionEdge;
    const contact = solarContactText(star, 2, 'natal');
    const sunHideTag = contact ? `·${contact}${star.solarState === '伏日焦伤'
      && qizhengStarName(star.name) === qizhengStarName(data.mingZhu) ? '·伤命主' : ''}` : '';
    const motion = qizhengMotionText(star, detailedStars);
    const motionTag = motion ? (detailedStars ? '，' : '·') + motion : '';
    if (detailedStars) {
      return `${star.name}：黄经${star.longitude.toFixed(2)}°，${star.xiu}宿${star.xiuDegree.toFixed(2)}°${width !== undefined ? `/全宽${width.toFixed(2)}°` : ''}${nearEdge ? '（近宿界）' : ''}、${star.signBranch}宫、${star.palace}，${fmtStarDig(star)}${motionTag}${sunHideTag}`;
    }
    return `${star.name}：${star.xiu}宿${star.xiuDegree.toFixed(1)}°${width !== undefined ? `/${width.toFixed(1)}°` : ''}${nearEdge ? '(近宿界)' : ''}·${star.signBranch}宫(${star.palace})，${fmtStarDig(star)}${motionTag}${sunHideTag}`;
  });

  const enNanCoreSet = new Set([data.mingZhu, data.mingDu.duZhu, '太阳', '太阴', ...data.enNan.enStars, ...data.enNan.nanStars]);
  const filteredAspects = data.aspects.filter((a) => a.type !== '六合' && !isNodeOppositionPair(a.star1, a.star2));
  const visibleAspects = detailedStars || filteredAspects.length <= 12
    ? filteredAspects
    : filteredAspects.filter((a) => a.orb <= 3 || enNanCoreSet.has(a.star1) || enNanCoreSet.has(a.star2)).slice(0, 14);
  const relationLines = [
    ...visibleAspects.map((aspect) => {
      const aspLabel = fmtCrossSafeAspect(aspect.type, natalStarSignByName.get(aspect.star1), natalStarSignByName.get(aspect.star2), aspect.closeness);
      return detailedStars
        ? `${aspect.star1}与${aspect.star2}${aspLabel}（夹角${comparisonText(aspect.actualAngle, 1, aspect.exactAngle)}°、偏差${aspectOrbText(aspect.orb, aspect.allowedOrb)}°、${aspect.closeness}）`
        : `${aspect.star1}-${aspect.star2}${aspLabel}(${aspectOrbText(aspect.orb, aspect.allowedOrb, 1)}°·${aspect.closeness})`;
    }),
    ...(!detailedStars && filteredAspects.length > visibleAspects.length ? [`（共${filteredAspects.length}条，列紧密及核心恩难命度${visibleAspects.length}条）`] : []),
  ];
  const extra = extraSextileFacts(data.aspects, detailedStars);
  if (extra) relationLines.push(extra);
  const aspectBlockLines = relationLines.length > 4
    ? relationLines.map((l) => `- ${l}`)
    : [relationLines.join('；') || '未命中所列相位。'];

  const enNanRoleOfStar = (star: string) => {
    const canonical = qizhengStarName(star) ?? star;
    if (canonical === data.mingZhu) return '命主';
    if (data.enNan.enStars.includes(canonical)) return '恩';
    if (data.enNan.yongStars.includes(canonical)) return '用';
    if (data.enNan.chouStars.includes(canonical)) return '仇';
    if (data.enNan.nanStars.includes(canonical)) return '难';
    return '比';
  };

  const flowing = scope !== 'natal' ? data.flowing : null;
  const rawLimits = flowing || !data.flowing ? data.timeLords : null;
  const parsedRefTs = referenceTime && Number.isFinite(Date.parse(referenceTime)) ? Date.parse(referenceTime) : undefined;
  const refCivilForLimits = parsedRefTs !== undefined ? civilDateAtReference(referenceTime!, data.input.birth, 8) : undefined;
  const isYearlyAtRef = Boolean(
    flowing?.time.kind === 'year' && parsedRefTs !== undefined
    && parsedRefTs >= flowing.time.timestamp && parsedRefTs >= data.basis.utcTimestamp
    && parsedRefTs < resolveFlowWindow({ kind: 'year', year: flowing.time.flowYear }, data.input.birth, flowing.time).endUtcMs,
  );
  const lichunLimits = rawLimits;
  const refLimits = isYearlyAtRef
    ? timeLords({
        gender: data.input.gender,
        birthYear: data.input.birth.year,
        flowYear: refCivilForLimits!.year,
        birthTimestamp: data.basis.utcTimestamp,
        flowTimestamp: parsedRefTs!,
        palaces: data.twelvePalaces,
        birthTimezone: data.basis.civilTimezone ?? data.basis.timezone,
        flowTimezone: parsedRefTs !== undefined
          ? resolveOffsetAtInstant(parsedRefTs, data.input.birth)
          : data.input.birth.timezone,
        timeZoneId: data.input.birth.timeZoneId,
        mingDu: { degreeInSign: data.mingDu.degreeInSign },
        mansionBoundaries: data.mansionBoundaries,
      })
    : null;
  const limits = refLimits ?? lichunLimits;
  const minorAdvanceNote = !lichunLimits && refLimits ? '立春快照早于出生，仅作星位背景，不据此推算出生前行限。'
    : lichunLimits && refLimits && refLimits.currentMinorLimit.signBranch !== lichunLimits.currentMinorLimit.signBranch
    ? `（参考日已过本年生日，当期实龄小限推进至${refLimits.currentMinorLimit.signBranch}宫${refLimits.currentMinorLimit.palace}·${refLimits.currentMinorLimit.completedAge}周岁）`
    : '';
  const measuredLimit = limits?.currentMajorLimit ?? null;
  const refYmd = referenceTime && Number.isFinite(Date.parse(referenceTime))
    ? civilDateAtReference(referenceTime, data.input.birth, 8)
    : undefined;
  const refDateStr = refYmd ? formatCivilDate(refYmd) : '';

  const { refSlowSample, flowTextWithAnchor, limitText, eventText, rawFlowTransits } = buildQizhengFlowAndLimits({
    data, flowing, limits, measuredLimit, minorAdvanceNote,
    isYearlyAtRef, parsedRefTs, refDateStr, options, detailedStars, fmtStarDig, natalStarSignByName,
    isRange: Boolean(renderFlags?.isRange),
  });
  const compactFortune = options?.scope === 'natal'
    ? ''
    : buildQizhengCompactFortune(data, question, flowing, limits, referenceTime, timingMode, isYearlyAtRef, rawFlowTransits);

  const duRelToMing = resolveDuRelToMing(data.mingZhu, data.mingDu.duZhu);
  const transformText = `节气年干${data.tenStemTransforms.yearStem}。\n${data.tenStemTransforms.transforms.map((item) => {
    const { effect } = formatTenStemTransformTag(item, duRelToMing);
    const effects = [
      effect,
      item.turnsDifficult ? '吉化转难' : '',
      item.remainderOffends
        ? (item.star === '紫炁' ? '木余紫炁同度（惟紫炁祥瑞，不作凶奴猛犯论）' : '余奴犯主')
        : '',
      item.controlledBy.length ? `受${item.controlledBy.join('、')}制` : '',
      item.links.length ? item.links.map((link) => `${link.relation}${link.palace}`).join('、') : '',
      item.inGovernedPalace ? '入管库' : '', item.inSensitivePalace ? '临忌宫' : '',
      item.favorsPalaces.length ? `关照${item.favorsPalaces.join('、')}` : '',
    ].filter(Boolean);
    return `${item.role}${item.star}[${enNanRoleOfStar(item.star)}]落${item.signBranch}${item.palace}，${item.palaceStrength}；对命主为${item.relToMingZhu}、度主${item.relToDuZhu}${effects.length ? `；${effects.join('、')}` : ''}。`;
  }).join('\n')}`;

  const patternText = data.patterns.length
     ? data.patterns.map((pattern) => {
        let caveat = '';
        if (pattern.id === 'sun_moon_bright') {
          const fallen = ['太阳', '太阴']
            .map((n) => data.stars.find((s) => s.name === n))
            .filter((s): s is Star => Boolean(s && (s.dignityStates.includes('fall') || s.dignity === '陷')));
          if (fallen.length) {
            caveat = `（注：${fallen.map((s) => `${s.name}宫陷但躔本度${s.xiu}宿${s.xiuDegree.toFixed(1)}°`).join('、')}，按躔度得位成格，力度略折）`;
          }
        } else if (pattern.id === 'sun_moon_trine') {
          const conflicts = ['太阳', '太阴'].filter((n) => data.enNan.nanStars.includes(n) || data.enNan.chouStars.includes(n));
          if (conflicts.length) {
            caveat = `（注：其中${conflicts.join('、')}虽拱命但对命主属难/仇，主吉中带折、宜防反复）`;
          }
        } else if (pattern.id === 'en_star_guard_ming') {
          const evidenceText = pattern.evidence.join('；');
          const matchedYuNu = data.enNan.yuNuStars.filter((starName) => evidenceText.includes(starName));
          if (matchedYuNu.length) {
            caveat = `（兼属余奴同气：${matchedYuNu.join('、')}本性祥瑞且居恩位，护命为主、不作凶奴猛犯）`;
          }
        }
        return detailedStars
          ? `${pattern.name}，${pattern.category === 'auspicious' ? '吉格' : '凶格'}，${patternGrades[pattern.grade]}等：${pattern.evidence.join('；')}。${caveat}`
          : `${pattern.name}[${pattern.category === 'auspicious' ? '吉' : '凶'}${patternGrades[pattern.grade]}]：${pattern.evidence.join('；')}${caveat ? `。${caveat}` : ''}`;
      }).join('\n')
    : '';

  const enNan = data.enNan;
  const focusResult = buildQizhengFocusSection({
    data, question, options, scope, flowing, limits, refSlowStars: refSlowSample?.stars,
  });
  const digestLines = includeDigest ? [...digestQizheng(data as unknown as DigestRecord), ...qizhengUpgradeHighlights(data, measuredLimit, Boolean(flowing))] : [];
  const nodeLabel = presentation === 'standalone' && lunarNodeLabel(data.input.options?.nodeModel);
  const mingMethod = data.mingDu.method === '太阳同度立命' ? '太阳同度立命度' : '地平真上升点立命度';
  const birthBasisOpts = { timezone: data.basis.timezone, timeZoneId: data.input.birth.timeZoneId };
  const isBeijingBirth = data.input.birth.timeZoneId === 'Asia/Shanghai' || (!data.input.birth.timeZoneId && data.basis.timezone === 8);
  const localBirth = presentation === 'standalone' && !isBeijingBirth && birthBasisOpts.timeZoneId
    ? '；出生地 ' + formatSkyInstant(data.basis.utcDateTime, birthBasisOpts) : '';
  const birthTimeText = isBeijingBirth
    ? `出生 ${formatSkyInstant(data.basis.utcDateTime, birthBasisOpts)}`
    : `出生瞬时协调世界时${formatQizhengClock(data.basis.utcDateTime)}；时区偏移${data.basis.timezone >= 0 ? '+' : ''}${data.basis.timezone}${localBirth}`;
  const dstAdvisory = computeQizhengDstAdvisory(data);
  const genderLabel = formatGenderLabel(data.input.gender);

  const mingDuIdx = data.mansionBoundaries.findIndex((b) => b.mansion === data.mingDu.xiu);
  const mingDuWidth = mingDuIdx >= 0 ? data.mansionBoundaries[mingDuIdx]!.widthDegrees : widthByXiu.get(data.mingDu.xiu);
  const nextMingDuXiu = mingDuIdx >= 0 ? data.mansionBoundaries[(mingDuIdx + 1) % data.mansionBoundaries.length]?.mansion : undefined;
  const mingDuRemain = mingDuWidth !== undefined ? Math.max(0, mingDuWidth - data.mingDu.xiuDegree) : undefined;
  const mingDuSpanNote = mingDuWidth !== undefined && nextMingDuXiu && mingDuRemain !== undefined
    ? `/全宽${mingDuWidth.toFixed(2)}°，距${nextMingDuXiu}宿尚余${mingDuRemain.toFixed(2)}°${data.mingDu.method === '太阳同度立命' && mingDuRemain > 0.5 ? '（非分钟级换宿）' : ''}`
    : '';
  const mp = data.moonPhase;
  const moonAgeNote = mp
    ? detailedStars
      ? `\n月相：${mp.eightPhaseName}·${mp.trueMoonAgeDays !== undefined ? `真实月龄${mp.trueMoonAgeDays.toFixed(2)}日（近似${mp.approximateMoonAgeDays.toFixed(2)}日）` : `近似月龄${mp.approximateMoonAgeDays.toFixed(2)}日`}${mp.previousNewMoonUtcDateTime ? `，起算自朔时${formatQizhengClock(mp.previousNewMoonUtcDateTime)}` : ''}。`
      : `\n月相：${mp.eightPhaseName}·${mp.trueMoonAgeDays !== undefined ? `真实月龄${mp.trueMoonAgeDays.toFixed(1)}/近似${mp.approximateMoonAgeDays.toFixed(1)}日` : `近似${mp.approximateMoonAgeDays.toFixed(1)}日`}`
    : '';

  const isMinor = detectQizhengMinor(data, question);
  const visibleShenshaStars = data.shensha.stars.filter((star) => !(isMinor && ROMANTIC_QIZHENG_SHENSHA.has(star.name)));
  const visibleExtendedShenshaStars = data.shensha.extendedStars.filter((star) => !(isMinor && ROMANTIC_QIZHENG_SHENSHA.has(star.name)));
  const shenshaCrossHits = renderFlags?.isRange ? '' : (() => {
    const palaceByBranch = new Map(data.twelvePalaces.map((p) => [p.signBranch, p.palace]));
    const majorBranch = limits?.currentMajorLimit?.signBranch;
    const minorBranch = limits?.currentMinorLimit?.signBranch;
    const sourceList = detailedStars ? [...visibleShenshaStars, ...visibleExtendedShenshaStars] : visibleShenshaStars;
    const mapped = sourceList.flatMap((star) => {
      const palace = palaceByBranch.get(star.value);
      if (!palace) return [];
      const marks = [
        star.value === majorBranch ? '大限' : '',
        star.value === minorBranch ? '小限' : '',
      ].filter(Boolean);
      return [`${star.name}→${palace}${marks.length ? `(${marks.join('/')})` : ''}`];
    });
    return mapped.length ? `\n神煞落宫：${mapped.join('、')}。` : '';
  })();

  const sections = promptSectionsFromCopy([
    { id: 'situation', title: '局势要点', lines: digestLines },
    { id: 'qizheng-natal', title: '七政四余本命', lines: [`${genderLabel ? `${kvLine('性别', genderLabel)}；` : ''}${birthTimeText}；宫位取${data.basis.palaceTimeStandard === 'true-solar' ? '真太阳时' : '民用时间'}${refDateStr ? `；参考日 ${refDateStr}` : ''}${nodeLabel ? `；罗计取${nodeLabel}` : ''}。${dstAdvisory}\n命宫${signs[data.mingGong]}，身宫${signs[data.shenGong]}，命主${data.mingZhu}；${mingMethod}：${data.mingDu.xiu}宿${data.mingDu.xiuDegree.toFixed(2)}°${mingDuSpanNote}（度主${data.mingDu.duZhu}）。${moonAgeNote}\n${buildQizhengCoreRulers(data, focusResult.coreRulerPalaces, detailedStars, Boolean(options?.includeStarMeanings || options?.includeClassics))}`] },
    { id: 'qizheng-stars', title: '十一星', lines: starLines },
    { lines: [detailedStars ? renderQizhengStarMeanings(data.stars) : ''] },
    { id: 'qizheng-aspects', title: '吊照', lines: aspectBlockLines },
    { id: 'spirits', title: '神煞', lines: [`节气年${data.shensha.basis.yearGanZhi}、民用日${data.shensha.basis.dayGanZhi}（依传入经纬度时区计，若未填真实出生地须复核）：${visibleShenshaStars.map((star) => `${star.name}${star.value}${getAlternateNobleNote(data.shensha.basis.yearGanZhi, star.name, star.value)}`).join('、')}。${shenshaCrossHits}${detailedStars ? `\n扩展神煞：${visibleExtendedShenshaStars.map((star) => `${star.name}${star.value}`).join('、')}。${data.shensha.limitation}` : ''}`] },
    { id: 'qizheng-stem-transforms', title: '十干化曜', lines: [transformText] },
    { id: 'qizheng-patterns', title: '古典格局', lines: [patternText] },
    { id: 'qizheng-balance', title: '恩用仇难与星曜制衡关系', lines: [
      `${enNan.sect}（${enNan.sectSummary}），命主${enNan.mingZhu}${enNan.mingZhu === enNan.mingElement ? '' : `(${enNan.mingElement})`}；恩${enNan.enStars.join('、')}，难${enNan.nanStars.join('、')}，仇${enNan.chouStars.join('、')}，用${enNan.yongStars.join('、')}。`,
      buildQizhengPatternRelations(data),
    ] },
    { lines: [buildQizhengTopicFocusBlock(data, question, limits, rawFlowTransits)] },
    { lines: [compactFortune ? `【行限与流年小限（压平精要）】\n${compactFortune}` : ''] },
    { lines: [flowTextWithAnchor] },
    { lines: [limitText] },
    { lines: [eventText] },
    { lines: [formatQizhengSchools({ ...data, timeLords: limits }, options?.schools)] },
    { lines: [formatSchoolGuidance(options?.schools, qizhengSchools)] },
    { lines: [options?.includeClassics
      ? formatClassicExcerpts(
          selectQizhengClassics(
            [
              data.mingZhu,
              data.mingDu.duZhu,
              '太阳',
              '太阴',
              ...data.stars
                .filter((s) => s.palace === '命宫' || focusResult.focus.palaces.includes(s.palace) || s.dignityStates.some((state) => state === 'temple' || state === 'exalted'))
                .map((s) => s.name),
              ...enNan.interactions.map((i) => i.star),
            ],
            {
              schools: options?.schools,
              scopeNote: `${focusResult.effectiveLabel}${scope === 'natal' ? '本命' : '本命与流曜'}`,
            },
          ).slice(0, 6),
          '典籍片段',
          { showEmptyNote: true },
        )
      : ''] },
  ]);
  const sanitized = isMinor ? sections.map((section) => ({
    ...section, header: sanitizeMinorRomanceWording(section.header), body: sanitizeMinorRomanceWording(section.body),
  })) : sections;
  const theme = promptSectionsFromCopy([{ id: 'theme', title: '主题', lines: [focusResult.themeLine] }]);
  return createPromptDocument([...sanitized, ...theme], question);
}
