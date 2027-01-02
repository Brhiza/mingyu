import tables from '../data/minglu-tables.json';
import { promptInlineValue } from '../../prompt/prompt-question';
import { renderPromptBlocks } from '../../prompt/prompt-blocks';
import { parsePromptSections, promptSection, readPromptDocument, type PromptDocument, type PromptSection } from '../../prompt/prompt-document';
import { promptSectionHeader, promptSectionId, type PromptSectionId } from '../../prompt/prompt-section-ids';
import { getOppositeSeasonBranch } from '../ganzhi-foundation';
import { trueSolarTime } from '../astronomy/true-solar';
import { applyBirthSolarCorrection, checkChinaDst } from '../birth-time';
import { resolveBaziDayHour } from '../bazi/pillars';
import { formatCivilDate, formatCivilDateTime, getCivilDateTimeAtFixedOffset, HOUR_MS } from '../shared/fixed-offset-time';
import { readNatalAstrolabe, timeIndex } from '../ziwei/horoscope-range';
import { hourBranchIndex } from '../shared/shichen';
import { renderAstrolabeIndependentData } from '../astrolabe';
import { selectBaziNatalClassics } from '../bazi';
import { formatPatternRelations } from '../bazi/pattern-relations';
import { renderQizhengData } from '../qizheng';
import { selectZiweiClassicsForPalaces } from '../ziwei';
import { selectBazhaiClassics } from '../classics/fengshui';
import { dedupeExcerpts, formatClassicExcerpts } from '../classics/types';
import { sanitizeMinorRomanceWording } from '../minor-guard';
import { compactTrimBlockBody, compactTrimRootHeader } from './chapter-body-trimmers';
import { chapterIds, chapters, mingluTopicCaptions, retimeMingluBazi, type ChapterId, type MingluComputed, type MingluSource, } from './chart-cache';

type ChapterRenderer = (
  computed: MingluComputed,
  question: string,
  full: boolean,
) => PromptDocument | undefined;

function topicChapter<T extends { prompt: { text: string } }>(
  result: (computed: MingluComputed) => T | null | undefined,
  render: (result: T, question: string) => { text: string },
): ChapterRenderer {
  return (computed, question, full) => {
    const chart = result(computed);
    if (!chart) return;
    const prompt = full && question !== computed.topicChapterQuestion ? render(chart, question) : chart.prompt;
    return readPromptDocument(prompt);
  };
}

