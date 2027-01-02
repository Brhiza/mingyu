import { formatCappedList } from '../shared/list-format';
import { detectStreakWindows } from './timeline';
import { fortuneSchoolEvidence } from './school-evidence';
import { fortuneFlowLayers } from './flow-layers';
import { fortuneCalendarWarnings } from './calendar-warnings';
import reference from './data/fortune-reference.json';
import report from './data/fortune-report.json';
import { bulletList, fillTemplate, formatSections, kvLines } from '../shared/declarative';
import { sanitizeMinorRomanceWording } from '../minor-guard';
import { formatBaziGenderLabel } from '../bazi/natal-facts';
import { parseQuestionContext, type QuestionTopic } from '../question-context';
import type { ComputedFortune, FortunePromptOptions } from '../fortune';
import { resolveFortuneSubjectAge } from './calendar';
import { buildFortuneTopicLens } from './topic-focus';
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
  isMinor = false,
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
  const QIMEN_PATTERN_BRIEF: Record<string, string> = {
    天假: '进谒干贵、消息通达',
    地假: '伏藏潜伏、稳妥蓄势',
    人假: '掩捕追寻、查核纠偏',
    物假: '伤门合奇吉神，主交易买卖、索债收货与实务周转',
    鬼假: '处理沉滞旧事',
    神假: '私行得便、借势暗筹',
    真诈: '隐蔽得助、柔性成事',
    重诈: '伏藏蓄势、稳中取利',
    休诈: '和合调停、协作成事',
    天遁: '上升机会与贵助',
    地遁: '稳健长远、地利相助',
    人遁: '低调得人和、暗中得助',
    风遁: '消息流通、文书传通',
    云遁: '升迁求职、上行通达',
    龙遁: '深藏蓄势、暗助得力',
    虎遁: '威严稳固、资源回归',
    神遁: '机缘自显、谋为成事',
    鬼遁: '暗中推演、私下成事',
    日奇得使: '协商沟通得机势相助',
    月奇得使: '表达展示与对接得势',
    星奇得使: '精细策划与暗助得使',
    玉女守门: '和合妥协与低调节奏利成',
  };
  const goodPatternBrief = qimen?.topGoodPattern ? QIMEN_PATTERN_BRIEF[qimen.topGoodPattern] : undefined;
  const goodPatternMeta = [qimen?.topGoodPatternPalace, goodPatternBrief].filter(Boolean).join('·');
  const copy = reference.baziFacts;
  const badPatternMeta = qimen?.topBadPatternPalace ? `（${qimen.topBadPatternPalace}）` : '';
  const qimenFlowTags = (qimen?.patternTags ?? [])
    .filter((t) => /^(?:门|星)(?:伏|反)吟$/.test(t))
    .map((t) => (t.startsWith('门') ? `八${t}` : `九${t}`));
  const qimenScopePrefix = scope === 'daily' ? '日家奇门·' : scope === 'monthly' ? '月家奇门·' : '年家奇门·';
  const qimenFuyinStall = qimenFlowTags.some((t) => t.includes('伏吟')) ? '；伏吟主滞，吉格偏静守' : '';
  const qimenLine = qimen && `${qimenScopePrefix}${fillTemplate(copy.qimen, {
    juLabel: scope === 'daily' ? `${qimen.juLabel}（节气三元日干支口径）` : qimen.juLabel,
    zhiFu: qimen.zhiFu,
    zhiShi: qimen.zhiShi,
    zhiShiPalace: qimen.zhiShiPalace,
    zhiShiGod: qimen.zhiShiGod,
    void: qimen.zhiShiVoid ? '·空亡' : '',
  })}` + (qimenFlowTags.length ? `；盘象：${qimenFlowTags.join('、')}` : '')
    + (qimen.topGoodPattern ? `；吉格：${qimen.topGoodPattern}${goodPatternMeta ? `（${goodPatternMeta}）` : ''}${qimenFuyinStall}` : '')
    + (qimen.topBadPattern ? `；避凶：${qimen.topBadPattern}${badPatternMeta}` : '')
    + (qimen.avoidDirection ? `；忌行方：${qimen.avoidDirection}${qimen.avoidPalaceSummary ? `(${qimen.avoidPalaceSummary})` : ''}` : '');
  if (bazi) {
    const layers = fortuneFlowLayers(scope);
    const layerPillars = { year: bazi.flowYearGanZhi, month: bazi.flowMonthGanZhi, day: bazi.flowDayGanZhi };
    const flow = layers.map((layer) => `${LAYER_LABELS[layer]} ${layerPillars[layer]}（${bazi.flowTenGods[layer] ?? '十神未定'}）`);
    if (bazi.dayunGanZhi) flow.unshift(`大运 ${bazi.dayunGanZhi}（${bazi.flowTenGods.dayun}）`);
    const fmtPalace = (name?: string) => (name && isMinor ? name.replace(/夫妻宫?/gu, '人际互动位') : name);
    const natalJi = (ziwei?.natalMutagens ?? []).filter((m) => m.mutagen === '忌');
    const effects = ziwei
      ? [
          ...(natalJi.length ? [`生年忌：${natalJi.map((m) => `${m.star}化忌入本命${fmtPalace(m.targetPalace)}`).join('、')}`] : []),
          ...layers.flatMap((layer) => {
            const prefix = layer === 'day' ? 'daily' : layer === 'month' ? 'monthly' : 'yearly';
            const palace = fmtPalace(ziwei[`${prefix}Palace`]);
            const mutagens = ziwei[`${prefix}Mutagens`];
            return palace ? [`${LAYER_LABELS[layer]}入${palace}（${mutagens.map((m) => `${m.star}化${m.mutagen}→本命${fmtPalace(m.targetPalace)}${m.scopePalace ? `/${LAYER_LABELS[layer]}${fmtPalace(m.scopePalace)}` : ''}`).join('、')}）`] : [];
          }),
        ]
      : [];
    const ziweiLine = ziwei && effects.length
      ? `${ziwei.periodName}入${fmtPalace(ziwei.decadalPalace) ?? '未列'}；${effects.join('；')}${scope !== 'yearly' ? `（八字${bazi.flowMonthGanZhi}月，紫微按${ziwei.monthLabel}取流月）` : ''}`
      : '';
    const genderLabel = formatBaziGenderLabel(computed.input.gender);
    const filteredShenshaHits = isMinor
      ? bazi.shenshaHits.filter((s) => !/桃花|红鸾|天喜|咸池|红艳/u.test(s))
      : bazi.shenshaHits;
    const baziPersonalMd = renderMd([
      ['八字主干', `${genderLabel ? `性别：${genderLabel}；` : ''}${fillTemplate(copy.natal, {
        ...bazi.natalPillars,
        master: bazi.dayMaster ? bazi.dayMaster + bazi.dayMasterElement : '未定',
        strength: bazi.strengthStatus,
        pattern: bazi.strengthStatus.includes('时辰未定') && bazi.pattern === '时辰未定' ? '格局待定时辰' : bazi.pattern,
      })}`],
      ['喜忌方向', fillTemplate(copy.elements, {
        useful: bazi.useful,
        good: bazi.favorableWuxing.join('、') || '中和随运调衡',
        bad: bazi.unfavorableWuxing.join('、') || '随岁运偏颇防忌',
      })],
      ['流运层', flow.join(' · ')],
      ['干支互动', bazi.interactions.slice(0, full ? 14 : 8).join('；')],
      ['岁运神煞', filteredShenshaHits.join('、')],
      ['紫微流运', ziweiLine],
      ['西洋行运', astro && fillTemplate(copy.astro, {
        sun: astro.sunSign,
        moon: astro.moonSign,
        asc: astro.ascSign,
        aspects: [
          astro.transitMoonSummary ? `行运月亮落${astro.transitMoonSummary}` : '',
          astro.topAspects.map((a) => `行运${a.movingName}${a.aspectLabel}本命${a.natalName}(${a.orb !== undefined ? `偏${a.orb.toFixed(1)}°·` : ''}强度${Math.round(a.strength)}%)`).join('、') || '无明显紧相位',
        ].filter(Boolean).join('｜'),
      })],
      ['奇门局象', qimenLine],
      ['精度提示', bazi.precisionNote],
    ]);
    return isMinor ? sanitizeMinorRomanceWording(baziPersonalMd) : baziPersonalMd;
  }
  if (scope === 'daily') {
    return renderMd([
      ['建除与值神', `${cal.dayOfficer}日 · ${cal.twelveStar} · ${cal.twentyEightStar}宿 · ${cal.nineStar}`],
      ['吉神方位', `喜神${cal.dailyDirections.joy} · 财神${cal.dailyDirections.wealth} · 福神${cal.dailyDirections.mascot} · ${cal.clash}`],
      ['奇门局象', qimenLine],
      ['黄历宜忌', `宜「${cal.recommends.slice(0, 6).join('、') || '未列宜项'}」｜忌「${cal.avoids.slice(0, 6).join('、') || '未列忌项'}」`],
      ['五运六气', wuyun],
    ]);
  }
  if (scope === 'monthly') {
    return renderMd([
      ['流月基准', `${cal.ganzhi.year}年 · ${cal.ganzhi.month}月（纳音 ${cal.nayin.month}） · ${cal.targetDate}值日九星${cal.nineStar}`],
      ['月度节气', terms || cal.solarTerm],
      [computed.mixed ? '生后节奏' : '全月节奏', `优选 ${dayCounts.优选} 天、平稳 ${dayCounts.平稳} 天、慎用 ${dayCounts.慎用} 天`],
      ['岁运底色', wuyun],
    ]);
  }
  return renderMd([
    ['流年基准', `${cal.ganzhi.year}年（纳音 ${cal.nayin.year}） · ${cal.targetDate}值日九星${cal.nineStar}`],
    ['五运六气', wuyun],
    [computed.mixed ? '生后流月' : '全年流月', `各节月按有效时长汇总区间评分，旺月 ${monthCounts.旺} 个、平稳 ${monthCounts.平} 个、谨慎 ${monthCounts.谨} 个`],
  ]);
}

