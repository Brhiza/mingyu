import { formatCappedList } from '../shared/list-format';
import { getSixtyCycleIndex, getYearSixtyCycle } from '../ganzhi-foundation';
import { calculateDecadalRange } from '../luck';
import { formatDecadalAgeRange } from './decadal-window';
import { getMonthCommanderAt } from './season';
import { baziCycleWindows, baziYearWindow, type BaziFlowRules } from './flow-boundaries';
import { baziAgeWindows, yearsInBaziWindow } from './age-windows';
import { clipFlowWindow, formatBeijingInterval as baziIntervalText } from '../shared/flow-window';
import { requestedAges } from '../../router-model/date-range-parser';
import { extractAgeMentions, hasMinorTextCue } from '../minor-guard';
import { divinationSubject, parseQuestionContext } from '../question-context';
import { createUtcTimestamp, formatCivilDate, getCivilDateTimeAtFixedOffset } from '../shared/fixed-offset-time';
import { trueSolarTime } from '../astronomy/true-solar';
import { TRIPLE_PUNISH_GROUPS } from './cycle-signals';
import { comparePillars } from './natal-facts';
import { pillarLabels, pillarPositions } from './pillar-labels';
import { buildPillarFact, resolveBaziTermTimestamp, type BaziPillar, type PillarName } from './pillars';
import { yangRenBranchOf } from './shensha';

export interface ReverseClueCandidate {
  start: string;
  end: string;
  startTimestamp: number;
  endTimestamp: number;
  startBoundary: string;
  endBoundary: string;
  chinaDst?: { inDst: boolean; ambiguousFallback?: boolean };
}

function evaluateReverseEventTrigger(
  eventId: string,
  yp: BaziPillar,
  cyclePillar: BaziPillar | null,
  pillarFacts: Record<PillarName, BaziPillar>,
): boolean {
  const actives = [yp, ...(cyclePillar ? [cyclePillar] : [])];
  const linked = (pos: PillarName, kinds: readonly string[]) =>
    actives.some((active) => comparePillars(active, pillarFacts[pos]).some((r) => kinds.includes(r.kind)));
  const hasGod = (pattern: RegExp) => actives.some((active) =>
    pattern.test(active.tenGod) || pattern.test(active.hiddenStems[0]?.tenGod ?? ''));
  const hasTriplePunish = (() => {
    const natalSet = new Set(pillarPositions.map((p) => pillarFacts[p].zhi));
    const allSet = new Set([...natalSet, ...actives.map((a) => a.zhi)]);
    return TRIPLE_PUNISH_GROUPS.some((tp) =>
      actives.some((a) => tp.members.includes(a.zhi))
      && !tp.members.every((b) => natalSet.has(b))
      && tp.members.every((b) => allSet.has(b)));
  })();
  const yangRen = yangRenBranchOf(pillarFacts.day);
  const hitsYangRen = Boolean(yangRen && actives.some((a) => a.zhi === yangRen || comparePillars(a, { ...pillarFacts.day, zhi: yangRen }).some((r) => r.kind === 'liuchong')));
  const yimaSet = new Set(['寅', '午', '戌'].includes(pillarFacts.day.zhi) ? ['申']
    : ['申', '子', '辰'].includes(pillarFacts.day.zhi) ? ['寅']
    : ['巳', '酉', '丑'].includes(pillarFacts.day.zhi) ? ['亥'] : ['巳']);
  switch (eventId) {
    case 'marriage':
      return linked('day', ['liuhe', 'liuchong', 'tianhe', 'fuyin']) || hasGod(/财|官/u);
    case 'exam':
    case 'graduate':
      return linked('month', ['liuhe', 'liuchong', 'tianhe']) || hasGod(/印|食|伤/u);
    case 'childbirth':
      return linked('hour', ['liuhe', 'liuchong', 'tianhe', 'fuyin']) || hasGod(/食|伤|官|杀/u);
    case 'career':
      return linked('month', ['liuhe', 'liuchong', 'tiankediChong', 'fuyin']) || hasGod(/官|杀|印|财/u);
    case 'move':
      return linked('day', ['liuchong', 'xing']) || linked('hour', ['liuchong', 'liuhe'])
        || actives.some((a) => yimaSet.has(a.zhi));
    case 'surgery':
      return linked('day', ['tiankediChong', 'fuyin', 'liuchong', 'xing'])
        || linked('month', ['tiankediChong', 'liuchong', 'xing'])
        || hasTriplePunish || (hitsYangRen && hasGod(/七杀|偏官|伤官/u));
    case 'lawsuit':
      return linked('month', ['tiankediChong', 'liuchong', 'xing'])
        || linked('day', ['tiankediChong', 'xing'])
        || hasTriplePunish || hasGod(/七杀|伤官/u);
    case 'retire':
      return linked('month', ['liuchong', 'tiankediChong', 'fuyin'])
        || linked('hour', ['liuhe', 'liuchong', 'fuyin']) || hasGod(/印|食/u);
    default:
      return false;
  }
}

