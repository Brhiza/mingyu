import reference from './data/fortune-reference.json';
import report from './data/fortune-report.json';
import { bulletList, fillTemplate, formatSections, kvLines } from '../shared/declarative';
import type { ComputedFortune, FortunePromptOptions } from '../fortune';
import type { FortuneTopic } from './types';

const TOPIC_LABELS: Record<FortuneTopic, string> = reference.TOPIC_LABELS;
const LAYER_LABELS: Record<string, string> = reference.LAYER_LABELS;

const renderMd = (entries: ReadonlyArray<readonly [string, string | false | undefined | null]>) =>
  bulletList(kvLines(entries.map(([label, value]) => [`**${label}**`, value || undefined]))).join('\n');

function personalFacts(
  computed: ComputedFortune,
  full: boolean,
  dayCounts: Record<'优选' | '平稳' | '慎用', number>,
  monthCounts: Record<'旺' | '平' | '谨', number>,
  terms: string,
) {
  const {
    baziSummary: bazi,
    calendar: cal,
    qimenSummary: qimen,
    ziweiSummary: ziwei,
    astrolabeSummary: astro,
    wuyunSummary: wuyun,
    scope,
  } = computed;
  const copy = reference.baziFacts;
  const qimenLine = qimen && fillTemplate(copy.qimen, {
    juLabel: qimen.juLabel,
    zhiFu: qimen.zhiFu,
    zhiShi: qimen.zhiShi,
    zhiShiPalace: qimen.zhiShiPalace,
    zhiShiGod: qimen.zhiShiGod,
    void: qimen.zhiShiVoid ? '·空亡' : '',
  });
  if (bazi) {
    const layers = (['year', 'month', 'day'] as const).slice(0, scope === 'yearly' ? 1 : scope === 'monthly' ? 2 : 3);
    const layerPillars = { year: bazi.flowYearGanZhi, month: bazi.flowMonthGanZhi, day: bazi.flowDayGanZhi };
    const flow = layers.map((layer) => `${LAYER_LABELS[layer]} ${layerPillars[layer]}（${bazi.flowTenGods[layer] ?? '十神未定'}）`);
    if (bazi.dayunGanZhi) flow.unshift(`大运 ${bazi.dayunGanZhi}（${bazi.flowTenGods.dayun}）`);
    const effects = ziwei
      ? layers.flatMap((layer) => {
          const prefix = layer === 'day' ? 'daily' : layer === 'month' ? 'monthly' : 'yearly';
          const palace = ziwei[`${prefix}Palace`];
          const mutagens = ziwei[`${prefix}Mutagens`];
          return palace ? [`${LAYER_LABELS[layer]}入${palace}（${mutagens.map((m) => `${m.star}化${m.mutagen}→${m.targetPalace}`).join('、')}）`] : [];
        })
      : [];
    return renderMd([
      ['八字主干', fillTemplate(copy.natal, {
        ...bazi.natalPillars,
        master: bazi.dayMaster ? bazi.dayMaster + bazi.dayMasterElement : '未定',
        strength: bazi.strengthStatus,
        pattern: bazi.strengthStatus.includes('时辰未定') && bazi.pattern === '时辰未定' ? '格局待定时辰' : bazi.pattern,
      })],
      ['喜忌方向', fillTemplate(copy.elements, {
        useful: bazi.useful,
        good: bazi.favorableWuxing.join('、') || '中和随运调衡',
        bad: bazi.unfavorableWuxing.join('、') || '随岁运偏颇防忌',
      })],
      ['流运层', flow.join(' · ')],
      ['干支互动', bazi.interactions.slice(0, full ? 12 : 5).join('；')],
      ['岁运神煞', bazi.shenshaHits.join('、')],
      ['紫微流运', effects.join('；')],
      ['西洋行运', astro && fillTemplate(copy.astro, {
        sun: astro.sunSign,
        moon: astro.moonSign,
        asc: astro.ascSign,
        aspects: astro.topAspects.map((a) => `${a.movingName}${a.aspectLabel}${a.natalName}(${a.strength}%)`).join('、') || '无明显紧相位',
      })],
      ['奇门局象', qimenLine],
      ['精度提示', bazi.precisionNote],
    ]);
  }
  if (scope === 'daily') {
    return renderMd([
      ['建除与值神', `${cal.dayOfficer}日 · ${cal.twelveStar} · ${cal.twentyEightStar}宿 · ${cal.nineStar}`],
      ['吉神方位', `喜神${cal.dailyDirections.joy} · 财神${cal.dailyDirections.wealth} · 福神${cal.dailyDirections.mascot} · ${cal.clash}`],
      ['奇门局象', qimenLine],
      ['黄历宜忌', `宜「${cal.recommends.slice(0, 6).join('、') || '常规事务'}」｜忌「${cal.avoids.slice(0, 6).join('、') || '过度折腾'}」`],
      ['五运六气', wuyun],
    ]);
  }
  if (scope === 'monthly') {
    return renderMd([
      ['流月基准', `${cal.ganzhi.year}年 · ${cal.ganzhi.month}月（纳音 ${cal.nayin.month}） · ${cal.nineStar}`],
      ['月度节气', terms || cal.solarTerm],
      ['全月节奏', `优选 ${dayCounts.优选} 天、平稳 ${dayCounts.平稳} 天、慎用 ${dayCounts.慎用} 天`],
      ['岁运底色', wuyun],
    ]);
  }
  return renderMd([
    ['流年基准', `${cal.ganzhi.year}年（纳音 ${cal.nayin.year}） · ${cal.nineStar}`],
    ['五运六气', wuyun],
    ['全年流月', `旺月 ${monthCounts.旺} 个、平稳 ${monthCounts.平} 个、谨慎 ${monthCounts.谨} 个`],
  ]);
}

