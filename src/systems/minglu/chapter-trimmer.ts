import tables from '../data/minglu-tables.json';
import { formatCivilDate, getCivilDateTimeAtFixedOffset, getHistoricalTimezoneOffsetAt, parseIsoTimestamp } from '../shared/civil-time';
import { renderPromptBlocks } from '../../prompt/prompt-blocks';
import { parsePromptSections, promptSection, readPromptDocument, type PromptDocument, type PromptSection } from '../../prompt/prompt-document';
import { promptSectionHeader, promptSectionId, type PromptSectionId } from '../../prompt/prompt-section-ids';
import { EARTHLY_BRANCHES, getOppositeSeasonBranch, HEAVENLY_STEMS } from '../ganzhi-foundation';
import { readNatalAstrolabe } from '../ziwei/horoscope-range';
import { renderAstrolabeIndependentData } from '../astrolabe';
import { selectBaziNatalClassics } from '../bazi';
import { formatPatternRelations } from '../bazi/pattern-relations';
import { renderQizhengData } from '../qizheng';
import { selectZiweiClassicsForPalaces } from '../ziwei';
import { dedupeExcerpts, formatClassicExcerpts, selectBazhaiClassics } from '../classics/index';
import { sanitizeMinorRomanceWording } from '../minor-guard';
import { compactTrimBlockBody, compactTrimRootHeader } from './chapter-body-trimmers';
import { chapterIds, chapters, mingluTopicCaptions, retimeMingluBazi, type ChapterId, type MingluComputed, type MingluSource, } from './chart-cache';

type ChapterRenderer = (
  computed: MingluComputed,
  question: string,
  baziTimingQuestion: string,
  full: boolean,
) => PromptDocument | undefined;

function topicChapter<T extends { prompt: { text: string } }>(
  result: (computed: MingluComputed) => T | null | undefined,
  render: (result: T, question: string) => { text: string },
): ChapterRenderer {
  return (computed, question, _timing, full) => {
    const chart = result(computed);
    if (!chart) return;
    const prompt = full && question !== computed.topicChapterQuestion ? render(chart, question) : chart.prompt;
    return readPromptDocument(prompt);
  };
}

export const chapterAdapters: Partial<Record<ChapterId, ChapterRenderer>> = {
  bazi: (c, _q, timingQuestion, full) => (full && timingQuestion !== c.baziQuestion
    ? retimeMingluBazi(c, timingQuestion)
    : readPromptDocument(c.baziResult.prompt)),
  astrolabe: ({ astrolabeResult: result, baziQuestion, subsystemSources, timingMode }, question, _timing, full) => {
    if (!result) return;
    const { currentTime: referenceTime } = subsystemSources;
    return full && question !== baziQuestion && referenceTime && !result.data.flow
      ? readPromptDocument(renderAstrolabeIndependentData(result.data, question, undefined, { referenceTime, timingMode, skipAutoTransit: !full }))
      : readPromptDocument(result.prompt);
  },
  qizheng: ({ qizhengResult: result, baziQuestion, subsystemSources, timingMode }, question, _timing, full) => {
    if (!result) return;
    const { currentTime } = subsystemSources;
    return full && question !== baziQuestion && currentTime && !result.data.flowing
      ? readPromptDocument(renderQizhengData(result.data, question, undefined, currentTime, timingMode))
      : readPromptDocument(result.prompt);
  },
  bazhai: topicChapter((c) => c.bazhaiResult, mingluTopicCaptions.bazhai),
  vedic: topicChapter((c) => c.vedicResult, mingluTopicCaptions.vedic),
  suyao: topicChapter((c) => c.suyaoResult, mingluTopicCaptions.suyao),
  'human-design': topicChapter((c) => c.humanDesignResult, mingluTopicCaptions.humanDesign),
  maya: topicChapter((c) => c.mayaResult, mingluTopicCaptions.maya),
};

