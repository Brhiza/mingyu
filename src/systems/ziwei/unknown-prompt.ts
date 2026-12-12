import type { z } from 'zod';
import type { ziweiIndependentInput } from '../../schemas/index';
import { chinaDstAdvisory } from '../birth-time';
import { dedupeExcerpts, formatClassicExcerpts } from '../classics/index';
import { BEIJING_TIMEZONE_HOURS, formatCivilDate, getCivilDateTimeAtFixedOffset, HOUR_MS, parseIsoTimestamp } from '../shared/civil-time';
import { hasMinorTextCue } from '../minor-guard';
import { formatGenderLabel, formatSections } from '../shared/declarative';
import type { ZiweiExactData, ZiweiIndependentData } from '../ziwei';
import { formatScopeMutagens } from '../ziwei-flying';
import copy from './data/prompt-copy.json';
import { resolveEffectivePalaceMajorStars } from './index';
import { resolveZiweiFocusContext } from './rules-and-boundary';
import { GENERIC_ZIWEI_TOPICS, resolveZiweiTopicSpec } from './topic-focus';
import { evaluatePrimaryFlanks, safeZiweiPalaceName, ZIWEI_TOPIC_REALITY_CUE } from './topic-focus-helpers';
import { HOUR_AUX_STARS, BRANCH_INDEX, GOOD_TOPIC_AUX, SHA_TOPIC_AUX, plateFingerprint, formatSharedNatalBase, buildZiweiRectificationClusters } from './unknown-natal-evidence';

type Input = z.infer<typeof ziweiIndependentInput>;
type Options = Input['prompt'];
type UnknownZiweiData = Extract<ZiweiIndependentData, { unknown: unknown }>;
type CandidateItem = UnknownZiweiData['unknown']['candidates'][number];

const topicLabels: Record<NonNullable<NonNullable<Options>['topic']>, string> = copy.topicLabels;
const topicFocus: Record<NonNullable<NonNullable<Options>['topic']>, string> = copy.topicFocus;
const schoolTasks = copy.schoolTasks;
const scopes = ['decadal', 'yearly', 'monthly', 'daily', 'hourly', 'age'] as const;
const scopeLabels = { decadal: '大限', yearly: '流年', monthly: '流月', daily: '流日', hourly: '流时', age: '小限' } as const;

export interface UnknownZiweiRenderHelpers {
  isFull: boolean;
  rulesSummary: string;
  showRangeRules: boolean;
  formatWindow: (startTs: number, endTs: number, timezone: number) => string;
  selectClassics: (
    palaces: CandidateItem['chart']['natal']['palaces'],
    opts: { topic?: NonNullable<Options>['topic']; schools?: readonly string[]; isUnknownTime?: boolean },
  ) => ReturnType<typeof dedupeExcerpts>;
  renderExact: (chart: ZiweiExactData) => Promise<{ text: string }>;
}

function detectZiweiDstNote(data: UnknownZiweiData): string {
  const birth = data.input.birth;
  if (birth.applyChinaDst || birth.timeZoneId) return '';
  if (birth.timezone !== undefined && birth.timezone !== 8) return '';
  const shichen = data.unknown.source.shichen;
  const checkHours = shichen ? [shichen.startHour, (shichen.startHour + 1) % 24] : [0, 12];
  const inDst = checkHours.some((hour) => Boolean(chinaDstAdvisory({
    year: birth.year, month: birth.month, day: birth.day, hour, minute: 30,
    calendar: birth.calendar, leapMonth: birth.leapMonth, timezone: birth.timezone,
    timeZoneId: birth.timeZoneId, applyChinaDst: birth.applyChinaDst,
  })));
  if (!inDst) return '';
  if (shichen && data.unknown.candidates.length === 1) {
    const sh = String(shichen.startHour).padStart(2, '0');
    const mh = String((shichen.startHour + 1) % 24).padStart(2, '0');
    return `⚠️ 出生日落于 1986–1991 年中国历史夏令时区间（当前未启用校正）：若原始出生记录按夏令时登记，前半段 ${sh}:00–${mh}:00 减 1 小时将落入上一时辰，命身主星将整体切换，请先核实是否夏令时；若确为标准时，则本时段盘面完全唯一。`;
  }
  return '⚠️ 出生日处于 1986–1991 年中国历史夏令时区间（当前未启用校正），核对钟表记录时须确认是否已扣减 1 小时夏令时。';
}