export function buildFortuneSections(computed: ComputedFortune, detailMode: 'compact' | 'full' = 'compact') {
  const { overview, calendar: cal, scope, timeline, targetLabel, wuyunSummary } = computed;
  const scopeTitle = targetLabel + computed.scopeLabel;
  const personal = computed.mode === 'personalized';
  const subjectLabel = personal ? `定制案例「${computed.caseName || '当前命主'}」` : report.subject;
  const terms = timeline.solarTerms?.map((s) => `${s.name}（${s.date} ${s.time}）`).join('、') ?? '';
  const shortTerms = timeline.solarTerms?.map((s) => `${s.name} ${s.date}`).join('、') ?? '';
  const calendarLine = scope === 'daily'
    ? `${cal.targetDate}（${cal.lunarDate} · ${cal.weekday} · ${cal.solarTerm}）｜干支 ${cal.ganzhi.year}年 ${cal.ganzhi.month}月 ${cal.ganzhi.day}日`
    : scope === 'monthly'
      ? `${targetLabel}（${cal.ganzhi.year}年 · 节气月参考 ${cal.ganzhi.month}月）${shortTerms ? `｜交节：${shortTerms}` : ''}`
      : `${targetLabel}（流年干支 ${cal.ganzhi.year} · 纳音 ${cal.nayin.year}）${wuyunSummary ? `｜${wuyunSummary}` : ''}`;
  const dayCounts = { 优选: 0, 平稳: 0, 慎用: 0 };
  const monthCounts = { 旺: 0, 平: 0, 谨: 0 };
  for (const { rating } of timeline.days ?? []) dayCounts[rating]++;
  for (const { trend } of timeline.months ?? []) monthCounts[trend]++;
  const overviewMd = [
    `**${overview.headline}**`,
    '',
    ...bulletList(kvLines([
      ['综合趋势', `**${overview.overallTier}（${overview.overallScore} / 100）**`],
      ['关键词', overview.keywords.join(' · ')],
      ['历法基准', calendarLine],
    ])),
    '',
    '### 五维本地评估',
    ...overview.dimensions.map((d) => `- **${d.label}**（${d.trend} · ${d.score}分）：${d.summary}`),
  ].join('\n');
  const factorsMd = overview.scoreFactors.map((f) => `- **${f.label}**（${f.impact > 0 ? '+' : ''}${f.impact}）：${f.detail}`).join('\n')
    || reference.summaryFallback;
  const personalMd = personalFacts(computed, detailMode === 'full', dayCounts, monthCounts, terms);
  const dayExamples = (kind: '优选' | '慎用', limit: number) => timeline.days?.filter((d) => d.rating === kind)
    .slice(0, limit).map((d) => `${d.day}日(${d.dayGanZhi}/${d.tag})`).join('、');
  const timelineMd = timeline.hours
    ? timeline.hours.map((h) => `- **${h.name}（${h.range} · ${h.ganzhi}）**：【${h.rating}】${h.note}`).join('\n')
    : timeline.days
      ? renderMd([
          ['本月节气', terms],
          ['优选日参考', dayExamples('优选', 8) || '整体均衡'],
          ['慎用留意日', dayExamples('慎用', 6) || '无显著高危日'],
        ])
      : timeline.months?.map((m) =>
          `- **第${m.monthIndex}流月 ${m.monthGanZhi}（${m.jieName} ${m.startDate}~${m.endDate}）**：【${m.trend} · ${m.score}分】${m.note}`).join('\n') ?? '';
  const sections = [
    { id: 'overview', title: `一、${scopeTitle}总览（${subjectLabel}）`, markdown: overviewMd },
    { id: 'basis', title: personal ? report.personalBasis : report.generalBasis, markdown: personalMd },
    { id: 'factors', title: report.factors, markdown: factorsMd },
    { id: 'timeline', title: reference.reportScope[scope].timeline, markdown: timelineMd },
  ];
  return {
    scopeTitle,
    subjectLabel,
    factorsMd,
    personalMd,
    timelineMd,
    dayCounts,
    monthCounts,
    terms,
    data: { ...computed, sections, markdown: sections.map(({ title, markdown }) => `## ${title}\n\n${markdown}`).join('\n\n') },
  };
}

