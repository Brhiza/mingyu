import { suyaoCalendarRules } from '../shared/sky-rule-labels';
import { promptInlineValue } from '../../prompt/prompt-question';
import { calculateSuyaoMonthEvidence } from './timing-evidence';
import copy from './suyao-interpretation.json';
import suyaoDataTables from './suyao-tables.json';
import suyaoData from '../classics/data/suyao.json';
import { formatSections } from '../shared/declarative';
import { resolveOffsetAtInstant } from '../shared/resolved-instant';
import { formatCivilDate, formatCivilDateTime, formatCompactUtcOffset, getCivilDateTimeAtFixedOffset } from '../shared/fixed-offset-time';
import { formatSchoolGuidance } from '../../prompt/prompt-selection';
import { formatClassicExcerpts, type ClassicExcerpt } from '../classics/types';
import { formatSchoolAlgorithmSection } from '../school-algorithms/format';
import { evaluateSuyaoSchoolAlgorithms } from '../school-algorithms/suyao';
import { isKe, isSheng } from '../ganzhi-foundation';
import { digestSuyao } from '../situation-digest/suyao';
import type { DigestRecord } from '../situation-digest/types';
import { siderealBirthEvidence, siderealRelationVariants } from './sidereal';
import { siderealDisplayLongitude } from '../vedic/nakshatra';
import type { z } from 'zod';
import type { suyaoInput } from '../../schemas/index';
import type { TraditionalMansion } from './mansions28';
import { type SuyaoData } from '../suyao';
import { buildSuyaoTopicFocusBlock } from './topic-focus';
import { formatSuyaoTiming } from './prompt-timing';

type Input = z.infer<typeof suyaoInput>;

const LUNAR_MONTH_NAMES = suyaoDataTables.LUNAR_MONTH_NAMES;
const SUYAO_CLASSICS = suyaoData as readonly ClassicExcerpt[];
const SUYAO_SCHOOL_LABELS = suyaoDataTables.SUYAO_SCHOOL_LABELS;
const CATEGORY7_TRAITS: Record<string, string> = (suyaoDataTables as { CATEGORY7_TRAITS?: Record<string, string> }).CATEGORY7_TRAITS ?? {};

export function formatSuyaoClassics(
  include?: boolean,
  data?: Pick<SuyaoData, 'mode' | 'person1' | 'targetDay' | 'timing'>,
): string {
  if (!include) return '';
  if (!data) {
    return formatClassicExcerpts(SUYAO_CLASSICS.slice(0, 4), '典籍片段', copy.classics);
  }
  const hasSpecial = data.person1.specialDayTags.length > 0 || Boolean(data.targetDay?.specialDayTags.length);
  const allTags = [...data.person1.specialDayTags, ...(data.targetDay?.specialDayTags ?? [])].join(' ');
  const isRyohan = Boolean(data.timing?.day.isRyohan);
  const picked = SUYAO_CLASSICS.filter((entry) => {
    const title = entry.title ?? '';
    if (title.includes('分宿设宫') || title.includes('去牛二十七宿')) return true;
    if (title.includes('三九秘宿')) return data.mode === 'synastry' || Boolean(data.timing);
    if (title.includes('七类宿性')) return true;
    if (title.includes('甘露吉祥日')) return !hasSpecial || allTags.includes('甘露');
    if (title.includes('金刚峰日与罗刹日')) return allTags.includes('金刚') || allTags.includes('罗刹');
    if (title.includes('凌犯期')) return isRyohan;
    return false;
  }).slice(0, 5);
  return formatClassicExcerpts(picked.length ? picked : SUYAO_CLASSICS.slice(0, 4), '典籍片段', copy.classics);
}