export interface ReverseClueData {
  input: {
    pillars: Record<PillarName, string>;
    longitude?: number;
    rules?: BaziFlowRules & { fortuneRule?: 'exact-3days' | 'round-day' };
  };
  candidates: readonly ReverseClueCandidate[];
}

interface EventRule {
  id: string;
  label: string;
  pattern: RegExp;
  focus: string;
  checkAge?: (age: number) => string | null;
}

const EVENT_RULES: readonly EventRule[] = [
  {
    id: 'exam',
    label: '高考/升学',
    pattern: /(?:高考|大学|考学|升学|考研|考公)/u,
    focus: '月柱（提纲）印星/食伤及年柱根基',
    checkAge: (age) => (age < 15 || age > 40 ? `与常规高考/升学年龄(${age}岁)明显偏离` : null),
  },
  {
    id: 'graduate',
    label: '毕业/求学',
    pattern: /(?:毕业|上学|入学|留学)/u,
    focus: '月柱（提纲）与印星/食伤引动',
    checkAge: (age) => (age < 5 ? `尚未达常规入学/毕业年龄(${age}岁)` : null),
  },
  {
    id: 'marriage',
    label: '婚恋/成家',
    pattern: /(?:结婚|领证|成婚|婚变|离婚|订婚)/u,
    focus: '日支（夫妻宫）合冲与配偶星引动',
    checkAge: (age) => (age < 18 ? `未成年(${age}岁)，婚恋节点不可行` : null),
  },
  {
    id: 'childbirth',
    label: '生育/子女',
    pattern: /(?:生子|生娃|生育|得子|生女|产子|添丁)/u,
    focus: '时柱（子女宫）及食伤/官杀引动',
    checkAge: (age) => (age < 18 || age > 60 ? `与常规生育年龄(${age}岁)明显偏离` : null),
  },
  {
    id: 'career',
    label: '创业/职场',
    pattern: /(?:创业|合伙|升职|入职|转行|工作|辞职|调动)/u,
    focus: '月柱（提纲事业宫）、官杀印星及财星引动',
    checkAge: (age) => (age < 16 ? `未成年(${age}岁)，职场/创业节点偏离` : null),
  },
  {
    id: 'move',
    label: '搬家/置业',
    pattern: /(?:搬家|买房|迁居|置业|建房)/u,
    focus: '日支、时柱门户及驿马/田宅引动',
  },
  {
    id: 'surgery',
    label: '手术/伤病',
    pattern: /(?:手术|住院|重病|受伤|车祸|骨折|意外)/u,
    focus: '天克地冲、伏吟及月日柱冲刑（羊刃/七杀）引动',
  },
  {
    id: 'lawsuit',
    label: '官非/纠纷',
    pattern: /(?:官非|诉讼|纠纷|立案)/u,
    focus: '官杀、月提纲/日柱冲克及天克地冲引动',
  },
  {
    id: 'retire',
    label: '退休',
    pattern: /(?:退休)/u,
    focus: '月时交涉与晚运转换',
    checkAge: (age) => (age < 45 ? `与常规退休年龄(${age}岁)偏离` : null),
  },
];

const ERA_OR_RULE_CLUE_RE = /(?:跨甲子|六十甲子|哪一?年|哪一?轮|哪个年代|早晚子时|晚子时|早子时|夏令时|节气交界|立春)/u;