const compactOmissions = new Map(Object.entries(tables.compactOmissions).map(([id, titles]) => [
  id, new Set(titles.map((title) => promptSectionId(`【${title}】`))),
]));
const chapterOmissions: ReadonlySet<PromptSectionId> = new Set(['situation', 'task', 'report-format', 'limits']);

interface MingluChapter {
  id: ChapterId;
  title: string;
  markdown: string;
}

const chapterDocuments = new WeakMap<MingluChapter, readonly PromptSection[]>();

export function mingluChapterSections(chapter: MingluChapter): readonly PromptSection[] {
  return chapterDocuments.get(chapter) ?? parsePromptSections(chapter.markdown);
}

export function mingluPromptChapter(chapter: MingluChapter): PromptSection[] {
  const [first, ...rest] = mingluChapterSections(chapter);
  const header = promptSection({
    id: `minglu-chapter:${chapter.id}`, header: `【${chapter.title}】`, body: first && !first.header ? first.body : '',
  });
  return first?.header ? [header, { ...first, sourceSeparator: '\n' }, ...rest] : [header, ...rest];
}

export function buildMingluClassics(computed: MingluComputed): string {
  const baziData = computed.baziResult.data;
  const baziExcerpts = baziData.chart
    ? selectBaziNatalClassics(baziData.chart)
    : baziData.unknown?.segments.flatMap((segment) => selectBaziNatalClassics(segment, { isUnknownTime: true })) ?? [];
  const ziweiData = computed.ziweiResult?.data;
  const ziweiExcerpts = !ziweiData
    ? []
    : 'unknown' in ziweiData
      ? ziweiData.unknown.candidates.flatMap((c) => selectZiweiClassicsForPalaces(c.chart.natal.palaces, { isUnknownTime: true }))
      : selectZiweiClassicsForPalaces(ziweiData.natal.palaces, { isUnknownTime: false });
  const bazhaiData = computed.bazhaiResult?.data;
  const bazhaiExcerpts = bazhaiData
    ? selectBazhaiClassics(
        bazhaiData.housePalaces.length
          ? bazhaiData.housePalaces.flatMap((p) =>
              p.starPalaces.filter((x) => x.label === '生气' || x.label === '延年' || x.label === '绝命').map((x) => x.label),
            )
          : bazhaiData.mingPalaces.flatMap((p) =>
              p.palaces.filter((x) => x.label === '生气' || x.label === '天医' || x.label === '绝命').map((x) => x.label),
            ),
      )
    : [];
  return formatClassicExcerpts(dedupeExcerpts([...baziExcerpts, ...ziweiExcerpts, ...bazhaiExcerpts]), '典籍片段', { showEmptyNote: true });
}

export function buildSouthernHemisphereNote(source: MingluSource, computed: MingluComputed): string | undefined {
  if (!source.location || source.location.latitude >= 0) return undefined;
  const monthBranch = computed.baziResult.data.chart?.pillars.month.zhi;
  const mirrorBranch = monthBranch ? getOppositeSeasonBranch(monthBranch) : null;
  return `出生地位于南半球（纬度 ${source.location.latitude}°）：八字主盘仍按全球统一节气（太阳黄经）起${monthBranch ? `${monthBranch}月` : '月令'}；若按南半球寒暖季节反推调候派参看，对应季节月令约为${mirrorBranch ? `${mirrorBranch}月` : '对冲六合节令'}，仅作流派对照附注。`;
}

export function buildAnchorInfoText(
  source: MingluSource,
  computed: MingluComputed,
  age: number | null,
  isMinor: boolean,
): string {
  const refTs = parseIsoTimestamp(computed.subsystemSources.timingReference ?? computed.subsystemSources.currentTime ?? '');
  if (!Number.isFinite(refTs)) return '';
  const tzId = computed.baziResult.data.chart?.basis.timeZoneId ?? source.birth?.timeZoneId;
  const tz = tzId
    ? getHistoricalTimezoneOffsetAt(new Date(refTs), tzId)
    : (computed.baziResult.data.chart?.basis.timezone ?? source.birth?.timezone ?? 8);
  const refCivil = getCivilDateTimeAtFixedOffset(new Date(refTs), tz);
  const refStr = formatCivilDate(refCivil);
  if (age === null) return `；基准${refStr}`;
  return `；基准${refStr}(${age}周岁/虚岁${age + 1}岁${isMinor ? '·未成年' : ''})`;
}