export function renderSuyaoData(chart: SuyaoData, question: string, options?: Input['prompt'], presentation: 'standalone' | 'embedded' = 'standalone') {
  // 关系摘要内也包含双方姓名，和称谓一起仅在展示副本中转为单行。
  const relation = (r: NonNullable<SuyaoData['synastry']>['lunarRelation']) =>
    ({ ...r, directionSummary: promptInlineValue(r.directionSummary) });
  const data: SuyaoData = {
    ...chart,
    person1: { ...chart.person1, name: promptInlineValue(chart.person1.name) },
    person2: chart.person2 && { ...chart.person2, name: promptInlineValue(chart.person2.name) },
    synastry: chart.synastry && {
      ...chart.synastry,
      lunarRelation: relation(chart.synastry.lunarRelation),
      siderealRelation: relation(chart.synastry.siderealRelation),
    },
  };
  const first = siderealBirthEvidence(data.person1, data.input.person1);
  const second = data.person2 ? siderealBirthEvidence(data.person2, data.input.person2) : null;
  const includeSidereal = Boolean(options?.schools?.includes('sidereal'));
  const compareNatal = includeSidereal && Boolean(options?.schools?.includes('lunar'));
  const preferSidereal = includeSidereal && !compareNatal;
  const comparison = preferSidereal ? '双轨关系有别，以选定的恒星真宿说明双方关系，农历关系仅供对照。'
    : compareNatal ? '双轨关系有别，农历查表和恒星真宿分别论主客与距离，不合并定性。'
    : copy.differentRelations;
  const showTraditionalBlock = options?.schools?.includes('yanqin') || Boolean(data.input.targetDate) || /(?:演禽|二十八宿|值日|黄历|择日|吉日)/u.test(question);
  const formatSingle = (
    p: SuyaoData['person1'],
    prevMismatchReason?: string,
    duty28FullName?: string,
    inputPerson?: SuyaoData['input']['person1'],
  ) => {
    const instant = new Date(p.utcDateTime);
    const offset = resolveOffsetAtInstant(instant.getTime(), inputPerson ?? {});
    const local = formatCivilDateTime(getCivilDateTimeAtFixedOffset(instant, offset)).replace('T', ' ');
    const zone = inputPerson?.timeZoneId ? inputPerson.timeZoneId + '·' : '';
    const time = `${local}（${zone}${formatCompactUtcOffset(offset)}口径）`;
    const clockLabel = p.clockProvided ? `${time}·已知时辰` : `${time}·未提供时辰·默认12:00排算`;
    const lunarRole = compareNatal ? '并列口径·承接历表' : preferSidereal ? '对照口径·承接历表' : '主口径·承接流年/流月/凌犯历表';
    const siderealRole = compareNatal ? '并列口径·同源比较' : preferSidereal ? '指定天文恒星主参' : '现代同源对照，不跨系混算';
    const dutyDisplay = duty28FullName ?? p.dutyMansion.name28;
    const weekdayTag = `${p.weekday.yaoName}${p.weekday.index === 0 ? '·密日' : ''}（${p.weekday.planetZh}）`;
    const weekdayLine = showTraditionalBlock
      ? `  - 本命七曜与出生值日：${weekdayTag}｜值日「${dutyDisplay}」（二十八宿演禽出生值日，区别于二十七宿流日）${p.specialDayTags.length ? `｜${p.specialDayTags.join('、')}` : ''}`
      : `  - 本命七曜：${weekdayTag}${p.specialDayTags.length ? `｜${p.specialDayTags.join('、')}` : ''}`;
    return [
      `- ${p.name}：公历 ${clockLabel}｜农历${p.lunarDate.isLeapMonth ? '闰' : ''}${Math.abs(p.lunarDate.rawMonth)}月${p.lunarDate.day}日${p.lunarDate.effectiveMonth !== Math.abs(p.lunarDate.rawMonth) ? `｜宿曜按${LUNAR_MONTH_NAMES[p.lunarDate.effectiveMonth - 1]}月起例` : ''}`,
      `  - 农历查表宿（${lunarRole}）：${p.lunarMansion.fullName}（${p.lunarMansion.quadrant} · ${p.lunarMansion.category7} · 象${p.lunarMansion.imageMetaphor}${CATEGORY7_TRAITS[p.lunarMansion.category7] ? `｜${CATEGORY7_TRAITS[p.lunarMansion.category7]}` : ''}）`,
      `  - 天文恒星月亮真宿（${siderealRole}）：${p.siderealMansion.fullName}（黄经 ${siderealDisplayLongitude(p.siderealMansion.moonSiderealLon)}° · Pada ${p.siderealMansion.pada} · ${p.siderealMansion.category7}${CATEGORY7_TRAITS[p.siderealMansion.category7] ? `｜${CATEGORY7_TRAITS[p.siderealMansion.category7]}` : ''}）${p === data.person1 ? first.warning : second?.warning}`,
      weekdayLine,
      p.mismatchReason
        ? (p.mismatchReason === prevMismatchReason ? '  - 双口径差异：同上（农历查表与恒星黄道口径差异）。' : `  - 双口径差异：${p.mismatchReason}`)
        : `  - 双口径一致：农历查表宿与天文月亮真宿${p.clockProvided ? '' : '正午示例'}重合。`,
    ].join('\n');
  };

  const stripStepDist = (summary: string) => summary.replace(/（步距[^）]*）$/u, '');
  const natureInteractionNote = (() => {
    if (!data.synastry || !data.person2) return '';
    const c1 = data.person1.lunarMansion.category7;
    const c2 = data.person2.lunarMansion.category7;
    const r = data.synastry.lunarRelation;
    const roleDesc = `${data.person1.name}${data.person1.lunarMansion.name}(${c1})居${r.bSeesA}方 × ${data.person2.name}${data.person2.lunarMansion.name}(${c2})居${r.aSeesB}方`;
    const huaiParty = r.bSeesA === '坏' ? data.person1 : r.aSeesB === '坏' ? data.person2 : null;
    const anParty = r.aSeesB === '安' ? data.person2 : r.bSeesA === '安' ? data.person1 : null;
    if (huaiParty && anParty && huaiParty.lunarMansion.category7.includes('猛恶')) {
      return `  - 宿性×角色合参：${roleDesc}（猛恶宿居主导/坏位易强化锋芒与掌控欲，${anParty.name}居安位易隐忍迁就，关键在于${huaiParty.name}收敛强硬语气、${anParty.name}明确设立底线）。`;
    }
    if (huaiParty && anParty && anParty.lunarMansion.category7.includes('猛恶')) {
      return `  - 宿性×角色合参：${roleDesc}（${anParty.name}虽具猛恶宿性但居安位，${huaiParty.name}居主导/坏位，二者张力交织，宜互留缓冲边界）。`;
    }
    return `  - 宿性×角色合参：${roleDesc}。`;
  })();
  const synastryBlock = data.synastry
    ? [
        `【三九秘法双口径星宿关系】`,
        `- 口径一（农历查表宿）：${stripStepDist(data.synastry.lunarRelation.directionSummary)}`,
        `  - 关系基调：${data.synastry.lunarRelation.classicalNote}`,
        preferSidereal ? '' : natureInteractionNote,
        `- 口径二（天文恒星真宿${!data.person1.clockProvided || data.person2?.clockProvided === false ? '，缺时方为正午示例' : ''}）：${stripStepDist(data.synastry.siderealRelation.directionSummary)}`,
        second ? siderealRelationVariants(first, second) : '',
        ...(!data.synastry.relationTypeMatch ? [`  - 关系基调（口径二）：${data.synastry.siderealRelation.classicalNote}`] : []),
        data.synastry.relationTypeMatch
          ? copy.matchingRelations
          : `${comparison}（七曜五行参考：${(() => {
              type Wx = '木' | '火' | '土' | '金' | '水';
              const yaoEl = (yaoName: string): Wx | undefined => ({ 日曜: '火', 月曜: '水', 火曜: '火', 水曜: '水', 木曜: '木', 金曜: '金', 土曜: '土' } as Record<string, Wx>)[yaoName];
              const e1 = yaoEl(data.person1.weekday.yaoName);
              const e2 = yaoEl(data.person2!.weekday.yaoName);
              const rel = e1 && e2 ? (e1 === e2 ? '同气相求' : isSheng(e1, e2) ? `${data.person1.name}生${data.person2!.name}` : isSheng(e2, e1) ? `${data.person2!.name}生${data.person1.name}` : isKe(e1, e2) ? `${data.person1.name}克${data.person2!.name}` : isKe(e2, e1) ? `${data.person2!.name}克${data.person1.name}` : '平和') : '平和';
              return `${data.person1.name}${data.person1.weekday.yaoName}(${e1 ?? ''}) × ${data.person2!.name}${data.person2!.weekday.yaoName}(${e2 ?? ''})→${rel}`;
            })()}）`,
      ].filter(Boolean).join('\n')
    : '';

  const targetDayBlock = data.targetDay
    ? (() => {
        const duty28Label = data.mansions28?.targetDuty.fullName ?? data.targetDay.dutyMansion.name28;
        const duty27Label = data.targetDay.dutyMansion.mergedName27;
        const cal27Label = data.targetDay.lunarMansion.fullName;
        const p2Duty = data.targetDay.partner;
        return [
          `【目标日值日宿与流日关系（${data.targetDay.date}）】`,
          `- 当日七曜与双口径宿位：${data.targetDay.weekday.yaoName}${data.targetDay.weekday.index === 0 ? '·密日' : ''}（${data.targetDay.weekday.planetZh}）｜28宿演禽值日「${duty28Label}」（归并27宿「${duty27Label}」）｜27宿月望起例日宿「${cal27Label}」${data.targetDay.specialDayTags.length ? `｜${data.targetDay.specialDayTags.join('、')}` : ''}`,
          `- 口径A·28宿演禽值日「${duty28Label}」：`,
          `  - ${data.person1.name}（农历宿）：${promptInlineValue(data.targetDay.relationToLunarNatal.directionSummary)}`,
          `  - ${data.person1.name}（恒星宿）：${promptInlineValue(data.targetDay.relationToSiderealNatal.directionSummary)}`,
          ...(p2Duty && data.person2 ? [
            `  - ${data.person2.name}（农历宿）：${promptInlineValue(p2Duty.relationToLunarNatal.directionSummary)}`,
            `  - ${data.person2.name}（恒星宿）：${promptInlineValue(p2Duty.relationToSiderealNatal.directionSummary)}`,
          ] : []),
          `- 口径B·27宿历表日宿「${cal27Label}」（与下方流日/凌犯同源）：`,
          `  - ${data.person1.name}（农历宿）：${promptInlineValue(data.targetDay.calendarRelationToLunarNatal.directionSummary)}`,
          ...(p2Duty && data.person2 ? [
            `  - ${data.person2.name}（农历宿）：${promptInlineValue(p2Duty.calendarRelationToLunarNatal.directionSummary)}`,
          ] : []),
        ].join('\n');
      })()
    : '';

  const hasMonthOrCollabScope = /(?:本月|这个月|整月|全月|近期|协作|合作|签约)/u.test(question);
  const siderealDay = includeSidereal ? data.timing.sidereal : null;
  const timingBlock = data.timing ? formatSuyaoTiming(
    data, calculateSuyaoMonthEvidence(data, hasMonthOrCollabScope),
    siderealDay, hasMonthOrCollabScope, presentation,
  ) : '';
  const { mansions28 } = data;
  const fmtMansion = (mansion: TraditionalMansion, includeDateAdvice = true) =>
    `${mansion.fullName}｜${mansion.quadrant}｜${mansion.yaoName}（${mansion.planet}）｜禽${mansion.animal}属${mansion.animalElement}${includeDateAdvice ? `｜${mansion.luck} · ${mansion.dateSelectionImage}` : '（出生值日禽象，仅供演禽生扶对照，非当日择日宜忌）'}`;
  const fmtNatal = (person: SuyaoData['person1'], natal: SuyaoData['mansions28']['person1']) => {
    const { sun, moon } = natal.astronomical;
    return [
      `- ${person.name}出生演禽值日：${fmtMansion(natal.duty, false)}`,
      `- ${person.name}天文宿位${person.clockProvided ? '' : '（当地正午估算）'}：太阳${sun.mansion.fullName}入宿 ${sun.degreeInMansion.toFixed(2)}°，月亮${moon.mansion.fullName}入宿 ${moon.degreeInMansion.toFixed(2)}°。`,
    ];
  };
  const yanqinRelation = (() => {
    if (!mansions28 || !data.timing) return '';
    const el2 = mansions28.targetDuty.animalElement;
    const judgeEl = (el1: string) => (el1 === el2 ? '同气比和'
      : isSheng(el2, el1) ? '值日生扶本命宿'
      : isSheng(el1, el2) ? '本命泄气于值日'
      : isKe(el2, el1) ? '值日克制本命宿'
      : isKe(el1, el2) ? '本命克制值日宿' : '无直接生克');
    const el1 = mansions28.person1.duty.animalElement;
    const p1Line = `- 演禽值日生扶定性：本命${data.person2 ? `（${data.person1.name}）` : ''}出生日值日宿「${mansions28.person1.duty.fullName}·禽${mansions28.person1.duty.animal}（${el1}）」对当日值日「${mansions28.targetDuty.fullName}·禽${mansions28.targetDuty.animal}（${el2}）」呈${judgeEl(el1)}（注：演禽按值日宿五行生克论，区别于二十七宿本命宿）。`;
    if (!data.person2 || !mansions28.person2) return p1Line;
    const p2El = mansions28.person2.duty.animalElement;
    const p2Line = `- 演禽值日生扶定性（${data.person2.name}）：出生日值日宿「${mansions28.person2.duty.fullName}·禽${mansions28.person2.duty.animal}（${p2El}）」对当日值日「${mansions28.targetDuty.fullName}·禽${mansions28.targetDuty.animal}（${el2}）」呈${judgeEl(p2El)}。`;
    return `${p1Line}\n${p2Line}`;
  })();
  const traditionalBlock = mansions28 && data.timing
    ? [
        '【中国传统二十八星宿（演禽全宿）】',
        '按黄历列出生与目标日值日宿。天文宿位按地心黄经和当日距星区间定位。',
        ...fmtNatal(data.person1, mansions28.person1),
        ...(data.person2 && mansions28.person2 ? fmtNatal(data.person2, mansions28.person2) : []),
        `- ${data.timing.referenceDate.year}年${data.timing.referenceDate.month}月${data.timing.referenceDate.day}日值日：${fmtMansion(mansions28.targetDuty)}`,
        yanqinRelation,
        mansions28.pair ? `- 出生值日双人演禽：${mansions28.pair.summary}。` : '',
      ].filter(Boolean).join('\n')
    : '';

  const schoolSection = formatSchoolGuidance(options?.schools, SUYAO_SCHOOL_LABELS, copy.school);
  const digestLines = digestSuyao(data as unknown as DigestRecord);

  const calendarWarnings = data.limitations.filter((line) => /香港天文台|历表|相差一天/u.test(line));

  const hasTimingOrAlmanacIntent = /(?:流年|流月|流日|凌犯|择日|黄历|吉日|演禽|值日|今天|今日|今年|明年|\d{4}年)/u.test(question);
  const suppressSingleAlmanacInSynastry = data.mode === 'synastry' && !data.input.targetDate && !hasTimingOrAlmanacIntent;
  const singleCollabBoundary = data.mode === 'single' && /(?:协作|合作|合伙|同事|伴侣|关系)/u.test(question)
    ? '单人盘协作边界：无对方生辰，不能推算双人三九秘宿关系（荣亲/安坏/危成/友衰/业胎），仅依己方本命宿性与本月流月/凌犯节奏提供协作策略；如需双人配对请补乙方出生日期。'
    : '';
  const refHeaderDate = data.timing
    ? `｜参考日：${formatCivilDate(data.timing.referenceDate)}`
    : data.targetDay
      ? `｜目标日：${data.targetDay.date}`
      : '';
  const dualTrackRuleLine = includeSidereal
    ? '\n- 双轨边界：流年、流月与凌犯只依农历查表。恒星真宿按同源月亮宿位比较，不套用农历流年、流月或凌犯规则。'
    : data.person1.mismatchReason || data.person2?.mismatchReason
    ? '\n- 双轨与三层裁决规则：流年、流月与凌犯吉凶严格承接农历查表宿为主纲（流年定基调→流月定阶段→流日/凌犯定节点）；天文恒星真宿仅作个人内在性情与互动心境对照（合参仍以农历查表定主关系），绝不与农历历表跨系相减。'
    : '\n- 三层时间权重：流年定全年基调→流月定月度阶段→流日与凌犯期定具体节点吉凶。';
  const text = formatSections([
    { lines: [`【宿曜占星（《宿曜经》二十七宿）】\n模式：${data.mode === 'synastry' ? '双人星宿关系合参' : '单人本命宿曜'}（本命/三九宗唐译《宿曜经》，流年/流月/凌犯依日本宿曜道历表体系）${refHeaderDate}。${singleCollabBoundary ? `\n${singleCollabBoundary}` : ''}`] },
    { lines: [data.siderealTimeNotice] },
    { title: '局势要点', lines: digestLines },
    { lines: [buildSuyaoTopicFocusBlock(data, question, { preferSidereal, compareNatal, showTraditionalBlock })] },
    { title: '历法差异', lines: calendarWarnings },
    { title: '本命宿曜基础盘', lines: [
      (presentation === 'standalone' || Boolean(data.input.options)) &&
        suyaoCalendarRules(data.person1.lunarDate.leapMonthPolicy, data.person1.dutyMansion.oxMergeRule, data.timing.year.oxMergeRule),
      `${formatSingle(data.person1, undefined, data.mansions28?.person1.duty.fullName, data.input.person1)}${data.person2 ? `\n${formatSingle(data.person2, data.person1.mismatchReason ?? undefined, data.mansions28?.person2?.duty.fullName, data.input.person2)}` : ''}${dualTrackRuleLine}`] },
    ...[
      synastryBlock,
      targetDayBlock,
      suppressSingleAlmanacInSynastry ? '' : timingBlock,
      showTraditionalBlock ? traditionalBlock : '',
      schoolSection,
      formatSchoolAlgorithmSection(evaluateSuyaoSchoolAlgorithms(data, options?.schools, siderealDay)),
      formatSuyaoClassics(options?.includeClassics, data),
    ].map((block) => ({ lines: [block] })),
    { lines: [`【问题】\n${question}`] },
  ]);

  return { text };
}