function eventsNearYear(question: string, year: number, allMatched: readonly EventRule[]): readonly EventRule[] {
  const yearStr = String(year);
  const clauses = question.split(/[，。；！？,\n]+/);
  const matched = new Set<EventRule>();
  for (const clause of clauses) {
    if (!clause.includes(yearStr)) continue;
    for (const rule of EVENT_RULES) {
      if (rule.pattern.test(clause)) matched.add(rule);
    }
  }
  if (matched.size) return [...matched];
  return (question.match(/(?<!\d)(1[89]\d{2}|20\d{2}|2100)(?!\d)/gu)?.length ?? 0) > 1 ? [] : allMatched;
}

function summarizeYearRelations(
  y: number,
  pillarFacts: Record<PillarName, BaziPillar>,
  events: readonly EventRule[],
  isMinorForYear = false,
): string {
  const yGz = getYearSixtyCycle(y);
  const yp = buildPillarFact(yGz, pillarFacts.day.gan, false);
  const notes: string[] = [];

  for (const pos of pillarPositions) {
    const natal = pillarFacts[pos];
    const rels = comparePillars(yp, natal);
    const has = (kind: string) => rels.some((r) => r.kind === kind);
    const label = pillarLabels[pos];
    if (has('fuyin')) notes.push(`伏吟${label}(${natal.ganZhi})`);
    if (has('tiankediChong')) notes.push(`天克地冲${label}(${natal.ganZhi})`);

    if (pos === 'day') {
      const dayLabel = isMinorForYear ? '日支' : '日支（夫妻宫）';
      if (has('liuchong')) notes.push(`冲${dayLabel}(${natal.zhi})`);
      else if (has('liuhe')) notes.push(`合${dayLabel}(${natal.zhi})`);
      if (has('tianhe')) notes.push(`天干合日主(${natal.gan})`);
      if (has('xing')) notes.push(`刑${dayLabel}(${natal.zhi})`);
    } else if (pos === 'month') {
      if (has('liuchong')) notes.push(`冲月支（提纲）(${natal.zhi})`);
      else if (has('liuhe')) notes.push(`合月支（提纲）(${natal.zhi})`);
      if (has('tianhe')) notes.push(`天干合月干(${natal.gan})`);
      if (has('xing')) notes.push(`刑月支（提纲）(${natal.zhi})`);
    } else {
      const actions: string[] = [];
      if (has('tianhe') || has('liuhe')) actions.push('合');
      if ((has('tianchong') || has('liuchong')) && !has('tiankediChong')) actions.push('冲');
      if (actions.length) notes.push(`${actions.join('/')}${label}(${natal.ganZhi})`);
      if (has('xing')) notes.push(`刑${label}(${natal.ganZhi})`);
    }
  }

  const hadMinorMarriage = isMinorForYear && events.some((e) => e.id === 'marriage');
  const effectiveEvents = isMinorForYear ? events.filter((e) => e.id !== 'marriage') : events;
  const focusList = [...new Set(effectiveEvents.map((e) => `${e.label}→${e.focus}`))];
  const minorNote = hadMinorMarriage ? '该年未满16岁，略去婚恋引动核对' : '';
  const allFocus = [focusList.slice(0, 2).join('；'), minorNote].filter(Boolean).join('；');
  const focusSuffix = allFocus ? `；引动参考：${allFocus}` : '';
  return `- 流年${y}${yGz}（透${yp.tenGod}）：${notes.join('、') || '与固定四柱无明显天克地冲/伏吟/合冲'}${focusSuffix}`;
}

function candidateYears(item: ReverseClueCandidate) {
  const first = Number(item.start.slice(0, 4));
  const last = Number(item.end.slice(0, 4)) - (item.end.slice(5, 19).replace('T', ' ') === '01-01 00:00:00' ? 1 : 0);
  return { first, last, label: first === last ? String(first) : `${first}或${last}` };
}

