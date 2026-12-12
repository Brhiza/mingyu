import { getSixtyCycleIndex, getYearSixtyCycle } from '../ganzhi-foundation';
import { calculateDecadalTimeline } from '../luck';
import { extractAgeMentions } from '../minor-guard';
import { parseQuestionContext } from '../question-context';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
import { comparePillars } from './natal-facts';
import { pillarLabels, pillarPositions } from './pillar-labels';
import { buildPillarFact, type BaziPillar, type PillarName } from './pillars';

export interface ReverseClueCandidate {
  start: string;
  end: string;
  startBoundary: string;
  endBoundary: string;
  chinaDst?: { inDst: boolean; ambiguousFallback?: boolean };
}

export interface ReverseClueData {
  input: {
    pillars: Record<PillarName, string>;
    rules?: { ziHourMode?: string; nightZiStemMode?: string };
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
  return allMatched;
}

function summarizeYearRelations(
  y: number,
  pillarFacts: Record<PillarName, BaziPillar>,
  events: readonly EventRule[],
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
      if (has('liuchong')) notes.push(`冲日支（夫妻宫）(${natal.zhi})`);
      else if (has('liuhe')) notes.push(`合日支（夫妻宫）(${natal.zhi})`);
      if (has('tianhe')) notes.push(`天干合日主(${natal.gan})`);
      if (has('xing')) notes.push(`刑日支（夫妻宫）(${natal.zhi})`);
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

  const focusList = [...new Set(events.map((e) => `${e.label}→${e.focus}`))];
  const focusSuffix = focusList.length ? `；引动参考：${focusList.slice(0, 2).join('；')}` : '';
  return `- ${y}${yGz}年（透${yp.tenGod}）：${notes.join('、') || '与固定四柱无明显天克地冲/伏吟/合冲'}${focusSuffix}`;
}

export function buildBaziReverseCluesBlock(
  data: ReverseClueData,
  question: string,
  pillarFacts: Record<PillarName, BaziPillar>,
): string {
  const trimmed = question.trim();
  if (!trimmed || trimmed === '问题' || trimmed === '请列出符合四柱的候选时间范围。') return '';

  const years = [...new Set([...trimmed.matchAll(/(?<!\d)(1[89]\d{2}|20\d{2}|2100)(?!\d)/g)].map((m) => Number(m[1])))];
  const ages = extractAgeMentions(trimmed);
  const hasEraOrRuleClue = ERA_OR_RULE_CLUE_RE.test(trimmed);
  const matchedEvents = EVENT_RULES.filter((rule) => rule.pattern.test(trimmed));

  if (!years.length && !ages.length && !hasEraOrRuleClue && !matchedEvents.length) return '';

  const qGender = parseQuestionContext(trimmed).gender;
  const reverseGender: 'male' | 'female' | undefined = qGender === '男' ? 'male' : qGender === '女' ? 'female' : undefined;
  const lines: string[] = [];
  if (data.candidates.length >= 2) {
    const birthYears = new Set(data.candidates.map((c) => Number(c.start.slice(0, 4))));
    const crossJiazi = birthYears.size >= 2;
    const isSplitZi = data.input.rules?.ziHourMode === 'split-zi' && getSixtyCycleIndex(data.input.pillars.hour) % 12 === 0;

    const scored = data.candidates.map((item) => {
      const birthYear = Number(item.start.slice(0, 4));
      const startHour = Number(item.start.slice(11, 13));
      const startTs = parseIsoTimestamp(item.start);
      const endTs = parseIsoTimestamp(item.end);
      const midTs = Number.isFinite(startTs) && Number.isFinite(endTs) ? Math.floor((startTs + endTs) / 2) : startTs;
      const timeline = reverseGender && Number.isFinite(midTs) && birthYear >= 1900 && birthYear <= 2100
        ? (() => {
            try {
              return calculateDecadalTimeline(midTs, reverseGender, {
                yearStem: data.input.pillars.year[0]!,
                monthPillar: data.input.pillars.month,
                timezoneOffset: 8,
              });
            } catch {
              return null;
            }
          })()
        : null;
      const tags = [
        item.startBoundary === '节气交接' || item.endBoundary === '节气交接' ? '涉节气交接' : '',
        item.chinaDst?.inDst ? '涉夏令时' : '',
        item.chinaDst?.ambiguousFallback ? '夏令时回拨重时' : '',
        isSplitZi ? (startHour === 23 ? '晚子23:00-24:00' : '早子00:00-01:00') : '',
        timeline ? `${reverseGender === 'male' ? '男' : '女'}命${timeline.direction}${timeline.startAge.years}岁起运` : '',
      ].filter(Boolean);

      const checks: string[] = [];
      let feasibility = 0;
      if (years.length) {
        for (const y of years.slice(0, 4)) {
          const age = y - birthYear;
          const evs = eventsNearYear(trimmed, y, matchedEvents);
          if (age < 0) {
            feasibility -= 100;
            checks.push(`${y}年尚未出生（差${-age}年，时代不可行）`);
          } else if (age > 110) {
            feasibility -= 100;
            checks.push(`${y}年约${age}周岁（逾常规寿限，可行性极低）`);
          } else if (age === 0 && evs.length) {
            feasibility -= 60;
            checks.push(`${y}年为出生当年（0岁，无法对应题述人生节点）`);
          } else {
            const warnings = evs.map((e) => e.checkAge?.(age)).filter((w): w is string => Boolean(w));
            let eventFitBonus = 0;
            const yMidTs = Date.UTC(y, 5, 15);
            const activeCycle = timeline?.cycles.find((c) => c.startTimestamp <= yMidTs && yMidTs < c.endTimestamp);
            const cyclePillar = activeCycle ? buildPillarFact(activeCycle.ganZhi, pillarFacts.day.gan, false) : null;
            if (!warnings.length && evs.length) {
              const yp = buildPillarFact(getYearSixtyCycle(y), pillarFacts.day.gan, false);
              const dayHit = comparePillars(yp, pillarFacts.day).some((r) => r.kind === 'liuhe' || r.kind === 'liuchong')
                || Boolean(cyclePillar && comparePillars(cyclePillar, pillarFacts.day).some((r) => r.kind === 'liuhe' || r.kind === 'liuchong'));
              const monthHit = comparePillars(yp, pillarFacts.month).some((r) => r.kind === 'liuhe' || r.kind === 'liuchong')
                || Boolean(cyclePillar && comparePillars(cyclePillar, pillarFacts.month).some((r) => r.kind === 'liuhe' || r.kind === 'liuchong'));
              if (evs.some((e) => e.id === 'marriage') && (dayHit || yp.tenGod.includes('财') || yp.tenGod.includes('官') || cyclePillar?.tenGod.includes('财') || cyclePillar?.tenGod.includes('官'))) eventFitBonus += 10;
              if (evs.some((e) => e.id === 'exam') && (monthHit || yp.tenGod.includes('印') || yp.tenGod.includes('食') || yp.tenGod.includes('伤') || cyclePillar?.tenGod.includes('印'))) eventFitBonus += 10;
            }
            feasibility += (warnings.length ? -30 : 20) + eventFitBonus;
            const cycleTag = cyclePillar ? `·行${cyclePillar.ganZhi}(${cyclePillar.tenGod})运` : '';
            checks.push(
              warnings.length
                ? `${y}年约${age}周岁（${warnings.join('、')}）`
                : `${y}年约${age}周岁/虚岁${age + 1}岁${cycleTag}${eventFitBonus > 0 ? '·岁运呼应' : ''}`,
            );
          }
        }
      } else if (ages.length) {
        checks.push(ages.slice(0, 3).map((a) => `题述${a}岁对应约${birthYear + a}年前后`).join('、'));
      } else {
        checks.push(crossJiazi ? '跨甲子候选，须按现实年龄与经历时代排除' : '须结合时刻边界与经历节点核定');
      }
      return { item, birthYear, tags, checks, feasibility };
    }).sort((a, b) => b.feasibility - a.feasibility);

    if (scored.length >= 2) {
      const feasibleCount = scored.filter((e) => e.feasibility >= 0).length;
      const conflictCount = scored.length - feasibleCount;
      const top1 = scored[0]!;
      const top2 = scored[1]!;
      lines.push(
        `- 候选横向对照：共 ${scored.length} 段（可行 ${feasibleCount} 段、冲突 ${conflictCount} 段）；首选候选1（${top1.birthYear}年生，匹配分 ${top1.feasibility}）对比候选2（${top2.birthYear}年生，匹配分 ${top2.feasibility}）。`,
      );
    }

    for (const [idx, entry] of scored.slice(0, 8).entries()) {
      lines.push(`- 候选${idx + 1}（${entry.item.start.slice(0, 16).replace('T', ' ')}，${entry.birthYear}年生${entry.tags.length ? `·${entry.tags.join('·')}` : ''}）：${entry.checks.join('；')}`);
    }
    if (scored.length > 8) {
      const infeasibleTail = scored.slice(8).filter((e) => e.feasibility < 0).length;
      lines.push(`- 其余 ${scored.length - 8} 段候选已按可行性排后${infeasibleTail ? `（其中 ${infeasibleTail} 段属时代/年龄明显冲突）` : ''}，可比照上述年代与年龄规则核对。`);
    }
  }

  const candidateBirthYears = new Set(data.candidates.map((c) => Number(c.start.slice(0, 4))));
  const eventYears = years.filter((y) => !candidateBirthYears.has(y));
  for (const y of eventYears.slice(0, 6)) {
    lines.push(summarizeYearRelations(y, pillarFacts, eventsNearYear(trimmed, y, matchedEvents)));
  }

  if (!lines.length && matchedEvents.length && data.candidates.length === 1) {
    const birthYear = Number(data.candidates[0]!.start.slice(0, 4));
    const focus = matchedEvents.slice(0, 2).map((e) => `${e.label}→${e.focus}`).join('；');
    lines.push(`- 唯一候选（${birthYear}年生）：题述节点主要对照${focus}。`);
  }

  return lines.length ? `【候选校核与大事线索】\n${lines.join('\n')}` : '';
}