export function computeBirthClockSplitNotice(source: MingluSource, computed: MingluComputed): string {
  const baziChart = computed.baziResult.data.chart;
  if (!source.location || !baziChart || source.birth?.clock.kind !== 'exact' || source.birth.timeStandard === 'true-solar') return '';
  const tz = baziChart.basis.timezone;
  const lonDiffMin = Math.round((source.location.longitude - tz * 15) * 4);
  if (Math.abs(lonDiffMin) < 20) return '';
  const cc = baziChart.basis.calculationClock;
  const origTotalMin = cc.hour * 60 + cc.minute;
  const branchOfMin = (totalMin: number) => EARTHLY_BRANCHES[Math.floor(((totalMin % 1440) + 1440 + 60) % 1440 / 120) % 12]!;
  const fmtMin = (totalMin: number) => {
    const norm = ((totalMin % 1440) + 1440) % 1440;
    return `${String(Math.floor(norm / 60)).padStart(2, '0')}:${String(norm % 60).padStart(2, '0')}`;
  };
  const origBranch = branchOfMin(origTotalMin);
  const shiftedMin = origTotalMin + lonDiffMin;
  const shiftedBranch = branchOfMin(shiftedMin);
  const dstShiftedBranch = baziChart.basis.chinaDstWarning ? branchOfMin(shiftedMin - 60) : shiftedBranch;
  if (shiftedBranch === origBranch && dstShiftedBranch === origBranch) return '';
  const locLabel = `${source.location.locationName ? `${source.location.locationName}·` : ''}东经${source.location.longitude.toFixed(2)}°`;
  const shiftedVerb = shiftedBranch === origBranch ? '仍落' : '将入';
  const shiftedSuffix = shiftedBranch !== origBranch ? '并重构时柱与命身' : '（单计经度未换时）';
  const dstVerb = dstShiftedBranch === shiftedBranch ? '仍落' : '将退入';
  const dstSuffix = dstShiftedBranch !== origBranch ? '并重构时柱与命身' : '';
  const altMin = shiftedBranch !== origBranch ? shiftedMin : shiftedMin - 60;
  const origForwardDay = Math.floor((origTotalMin + 60) / 1440);
  const altForwardDay = Math.floor((altMin + 60) / 1440);
  const origCivilDay = Math.floor(origTotalMin / 1440);
  const altCivilDay = Math.floor(altMin / 1440);
  const baziRules = (source as { baziRules?: { ziHourMode?: string; nightZiStemMode?: string } }).baziRules;
  const baziUsesCurrentNightZi = baziRules?.ziHourMode === 'split-zi' && baziRules?.nightZiStemMode === 'current-day';
  const baziDayDelta = baziUsesCurrentNightZi ? altCivilDay - origCivilDay : altForwardDay - origForwardDay;
  const altBranch = shiftedBranch !== origBranch ? shiftedBranch : dstShiftedBranch;
  const altBranchIdx = EARTHLY_BRANCHES.indexOf(altBranch as (typeof EARTHLY_BRANCHES)[number]);
  const rawDayStemIdx = HEAVENLY_STEMS.indexOf(baziChart.pillars.day.gan as (typeof HEAVENLY_STEMS)[number]);
  const altDayStemIdx = rawDayStemIdx >= 0 ? ((rawDayStemIdx + baziDayDelta) % 10 + 10) % 10 : -1;
  const altHourGz = altBranchIdx >= 0 && altDayStemIdx >= 0
    ? `${HEAVENLY_STEMS[((altDayStemIdx % 5) * 2 + altBranchIdx) % 10]}${EARTHLY_BRANCHES[altBranchIdx]}`
    : '';
  const zwBasis = computed.ziweiResult && !('unknown' in computed.ziweiResult.data) ? computed.ziweiResult.data.basis : undefined;
  let altZwAnchor = '';
  if (zwBasis && altBranchIdx >= 0) {
    const g = source.gender === 'female' ? 'female' : 'male';
    const shiftDateStr = (ymd: string, delta: number) => {
      if (!delta) return ymd;
      const m = /^(-?\d+)-(\d{2})-(\d{2})$/u.exec(ymd.trim());
      if (!m) return ymd;
      const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + delta));
      return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
    };
    const zwDayDelta = zwBasis.rules.dayDivide === 'current'
      ? altCivilDay - origCivilDay
      : altForwardDay - origForwardDay;
    const baseZwTs = 'utcTimestamp' in zwBasis && typeof zwBasis.utcTimestamp === 'number'
      ? zwBasis.utcTimestamp
      : Date.parse(zwBasis.correctedLocalDateTime);
    const adjZw = readNatalAstrolabe(
      shiftDateStr(zwBasis.effectiveDate, zwDayDelta),
      altBranchIdx,
      g,
      zwBasis.rules,
      baseZwTs + zwDayDelta * 86_400_000,
    );
    const sp = adjZw.palaces.find((pal) => pal.earthlyBranch === adjZw.earthlyBranchOfSoulPalace);
    altZwAnchor = `・紫微命宫${adjZw.earthlyBranchOfSoulPalace}[${sp?.majorStars.map((s) => s.name).join('·') || '空宫'}]/${adjZw.fiveElementsClass}`;
  }
  const altClockAnchor = altHourGz
    ? `（若退「${altBranch}时」对照锚点：八字时柱${altHourGz}${altZwAnchor}；星盘上升/天顶及四轴紧相位将明显偏移，须先核定是否夏令时）`
    : '';
  const dstExtra = baziChart.basis.chinaDstWarning
    ? `（若再叠夏令时减1小时为${fmtMin(shiftedMin - 60)}，${dstVerb}${dstShiftedBranch}时${dstSuffix}）`
    : '';
  return `⚠️ 跨体系真太阳时口径提示：${locLabel}时差约${lonDiffMin >= 0 ? '+' : ''}${lonDiffMin}分；八字/紫微按${fmtMin(origTotalMin)}（${origBranch}时），折真太阳时为${fmtMin(shiftedMin)}${shiftedVerb}「${shiftedBranch}时」${shiftedSuffix}${dstExtra}${altClockAnchor}。`;
}