export function buildBaziReverseCluesBlock(
  data: ReverseClueData,
  question: string,
  pillarFacts: Record<PillarName, BaziPillar>,
): string {
  const trimmed = question.trim();
  if (!trimmed || trimmed === '问题' || trimmed === '请列出符合四柱的候选时间范围。') return '';

  const years = [...new Set([...trimmed.matchAll(/(?<!\d)(1[89]\d{2}|20\d{2}|2100)(?!\d)/g)].map((m) => Number(m[1])))];
  const asked = requestedAges(trimmed);
  const ages = asked.ages.length ? asked.ages : extractAgeMentions(trimmed);
  const civilYear = (year: number) => ({
    startTimestamp: createUtcTimestamp(year, 0, 1, -8), endTimestamp: createUtcTimestamp(year + 1, 0, 1, -8),
  });
  const ageChecks = (item: ReverseClueCandidate) => {
    if (!ages.length) return [];
    if (asked.mixed) return ['同时出现虚岁和周岁，须分别核对。'];
    if (Number(item.start.slice(0, 4)) < 1900) return ['历史候选不套用现代正排的生日与流年口径。'];
    const full = asked.system ? asked.system === 'fullYears' : !/虚岁/u.test(trimmed);
    const starts = [item.startTimestamp];
    const first = getCivilDateTimeAtFixedOffset(new Date(item.startTimestamp), 8);
    if (full && formatCivilDate(first) !== formatCivilDate(getCivilDateTimeAtFixedOffset(new Date(item.endTimestamp - 1000), 8))) {
      starts.push(item.endTimestamp - 1000);
    }
    return starts.map(ts => {
      const birth = getCivilDateTimeAtFixedOffset(new Date(ts), 8);
      const groups: Array<{ start: number; end: number }> = [];
      for (const age of [...ages].sort((a, b) => a - b)) {
        const previous = groups.at(-1);
        if (previous && previous.end + 1 === age) previous.end = age;
        else groups.push({ start: age, end: age });
      }
      const windows = groups.map(({ start, end }) => {
        const ageSpan = (age: number) => baziAgeWindows(age, full, birth, { timezone: 8 }, ts, data.input.pillars.year, data.input.rules)[0];
        const from = ageSpan(start), to = end === start ? from : ageSpan(end);
        const range = from && to ? baziIntervalText({ startTimestamp: Math.max(item.startTimestamp, from.startTimestamp), endTimestamp: to.endTimestamp }) : '未定位';
        return `${start}${start === end ? '' : '–' + end}${full ? '周岁' : '虚岁'}${range}`;
      });
      return `${full ? `按北京生日${formatCivilDate(birth)}` : '按年柱与所选年界'}：${windows.join('、')}`;
    });
  };
  const hasEraOrRuleClue = ERA_OR_RULE_CLUE_RE.test(trimmed);
  const matchedEvents = EVENT_RULES.filter((rule) => rule.pattern.test(trimmed));

  if (!years.length && !ages.length && !hasEraOrRuleClue && !matchedEvents.length) return '';

  const qGender = divinationSubject(parseQuestionContext(trimmed)).gender;
  const reverseGender: 'male' | 'female' | undefined = qGender === '男' ? 'male' : qGender === '女' ? 'female' : undefined;
  const lines: string[] = [];
  if (data.candidates.length >= 2) {
    const birthYears = new Set(data.candidates.map((c) => Number(c.start.slice(0, 4))));
    const crossJiazi = birthYears.size >= 2;
    const isSplitZi = data.input.rules?.ziHourMode === 'split-zi' && getSixtyCycleIndex(data.input.pillars.hour) % 12 === 0;

    const scored = data.candidates.map((item, index) => {
      const { first: birthYear, last, label } = candidateYears(item);
      const startTs = item.startTimestamp;
      const endTs = item.endTimestamp;
      const startHour = isSplitZi && data.input.longitude !== undefined && Number.isFinite(startTs)
        ? getCivilDateTimeAtFixedOffset(new Date(trueSolarTime(new Date(startTs), data.input.longitude).effectiveTimestamp), 8).hour
        : Number(item.start.slice(11, 13));
      // 生日从民用日零点算起。只要最晚的候选生日是元旦，元旦当天也已换岁。
      const newYearBirthday = endTs <= createUtcTimestamp(last, 0, 2, -8);
      // 反推时段已经按四柱切开。同一月柱内保留所有出生秒，取流年时只认共同覆盖的大运。
      const timeline = reverseGender && startTs < endTs && birthYear >= 1900 && birthYear <= 2100
        ? calculateDecadalRange([{
            startTimestamp: startTs, endTimestamp: endTs,
            monthCommander: getMonthCommanderAt(resolveBaziTermTimestamp(startTs, data.input.rules?.solarTermMode)),
          }], reverseGender, {
            yearStem: pillarFacts.year.gan,
            monthPillar: pillarFacts.month.ganZhi,
            fortuneRule: data.input.rules?.fortuneRule,
          })
        : null;
      const tags = [
        item.startBoundary === '节气交接' || item.endBoundary === '节气交接' ? '涉节气交接' : '',
        item.chinaDst?.inDst ? '涉夏令时' : '',
        item.chinaDst?.ambiguousFallback ? '夏令时回拨重时' : '',
        isSplitZi ? (startHour === 23 ? '晚子23:00-24:00' : '早子00:00-01:00') : '',
        timeline ? `${reverseGender === 'male' ? '男' : '女'}命${timeline.direction === 'forward' ? '顺行' : '逆行'}，${formatDecadalAgeRange(timeline)}起运` : '',
      ].filter(Boolean);

      const checks: string[] = [];
      let feasibility = 0;
      if (years.length) {
        for (const y of years) {
          const age = y - birthYear;
          const youngest = Math.max(0, y - last - (newYearBirthday ? 0 : 1));
          const ageLabel = age === youngest ? String(age) : `${youngest}–${age}`;
          const evs = eventsNearYear(trimmed, y, matchedEvents);
          if (age < 0) {
            feasibility -= 100;
            checks.push(`${y}年尚未出生（差${-age}年，时代不可行）`);
          } else if (youngest > 110) {
            feasibility -= 100;
            checks.push(`${y}年约${ageLabel}周岁（逾常规寿限，需核实）`);
          } else {
            const warnings = evs.map((e) => e.checkAge?.(youngest) && e.checkAge?.(age)).filter((w): w is string => Boolean(w));
            const ageUncertain = evs.some((e) => Boolean(e.checkAge?.(youngest)) !== Boolean(e.checkAge?.(age)));
            let eventFitBonus = 0;
            const partYear = civilYear(y);
            const parts = timeline ? baziCycleWindows(partYear, timeline.cycles) : [];
            const activeCycle = parts.length === 1 ? parts[0]?.cycle : undefined;
            const cyclePillar = activeCycle ? buildPillarFact(activeCycle.ganZhi, pillarFacts.day.gan, false) : null;
            const splitCycleNotes: string[] = [];
            if (!warnings.length && !ageUncertain && evs.length && y > last) {
              const flowYears = yearsInBaziWindow(partYear, data.input.rules);
              if (parts.length > 1 || parts[0]?.uncertain) {
                for (const seg of parts) {
                  const segCycle = seg.cycle ? buildPillarFact(seg.cycle.ganZhi, pillarFacts.day.gan, false) : null;
                  const segHits = evs.filter((e) =>
                    flowYears.every((fy) => evaluateReverseEventTrigger(e.id, buildPillarFact(getYearSixtyCycle(fy), pillarFacts.day.gan, false), segCycle, pillarFacts)));
                  const label = seg.cycle ? `${seg.cycle.ganZhi}运` : seg.uncertain ? '交运未定' : '无大运';
                  splitCycleNotes.push(`${baziIntervalText(seg)}${label}${segHits.length ? `(呼应${segHits.map((e) => e.label).join('/')})` : '(无明引)'}`);
                }
                if (parts.every((seg) => !seg.uncertain) && splitCycleNotes.every((n) => n.includes('(呼应'))) {
                  eventFitBonus += 10;
                }
              } else {
                const matchedEvs = evs.filter((e) =>
                  flowYears.every((fy) => evaluateReverseEventTrigger(e.id, buildPillarFact(getYearSixtyCycle(fy), pillarFacts.day.gan, false), cyclePillar, pillarFacts)));
                eventFitBonus += Math.min(20, matchedEvs.length * 10);
              }
            }
            feasibility += (warnings.length ? -30 : !ageUncertain && evs.length && y > last ? 20 : 0) + eventFitBonus;
            const cycleTag = cyclePillar ? `·公历全年共行${cyclePillar.ganZhi}(${cyclePillar.tenGod})运`
              : splitCycleNotes.length
                ? `·${splitCycleNotes.join('、')}`
                : parts.length > 1 || parts[0]?.uncertain
                  ? `·${parts.map(p => baziIntervalText(p) + (p.cycle ? p.cycle.ganZhi + '运' : p.uncertain ? '交运未定' : '无大运')).join('、')}` : '';
            checks.push(
              warnings.length
                ? `${y}年约${ageLabel}周岁（${warnings.join('、')}）`
                : `${y}年约${ageLabel}周岁${ageUncertain || y <= last ? '·须核对事件日期' : ''}${cycleTag}${eventFitBonus > 0 ? '·岁运呼应' : ''}`,
            );
          }
        }
      } else if (!ages.length) {
        checks.push(crossJiazi ? '跨甲子候选，须按现实年龄与经历时代排除' : '须结合时刻边界与经历节点核定');
      }
      checks.push(...ageChecks(item));
      return { item, number: index + 1, birthYear: label, tags, checks, feasibility };
    }).sort((a, b) => b.feasibility - a.feasibility);

    if (scored.length >= 2) {
      const top1 = scored[0]!;
      const top2 = scored[1]!;
      lines.push(
        `- 候选横向对照：共 ${scored.length} 段，按线索分排序并保留原编号。候选${top1.number}（${top1.birthYear}年生，${top1.feasibility}分）对比候选${top2.number}（${top2.birthYear}年生，${top2.feasibility}分）。分数仅供核对，不能据此定盘。`,
      );
    }

    const infeasibleTail = scored.slice(8).filter((e) => e.feasibility < 0).length;
    const candidateLines = formatCappedList(scored, 8, {
      sep: '\n',
      unit: '段',
      render: (entry) => `- 候选${entry.number}（${entry.item.start.slice(0, 19).replace('T', ' ')}，${entry.birthYear}年生${entry.tags.length ? `·${entry.tags.join('·')}` : ''}）：${entry.checks.join('；')}`,
      suffix: (total, shown) => `\n- （共${total}段，列前${shown}段${infeasibleTail ? `；其余中 ${infeasibleTail} 段属时代/年龄明显冲突` : ''}）`,
    });
    if (candidateLines) lines.push(candidateLines);
  }

  const candidateBirthYears = new Set(data.candidates.flatMap((c) => {
    const { first, last } = candidateYears(c);
    return [first, last];
  }));
  const eventYears = years.filter((y) => !candidateBirthYears.has(y));
  const eventYearLines = formatCappedList(eventYears, 6, {
    sep: '\n',
    unit: '年',
    render: (y) => {
      const interval = civilYear(y);
      const minBirthYear = data.candidates.length ? Math.min(...data.candidates.map((c) => candidateYears(c).first)) : NaN;
      const isMinorForYear = Number.isFinite(minBirthYear) && (y - minBirthYear) < 16;
      const rows: string[] = [];
      for (const year of yearsInBaziWindow(interval, data.input.rules)) {
        for (const span of clipFlowWindow(interval, baziYearWindow(year, year + 1, data.input.rules))) {
          rows.push(`${baziIntervalText(span)} ${summarizeYearRelations(year, pillarFacts, eventsNearYear(trimmed, y, matchedEvents), isMinorForYear)}`);
        }
      }
      return rows.join('\n');
    },
    suffix: (total, shown) => `\n- （共${total}个事件年，展开前${shown}年）`,
  });
  if (eventYearLines) lines.push(eventYearLines);
  if (data.candidates.length === 1) lines.push(...ageChecks(data.candidates[0]!));

  if (!lines.length && matchedEvents.length && data.candidates.length === 1) {
    const birthYear = candidateYears(data.candidates[0]!).label;
    const safeEvents = hasMinorTextCue(trimmed) ? matchedEvents.filter((e) => e.id !== 'marriage') : matchedEvents;
    const focus = safeEvents.slice(0, 2).map((e) => `${e.label}→${e.focus}`).join('；');
    if (focus) lines.push(`- 唯一候选（${birthYear}年生）：题述节点主要对照${focus}。`);
  }

  return lines.length ? `【候选校核与大事线索】\n${lines.join('\n')}` : '';
}
