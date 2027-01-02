import { natalSchoolEvidence } from './shared/natal-school-evidence';
import { evaluateBaziSchoolAlgorithms } from './bazi/school-algorithms';
import { evaluateZiweiSchoolAlgorithms } from './school-algorithms/ziwei';
import { formatBaziRuleSummary, selectedMingShen } from './bazi/rule-summary';
import { formatZiweiRulesSummary } from './ziwei/rule-summary';
import { resolveZiweiRules } from './defaults';
import { formatPatternEvidence } from './bazi/pattern-evidence';
import { baziSchools } from './bazi/prompt-options';
import { buildBaziTopicFocusBlock } from './bazi/topic-focus';
import { parseIsoTimestamp } from './shared/civil-time';
import { baziNominalAge, resolveFlowYearAndGanZhi } from './bazi/fortune';
import { resolveCompactZiweiReference } from './ziwei/horoscope-range';
import { formatFortuneShensha } from './bazi/fortune-shensha';
import { selectBaziClassics } from './classics/bazi';
import { dedupeExcerpts, formatClassicExcerpts } from './classics/types';
import { parseQuestionContext } from './question-context';
import { digestBaziZiwei } from './situation-digest/bazi-ziwei';
import type { DigestRecord } from './situation-digest/types';
import { selectZiweiClassicsForPalaces } from './ziwei';
import { formatNatalFlying, formatScopeMutagens, formatZiweiFocusPalaceSummary } from './ziwei-flying';
import { formatCorroborationSection, formatCrossSystemBalanceSection } from './bazi-ziwei-corroboration';
import { buildBaziZiweiTopicCorroborationBlock } from './bazi-ziwei-topic-corroboration';
import type { BaziZiweiData, BaziZiweiTheme } from './bazi-ziwei';
import { BAZI_ZIWEI_PILLAR_LABELS, buildBaziZiweiHeaderBlock, COMPACT_THEME_OWNED_PALACES, createBaziZiweiView, formatBaziZiweiPalaceLine, formatBaziZiweiShenshaSection, formatBaziZiweiUsefulSection, resolveBaziZiweiAgeContext, ZIWEI_SYNERGY_SCHOOL_COPY } from './bazi-ziwei-header';
import { formatBaziZiweiCandidateWindow } from './bazi-ziwei-window';
import { renderUnknownBaziZiweiCandidates } from './bazi-ziwei-unknown';
import { baziZiweiDailyEvidence, collectTimingLine } from './bazi-ziwei-prompt-timing';

const ALL_TWELVE_PALACE_NAMES = ['命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄', '迁移', '仆役', '交友', '官禄', '田宅', '福德', '父母'] as const;
const BAZI_TOPIC_ALIAS: Readonly<Record<string, string>> = {
  relationships: 'ganqing',
  wellbeing: 'guaishen',
  mobility: 'travel',
  career: 'shiye',
  wealth: 'caifu',
  family: 'family',
};

