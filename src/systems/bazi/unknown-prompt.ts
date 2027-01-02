import { formatBaziRuleSummary, selectedMingShen } from './rule-summary';
import { formatBaziDailyRangeBlock, type ResolvedDailyRange } from '../daily-range';
import { candidateAge, natalCivilDay } from '../shared/natal-age';
import { baziAgeBoundaryLabel, baziFlowYearForPillar, resolveFlowYearAndGanZhi } from './fortune';
import type { z } from 'zod';
import type { baziIndependentInput } from '../../schemas/index';
import { trueSolarTime } from '../astronomy/true-solar';
import type { selectBaziClassics } from '../classics/bazi';
import { formatClassicExcerpts, dedupeExcerpts } from '../classics/types';
import { resolveBaziRules } from '../defaults';
import { formatBaziGenderLabel } from './natal-facts';
import { formatSchoolAlgorithmSection } from '../school-algorithms/format';
import { parseIsoTimestamp } from '../shared/civil-time';
import { formatCandidateInterval, formatCivilDateTime, getCivilDateTimeAtFixedOffset } from '../shared/fixed-offset-time';
import { summarizeClimate } from './climate';
import { formatBaziCoreNatalSections, formatBaziPillarsLines, formatBaziWuxingSummary, } from './natal-prompt';
import { pillarPositions as positions, pillarLabels as labels, shortPillarLabels as shortLabels } from './pillar-labels';
import { baziPromptTask } from './prompt-options';
import { buildSchoolConsensusSummary, evaluateBaziSchoolAlgorithms } from './school-algorithms';
import { formatBaziShenshaHits, partitionBaziShensha } from './shensha';
import { buildUnknownBaziClusters, type EpochGroup } from './unknown-clusters';
import { formatSingleShichenFortune, formatUnknownMultiFortune } from './unknown-fortune-format';
import { buildUnknownBoundaryClockHint, buildUnknownTopicAnchor, compactUsefulLine, detectUnknownChinaDstNote, formatTzWindow, formatUnknownFullShenshaBlock, formatUnknownSpecials, type UnknownBaziResult, type UnknownBaziSegment, type UnknownBaziSource, } from './unknown-prompt-helpers';
import { buildFixedThreePillarTopicFocus } from './unknown-topic-focus';

type Input = z.infer<typeof baziIndependentInput>;
type Options = Input['prompt'];
type ClassicSelection = ReturnType<typeof selectBaziClassics>;

const iso = (timestamp: number) => new Date(timestamp).toISOString();

const KEY_UNKNOWN_HOUR_SHENSHA = new Set([
  '天乙贵人', '太极贵人', '文昌贵人', '天德贵人', '月德贵人', '天德合', '月德合', '德秀贵人', '福星贵人', '国印贵人',
  '禄神', '羊刃', '驿马', '将星', '华盖', '红鸾', '天喜', '金舆', '学堂', '天医', '空亡',
  '桃花', '孤辰', '寡宿', '魁罡', '灾煞', '岁破', '血刃', '童子煞',
]);