export const chapterAdapters: Partial<Record<ChapterId, ChapterRenderer>> = {
  bazi: (c, question, full) => (full && question !== c.baziQuestion
    ? retimeMingluBazi(c, question)
    : readPromptDocument(c.baziResult.prompt)),
  astrolabe: ({ astrolabeResult: result, baziQuestion, subsystemSources, timingMode }, question, full) => {
    if (!result) return;
    const { currentTime: referenceTime } = subsystemSources;
    return full && question !== baziQuestion && referenceTime && !result.data.flow
      ? readPromptDocument(renderAstrolabeIndependentData(result.data, question, undefined, { referenceTime, timingMode }))
      : readPromptDocument(result.prompt);
  },
  qizheng: ({ qizhengResult: result, baziQuestion, subsystemSources, timingMode }, question, full) => {
    if (!result) return;
    const { currentTime } = subsystemSources;
    return full && question !== baziQuestion && currentTime && !result.data.flowing
      ? readPromptDocument(renderQizhengData(result.data, question, undefined, currentTime, timingMode, 'embedded'))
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
  return `出生地位于南半球（纬度 ${source.location.latitude}°）：八字主盘仍按全球统一节气（太阳黄经）起${monthBranch ? `${monthBranch}月` : '月令'}；若按南半球寒暖季节反推调候派参看，对应季节月令约为${mirrorBranch ? `${mirrorBranch}月` : '与各候选月支相冲的节令'}，仅作流派对照附注。`;
}

export { pairedAgeAnchor as buildAnchorInfoText } from '../shared/natal-age';

/** 按原始民用钟表判断跳时、回拨。不能用校正后的真太阳时判断夏令时。 */
function mingluDst(computed: MingluComputed) {
  const basis = computed.baziResult.data.chart?.basis;
  if (!basis?.chinaDstWarning) return;
  const wall = getCivilDateTimeAtFixedOffset(new Date(basis.utcTimestamp), basis.timezone);
  const dst = checkChinaDst(wall.year, wall.month, wall.day, wall.hour, wall.minute);
  return {
    warning: basis.chinaDstWarning,
    canShift: dst.inDst && !dst.nonexistent && !dst.ambiguous,
    calculationClock: basis.calculationClock,
  };
}

export function computeBirthClockSplitNotice(source: MingluSource, computed: MingluComputed): string {
  const baziChart = computed.baziResult.data.chart;
  if (!source.location || !baziChart || source.birth?.clock.kind !== 'exact' || source.birth.timeStandard === 'true-solar') return '';
  const { longitude, locationName } = source.location;
  const { timezone, utcTimestamp, calculationClock: original } = baziChart.basis;
  const advisory = mingluDst(computed);
  if (advisory && !advisory.canShift) return `⚠️ ${advisory.warning}`;
  const { day, hour } = baziChart.pillars;
  const ziwei = computed.ziweiResult?.data;
  const zwBasis = ziwei && !('unknown' in ziwei) ? ziwei.basis : undefined;
  // 真太阳钟表只改变当地日时，交节仍取实际瞬时。历史夏令时假设须先换算瞬时再求均时差。
  const project = (instant: number) => {
    const solar = applyBirthSolarCorrection(trueSolarTime(new Date(instant), longitude), timezone);
    const wall = getCivilDateTimeAtFixedOffset(new Date(solar.timestamp), timezone);
    const pillars = resolveBaziDayHour(wall, source.baziRules ?? {});
    const date = formatCivilDate(wall);
    const clock = formatCivilDateTime(wall).slice(11);
    const changed = pillars.day !== day.ganZhi || pillars.hour !== hour.ganZhi
      || (!!zwBasis && (timeIndex(wall.hour) !== zwBasis.timeIndex || date !== formatCivilDate(original)));
    return {
      instant, wall, pillars, changed, branch: pillars.hour[1],
      clock: date === formatCivilDate(original) ? clock : `${date} ${clock}`,
      minutes: solar.correction.totalCorrectionMinutes,
    };
  };
  const shifted = project(utcTimestamp);
  const dst = advisory ? project(utcTimestamp - HOUR_MS) : undefined;
  if (!shifted.changed && !dst?.changed) return '';
  const alternate = shifted.changed ? shifted : dst!;
  const locLabel = `${locationName ? `${promptInlineValue(locationName)}·` : ''}${longitude < 0 ? '西经' : '东经'}${Math.abs(longitude)}°`;
  const direction = alternate.minutes - (alternate === dst ? 60 : 0) < 0 ? '退' : '进';
  let altZwAnchor = '';
  if (zwBasis) {
    const adjZw = readNatalAstrolabe(
      alternate.wall, timeIndex(alternate.wall.hour), source.gender === 'female' ? 'female' : 'male',
      zwBasis.rules, alternate.instant,
    );
    const sp = adjZw.palaces.find((pal) => pal.earthlyBranch === adjZw.earthlyBranchOfSoulPalace);
    altZwAnchor = `・紫微命宫${adjZw.earthlyBranchOfSoulPalace}[${sp?.majorStars.map((s) => s.name).join('·') || '空宫'}]/${adjZw.fiveElementsClass}`;
  }
  const dstExtra = dst
    ? `（若再叠夏令时减1小时为${dst.clock}，${dst.branch === shifted.branch ? '仍落' : '将退入'}${dst.branch}时）`
    : '';
  const dayExtra = alternate.pillars.day !== day.ganZhi ? `，日柱${alternate.pillars.day}` : '';
  const altClockAnchor = `（若${direction}「${alternate.branch}时」对照锚点：八字时柱${alternate.pillars.hour}${altZwAnchor}${dayExtra}；${dst ? '须先核定是否夏令时，' : ''}仅供复核，原盘不变）`;
  return `⚠️ 跨体系真太阳时口径提示：${locLabel}含均时差校正约${shifted.minutes >= 0 ? '+' : ''}${shifted.minutes.toFixed(2)}分；${zwBasis ? '八字/紫微' : '八字'}按${formatCivilDateTime(original).slice(11)}（${hour.zhi}时），折真太阳时为${shifted.clock}${shifted.branch === hour.zhi ? '仍落' : '将入'}「${shifted.branch}时」${dstExtra}${altClockAnchor}。`;
}

export function buildSections(
  computed: MingluComputed,
  detailMode: 'compact' | 'full',
  question = computed.baziQuestion,
  hasSplitNotice = false,
  isMinor = false,
) {
  const full = detailMode === 'full';
  const dst = mingluDst(computed);
  return chapterIds.flatMap((id) => {
    const chapter = chapters[id];
    const adapt = chapterAdapters[id];
    const result = computed[chapter.result];
    const doc = adapt ? adapt(computed, question, full) : result && readPromptDocument(result.prompt);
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

    if (id === 'astrolabe' && !full && computed.astrolabeResult?.data.input.flow?.firdariaSchool) {
      const selected = blocks.find(block => block.header === '【古典法达星限】');
      if (selected && !sections.some(block => block.header === selected.header)) sections.push(selected);
    }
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
    if (dst && !dst.canShift && (id === 'astrolabe' || id === 'ziwei')) {
      if (!hasSplitNotice) notice = `⚠️ ${dst.warning}`;
    } else if (id === 'astrolabe' && dst) {
      notice = '⚠️ 当前未启用历史夏令时校正；若属夏令时（应减1小时），上升点与十二宫宫首将明显偏移。';
    } else if (id === 'ziwei' && dst) {
      const cc = dst.calculationClock;
      const crossesShichen = hourBranchIndex(cc.hour) !== hourBranchIndex((cc.hour + 23) % 24);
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