function formatGroupedCluster(groups: Map<string, number[]>, emptyFallback: string, maxGroups = 6): string {
  if (!groups.size) return emptyFallback;
  const entries = [...groups.entries()];
  const shown = entries.slice(0, maxGroups).map(([sig, idxs]) => `${sig}[候${idxs.join(',')}]`);
  if (entries.length > maxGroups) {
    shown.push(`等其余${entries.slice(maxGroups).reduce((sum, [, idxs]) => sum + idxs.length, 0)}候`);
  }
  return shown.join('、');
}

/** 多候选且命中具体问事主题时，输出焦点主宫三簇差异与定盘反推核验点；通用盘或单候选返回空串。 */
export function buildUnknownZiweiTopicComparison(params: {
  candidates: readonly CandidateItem[]; question: string; options?: Options; isMinor?: boolean;
}): string {
  const { candidates, question, options, isMinor = false } = params;
  if (candidates.length < 2) return '';
  const { focusTopic, inferredQuestionTopic } = resolveZiweiFocusContext(question, options, isMinor);
  if (GENERIC_ZIWEI_TOPICS.has(focusTopic)) return '';
  const spec = resolveZiweiTopicSpec(focusTopic, question, inferredQuestionTopic);
  if (!spec) return '';

  const goodGroups = new Map<string, number[]>(), emptyGroups = new Map<string, number[]>(), badGroups = new Map<string, number[]>();
  const goodIdxs: number[] = [], badIdxs: number[] = [];
  const push = (map: Map<string, number[]>, key: string, idx: number) => {
    const arr = map.get(key); if (arr) arr.push(idx); else map.set(key, [idx]);
  };
  const pushU = (list: string[], val: string) => { if (!list.includes(val)) list.push(val); };

  candidates.forEach((cand, idx) => {
    const palaces = cand.chart.natal.palaces;
    const primary = palaces.find((p) => p.name === spec.primary);
    if (!primary) return;
    const pIdx = (primary.index + 11) % 12, nIdx = (primary.index + 1) % 12;
    const flanks = evaluatePrimaryFlanks(
      palaces[pIdx]?.index === pIdx ? palaces[pIdx] : palaces.find((p) => p.index === pIdx),
      primary,
      palaces[nIdx]?.index === nIdx ? palaces[nIdx] : palaces.find((p) => p.index === nIdx),
    );
    const { stars: effMajors, isBorrowed, sourcePalace } = resolveEffectivePalaceMajorStars(palaces, primary);
    if (!primary.majorStars.length) {
      push(emptyGroups, isBorrowed && sourcePalace
        ? `${primary.earthlyBranch}借${safeZiweiPalaceName(sourcePalace.name, isMinor)}${effMajors.map((s) => `${s.name}${s.mutagen ? `化${s.mutagen}` : ''}`).join('·') || '空'}`
        : `${primary.earthlyBranch}空宫`, idx);
    }
    const goods: string[] = [], bads: string[] = [];
    const borrowed = isBorrowed && !primary.majorStars.length;
    for (const s of effMajors) {
      if (s.mutagen === '禄' || s.mutagen === '权' || s.mutagen === '科') pushU(goods, `${s.name}化${s.mutagen}${borrowed ? '(借)' : ''}`);
      else if (s.mutagen === '忌') pushU(bads, `${s.name}化忌${borrowed ? '(借)' : ''}`);
    }
    for (const s of primary.minorStars) {
      if (s.mutagen === '禄' || s.mutagen === '权' || s.mutagen === '科') pushU(goods, `${s.name}化${s.mutagen}`);
      else if (s.mutagen === '忌') pushU(bads, `${s.name}化忌`);
      if (GOOD_TOPIC_AUX.has(s.name) && s.mutagen !== '忌') pushU(goods, s.name);
      if (SHA_TOPIC_AUX.has(s.name)) pushU(bads, s.name);
    }
    if (flanks.good) pushU(goods, flanks.good);
    if (flanks.bad) pushU(bads, flanks.bad);
    if (goods.length) { goodIdxs.push(idx); push(goodGroups, goods.join('·'), idx); }
    if (bads.length) { badIdxs.push(idx); push(badGroups, bads.join('·'), idx); }
  });

  const primaryLabel = safeZiweiPalaceName(spec.primary, isMinor);
  const anchorLine = isMinor
    ? `定盘反推核验：对照主宫「${primaryLabel}」实坐/借星与吉煞落候，结合孩子日常性情、学习专注度与家庭照拂氛围收敛，免以成人大事强行定盘。`
    : `定盘反推核验：主宫「${primaryLabel}」${emptyGroups.size ? '存在实坐与空宫借星(力约七八折)分化，' : ''}${goodIdxs.length ? `吉簇[候${goodIdxs.join(',')}]` : '未见吉簇'} vs ${badIdxs.length ? `承压簇[候${badIdxs.join(',')}]` : '未见承压簇'}，可核验${ZIWEI_TOPIC_REALITY_CUE[spec.category]}。`;

  return [
    `【各候选盘·问事焦点宫（${spec.label}）差异速览】`,
    `焦点主宫「${primaryLabel}」：吉化/吉星簇：${formatGroupedCluster(goodGroups, '各候主宫未见本宫吉化或六吉禄马')}；空宫借星簇：${formatGroupedCluster(emptyGroups, '各候主宫均实坐正曜')}。`,
    `化忌/煞星承压簇：${formatGroupedCluster(badGroups, '各候主宫未见本宫化忌或六煞')}。`,
    anchorLine,
  ].join('\n');
}