export async function buildSectionsAndPrompt(
  computed: ComputedFortune,
  question: string,
  options?: FortunePromptOptions,
) {
  const topic: FortuneTopic = options?.topic ?? 'general';
  const detailMode = options?.detailMode ?? 'compact';
  const { overview, calendar, baziSummary } = computed;
  const rendered = buildFortuneSections(computed, detailMode);
  const { scopeTitle, subjectLabel, factorsMd, personalMd, timelineMd, dayCounts, monthCounts, terms, data } = rendered;

  const [classics, { buildMethodSituationDigest }] = await Promise.all([
    options?.includeClassics ? import('../classics/index') : undefined,
    import('../situation-digest'),
  ]);
  let classicsText = '';
  if (classics) {
    const yearStem = calendar.ganzhi.year[0];
    const yearlyMovementFactors: Record<string, string> = reference.yearlyMovementFactor;
    const movement = computed.scope === 'yearly' && computed.wuyunSummary && yearlyMovementFactors[yearStem];
    const excerpts = [
      ...(computed.scope === 'daily' ? classics.selectAlmanacClassics([calendar.dayOfficer]) : []),
      ...(baziSummary ? classics.selectBaziClassics(baziSummary.dayMaster ?? '', baziSummary.pattern) : []),
      ...(computed.ziweiMajorStars.length ? classics.selectZiweiClassics(computed.ziweiMajorStars) : []),
      ...(movement ? classics.selectWuyunClassics([movement]) : []),
    ];
    classicsText = classics.formatClassicExcerpts(classics.dedupeExcerpts(excerpts), report.classics, { showEmptyNote: true });
  }

  const { scope, targetLabel, wuyunSummary, wuyunFacts } = computed;
  const copy = reference.reportScope[scope];
  const cal = calendar;
  const calendarValues = {
    target: targetLabel,
    date: cal.targetDate,
    lunar: cal.lunarDate,
    weekday: cal.weekday,
    term: cal.solarTerm,
    ...cal.ganzhi,
    yearNayin: cal.nayin.year,
    monthNayin: cal.nayin.month,
    dayNayin: cal.nayin.day,
    officer: cal.dayOfficer,
    star: cal.twelveStar,
    mansion: cal.twentyEightStar,
    nineStar: cal.nineStar,
    clash: cal.clash,
    solarTerms: terms || cal.solarTerm,
    wuyun: wuyunSummary ? `\n五运六气：${wuyunSummary}` : '',
    good: scope === 'yearly' ? monthCounts.旺 : dayCounts.优选,
    flat: scope === 'yearly' ? monthCounts.平 : dayCounts.平稳,
    caution: scope === 'yearly' ? monthCounts.谨 : dayCounts.慎用,
  };
  const promptFactorsMd = detailMode === 'full'
    ? factorsMd
    : [...overview.scoreFactors]
        .sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact))
        .slice(0, 7)
        .map((f) => `- **${f.label}**（${f.impact > 0 ? '+' : ''}${f.impact}）：${f.detail}`)
        .join('\n') || reference.summaryFallback;
  const promptTimelineMd = detailMode !== 'full' && computed.timeline.hours
    ? (['吉', '平', '慎'] as const).flatMap((rating) => {
        const ratingLabels = { 吉: '吉时', 平: '平时', 慎: '慎时' } as const;
        const hits = computed.timeline.hours!.filter((h) => h.rating === rating);
        return hits.length ? [`- **${ratingLabels[rating]}**：${hits.map((h) => `${h.name}(${h.range} ${h.ganzhi})`).join('、')}`] : [];
      }).join('\n')
    : timelineMd;
  const { suitable, caution, luckyElements: lucky } = overview.actionGuide;
  const text = formatSections([
    {
      title: `运势定制任务 · ${scopeTitle}`,
      lines: kvLines([
        ['分析主体', subjectLabel],
        ['关注主题', TOPIC_LABELS[topic]],
        ['详略要求', detailMode === 'full' ? '深度详尽版' : '精炼实用版'],
      ]),
    },
    { title: '局势要点', lines: buildMethodSituationDigest('fortune', computed, question) },
    { title: copy.calendar, lines: reference.calendarPrompt[scope].map((line) => fillTemplate(line, calendarValues)) },
    { title: computed.mode === 'personalized' ? report.personalFacts : report.generalFacts, lines: [personalMd] },
    { title: report.wuyun, lines: [detailMode === 'full' && wuyunFacts] },
    {
      title: report.scoring,
      lines: [
        overview.headline,
        `五维趋势：${overview.dimensions.map((d) => `${d.label}${d.score}分(${d.trend})`).join('；')}`,
        '关键命中因子：',
        promptFactorsMd,
      ],
    },
    { title: report.timeline, lines: [promptTimelineMd] },
    {
      title: report.actions,
      lines: [
        `宜：${suitable.join('、')}`,
        `忌：${caution.join('、')}`,
        `参考元素：五行${lucky.wuxing.join('、')}｜色系${lucky.colors.join('、')}｜方位${lucky.directions.join('、')}`,
      ],
    },
    { title: report.boundaries, lines: bulletList(kvLines(computed.omitted.map(({ system, reason }) => [system, reason]))) },
    { lines: [classicsText] },
    { title: report.aiFormat, lines: detailMode === 'full'
      ? reference.formatReport.map((line) => fillTemplate(line, { ...copy, title: scopeTitle, topic: TOPIC_LABELS[topic] }))
      : [`输出结构：1. 核心定调；2. ${TOPIC_LABELS[topic]}拆解（结合五行/十神/四化/相位/建除依据）；3. 关键节点（${copy.nodes}）；4. 行动与避坑清单。`] },
    { lines: [`【用户具体问题】\n${question}`] },
  ]);
  return { data, prompt: { text } };
}