export function buildFortuneSections(computed: ComputedFortune, detailMode: 'compact' | 'full' = 'compact') {
  const { overview, calendar: cal, scope, timeline, targetLabel, wuyunSummary } = computed;
  const scopeTitle = targetLabel + computed.scopeLabel;
  const personal = computed.mode === 'personalized';
  const subjectLabel = personal
    ? (computed.caseName && computed.caseName !== '当前命主' ? `定制案例「${computed.caseName}」` : '个人定制命盘')
    : report.subject;
  const terms = timeline.solarTerms?.map((s) => `${s.name}（${s.date} ${s.time}）`).join('、') ?? '';
  const shortTerms = timeline.solarTerms?.map((s) => `${s.name} ${s.date}`).join('、') ?? '';
  const calendarLine = scope === 'daily'
    ? `${cal.targetDate}（${cal.lunarDate} · ${cal.weekday} · ${cal.solarTerm}）｜干支 ${cal.ganzhi.year}年 ${cal.ganzhi.month}月 ${cal.ganzhi.day}日`
    : scope === 'monthly'
      ? `${targetLabel}（${cal.ganzhi.year}年 · 节气月参考 ${cal.ganzhi.month}月）${shortTerms ? `｜交节：${shortTerms}` : ''}`
      : `${targetLabel}（流年干支 ${cal.ganzhi.year} · 纳音 ${cal.nayin.year}）${wuyunSummary ? `｜${wuyunSummary}` : ''}`;
  const dayCounts = { 优选: 0, 平稳: 0, 慎用: 0 };
  const monthCounts = { 旺: 0, 平: 0, 谨: 0 };
  for (const { rating } of timeline.days?.filter(d => !d.generalOnly) ?? []) dayCounts[rating]++;
  for (const { trend } of timeline.months?.filter(m => !m.generalOnly) ?? []) monthCounts[trend]++;
  const calendarWarnings = fortuneCalendarWarnings(computed);
  const overviewMd = [
    `**${overview.headline}**`,
    '',
    ...bulletList(kvLines([
      ['综合趋势', `**${overview.overallTier}（基准指数 ${overview.overallScore} / 100）**`],
      ['关键词', overview.keywords.join(' · ')],
      ['历法基准', calendarLine],
      ['取时范围', computed.basis],
      ['历法核对', calendarWarnings.join(' ')],
      ['出生边界', computed.omitted.filter(o => o.system === '流运大运对比' || o.system === '个人时间轴').map(o => o.reason).join(' ')],
    ])),
    '',
    '### 五维本地评估',
    ...overview.dimensions.map((d) => `- **${d.label}**（${d.trend} · ${d.score}分）：${d.summary}`),
  ].join('\n');
  const factorsMd = overview.scoreFactors.map((f) => `- **${f.label}**（${f.impact > 0 ? '+' : ''}${f.impact}）：${f.detail}`).join('\n')
    || reference.summaryFallback;
  const age = resolveFortuneSubjectAge(personal ? computed.input : {}, cal);
  if (computed.mixed) age.isMinor = true;
  const { isMinor } = age;
  const personalMd = personalFacts(computed, detailMode === 'full', dayCounts, monthCounts, terms, isMinor);
  const dayExamples = (kind: '优选' | '慎用', limit: number) => timeline.days?.filter((d) => !d.generalOnly && d.rating === kind)
    .slice(0, limit).map((d) => `${d.day}日(${d.dayGanZhi}/${d.tag})`).join('、');
  const streakNote = (() => {
    if (timeline.days?.length) {
      const { streaks, peak, trough } = detectStreakWindows(
        timeline.days,
        (d) => `${d.day}日`,
        (d) => d.rating === '优选',
        (d) => d.rating === '慎用',
      );
      return [
        peak && trough ? `极值：峰值${peak.label}(${peak.score}分) / 低谷${trough.label}(${trough.score}分)` : '',
        ...streaks.map((s) => `${s.kind === 'favorable' ? '连续优选窗' : '连续慎用窗'}：${s.startLabel}–${s.endLabel}(${s.length}天·均${s.avgScore}分)`),
      ].filter(Boolean).join('；');
    }
    if (timeline.months?.length) {
      const { streaks, peak, trough } = detectStreakWindows(
        timeline.months,
        (m) => `第${m.monthIndex}月(${m.monthGanZhi})`,
        (m) => m.trend === '旺',
        (m) => m.trend === '谨',
      );
      return [
        peak && trough ? `极值：峰值${peak.label}(${peak.score}分) / 低谷${trough.label}(${trough.score}分)` : '',
        ...streaks.map((s) => `${s.kind === 'favorable' ? '连续旺期窗' : '连续谨期窗'}：${s.startLabel}–${s.endLabel}(${s.length}个月·均${s.avgScore}分)`),
      ].filter(Boolean).join('；');
    }
    return '';
  })();
  const timelineMd = timeline.hours
    ? timeline.hours.map((h) => `- **${h.name}（${h.range} · ${h.ganzhi}）**：【${h.rating} · ${h.score}分】${h.note}`).join('\n')
    : timeline.days
      ? renderMd([
          ['本月节气', terms],
          ['节奏窗口', streakNote],
          ['优选日参考', dayExamples('优选', 8) || '未列优选日'],
          ['慎用留意日', dayExamples('慎用', 6) || '未列慎用日'],
          ['日内分段', timeline.days.some(d => d.segments.length > 1) ? '黄历日依正午定月令，个人匹配按北京时分段（含起不含止），日概览按有效时长统计。' : '黄历按北京正午定日。'],
          ...timeline.days.map(d => [d.date, `${d.dayGanZhi}日·${d.rating}${d.score}分 ${d.segments.map(p =>
            `${p.span}${p.generalOnly ? '仅通用' : p.personalDayGanZhi ? '八字' + p.personalYearGanZhi + '年' + p.personalMonthGanZhi + '月' + p.personalDayGanZhi + '日' : ''} ${p.tag}·${p.score}分`
          ).join('；')}`] as [string, string]),
        ])
      : [
          streakNote ? `- **节奏窗口**：${streakNote}` : '',
          ...(timeline.months?.map((m) => [
            `- **第${m.monthIndex}流月 ${m.monthGanZhi}（${m.jieName}）**：有效时长加权统计【${m.trend} · ${m.score}分】${m.generalOnly ? '仅通用' : ''}`,
            ...m.segments.map(p => `  - ${p.span}（含起不含止）${p.trend} · ${p.score}分｜${p.note}`),
          ].join('\n')) ?? []),
        ].filter(Boolean).join('\n');
  const sections = [
    { id: 'overview', title: `一、${scopeTitle}总览（${subjectLabel}）`, markdown: overviewMd },
    { id: 'basis', title: personal ? report.personalBasis : report.generalBasis, markdown: personalMd },
    { id: 'factors', title: report.factors, markdown: factorsMd },
    { id: 'timeline', title: reference.reportScope[scope].timeline, markdown: timelineMd },
  ];
  return {
    scopeTitle,
    age,
    calendarWarnings,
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
  rendered = buildFortuneSections(computed, options?.detailMode),
) {
  const topic: FortuneTopic = options?.topic ?? 'general';
  const detailMode = options?.detailMode ?? 'compact';
  const { overview, calendar, baziSummary } = computed;
  const { scopeTitle, calendarWarnings, subjectLabel, factorsMd, personalMd, timelineMd, dayCounts, monthCounts, terms, data } = rendered;

  const yearStem = calendar.ganzhi.year[0];
  const yearlyMovementFactors: Record<string, string> = reference.yearlyMovementFactor;
  const movement = computed.scope === 'yearly' && computed.wuyunSummary && yearlyMovementFactors[yearStem];
  const [classics, { digestFortune }] = await Promise.all([
    options?.includeClassics
      ? Promise.all([
          import('../classics/types'),
          computed.scope === 'daily' ? import('../classics/almanac') : undefined,
          baziSummary ? import('../classics/bazi') : undefined,
          computed.ziweiMajorStars.length ? import('../classics/ziwei') : undefined,
          movement ? import('../classics/wuyun') : undefined,
        ])
      : undefined,
    import('../situation-digest/fortune'),
  ]);
  let classicsText = '';
  if (classics) {
    const [{ dedupeExcerpts, formatClassicExcerpts }, almanac, bazi, ziwei, wuyun] = classics;
    const excerpts = [
      ...(almanac ? almanac.selectAlmanacClassics([calendar.dayOfficer]) : []),
      ...(bazi && baziSummary ? bazi.selectBaziClassics(baziSummary.dayMaster ?? '', baziSummary.pattern) : []),
      ...(ziwei ? ziwei.selectZiweiClassics(computed.ziweiMajorStars) : []),
      ...(wuyun && movement ? wuyun.selectWuyunClassics([movement]) : []),
    ];
    classicsText = formatClassicExcerpts(dedupeExcerpts(excerpts), report.classics, { showEmptyNote: true });
  }

  const { scope, targetLabel, wuyunSummary, wuyunFacts } = computed;
  const copy = reference.reportScope[scope];
  const cal = calendar;
  const calendarValues = {
    coverage: computed.mixed || computed.timeline.days?.some(d => d.generalOnly) || computed.timeline.months?.some(m => m.generalOnly)
      ? '生后有效时段' : scope === 'yearly' ? '全年' : '全月',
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
  const { subjectAge, isMinor, ages, referenceDate } = rendered.age;
  const topicLens = buildFortuneTopicLens(computed, question, options, isMinor);
  const rawPromptFactorsMd = detailMode === 'full'
    ? factorsMd
    : (() => {
        const sortedAll = [...overview.scoreFactors].filter((f) => !/封顶/.test(f.label)).sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact));
        const finalPicked = topicLens
          ? topicLens.prioritizeFactors(overview.scoreFactors, overview.overallScore)
          : (() => {
              const negatives = sortedAll.filter((f) => f.impact < 0);
              const positives = sortedAll.filter((f) => f.impact >= 0);
              const negCap = overview.overallScore < 60 ? 6 : 5;
              const posCap = overview.overallScore < 60 ? 1 : 2;
              const picked = positives.length && negatives.length
                ? [...negatives.slice(0, negCap), ...positives.slice(0, posCap), ...negatives.slice(negCap), ...positives.slice(posCap)].slice(0, 7)
                : sortedAll.slice(0, 7);
              const hasZiweiJi = picked.some((f) => f.category === 'ziwei' && f.label.includes('化忌'));
              const extraZiweiJi = !hasZiweiJi ? negatives.find((f) => f.category === 'ziwei' && f.label.includes('化忌')) : undefined;
              return (extraZiweiJi ? [...picked, extraZiweiJi] : picked)
                .sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact));
            })();
        const rawDeltaSum = Math.round(overview.scoreFactors.reduce((sum, f) => sum + f.impact, 0) * 10) / 10;
        const capFactor = overview.scoreFactors.find((f) => /封顶/.test(f.label));
        const attribution = `（总指数${overview.overallScore}/100｜因子净偏${rawDeltaSum >= 0 ? '+' : ''}${rawDeltaSum}${capFactor ? `｜已触发${capFactor.label}` : ''}）`;
        const formatted = formatCappedList(finalPicked, finalPicked.length, {
          sep: '\n',
          unit: '条',
          total: overview.scoreFactors.length,
          render: (f) => {
            const tier = f.impact === 0 ? '中性' : Math.abs(f.impact) >= 4.5 ? (f.impact > 0 ? '强利' : '显著风险') : Math.abs(f.impact) >= 2.5 ? (f.impact > 0 ? '偏利' : '偏慎') : (f.impact > 0 ? '微利' : '微慎');
            return `- **${f.label}**（${tier}·${f.impact > 0 ? '+' : ''}${f.impact}）：${f.detail}`;
          },
        });
        return formatted ? `${attribution}\n${formatted}` : reference.summaryFallback;
      })();
  const promptFactorsMd = isMinor ? sanitizeMinorRomanceWording(rawPromptFactorsMd) : rawPromptFactorsMd;
  const promptTimelineMd = detailMode !== 'full' && computed.timeline.hours
    ? (() => {
        const rows = (['吉', '平', '慎'] as const).flatMap((rating) => {
          const ratingLabels = { 吉: '吉时', 平: '平时', 慎: '慎时' } as const;
          const hits = computed.timeline.hours!.filter((h) => !h.generalOnly && h.rating === rating);
          if (!hits.length) {
            return rating === '吉' ? ['- **吉时**：本次有效时段内未列吉时'] : [];
          }
          return [`- **${ratingLabels[rating]}**：${hits.map((h) => {
            if (!h.note) return `${h.name}(${h.range} ${h.ganzhi})`;
            const segs = h.note.split(' · ');
            const head = segs[0] ?? '';
            const lateZi = segs.find((s) => s.includes('23:00已换次日'));
            const reasonSeg = rating !== '吉' ? segs.find((s, i) => i > 0 && s !== lateZi && /冲|刑|害|破|五不遇|克|比肩|劫财|七杀|伤官|枭|官|财|印|食|合|扶|忌|平/u.test(s)) : undefined;
            const suffix = rating === '吉'
              ? (lateZi ? `·${lateZi}` : '')
              : `·${[head, lateZi, reasonSeg].filter(Boolean).join('·')}`;
            return `${h.name}(${h.range} ${h.ganzhi}${suffix})`;
          }).join('、')}`];
        });
        return rows.join('\n');
      })()
    : timelineMd;
  const { suitable, caution, luckyElements: lucky } = overview.actionGuide;
  const MULTI_TOPIC_NAMES: Partial<Record<QuestionTopic, string>> = isMinor
    ? { guaishen: '健康', academic: '学业', family: '家庭', decision: '成长抉择' }
    : { shiye: '事业', caifu: '财富', ganqing: '情感', guaishen: '健康', academic: '学业', family: '家宅', decision: '决策' };
  const parsedTopics = (parseQuestionContext(question).allTopics ?? [])
    .map((t) => MULTI_TOPIC_NAMES[t])
    .filter((v): v is string => Boolean(v));
  const rawTopicLabel = isMinor && topic === 'relationship'
    ? '同伴人际与长幼沟通'
    : isMinor && (topic === 'career' || topic === 'wealth')
      ? '学业成长与日常习惯'
      : TOPIC_LABELS[topic];
  const topicDisplay = topic === 'general' && parsedTopics.length
    ? `${rawTopicLabel}（侧重：${parsedTopics.slice(0, 3).join('·')}）`
    : rawTopicLabel;
  const ageBasis = referenceDate === cal.targetDate ? `基准${cal.targetDate}`
    : `北京${cal.targetDate}正午对应出生地${referenceDate}`;
  const ageTag = ages.length > 1
    ? `；实龄候选 ${ages.join('、')} 岁${isMinor ? '（含未满16岁候选，按低龄口径）' : ''}，${ageBasis}`
    : isMinor && subjectAge !== null
      ? `；实龄 ${subjectAge} 岁${subjectAge < 6 ? '（幼童）' : '（未成年）'}，${ageBasis}`
      : '';
  const text = formatSections([
    {
      title: `运势定制任务 · ${scopeTitle}`,
      lines: kvLines([
        ['分析主体', `${subjectLabel}${ageTag}${computed.mixed ? '，生后个人时段仅按幼童口径' : ''}`],
        ['取时范围', computed.basis],
        ['关注主题', topicDisplay],
      ]),
    },
    { title: '局势要点', lines: digestFortune(computed as unknown as Record<string, unknown>).map((line) => (isMinor ? sanitizeMinorRomanceWording(line) : line)) },
    { title: copy.calendar, lines: reference.calendarPrompt[scope].map((line) => fillTemplate(line, calendarValues)) },
    { title: '历法核对', lines: calendarWarnings },
    { title: '分法取证', lines: fortuneSchoolEvidence(computed, options?.schools) },
    { title: computed.mode === 'personalized' ? report.personalFacts : report.generalFacts, lines: [personalMd] },
    { title: report.wuyun, lines: [detailMode === 'full' && wuyunFacts] },
    {
      title: report.scoring,
      lines: [
        `五维趋势参考（各项独立评估，非跨体系简单求和；遇岁日冲破或大忌时总体及各维上限会相应收紧）：${overview.dimensions.map((d) => `${d.label}${d.score}分(${d.trend})`).join('；')}`,
        '关键命中因子：',
        promptFactorsMd,
      ],
    },
    { title: report.timeline, lines: [promptTimelineMd] },
    { title: topicLens?.sectionTitle ?? '', lines: topicLens?.lines ?? [] },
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
    { title: '问题', lines: [question] },
  ]);
  return { data, prompt: { text } };
}
