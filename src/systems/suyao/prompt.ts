import copy from './suyao-interpretation.json';
import suyaoDataTables from './suyao-tables.json';
import suyaoData from '../classics/data/suyao.json';
import { formatSections } from '../shared/declarative';
import { formatSchoolGuidance } from '../../prompt/prompt-selection';
import { formatClassicExcerpts, type ClassicExcerpt } from '../classics/index';
import { evaluateSuyaoSchoolAlgorithms, formatSchoolAlgorithmSection } from '../school-algorithms';
import { buildMethodSituationDigest } from '../situation-digest';
import type { z } from 'zod';
import type { suyaoInput } from '../../schemas/index';
import type { TraditionalMansion } from './mansions28';
import type { SuyaoData } from '../suyao';

type Input = z.infer<typeof suyaoInput>;

const SUYAO_CLASSICS = suyaoData as readonly ClassicExcerpt[];
const LUNAR_MONTH_NAMES = suyaoDataTables.LUNAR_MONTH_NAMES;
const SANJIU_POLARITY_LABELS = suyaoDataTables.SANJIU_POLARITY_LABELS;
const SUYAO_SCHOOL_LABELS: Record<'lunar' | 'sidereal' | 'synastry', { label: string; task: string; basis: string }> =
  suyaoDataTables.SUYAO_SCHOOL_LABELS as Record<'lunar' | 'sidereal' | 'synastry', { label: string; task: string; basis: string }>;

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