export function buildSections(
  computed: MingluComputed,
  detailMode: 'compact' | 'full',
  baziTimingQuestion = computed.baziQuestion,
  question = computed.baziQuestion,
  hasSplitNotice = false,
  isMinor = false,
) {
  const full = detailMode === 'full';
  return chapterIds.flatMap((id) => {
    const chapter = chapters[id];
    const adapt = chapterAdapters[id];
    const result = computed[chapter.result];
    const doc = adapt ? adapt(computed, question, baziTimingQuestion, full) : result && readPromptDocument(result.prompt);
    if (!doc) return [];
    const blocks = doc.sections.filter((block) =>
      !chapterOmissions.has(block.id)
      && !(block.id === 'astro-ephemeris' && !/超出|ΔT|外推|偏移/u.test(block.body))
      && !(id === 'bazhai' && (/未提供住宅坐山|缺少住宅方向/u.test(block.body)
        || (!computed.bazhaiResult?.data.housePalaces.length && (block.id === 'bazhai-star-relations' || block.id === 'bazhai-pattern-relations'))))
      && !(full && isMinor && block.id === 'romance-evidence')
      && (full || (block.id !== 'chapter-topic-evidence' && !compactOmissions.get(id)?.has(block.id))));

    const sections = (full ? blocks : blocks.slice(0, 3)).map((block, index) => {
      const header = !full && index === 0
        ? ''
        : (chapter.heading && block.id === promptSectionId(`【${chapter.heading}】`) ? `【${chapter.overview}】` : block.header);
      let body = block.body;
      if (index === 0) {
        body = compactTrimRootHeader(id, body, hasSplitNotice, full);
      }
      if (!full) {
        body = compactTrimBlockBody(id, block, body, index, computed, isMinor);
      } else if (isMinor) {
        body = sanitizeMinorRomanceWording(body);
      }
      return promptSection({ id: block.id, header, body });
    }).filter((block) => Boolean(block.body));

    if (id === 'bazi' && !full && computed.patternRelations && !sections.some((section) => section.id === 'bazi-pattern-relations' && section.header)) {
      sections.push(promptSection({
        id: 'bazi-pattern-relations', header: promptSectionHeader('bazi-pattern-relations'),
        body: formatPatternRelations(computed.patternRelations, { compact: true }),
      }));
    }
    if (id === 'bazi' && !full) {
      const replacements = [[/；月令五行[^；\n]+；/u, '；'], [/：月令旺，满足成势条件/u, ':旺成势']] as const;
      for (const [pattern, replacement] of replacements) {
        const section = sections.find(({ body }) => pattern.test(body));
        if (section) section.body = section.body.replace(pattern, replacement);
      }
    }
    if (id === 'bazi' && !full) {
      const shenshaEntries = computed.baziResult.data.chart?.shensha?.entries ?? [];
      const coreNames = new Set(['羊刃', '天乙贵人', '驿马']);
      const PILLAR_ZH: Record<string, string> = { year: '年', month: '月', day: '日', hour: '时' };
      const byName = new Map<string, string[]>();
      for (const e of shenshaEntries) {
        if (!coreNames.has(e.name)) continue;
        const pos = PILLAR_ZH[e.position] ?? e.position;
        const list = byName.get(e.name) ?? [];
        if (!list.includes(pos)) list.push(pos);
        byName.set(e.name, list);
      }
      if (byName.size > 0) {
        const shenshaSummary = [...byName.entries()]
          .map(([name, posList]) => `${name === '天乙贵人' ? '天乙' : name}${posList.join('')}`)
          .join('、');
        const last = sections.at(-1);
        if (last) last.body = `${last.body.trimEnd()}；神煞${shenshaSummary}`;
        else sections.push(promptSection({ header: '', body: `；神煞${shenshaSummary}` }));
      }
    }
    let notice = '';
    if ((id === 'astrolabe' || id === 'qizheng') && computed.baziResult.data.chart?.basis.chinaDstWarning) {
      notice = '⚠️ 当前未启用历史夏令时校正；若属夏令时（应减1小时），上升点与十二宫宫首将明显偏移。';
    }
    if (id === 'ziwei' && computed.baziResult.data.chart?.basis.chinaDstWarning) {
      const cc = computed.baziResult.data.chart.basis.calculationClock;
      const branchIdx = (h: number) => Math.floor(((h + 1) % 24) / 2);
      const crossesShichen = branchIdx(cc.hour) !== branchIdx((cc.hour + 23) % 24);
      if (full && crossesShichen) {
        notice = '⚠️ 当前未启用历史夏令时校正；若属夏令时（应减1小时），命身宫与十二宫主星格局将跨时重构，须先核实出生时刻。';
      }
    }
    const markdown = (notice ? `${notice}\n` : '') + renderPromptBlocks(sections);
    const resultChapter = { id, title: chapter.title, markdown };
    if (notice) {
      if (sections[0] && !sections[0].header) sections[0].body = `${notice}\n${sections[0].body}`;
      else {
        if (sections[0]) sections[0].sourceSeparator = '\n';
        sections.unshift(promptSection({ header: '', body: notice }));
      }
    }
    chapterDocuments.set(resultChapter, sections);
    return [resultChapter];
  });
}