export async function renderUnknownZiweiPrompt(params: {
  data: UnknownZiweiData;
  question: string;
  options?: Options;
  referenceTime?: string;
  helpers: UnknownZiweiRenderHelpers;
}): Promise<{ text: string }> {
  const { data, question, options, referenceTime, helpers } = params;
  const { unknown } = data;
  const dstNote = detectZiweiDstNote(data);

  // 分支 A：单段确定时辰 / 范围 → 合并进入完整精确紫微主线
  if (unknown.candidates.length === 1) {
    const only = unknown.candidates[0]!;
    const exactRes = await helpers.renderExact(only.chart);
    const shichen = unknown.source.shichen;
    const slotDesc = shichen
      ? `当地日 ${unknown.source.solarDate}；指定时辰 ${String(shichen.startHour).padStart(2, '0')}:00–${String(shichen.endHour).padStart(2, '0')}:00（不含终点）`
      : `出生范围 ${helpers.formatWindow(only.startTimestamp, only.endTimestamp, only.timezone)}`;
    const solarHint = data.input.birth.timeStandard !== 'true-solar' && shichen
      ? '若出生地经度偏离基准时区较远，须核实真太阳时是否跨入邻近时辰。'
      : '';
    const notice = `【紫微指定时段说明】\n${slotDesc}；紫微按两小时时辰定盘，该时段内本命盘与大限流年完全唯一。${solarHint}${dstNote ? `\n${dstNote}` : ''}`;
    const exactBody = exactRes.text.replace(
      /出生 \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:（排盘[^）]+）)?((?:；[^。\n]+)*)?。/,
      (_m, suffix = '') => shichen
        ? `出生时段 ${unknown.source.solarDate} ${String(shichen.startHour).padStart(2, '0')}:00–${String(shichen.endHour).padStart(2, '0')}:00（未跨时辰，盘面唯一锁定）${suffix}。`
        : `出生范围 ${helpers.formatWindow(only.startTimestamp, only.endTimestamp, only.timezone)}（未跨盘，唯一锁定）${suffix}。`,
    );
    return { text: `${notice}\n\n${exactBody}` };
  }

  // 分支 B：真正多候选（未知时辰或跨界多段）
  const scope = options?.scope ?? (data.input.referenceTime ? 'full' : 'origin');
  const levels = scope === 'origin' ? [] : scope === 'full' ? scopes : [scope];
  const schoolText = options?.schools?.map((school) => schoolTasks[school]).join('\n');
  const rules = unknown.candidates[0]!.chart.basis.rules;
  const genderLabel = formatGenderLabel(data.input.gender);
  const reqTz = 'requiredTimezone' in unknown.source ? unknown.source.requiredTimezone : undefined;
  const rangeCalendarWarnings = [...new Set(unknown.candidates.flatMap((candidate) => candidate.chart.limitations))]
    .filter((line) => /香港天文台|历表|相差一天/u.test(line));

  const topic = options?.topic ?? 'life';
  const parsedRef = parseIsoTimestamp(referenceTime ?? data.input.referenceTime ?? '');
  const anchorTs = Number.isFinite(parsedRef) ? parsedRef : Date.now();
  const anchorYear = new Date(anchorTs + BEIJING_TIMEZONE_HOURS * HOUR_MS).getUTCFullYear();
  const birthYear = Number(unknown.candidates[0]!.chart.basis.effectiveDate.slice(0, 4));
  const approxAge = Number.isFinite(birthYear) ? anchorYear - birthYear : 30;
  const isMinor = approxAge < 16 || hasMinorTextCue(question);
  const effectiveTopic = isMinor && ['relationship', 'relationship-push', 'relationship-decision', 'reconciliation-decision'].includes(topic)
    ? 'growth'
    : topic;

  const { section: sharedBaseSection } = formatSharedNatalBase({
    candidates: unknown.candidates,
    genderLabel,
    anchorTs,
    anchorYear,
    rules,
  });

  const digestSection = `【局势要点】\n盘面概要：共 ${unknown.candidates.length} 个候选时段（未锁定单一出生瞬时，下先列全天共性与考时聚类）。`;

  // 等价主星底盘折叠（!isFull 且 >= 4 候）
  const useCompactPlates = !helpers.isFull && unknown.candidates.length >= 4 && !levels.length;
  let plateSection = '';
  let candidateRowsText: string;

  if (useCompactPlates) {
    const plateOrder: Array<{ id: string; fp: string; classes: string[]; chart: CandidateItem['chart'] }> = [];
    const plateByCand = new Map<number, string>();
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    unknown.candidates.forEach((cand, index) => {
      const fp = plateFingerprint(cand.chart.natal.palaces);
      let found = plateOrder.find((x) => x.fp === fp);
      if (!found) {
        const id = letters[plateOrder.length] ?? String(plateOrder.length + 1);
        found = { id, fp, classes: [], chart: cand.chart };
        plateOrder.push(found);
      }
      const cls = cand.chart.natal.fiveElementsClass;
      if (!found.classes.includes(cls)) found.classes.push(cls);
      plateByCand.set(index, `${found.id}(${cls})`);
    });

    const plateLines = plateOrder.map(({ id, classes, chart }) => {
      const sorted = [...chart.natal.palaces].sort((a, b) => (BRANCH_INDEX.get(a.earthlyBranch) ?? 0) - (BRANCH_INDEX.get(b.earthlyBranch) ?? 0));
      const branches = sorted.map((p) => `${p.earthlyBranch}:${p.majorStars.map((s) => `${s.name}${s.mutagen ? `化${s.mutagen}` : ''}`).join('/') || '空'}`).join('；');
      const label = classes.length > 1 ? `${classes.join(' / ')} 同主星序` : classes[0]!;
      return `底盘${id}［${label}］：${branches}`;
    });
    plateSection = `【五行局等价主星底盘（按十二地支折叠，各候盘主星落支同底盘）】\n${plateLines.join('\n')}`;

    candidateRowsText = unknown.candidates.map((cand, index) => {
      const palaces = cand.chart.natal.palaces;
      const findPalaceBranch = (name: string) => palaces.find((p) => p.name === name)?.earthlyBranch ?? '';
      const bodyPalace = palaces.find((p) => p.isBodyPalace);
      const luPalace = palaces.find((p) => [...p.majorStars, ...p.minorStars].some((s) => s.mutagen === '禄'));
      const jiPalace = palaces.find((p) => [...p.majorStars, ...p.minorStars].some((s) => s.mutagen === '忌'));
      const startAge = Math.min(...palaces.map((p) => p.decadal.range[0]).filter((n) => n > 0));
      const hourStars = HOUR_AUX_STARS.flatMap((starName) => {
        const p = palaces.find((x) => [...x.minorStars, ...x.adjectiveStars].some((s) => s.name === starName));
        return p ? [`${starName}${p.earthlyBranch}(${p.name.slice(0, 2)})`] : [];
      });
      return `候选 ${index}：${helpers.formatWindow(cand.startTimestamp, cand.endTimestamp, cand.timezone)}｜底盘${plateByCand.get(index)}${Number.isFinite(startAge) ? `·${startAge}岁起限` : ''}｜命${cand.chart.natal.soulBranch}·身${cand.chart.natal.bodyBranch}(${bodyPalace?.name.slice(0, 2) ?? ''})·${isMinor ? '友' : '夫'}${findPalaceBranch(isMinor ? '仆役' : '夫妻')}·官${findPalaceBranch('官禄')}｜禄${luPalace?.name ?? '待查'}(${luPalace?.earthlyBranch ?? ''})·忌${jiPalace?.name ?? '待查'}(${jiPalace?.earthlyBranch ?? ''})｜时星[${hourStars.join('、')}]`;
    }).join('\n');
  } else {
    candidateRowsText = unknown.candidates.map((candidate, index) => {
      const chart = candidate.chart, natal = chart.natal;
      const palaceEntries = natal.palaces.map((p) => `${p.name}${p.earthlyBranch}：${p.majorStars.map((star) => `${star.name}${star.mutagen ? `化${star.mutagen}` : ''}`).join('、') || '无主星'}`);
      const palaces = [0, 4, 8].map((start) => palaceEntries.slice(start, start + 4).join('；')).filter(Boolean).join('\n');
      const flows = levels.map((level) => { const item = chart.reference!.layers[level]; const label = level === 'decadal' && chart.reference!.decadalPeriod.kind === 'childhood' ? '童限' : scopeLabels[level]; return `${label}${item.heavenlyStem}${item.earthlyBranch}，${natal.palaces[item.index]?.name ?? `第${item.index + 1}宫`}，${formatScopeMutagens(item.mutagenPlacements)}`; }).join('；');
      return `候选 ${index}：${helpers.formatWindow(candidate.startTimestamp, candidate.endTimestamp, candidate.timezone)}；命宫${natal.soulBranch}、身宫${natal.bodyBranch}、${natal.fiveElementsClass}。\n${palaces}${flows ? `\n运限：${flows}` : ''}`;
    }).join('\n\n');
  }

  const clusterSection = buildZiweiRectificationClusters({ candidates: unknown.candidates, isMinor, approxAge });
  const topicComparisonSection = buildUnknownZiweiTopicComparison({ candidates: unknown.candidates, question, options, isMinor });
  const headerExcluded = helpers.isFull ? `；排除 ${unknown.source.excludedSeconds} 秒` : '';
  const refTz = unknown.candidates[0]!.timezone;
  const refCivil = Number.isFinite(parsedRef) ? getCivilDateTimeAtFixedOffset(new Date(parsedRef), refTz) : undefined;
  const unknownAgeAnchor = refCivil
    ? `；基准${formatCivilDate(refCivil)}（约${Math.max(0, approxAge)}岁）`
    : '';

  const sections = [
    `【紫微出生时段候选】\n${genderLabel ? `性别：${genderLabel}；` : ''}当地日 ${unknown.source.solarDate}；${unknown.source.shichen ? `指定时辰 ${unknown.source.shichen.startHour}:00–${unknown.source.shichen.endHour}:00（不含终点）` : '出生时辰未知'}；${'timeZoneId' in unknown.source ? `时区 ${unknown.source.timeZoneId}` : `时区 UTC${unknown.source.timezone >= 0 ? '+' : ''}${unknown.source.timezone}`}；${reqTz !== undefined ? `只保留 UTC${reqTz >= 0 ? '+' : ''}${reqTz}；` : ''}共 ${unknown.candidates.length} 个连续候选${headerExcluded}${unknownAgeAnchor}${helpers.showRangeRules ? `；口径：${helpers.rulesSummary}` : ''}${data.input.birth.timeStandard === 'true-solar' ? `，真太阳时(${data.input.birth.longitude}°)` : ''}${effectiveTopic !== 'life' ? `；问事焦点：${topicLabels[effectiveTopic]}（核对${topicFocus[effectiveTopic]}）` : ''}。${unknown.limitation}${dstNote ? `\n${dstNote}` : ''}`,
    digestSection,
    rangeCalendarWarnings.length ? `【历法差异】\n${rangeCalendarWarnings.join('\n')}` : '',
    sharedBaseSection,
    `【候选取值】\n命宫：${unknown.possible.soulBranch.join('、')}；身宫：${unknown.possible.bodyBranch.join('、')}；五行局：${unknown.possible.fiveElementsClass.join('、')}。`,
    clusterSection,
    topicComparisonSection,
    plateSection,
    `【候选盘】\n${candidateRowsText}\n${useCompactPlates ? '各候选已折列主星底盘、核心宫位与时系六星；指定候选或补全精确时辰后可展开全部流年流月与逐宫四化。' : copy.guidance.rangeData}`,
    schoolText ? `【解读口径】\n${schoolText}${options?.schools?.includes('feixing') && levels.length ? `\n${copy.guidance.rangeFlying}` : ''}` : '',
    options?.includeClassics
      ? formatClassicExcerpts(
          dedupeExcerpts(unknown.candidates.flatMap((c) => helpers.selectClassics(c.chart.natal.palaces, { topic: effectiveTopic, schools: options?.schools, isUnknownTime: true }))).slice(0, 8),
          '典籍片段',
          { showEmptyNote: true, emptyNote: copy.guidance.rangeClassicsEmpty },
        )
      : '',
    `【问题】\n${question}`,
  ];
  return { text: formatSections(sections.map((body) => ({ lines: [body] }))) };
}