export function renderSuyaoData(data: SuyaoData, question: string, options?: Input['prompt']) {
  const formatSingle = (p: SuyaoData['person1']) =>
    [
      `- ${p.name}：公历 ${p.solarDate}｜农历${p.lunarDate.isLeapMonth ? '闰' : ''}${Math.abs(p.lunarDate.rawMonth)}月${p.lunarDate.day}日${p.lunarDate.effectiveMonth !== Math.abs(p.lunarDate.rawMonth) ? `｜宿曜按${LUNAR_MONTH_NAMES[p.lunarDate.effectiveMonth - 1]}月起例` : ''}`,
      `  - 农历查表宿（《宿曜经》卷下正月室起）：${p.lunarMansion.fullName}（${p.lunarMansion.quadrant} · ${p.lunarMansion.category7} · 象${p.lunarMansion.imageMetaphor}）`,
      `  - 天文恒星月亮真宿（Lahiri）：${p.siderealMansion.fullName}（${p.siderealMansion.nakshatraSanskrit} Pada ${p.siderealMansion.pada}，黄经 ${p.siderealMansion.moonSiderealLon}°）`,
      `  - 本命七曜与出生值日：${p.weekday.yaoName}（${p.weekday.planetZh}）｜二十八宿值日「${p.dutyMansion.name28}」（归并27宿：${p.dutyMansion.mergedName27}）${p.specialDayTags.length ? `｜${p.specialDayTags.join('、')}` : ''}`,
      p.mismatchReason ? `  - 双口径差异：${p.mismatchReason}` : '  - 双口径一致：农历查表宿与天文月亮真宿重合。',
    ].join('\n');

  const stripStepDist = (summary: string) => summary.replace(/（步距[^）]*）$/u, '');
  const synastryBlock = data.synastry
    ? [
        `【三九秘法双口径星宿关系】`,
        `- 口径一（农历查表宿）：${stripStepDist(data.synastry.lunarRelation.directionSummary)}（步距 d=${data.synastry.lunarRelation.stepDistance}，最短距 m=${data.synastry.lunarRelation.minDistance}，第${data.synastry.lunarRelation.sanjiuCircle}九圈）`,
        `  - 关系基调：${data.synastry.lunarRelation.classicalNote}`,
        `- 口径二（天文恒星真宿）：${stripStepDist(data.synastry.siderealRelation.directionSummary)}（步距 d=${data.synastry.siderealRelation.stepDistance}，最短距 m=${data.synastry.siderealRelation.minDistance}，第${data.synastry.siderealRelation.sanjiuCircle}九圈）`,
        data.synastry.relationTypeMatch
          ? copy.matchingRelations
          : copy.differentRelations,
      ].join('\n')
    : '';

  const targetDayBlock = data.targetDay
    ? [
        `【目标日值日宿与流日关系（${data.targetDay.date}）】`,
        `- 当日七曜与值日：${data.targetDay.weekday.yaoName}（${data.targetDay.weekday.planetZh}）｜值日「${data.targetDay.dutyMansion.name28}」（归并27宿：${data.targetDay.dutyMansion.mergedName27}）｜月望起例日宿「${data.targetDay.lunarMansion.fullName}」${data.targetDay.specialDayTags.length ? `｜${data.targetDay.specialDayTags.join('、')}` : ''}`,
        `- 对农历本命宿：${data.targetDay.relationToLunarNatal.directionSummary}`,
        `- 对恒星本命宿：${data.targetDay.relationToSiderealNatal.directionSummary}`,
      ].join('\n')
    : '';

  const describeRelation = (relation: SuyaoData['timing']['day']['relation']) =>
    `${relation.relation} · ${relation.distanceTier ?? '—'} · ${SANJIU_POLARITY_LABELS[relation.polarity]}`;
  const timingBlock = data.timing
    ? (() => {
        const { year, month, day, referenceDate } = data.timing;
        const displayMonth = month.rawLunarMonth ?? month.lunarMonth;
        const shiftedNote = month.rawLunarMonth !== undefined && month.rawLunarMonth !== month.lunarMonth
          ? `（宿曜按${LUNAR_MONTH_NAMES[month.lunarMonth - 1]}月起例）`
          : '';
        return [
          `【《宿曜经》二十七宿（含凌犯/流年流月${data.person2 ? ' · 以甲本命宿计' : ''}）】`,
          `- 农历 ${year.lunarYear} 年值${year.mansion.fullName}，流年三九为${describeRelation(year.relation)}。`,
          `- ${month.isLeapMonth ? '闰' : ''}${displayMonth}月${shiftedNote}值${month.mansion.fullName}，流月三九为${describeRelation(month.relation)}。`,
          `- ${referenceDate.year}年${referenceDate.month}月${referenceDate.day}日历表日宿为${day.mansion.fullName}，${describeRelation(day.relation)}。`,
          month.ryohan
            ? `- 本月凌犯为农历 ${month.ryohan.startLunarDay} 至 ${month.ryohan.endLunarDay} 日。参考日${day.isRyohan ? '处于凌犯' : '在凌犯期之外'}。`
            : '- 本月朔日查表无凌犯期间。',
          day.relation.isReversed ? `- 凌犯判定：常规${SANJIU_POLARITY_LABELS[day.relation.normalPolarity]}，当日${SANJIU_POLARITY_LABELS[day.relation.polarity]}${day.relation.rokugai ? `，六害${day.relation.rokugai}，${day.relation.note}` : ''}。` : '',
        ].filter(Boolean).join('\n');
      })()
    : '';
  const { mansions28 } = data;
  const fmtMansion = (mansion: TraditionalMansion) =>
    `${mansion.fullName}｜${mansion.quadrant}｜${mansion.yaoName}（${mansion.planet}）｜禽${mansion.animal}属${mansion.animalElement}｜${mansion.luck} · ${mansion.dateSelectionImage}`;
  const fmtNatal = (person: SuyaoData['person1'], natal: SuyaoData['mansions28']['person1']) => {
    const { sun, moon } = natal.astronomical;
    return [
      `- ${person.name}出生值日：${fmtMansion(natal.duty)}`,
      `- ${person.name}天文宿位${person.clockProvided ? '' : '（当地正午估算）'}：太阳${sun.mansion.fullName}入宿 ${sun.degreeInMansion.toFixed(2)}°，月亮${moon.mansion.fullName}入宿 ${moon.degreeInMansion.toFixed(2)}°。`,
    ];
  };
  const traditionalBlock = mansions28 && data.timing
    ? [
        '【中国传统二十八星宿（演禽全宿）】',
        '按黄历列出生与目标日值日宿。天文宿位按地心黄经和当日距星区间定位。',
        ...fmtNatal(data.person1, mansions28.person1),
        ...(data.person2 && mansions28.person2 ? fmtNatal(data.person2, mansions28.person2) : []),
        `- ${data.timing.referenceDate.year}年${data.timing.referenceDate.month}月${data.timing.referenceDate.day}日值日：${fmtMansion(mansions28.targetDuty)}`,
        mansions28.pair ? `- 出生值日双人演禽：${mansions28.pair.summary}。禽五行依《四翼附编》，七曜取日火、月水参与生扶判定。` : '',
      ].filter(Boolean).join('\n')
    : '';

  const schoolSection = formatSchoolGuidance(options?.schools, SUYAO_SCHOOL_LABELS, copy.school);
  const digestLines = buildMethodSituationDigest('suyao', data, question);

  const calendarWarnings = data.limitations.filter((line) => /香港天文台|历表|相差一天/u.test(line));

  const text = formatSections([
    { lines: [`【宿曜占星（《宿曜经》二十七宿）】\n模式：${data.mode === 'synastry' ? '双人星宿关系合参' : '单人本命宿曜'}。`] },
    { title: '局势要点', lines: digestLines },
    { title: '历法差异', lines: calendarWarnings },
    { title: '本命宿曜基础盘', lines: [formatSingle(data.person1), data.person2 && formatSingle(data.person2)] },
    ...[synastryBlock, targetDayBlock, timingBlock, traditionalBlock, schoolSection, formatSchoolAlgorithmSection(evaluateSuyaoSchoolAlgorithms(data, options?.schools)), formatSuyaoClassics(options?.includeClassics, data)]
      .map((block) => ({ lines: [block] })),
    { lines: [`【问题】\n${question}`] },
  ]);

  return { text };
}