export function renderUnknownBaziPrompt(params: {
  unknown: UnknownBaziResult;
  dailyRange?: ResolvedDailyRange;
  input: UnknownBaziSource;
  digestLines: string[];
  question: string;
  options: Options;
  referenceTime?: string;
  natalOnly: boolean;
  climateDetail: (id: string) => string;
  selectNatalClassics: (chart: UnknownBaziSegment, opts: { schools?: NonNullable<Options>['schools']; isUnknownTime?: boolean }) => ClassicSelection;
}): { text: string } {
  const { unknown, input, digestLines, question, options, referenceTime, climateDetail, selectNatalClassics } = params;
  const isFull = options?.detailMode === 'full';
  const shichen = unknown.source.shichen;
  const range = input.birthRange;
  const genderLabel = formatBaziGenderLabel(input.gender);
  const sourceTz = unknown.segments[0]?.timezone ?? 8;
  const lastSegment = unknown.segments.at(-1)!;
  const mixedOffsets = unknown.segments.some((segment) => segment.timezone !== sourceTz);
  const refStr = input.referenceTime ?? referenceTime;
  const parsedRef = refStr ? parseIsoTimestamp(refStr) : NaN;
  const anchorTs = Number.isFinite(parsedRef) ? parsedRef : Date.now();
  const notConfirmed = anchorTs < lastSegment.endTimestamp - 1000;
  const natalOnly = params.natalOnly || notConfirmed;
  const timingNotice = !params.natalOnly && notConfirmed
    ? '参考时刻早于最后一个可能的出生瞬时，不作共同岁运推断。' : '';
  const anchorYear = resolveFlowYearAndGanZhi(anchorTs, input.rules?.yearBoundary, input.rules?.solarTermMode).flowYear;
  const zone = { timezone: sourceTz, ...(input.birth ?? range) };
  const refCivil = natalCivilDay(anchorTs, zone);
  const birth = natalCivilDay(unknown.segments[0]!.startTimestamp, zone);
  const { age, isMinor, first } = candidateAge(unknown.segments, zone, refCivil, question);
  const minorHeaderNote = isMinor
    ? `\n${age === null ? '可能未成年' : `当前实龄约 ${age} 岁（${age < 6 ? '幼童' : '未成年'}，参考年份${refCivil.year}年）`}：免以过往成人大事直断或考时，请聚焦先天禀赋与早年照护环境。`
    : '';
  const dstNote = detectUnknownChinaDstNote(unknown, input);
  const birthPillar = unknown.common.year;
  const nominalAge = !natalOnly && input.gender && birthPillar && age !== null
    ? Math.max(1, anchorYear - baziFlowYearForPillar(birth.year, birthPillar) + 1)
    : undefined;
  const ageAnchor = first?.anchor(nominalAge, baziAgeBoundaryLabel(input.rules?.yearBoundary)) ?? '';

  const boundaryClockHint = buildUnknownBoundaryClockHint(unknown, input.rules, shichen, range);
  const civilEotNote = unknown.input.timeStandard !== 'true-solar'
    ? (() => {
        const midTs = Math.floor((unknown.source.startTimestamp + unknown.source.endTimestamp) / 2);
        const midEot = trueSolarTime(new Date(midTs), 120).equationOfTimeMinutes;
        return Math.abs(midEot) >= 5 ? `（当日均时差${midEot >= 0 ? '+' : ''}${midEot.toFixed(0)}分，折真太阳时仍需加减均时差与经度差）` : '';
      })()
    : '';
  const dailySection = !params.natalOnly && params.dailyRange
    ? formatBaziDailyRangeBlock(params.dailyRange, unknown.segments.map(seg => seg.pillars), lastSegment.endTimestamp - 1000, input.rules) : '';
  const baseHeader = [
    `排盘口径：${formatBaziRuleSummary(input.rules)}`,
    genderLabel ? `性别：${genderLabel}` : '',
    range ? '指定出生范围' : isFull ? `公历日 ${unknown.source.solarDate}` : '',
    !range ? (shichen ? `选择当地民用钟表 ${String(shichen.startHour).padStart(2, '0')}:00 至 ${String(shichen.endHour).padStart(2, '0')}:00（终点不含）` : '时辰未知') : '',
    `按${unknown.input.timeStandard === 'true-solar' ? `真太阳时，经度 ${unknown.input.longitude}°` : `当地民用时间${civilEotNote}`}`,
    ageAnchor.slice(1),
    `${range ? '所选范围' : ''}${isFull ? ` ${iso(unknown.source.startTimestamp)} 至 ${iso(unknown.source.endTimestamp)}（终点不含）` : formatTzWindow(unknown.segments[0]!.startTimestamp, lastSegment.endTimestamp, sourceTz, true, lastSegment.timezone)}`,
    isFull ? `排除 ${unknown.source.excludedSeconds} 秒` : '',
  ].filter(Boolean).join('；') + `。${boundaryClockHint}${range?.pillars ? '四柱来源已核对所有分段。' : ''}${range && !isFull && unknown.segments.length > 1 ? unknown.limitation : ''}`;

  // 分支 A：单段确定时辰 / 单段范围 → 合并进入精确盘同等深度的本命渲染管线
  if (unknown.segments.length === 1) {
    const seg = unknown.segments[0]!;
    const singleNote = dstNote
      ? `${dstNote}\n${unknown.limitation}`
      : `该时段内四柱唯一锁定（未跨节气或换日）；${unknown.input.timeStandard !== 'true-solar' && shichen ? '若出生地经度偏离基准时区较远，须核实真太阳时是否跨入邻近时辰；' : ''}${unknown.limitation}`;
    const { sections: natalSections } = formatBaziCoreNatalSections({
      chart: seg,
      gender: input.gender,
      kongWangMode: input.rules?.kongWangMode,
      isFull,
      climateDetail,
      question,
      referenceTime: refStr,
      flowRules: input.rules,
      natalOnly,
      isMinor,
    });
    const approxSection = natalOnly ? timingNotice : formatSingleShichenFortune({
      unknown,
      seg,
      gender: input.gender,
      earthRule: input.rules?.earthRule,
      rules: input.rules,
      anchorTs,
      anchorYear,
    });
    const classics = options?.includeClassics
      ? formatClassicExcerpts(selectNatalClassics(seg, { schools: options.schools, isUnknownTime: false }), '典籍片段', { showEmptyNote: true })
      : '';
    const schoolEvals = evaluateBaziSchoolAlgorithms(seg, options?.schools);
    const consensus = buildSchoolConsensusSummary(schoolEvals);
    const text = [
      `【八字出生时段】\n${baseHeader}${singleNote}${minorHeaderNote}`,
      dailySection,
      digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
      ...natalSections,
      approxSection,
      classics,
      formatSchoolAlgorithmSection(schoolEvals, consensus.formattedText),
      baziPromptTask(options),
      `【问题】\n${question}`,
    ].filter(Boolean).join('\n\n');
    return { text };
  }

  // 分支 B：真正多候选（未知时辰或跨界多段）
  const pureClimateSummary = (seg: UnknownBaziSegment) => summarizeClimate(seg.climate);
  const common = positions.map((position) => `${labels[position]}：${unknown.common[position] ?? `不确定（${unknown.possible[position].join('、')}）`}`).join('；');

  const epochs: EpochGroup[] = [];
  for (const [idx, seg] of unknown.segments.entries()) {
    const key = `${seg.pillars.year.ganZhi}|${seg.pillars.month.ganZhi}|${seg.pillars.day.ganZhi}`;
    const last = epochs.at(-1);
    if (last?.key === key) last.items.push({ idx, seg });
    else {
      epochs.push({
        key,
        yearGanZhi: seg.pillars.year.ganZhi,
        monthGanZhi: seg.pillars.month.ganZhi,
        dayGanZhi: seg.pillars.day.ganZhi,
        items: [{ idx, seg }],
      });
    }
  }
  const clustersSection = buildUnknownBaziClusters({
    epochs,
    anchorYear,
    age,
    isMinor,
    natalOnly,
    earthRule: input.rules?.earthRule,
    question,
  });

  const classics = options?.includeClassics
    ? formatClassicExcerpts(
        dedupeExcerpts(unknown.segments.flatMap((segment) =>
          selectNatalClassics(segment, { schools: options.schools, isUnknownTime: true }))),
        '典籍片段',
        { showEmptyNote: true },
      )
    : '';

  const fixedPositions = (['year', 'month', 'day'] as const).filter((p) => Boolean(unknown.common[p]));
  const approxFortuneSection = natalOnly ? timingNotice : formatUnknownMultiFortune({
    unknown,
    gender: input.gender,
    rules: resolveBaziRules(input.rules),
    anchorTs,
    anchorYear,
    isFull,
    fixedPositions,
  });

  const fixedThreePillarTopicFocus = epochs.length === 1 && !unknown.common.hour
    ? buildFixedThreePillarTopicFocus({
        shenshaBaseMode: input.rules?.shenshaBaseMode,
        question,
        epoch: epochs[0]!,
        gender: input.gender,
        commonStrength: unknown.commonStrength,
        possibleStrengths: unknown.possibleStrengths,
        isMinor,
      })
    : '';

  if (isFull) {
    const text = [
      `【八字出生时段】\n${baseHeader}${unknown.limitation}${dstNote}${minorHeaderNote}`,
      dailySection,
      digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
      `【稳定与候选】\n${common}；月令司权：${unknown.commonMonthCommander ?? `不确定（${unknown.possibleMonthCommanders.join('、')}）`}；旺衰模型：${unknown.commonStrength ?? `不确定（${unknown.possibleStrengths.join('、')}）`}；普通取格候选：${unknown.commonOrdinaryPattern ?? `不确定（${unknown.possibleOrdinaryPatterns.join('、')}）`}。`,
      clustersSection,
      fixedThreePillarTopicFocus,
      formatUnknownFullShenshaBlock(unknown, climateDetail, { excludeRomantic: isMinor }),
      approxFortuneSection,
      classics,
      baziPromptTask(options),
      `【问题】\n${question}`,
    ].filter(Boolean).join('\n\n');
    return { text };
  }

  const isKnownHourCrossJieqi = Boolean(unknown.common.hour && !unknown.common.month);
  const epochBlocks = epochs.map((epoch, eIdx) => {
    const segs = epoch.items.map((x) => x.seg);
    const eAnchor = segs[0]!;
    const eFirst = epoch.items[0]!;
    const eLast = epoch.items.at(-1)!;
    const eWindow = formatTzWindow(eFirst.seg.startTimestamp, eLast.seg.endTimestamp, eAnchor.timezone, false, eLast.seg.timezone);
    const idxRange = epoch.items.length > 1 ? `候${eFirst.idx + 1}–${eLast.idx + 1}` : `候${eFirst.idx + 1}`;
    const ymdPositions = ['year', 'month', 'day'] as const;
    const isSingleSegEpoch = !isKnownHourCrossJieqi && segs.length === 1;
    const baseDisplayPositions = isKnownHourCrossJieqi || isSingleSegEpoch ? positions : ymdPositions;
    const sameYmAsFirst = eIdx > 0
      && epoch.yearGanZhi === epochs[0]!.yearGanZhi
      && epoch.monthGanZhi === epochs[0]!.monthGanZhi
      && epoch.dayGanZhi === epochs[0]!.dayGanZhi
      && !isSingleSegEpoch;
    const baseLines = formatBaziPillarsLines(eAnchor.pillars, false, sameYmAsFirst ? (['day'] as const) : baseDisplayPositions);
    const ymdSet = new Set<string>(baseDisplayPositions);
    const baseRelations = eAnchor.natalFacts.relations
      .filter((item) => item.positions.every((pos) => ymdSet.has(pos)))
      .map((item) => `${item.positions.map((pos) => shortLabels[pos]).join('')}${item.values.join('')}·${item.name}${item.element ? `(${item.element})` : ''}`);
    const baseWuxing = sameYmAsFirst ? '' : formatBaziWuxingSummary(eAnchor.pillars, false, baseDisplayPositions);
    const eTopicAnchor = epochs.length === 1 ? '' : buildUnknownTopicAnchor(question, eAnchor, isMinor, isSingleSegEpoch);

    const ePartition = partitionBaziShensha(segs.map((s) => s.shensha));
    const commonShensha = formatBaziShenshaHits(ePartition.common, false, '无共同命中', { commonOnly: true, pillars: eAnchor.pillars, excludeRomantic: isMinor });

    const eClimateTexts = segs.map((s) => pureClimateSummary(s));
    const eCommonClimate = eClimateTexts.every((c) => c === eClimateTexts[0]) ? eClimateTexts[0] : '';
    const eSpecialTexts = segs.map((s) => formatUnknownSpecials(s, false));
    const eCommonSpecial = eSpecialTexts[0] && eSpecialTexts.every((sp) => sp === eSpecialTexts[0]) ? eSpecialTexts[0] : '';
    const baseExposed = eAnchor.patternEvidence.visible
      .filter((item) => isSingleSegEpoch || item.position !== 'hour')
      .map((item) => item.effective
        ? `${shortLabels[item.position]}${item.stem}${item.tenGod}`
        : `${shortLabels[item.position]}${item.stem}${item.tenGod}(${item.harmony.length ? '合绊' : '制'})`);

    const rowLines = epoch.items.map(({ idx, seg }, subIdx) => {
      const { startTime, endTime } = formatCandidateInterval(
        formatCivilDateTime(seg.localStart),
        formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(seg.endTimestamp), seg.timezone)),
      );
      const offset = mixedOffsets ? ` UTC${seg.timezone >= 0 ? '+' : ''}${seg.timezone}` : '';
      const timeSlot = `${startTime}–${endTime}${offset}`;
      const hourText = `时柱${seg.pillars.hour.ganZhi}(${seg.pillars.hour.tenGod}·${seg.pillars.hour.hiddenStems.map((x) => `${x.stem}${x.tenGod}`).join('')})`;
      const hourRelItems = seg.natalFacts.relations.filter((item) => item.positions.includes('hour'));
      const tkdcPairs = new Set(hourRelItems.filter((r) => r.name === '天克地冲').map((r) => r.positions.join(',')));
      const hourTriggers = hourRelItems
        .filter((r) => !(r.name === '六冲' && tkdcPairs.has(r.positions.join(','))))
        .map((item) => `${item.positions.map((p) => shortLabels[p]).join('')}${item.name}${item.element ? `(${item.element})` : ''}`);
      const diffShenshaRaw = ePartition.differences[subIdx]!;
      const filteredHourShensha = {
        ...diffShenshaRaw,
        entries: diffShenshaRaw.entries.filter((en) => KEY_UNKNOWN_HOUR_SHENSHA.has(en.name)),
      };
      const hourShenshaText = formatBaziShenshaHits(filteredHourShensha, false, '无要星', { commonOnly: true, excludeRomantic: isMinor })
        .replace(/；?时柱[甲乙丙丁戊己庚辛壬癸]?[子丑寅卯辰巳午未申酉戌亥]?：/g, '、')
        .replace(/^、+/, '');
      const segSpecial = !eCommonSpecial ? formatUnknownSpecials(seg, false) : '';
      const samePat = seg.ordinaryPattern.candidate === seg.patternOverview.pattern;
      const varying = [
        !unknown.commonStrength ? `旺衰${seg.strength.status}` : '',
        !unknown.commonOrdinaryPattern && !samePat ? seg.ordinaryPattern.candidate : '',
      ].filter(Boolean).join('；');
      const hourExposed = seg.patternEvidence.visible
        .filter((item) => item.effective && item.position === 'hour')
        .map((item) => `${item.stem}${item.tenGod}`);
      const exposedTag = hourExposed.length ? `透${seg.pillars.hour.gan}` : '';
      return [
        `${idx + 1}｜${timeSlot} ${hourText}`,
        selectedMingShen(seg.extraPalaces),
        hourTriggers.length ? `引[${hourTriggers.join('/')}]` : '',
        hourShenshaText !== '无要星' ? `煞[${hourShenshaText}]` : '',
        varying,
        segSpecial,
        `${seg.patternOverview.mode === 'special-first' ? `格向${seg.patternOverview.pattern}(${seg.patternOverview.source})` : `格向${seg.patternOverview.pattern}`}`,
        exposedTag,
        !eCommonClimate ? pureClimateSummary(seg) : '',
        compactUsefulLine(seg),
      ].filter(Boolean).join('；');
    });

    const shortWindow = eWindow.replace(/（UTC[^）]*）/u, '');
    const epochTitle = epochs.length === 1
      ? `【固定三柱基盘（${idxRange}）】`
      : isKnownHourCrossJieqi
        ? `【纪元 ${eIdx + 1}（${idxRange}｜${shortWindow}·交节${epoch.monthGanZhi}月）：年${epoch.yearGanZhi} 月${epoch.monthGanZhi} 日${epoch.dayGanZhi} 时${eAnchor.pillars.hour.ganZhi}】`
        : `【纪元 ${eIdx + 1}（${idxRange}｜${shortWindow}）：年${epoch.yearGanZhi} 月${epoch.monthGanZhi} 日${epoch.dayGanZhi}】`;

    const pillarSummaryPrefix = isKnownHourCrossJieqi || isSingleSegEpoch ? '四柱关系' : '三柱关系';
    const visibleStemPrefix = isKnownHourCrossJieqi || isSingleSegEpoch ? '四柱有效透干' : '三柱有效透干';
    const rowTitle = isKnownHourCrossJieqi
      ? '交节分段'
      : isSingleSegEpoch
        ? '唯一时辰'
        : (segs.length > 1 && eIdx === 0 ? '分时候选（煞列差异项）' : '分时候选');

    return [
      epochTitle,
      ...baseLines,
      `月令${eAnchor.monthCommander.branch}·司权${eAnchor.monthCommander.stem}；${pillarSummaryPrefix}：${baseRelations.join('、') || '未见刑冲合害'}${baseExposed.length ? `；${visibleStemPrefix}：${baseExposed.join('、')}` : ''}。`,
      baseWuxing,
      eTopicAnchor,
      `纪元共同神煞：${commonShensha}。`,
      eCommonClimate ? `调候基准：${eCommonClimate}。` : '',
      eCommonSpecial ? `共同特格：${eCommonSpecial}。` : '',
      `${rowTitle}：\n${rowLines.join('\n')}`,
    ].filter(Boolean).join('\n');
  });

  const text = [
    `【八字出生时段】\n${baseHeader}${dstNote}${minorHeaderNote}`,
    dailySection,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【稳定与候选】\n${common}；月令司权：${unknown.commonMonthCommander ?? `不确定（${unknown.possibleMonthCommanders.join('、')}）`}；旺衰模型：${unknown.commonStrength ?? `不确定（${unknown.possibleStrengths.join('、')}）`}；普通取格候选：${unknown.commonOrdinaryPattern ?? `不确定（${unknown.possibleOrdinaryPatterns.join('、')}）`}。`,
    clustersSection,
    ...epochBlocks,
    fixedThreePillarTopicFocus,
    approxFortuneSection,
    classics,
    baziPromptTask(options),
    `【问题】\n${question}`,
  ].filter(Boolean).join('\n\n');

  return { text };
}