export async function renderBaziZiweiPrompt(params: {
  data: BaziZiweiData;
  themes: readonly BaziZiweiTheme[];
  question: string;
  currentTime?: string;
}) {
  const { data, themes, question, currentTime } = params;
  const options = data.input.prompt;
  const { bazi, ziwei } = data.charts;
  const selected = options?.candidateIndex;
  const topic = options?.topic;
  const chosenThemes = topic ? themes.filter((item) => item.id === topic) : themes;
  const detail = options?.detailLevel ?? 'standard';
  const view = createBaziZiweiView(data);
  const anchorStrGlobal = data.input.referenceTime ?? currentTime;

  const anchorTs = parseIsoTimestamp(anchorStrGlobal ?? '');
  const beforeBirth = Boolean(bazi.chart && anchorTs < bazi.chart.basis.utcTimestamp);
  const hasTiming = !beforeBirth && chosenThemes.some((theme) => theme.id === 'timing') && Number.isFinite(anchorTs);
  const flow = hasTiming && !('unknown' in ziwei) ? await resolveCompactZiweiReference(ziwei, anchorTs) : undefined;
  const requestedDays = hasTiming ? await baziZiweiDailyEvidence(data, question, anchorTs) : '';
  const baziYear = flow && resolveFlowYearAndGanZhi(anchorTs, data.input.baziRules?.yearBoundary, data.input.baziRules?.solarTermMode).flowYear;
  const agePair = flow && bazi.chart && bazi.fortune
    ? { bazi: bazi.located?.smallFortune.nominalAge ?? baziNominalAge(bazi.chart, anchorTs, data.input.baziRules, baziYear), ziwei: flow.nominalAge }
    : undefined;

  const renderDescribe = (index?: number, multiCandidateCompact = false, extraBalancePalaces: readonly string[] = []) => {
    const value = view(index);
    const renderIsMinor = resolveBaziZiweiAgeContext(value, anchorStrGlobal, data.input.birth).isMinor;
    const printedPalaces = new Set<string>();
    const compactDedup = detail !== 'professional' && chosenThemes.length > 1;
    const body = chosenThemes.flatMap((theme) => {
      const baziFacts = theme.pillars.map((key) => `${BAZI_ZIWEI_PILLAR_LABELS[key]}${value.pillars[key].ganZhi}${value.pillars[key].tenGod}`).join('、');
      const ownerList = compactDedup ? (COMPACT_THEME_OWNED_PALACES[theme.id] ?? theme.palaces) : theme.palaces;
      const matchedPalaces = value.ziwei.palaces.filter((palace) =>
        ownerList.includes(palace.name)
        || (!compactDedup && palace.isBodyPalace && ['overview', 'character', 'inner-world'].includes(theme.id)));
      const palaceFacts = matchedPalaces.flatMap((palace) => {
        if (compactDedup && printedPalaces.has(palace.name)) return [];
        printedPalaces.add(palace.name);
        return [formatBaziZiweiPalaceLine(value.ziwei.palaces, palace, detail, { isMinor: renderIsMinor })];
      });
      let timing = '';
      if (theme.id === 'timing' && beforeBirth) {
        timing = '参考时刻在出生前，仅列本命，不推当时运限。';
      } else if (theme.id === 'timing') {
        const { bzTimingText, zwTimingText } = collectTimingLine(value, data, anchorTs, baziYear, flow);
        const bzPart = `八字${bzTimingText || '精确起运或岁运未计算'}`;
        const zwPart = `紫微${zwTimingText || '未指定运限参考时刻'}`;
        timing = bzPart.length + zwPart.length > 280 ? `${bzPart}\n  ${zwPart}` : `${bzPart}；${zwPart}`;
      }
      if (compactDedup && !palaceFacts.length && !timing && theme.id !== 'overview') return [];
      const baziLine = chosenThemes.length > 1 && theme.id !== 'overview'
        ? (detail === 'professional' ? `关联八字柱位：${theme.pillars.map((key) => `${BAZI_ZIWEI_PILLAR_LABELS[key]}柱`).join('、')}` : '')
        : detail !== 'professional' && chosenThemes.length > 1
          ? `月令司权${value.monthCommander.stem}`
          : `八字：${baziFacts}；月令司权${value.monthCommander.stem}`;
      const palaceText = palaceFacts.join('；');
      if (chosenThemes.length > 1) {
        const parts = [baziLine, palaceText ? `紫微：${palaceText}` : '', timing].filter(Boolean);
        return parts.length ? [`【${theme.label}】${parts.join('｜')}。`] : [];
      }
      return [`【${theme.label}】${multiCandidateCompact ? '' : '\n'}${baziLine}；紫微：${palaceText || '未找到相应宫位'}${timing ? `；${timing}` : ''}。`];
    }).join(chosenThemes.length > 1 ? '\n' : '\n\n');

    const relevantPalaces = value.ziwei.palaces.filter((palace) =>
      !topic || chosenThemes.some((theme) =>
        (theme.palaces as readonly string[]).includes(palace.name)
        || (palace.isBodyPalace && ['overview', 'character', 'inner-world'].includes(theme.id))));
    const CORE_FOCAL_PALACES = ['命宫', '身宫', '官禄', '财帛', '夫妻'] as const;
    const baseTargets = multiCandidateCompact
      ? relevantPalaces.slice(0, 1).map((p) => p.name)
      : detail === 'professional'
        ? relevantPalaces.map((p) => p.name)
        : !topic
          ? relevantPalaces.filter((p) => p.name === '财帛').map((p) => p.name)
          : relevantPalaces.filter((p) => p.isBodyPalace || (CORE_FOCAL_PALACES as readonly string[]).includes(p.name)).map((p) => p.name);
    const focalSummaryTargets = [...new Set([...baseTargets, ...(detail === 'professional' || topic ? extraBalancePalaces : [])])];
    const ziweiFocusSummary = formatZiweiFocusPalaceSummary(value.ziwei.palaces, focalSummaryTargets, { omitOutgoing: multiCandidateCompact || detail !== 'professional' });
    const { baziHeaderLine, climateLine, ziweiHeaderLine, difference } = buildBaziZiweiHeaderBlock({
      data,
      value,
      detail,
      anchorStr: anchorStrGlobal, agePair,
      candidateIndex: index,
    });
    if (multiCandidateCompact) {
      return [
        body,
        ziweiFocusSummary ? `三方飞星：${ziweiFocusSummary.replace(/\n/g, '；')}` : '',
        difference || undefined,
      ].filter(Boolean).join('\n');
    }
    const missingExtraPalaces = extraBalancePalaces.filter((name) => !relevantPalaces.some((p) => p.name === name));
    const extraPalaceLines = missingExtraPalaces
      .map((name) => value.ziwei.palaces.find((p) => p.name === name))
      .filter((p): p is NonNullable<typeof p> => Boolean(p))
      .map((p) => formatBaziZiweiPalaceLine(value.ziwei.palaces, p, detail, { isMinor: renderIsMinor }));
    const exactZiweiTimingNote = data.alignment.kind === 'exact' && value.ziweiReference && !chosenThemes.some((t) => t.id === 'timing')
      ? `\n紫微当前运限：${value.ziweiReference.layers.decadal.name || '大限'}${value.ziweiReference.layers.decadal.heavenlyStem}${value.ziweiReference.layers.decadal.earthlyBranch}：${formatScopeMutagens(value.ziweiReference.layers.decadal.mutagenPlacements)}；流年${value.ziweiReference.layers.yearly.heavenlyStem}${value.ziweiReference.layers.yearly.earthlyBranch}：${formatScopeMutagens(value.ziweiReference.layers.yearly.mutagenPlacements)}。`
      : '';
    const extraPalaceSection = extraPalaceLines.length
      ? `\n\n【制衡引及宫位摘要】\n${extraPalaceLines.join('\n')}`
      : '';
    return `【双系统盘面】\n${baziHeaderLine}\n${climateLine}\n${ziweiHeaderLine}${exactZiweiTimingNote}\n\n${body}${extraPalaceSection}\n\n${ziweiFocusSummary ? `紫微焦点宫三方飞星汇总：\n${ziweiFocusSummary}\n\n` : ''}【紫微相关宫位的本命宫干四化】\n${formatNatalFlying(relevantPalaces, compactDedup)}`;
  };

  const activeCorroboration = data.corroboration;
  const sameBranchGuiHint = activeCorroboration && (data.alignment.kind === 'exact' || selected !== undefined) && !activeCorroboration.guiRen.isDoubleBlessed
    ? (() => {
        const v = data.alignment.kind === 'exact' ? view() : view(selected);
        const tianyiBranches = v.shensha.entries.filter((e) => e.name === '天乙贵人');
        const GUI_STARS = new Set(['左辅', '右弼', '天魁', '天钺']);
        const hits = tianyiBranches.flatMap((t) => {
          const zwP = v.ziwei.palaces.find((p) => p.earthlyBranch === t.branch);
          if (!zwP) return [];
          const stars = [...zwP.minorStars, ...zwP.adjectiveStars].filter((s) => GUI_STARS.has(s.name)).map((s) => s.name);
          return stars.length ? [`八字${BAZI_ZIWEI_PILLAR_LABELS[t.position]}支「${t.branch}」天乙与紫微${zwP.name}「${t.branch}」${stars.join('、')}同支（对应${zwP.name}范畴助力）`] : [];
        });
        return hits.length ? `\n同支旁注：${[...new Set(hits)].join('；')}` : '';
      })()
    : '';
  const hasCompactTiming = Boolean(!beforeBirth && data.alignment.kind === 'exact' && anchorStrGlobal);
  const shenshaIsMinor = data.alignment.kind === 'exact'
    ? resolveBaziZiweiAgeContext(view(), anchorStrGlobal, data.input.birth).isMinor
    : data.alignment.candidates.length > 0
      ? resolveBaziZiweiAgeContext(view(selected ?? 0), anchorStrGlobal, data.input.birth).isMinor
      : false;
  const corroborationText = activeCorroboration
    ? `${formatCorroborationSection(activeCorroboration, { hasCompactTiming, isMinor: shenshaIsMinor })}${sameBranchGuiHint}`
    : '当前未锁定单一出生时辰，严禁合并跨盘互证；核定时辰后可展开对应单盘互证。';
  const crossSystemBalanceText = activeCorroboration
    ? formatCrossSystemBalanceSection(activeCorroboration, { compact: detail !== 'professional' })
    : '当前未锁定单一出生时辰，严禁合并跨盘互证；核定时辰后可展开对应单盘互证。';

  const balanceExtraPalaces = activeCorroboration && (data.alignment.kind === 'exact' || selected !== undefined)
    ? ALL_TWELVE_PALACE_NAMES.filter((name) =>
        crossSystemBalanceText.includes(name) || corroborationText.includes(name))
    : [];

  let facts: string;
  let preClusterSection = '';
  let topicOverviewSection = '';
  if (data.alignment.kind === 'exact') {
    facts = renderDescribe(undefined, false, balanceExtraPalaces);
  } else if (selected !== undefined) {
    const item = data.alignment.candidates[selected]!;
    facts = `【合参出生候选 ${selected}】\n${formatBaziZiweiCandidateWindow(item)}；八字候选 ${item.baziIndex}、紫微候选 ${item.ziweiIndex}。该区间并非确定出生时刻。\n\n${renderDescribe(selected, false, balanceExtraPalaces)}`;
  } else {
    const unknownIsMinor = data.alignment.candidates.length > 0
      ? resolveBaziZiweiAgeContext(view(0), anchorStrGlobal, data.input.birth).isMinor
      : false;
    const unknownRes = renderUnknownBaziZiweiCandidates({
      data,
      view,
      detail,
      topic,
      question,
      isMinor: unknownIsMinor,
      describeCandidate: (idx, compact) => renderDescribe(idx, compact),
    });
    facts = unknownRes.facts;
    preClusterSection = unknownRes.preClusterSection;
    topicOverviewSection = unknownRes.topicOverviewSection;
  }

  const focused = data.alignment.kind === 'candidates' && selected !== undefined ? data.alignment.candidates[selected] : undefined;
  const activeBazi = focused ? bazi.unknown?.segments[focused.baziIndex] : bazi.chart;
  const auxiliary = selectedMingShen(activeBazi?.extraPalaces);
  const activeZiwei = 'unknown' in ziwei ? (focused ? ziwei.unknown.candidates[focused.ziweiIndex]?.chart : undefined) : ziwei;
  const candidateNote = '未选定对齐时段，只比较候选共性，不代取第一盘。';
  const bzEvidence = activeBazi
    ? natalSchoolEvidence(options?.baziSchools, [{ name: '八字', chart: activeBazi }], evaluateBaziSchoolAlgorithms).join('\n') : candidateNote;
  const zwEvidence = activeZiwei
    ? natalSchoolEvidence(options?.ziweiSchools, [{ name: '紫微', chart: activeZiwei }], evaluateZiweiSchoolAlgorithms).join('\n') : candidateNote;
  const bzSchools = options?.baziSchools?.map((school) => `${baziSchools[school].label}：${baziSchools[school].task}`).join('\n');
  const zwSchools = options?.ziweiSchools?.map((school) => ZIWEI_SYNERGY_SCHOOL_COPY[school]).join('\n');
  const useful = formatBaziZiweiUsefulSection(data, view, selected, detail);
  const patternEvidence = data.alignment.kind === 'exact'
    ? formatPatternEvidence(view().patternEvidence)
    : selected !== undefined
      ? formatPatternEvidence(view(selected).patternEvidence)
      : '格局透干根气随各候选而定，锁定单一候选后展开。';
  const shensha = formatBaziZiweiShenshaSection(data, view, selected, detail, { isMinor: shenshaIsMinor });
  const timingShensha = (!topic || topic === 'timing') && data.alignment.kind === 'exact' && bazi.located
    ? formatFortuneShensha(bazi.located.shensha, ['dayun', 'year', 'month', 'day', 'hour'], detail === 'professional', true, false, shenshaIsMinor) : '';

  const classics = options?.includeClassics
    ? (() => {
        const views = data.alignment.kind === 'exact'
          ? [view()]
          : selected !== undefined
            ? [view(selected)]
            : data.alignment.candidates.map((_, index) => view(index));
        const listsByCandidate = views.map((v) => dedupeExcerpts([
          ...selectBaziClassics(
            v.pillars.day.gan,
            v.patternOverview.pattern || v.ordinaryPattern.candidate,
            v.pillars.month.zhi,
            {
              climateApplicability: v.climate.applicability,
              climateMissingInputs: [...new Set(v.climate.candidates.flatMap((c) => c.missingInputs))],
              climateConflicts: v.climateDecision.conflicts.map(
                (id) => v.climate.candidates.find((c) => c.id === id)?.label ?? '调候候选存在冲突',
              ),
              patternStatus: v.patternEvidence.decision?.status,
              patternReason: v.patternEvidence.decision?.reason,
              schools: options.baziSchools?.map((s) => baziSchools[s].label),
              isUnknownTime: data.alignment.kind !== 'exact',
            },
          ),
          ...selectZiweiClassicsForPalaces(v.ziwei.palaces, {
            schools: options.ziweiSchools,
            isUnknownTime: data.alignment.kind !== 'exact',
          }),
        ]));
        const selectedExcerpts = listsByCandidate.length <= 1
          ? (listsByCandidate[0] ?? [])
          : (() => {
              const keyOf = (e: { book: string; chapter?: string; title: string; quote: string }) =>
                `${e.book}::${e.chapter ?? ''}::${e.title}::${e.quote}`;
              const common = new Set(listsByCandidate[0]!.map(keyOf));
              for (const list of listsByCandidate.slice(1)) {
                const keys = new Set(list.map(keyOf));
                for (const k of common) {
                  if (!keys.has(k)) common.delete(k);
                }
              }
              return listsByCandidate[0]!.filter((e) => common.has(keyOf(e)));
            })();
        return formatClassicExcerpts(selectedExcerpts, '典籍片段', { showEmptyNote: true });
      })()
    : '';
  const situationLines = digestBaziZiwei(data as unknown as DigestRecord);
  const calendarWarnings = data.limitations.filter((line) => /香港天文台|历表|相差一天/u.test(line));
  const activeView = data.alignment.kind === 'exact'
    ? view()
    : selected !== undefined
      ? view(selected)
      : undefined;
  const activeAgeCtx = activeView
    ? resolveBaziZiweiAgeContext(activeView, anchorStrGlobal, data.input.birth)
    : undefined;
  const normalizedBaziTopic = topic ? (BAZI_TOPIC_ALIAS[topic] ?? topic) : undefined;
  const topicFocusBlock = data.alignment.kind === 'exact'
    ? buildBaziTopicFocusBlock({
        chart: {
          pillars: view().pillars,
          natalFacts: view().natalFacts,
          shensha: view().shensha,
          climate: view().climate,
          usefulGod: view().usefulGod,
          gender: data.input.gender,
          birthYear: activeAgeCtx?.birthYear,
        },
        question,
        explicitTopic: normalizedBaziTopic,
        fortune: beforeBirth ? undefined : data.charts.bazi.fortune ?? undefined,
        natalOnly: beforeBirth,
        flowRules: data.input.baziRules,
        referenceTime: data.input.referenceTime ?? (data.charts.bazi.located ? data.charts.bazi.located.timestamp : currentTime),
        isMinor: activeAgeCtx?.isMinor,
      })
    : '';
  const topicCorroborationBlock = activeView
    ? buildBaziZiweiTopicCorroborationBlock({
        view: activeView,
        question,
        explicitTopic: topic,
        detail,
        gender: data.input.gender,
        isMinor: activeAgeCtx?.isMinor,
      })
    : '';
  const qCtx = parseQuestionContext(question);
  const needsHealthBoundary = topic === 'wellbeing'
    || (!topic && (qCtx.inferredTopic === 'guaishen' || Boolean(qCtx.allTopics?.includes('guaishen'))));
  const text = [
    situationLines.length ? `【局势要点】\n${situationLines.join('\n')}` : '',
    calendarWarnings.length ? `【历法差异】\n${calendarWarnings.join('\n')}` : '',
    facts,
    auxiliary ? `八字辅助宫位：${auxiliary}。${data.input.baziRules?.mingGongMethod === 'ziwei-sync' ? '此法独立采用八字年干及日界、闰月十六日起算次月，不跟随下列紫微盘的闰月、换日或天地人盘设置。' : ''}` : '',
    `【合参排盘口径】\n八字：${formatBaziRuleSummary(data.input.baziRules)}。\n紫微：${formatZiweiRulesSummary(resolveZiweiRules(data.input.ziweiRules))}。\n两盘按各自的年界和日界取值。下列解读法只改变论证视角，不能替换原盘。`,
    preClusterSection,
    topicOverviewSection,
    `【八字本命神煞】\n${shensha}`,
    timingShensha ? `【八字岁运神煞】\n${timingShensha}` : '',
    requestedDays,
    `【八字取用条件候选】\n${useful}`,
    topicFocusBlock,
    topicCorroborationBlock,
    detail === 'professional' ? `【八字格局根气条件】\n${patternEvidence}` : '',
    ...(detail === 'professional'
      ? [
          `【跨盘互证条件】\n${corroborationText}`,
          `【跨体系同向共振与分歧制衡】\n${crossSystemBalanceText}`,
        ]
      : [
          `【跨体系互证与制衡】\n${activeCorroboration ? `${corroborationText}\n${crossSystemBalanceText}` : '当前未锁定单一出生时辰，严禁合并跨盘互证；核定时辰后可展开对应单盘互证。'}`,
        ]),
    bzSchools ? `【八字口径】\n${bzSchools}\n${bzEvidence}` : '',
    zwSchools ? `【紫微口径】\n${zwSchools}\n${zwEvidence}` : '',
    classics,
    needsHealthBoundary ? '【安全边界】\n传统取象不能替代医疗判断（非医疗诊断）。' : '',
    `【问题】\n${question}`,
  ].filter(Boolean).join('\n\n');
  return { text };
}
