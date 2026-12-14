import { inferFortuneScope } from '../router-model/fortune-scope';
import { EARTHLY_BRANCHES, getYearSixtyCycle, isLiuchong, isStemHe } from './ganzhi-foundation';
import { resolveBaziRules } from './defaults';
import { synastryYearIntervals, synastryYearSignals, synastryYearWindow } from './bazi-synastry-signals';
import { calculateBaziFortune, locateBaziFortune } from './bazi/fortune';
import { baziCycleTransitions, cycleAt } from './bazi/flow-boundaries';
import { formatDecadalAge } from './bazi/decadal-window';
import { chinaParts } from './luck';
import { annualYearsForCivilScope } from './bazi/fortune-compact';
import { yearsInBaziWindow } from './bazi/age-windows';
import { formatBeijingInterval } from './shared/flow-window';
import { synastryCivilWindows, synastryCoverage, withinSynastryWindows } from './synastry-windows';
import { branchFormationGroups, comparePillars } from './bazi/natal-facts';
import { pillarLabels as labels, pillarPositions as positions } from './bazi/pillar-labels';
import { buildPillarFact } from './bazi/pillars';
import { parseQuestionContext } from './question-context';
import { formatCivilDate, formatCivilDateTime, parseIsoTimestamp } from './shared/civil-time';
import { topicYearStarsAt, type BaziShenshaOptions } from './bazi/shensha';
import { resolveSynastryRelationship, WEALTH_TREASURY_BY_DAY_ELEMENT } from './bazi-synastry-topic';
import type { BaziSynastryData } from './bazi-synastry';

const personIds = ['person1', 'person2'] as const;
type PersonId = typeof personIds[number];
type ExactSynastryChart = NonNullable<BaziSynastryData['charts']['person1']>;
type YearPillarFact = ReturnType<typeof buildPillarFact>;

function romanceStarsAtBranch(chart: ExactSynastryChart, targetBranch: string, rules: BaziShenshaOptions) {
  const { hongluan, tianxi, taohua } = topicYearStarsAt(chart.pillars, targetBranch, rules);
  return [hongluan ? '红鸾' : '', tianxi ? '天喜' : '', taohua ? '桃花' : ''].filter(Boolean);
}

function collectTenGodCategories(yp: YearPillarFact) {
  const gods = [yp.tenGod, yp.hiddenStems[0]?.tenGod ?? ''];
  const cats = new Set<'财' | '官' | '印' | '食'>();
  if (gods.some((g) => g === '正财' || g === '偏财')) cats.add('财');
  if (gods.some((g) => g === '正官' || g === '七杀')) cats.add('官');
  if (gods.some((g) => g === '正印' || g === '偏印')) cats.add('印');
  if (gods.some((g) => g === '食神' || g === '伤官')) cats.add('食');
  return {
    cats,
    bijie: gods.some((g) => g === '比肩' || g === '劫财'),
  };
}

function collectRelationshipYearSignals(
  effectiveRel: ReturnType<typeof resolveSynastryRelationship>,
  yBr: string,
  c1: ExactSynastryChart,
  c2: ExactSynastryChart,
  yp1: YearPillarFact,
  yp2: YearPillarFact,
  rules: BaziShenshaOptions,
  persons: { person1: string; person2: string },
): string[] {
  const notes: string[] = [];
  if (effectiveRel === 'marriage') {
    const r1 = romanceStarsAtBranch(c1, yBr, rules);
    const r2 = romanceStarsAtBranch(c2, yBr, rules);
    if (r1.length && r2.length) {
      notes.push(r1.join('/') === r2.join('/') ? `流年${r1.join('/')}双造同值引动(${yBr})`
        : `流年${yBr}引动：${persons.person1}值${r1.join('/')}，${persons.person2}值${r2.join('/')}`);
    }
    return notes;
  }
  if (effectiveRel === 'career' || effectiveRel === 'workplace') {
    const g1 = collectTenGodCategories(yp1);
    const g2 = collectTenGodCategories(yp2);
    const opensTreasury = (chart: ExactSynastryChart) => {
      const treas = WEALTH_TREASURY_BY_DAY_ELEMENT[chart.pillars.day.stemElement] ?? [];
      return positions.some((pos) => treas.includes(chart.pillars[pos].zhi) && isLiuchong(yBr, chart.pillars[pos].zhi));
    };
    const open1 = opensTreasury(c1);
    const open2 = opensTreasury(c2);
    if (open1 && open2) notes.push(`流年冲开双造财库(${yBr})共振`);
    else if ((open1 && g2.cats.size > 0) || (open2 && g1.cats.size > 0)) notes.push(`流年冲开财库与财官印食共振(${yBr})`);

    const hasCareerClash = (yp: YearPillarFact, chart: ExactSynastryChart) =>
      (['day', 'month'] as const).some((pos) =>
        comparePillars(yp, chart.pillars[pos]).some((r) => r.kind === 'tiankediChong' || r.kind === 'liuchong' || r.kind === 'tianchong'),
      );
    if (g1.bijie && g2.bijie && (hasCareerClash(yp1, c1) || hasCareerClash(yp2, c2))) {
      notes.push('双造同逢比劫冲克（防分利/权责摩擦）');
    }

    const shared = (['财', '官', '印', '食'] as const).filter((k) => g1.cats.has(k) && g2.cats.has(k));
    const comp = (g1.cats.has('食') && g2.cats.has('财')) || (g1.cats.has('财') && g2.cats.has('食'))
      ? '食伤生财'
      : (g1.cats.has('官') && g2.cats.has('印')) || (g1.cats.has('印') && g2.cats.has('官'))
        ? '官印相生'
        : '';
    if (shared.length) notes.push(`流年${shared.join('/')}星双造共振`);
    else if (comp) notes.push(`流年${comp}双造共振`);
    return notes;
  }
  if (effectiveRel === 'children' || effectiveRel === 'mentor') {
    const g1 = collectTenGodCategories(yp1);
    const g2 = collectTenGodCategories(yp2);
    const wc1 = topicYearStarsAt(c1.pillars, yBr, rules).wenchang;
    const wc2 = topicYearStarsAt(c2.pillars, yBr, rules).wenchang;
    const tags: string[] = [];
    if (g1.cats.has('印') && g2.cats.has('印')) tags.push('印星');
    if (g1.cats.has('食') && g2.cats.has('食')) tags.push('食伤');
    if (wc1 && wc2) tags.push('文昌');
    if (!tags.length && ((g1.cats.has('印') && g2.cats.has('食')) || (g1.cats.has('食') && g2.cats.has('印')))) {
      tags.push('印食授受');
    }
    if (!tags.length && (wc1 || wc2) && (g1.cats.has('印') || g1.cats.has('食') || g2.cats.has('印') || g2.cats.has('食'))) {
      tags.push('文昌·印食');
    }
    if (tags.length) {
      notes.push(`流年${tags.join('·')}双造共振（利${effectiveRel === 'children' ? '启迪沟通' : '授受治学'}）`);
    }
  }
  return notes;
}

/** 当未显式传入 fortuneComparison 与 annualSync 时，为双精确已提供性别盘推导当前大运与跨盘流年联动参考。 */
export function renderBaziSynastryAutoFortune(
  data: BaziSynastryData,
  persons: { person1: string; person2: string },
  question: string,
  currentTime?: string,
  restrictRomance = false,
): { text: string; hasTiming: boolean } {
  const { charts, compatibility } = data;
  const unavailable = (text = '') => ({ text, hasTiming: false });
  if (!compatibility || !charts.person1 || !charts.person2) return unavailable();
  if (compatibility.fortuneComparison || compatibility.annualSync) return unavailable();
  const anchorStr = data.input.referenceTime ?? currentTime;
  const rawAnchorTs = anchorStr ? parseIsoTimestamp(anchorStr) : NaN;
  if (!Number.isFinite(rawAnchorTs)) return unavailable();
  const anchorTs = Math.floor(rawAnchorTs / 1000) * 1000;
  if (charts.person1.candidate || charts.person2.candidate) return unavailable();
  if (!data.input.person1.gender || !data.input.person2.gender) return unavailable();

  const rules = resolveBaziRules(data.input.rules);
  const civil = chinaParts(anchorTs);
  const refDateStr = formatCivilDate(civil);
  const scope = inferFortuneScope(question, civil.year, anchorTs);
  if (scope.calendarPeriods && !scope.calendarPeriods.ranges.length) return unavailable(scope.calendarPeriods.note);
  const getFortune = (chart: ExactSynastryChart, gender: 'male' | 'female') => {
    if (chart.candidate !== null) return undefined;
    const fortune = calculateBaziFortune(chart, gender, rules);
    if (anchorTs < fortune.birthTimestamp || anchorTs >= fortune.cycles.at(-1)!.endTimestamp) return undefined;
    return { fortune, located: locateBaziFortune(chart, fortune, anchorTs, rules) };
  };
  const first = getFortune(charts.person1, data.input.person1.gender);
  const second = getFortune(charts.person2, data.input.person2.gender);
  if (!first || !second) return unavailable('【双方当前大运与目标流年参考】\n基准日期：' + refDateStr + '。基准时刻在双方共同覆盖的岁运范围外，不作同步推演。');
  const windows = synastryCivilWindows(scope);
  const targetYears = windows ? [...new Set(windows.flatMap(window => yearsInBaziWindow(window, rules)))]
    : annualYearsForCivilScope(scope, first.located.flowYear);
  const annual = targetYears.flatMap(year => synastryYearIntervals(year, first.fortune, second.fortune, rules))
    .flatMap(period => withinSynastryWindows(period, windows))
    .map(period => ({ ...period, span: formatBeijingInterval(period) }));
  const fmtSide = (id: PersonId) => {
    const chart = charts[id]!;
    const { fortune, located } = id === 'person1' ? first : second;
    const fav = new Set(chart.usefulGod.favorableWuxing);
    const unfav = new Set(chart.usefulGod.unfavorableWuxing);
    const senseTag = (stemEl: string, branchEl: string) => {
      const s = fav.has(stemEl) ? '喜' : unfav.has(stemEl) ? '忌' : '平';
      const b = fav.has(branchEl) ? '喜' : unfav.has(branchEl) ? '忌' : '平';
      return `${s}${stemEl}/${b}${branchEl}`;
    };
    const curCycle = located.cycle;
    const cycleSpan = curCycle
      ? `第${curCycle.index + 1}步，北京时间${formatCivilDateTime(chinaParts(curCycle.startTimestamp))}至${formatCivilDateTime(chinaParts(curCycle.endTimestamp))}（终点不含）`
      : '';
    const transitions = baziCycleTransitions(fortune.cycles, annual).map(({ previous, current }) => {
      const d = chinaParts(current.startTimestamp);
      return `北京${formatCivilDateTime(d)} ${previous.ganZhi}→${current.ganZhi}`;
    });
    const transitionText = transitions.length ? `；交脱：${transitions.join('、')}` : '';
    const cycleBranches = new Set([...positions.map((pos) => chart.pillars[pos].zhi), ...(curCycle ? [curCycle.pillar.zhi] : [])]);
    const cycleAvoidFormedEl = curCycle
      ? branchFormationGroups.find((g) => {
          const ms = [...g.members];
          return unfav.has(g.element) && ms.includes(curCycle.pillar.zhi) && !ms.every((m) => positions.some((p) => chart.pillars[p].zhi === m)) && ms.every((m) => cycleBranches.has(m));
        })?.element
      : undefined;
    const cycleSense = curCycle
      ? (() => {
          if (cycleAvoidFormedEl && fav.has(curCycle.pillar.branchElement)) {
            const sTag = fav.has(curCycle.pillar.stemElement) ? `喜${curCycle.pillar.stemElement}` : unfav.has(curCycle.pillar.stemElement) ? `忌${curCycle.pillar.stemElement}` : `平${curCycle.pillar.stemElement}`;
            return `${sTag}/支${curCycle.pillar.branchElement}(合忌${cycleAvoidFormedEl})`;
          }
          return senseTag(curCycle.pillar.stemElement, curCycle.pillar.branchElement);
        })()
      : '';
    const cycleText = curCycle
      ? `当前大运${curCycle.ganZhi}(${formatDecadalAge(fortune.startAge)}起运，${cycleSpan}，${cycleSense})`
      : '童限';
    const natalBranches = new Set(positions.map((pos) => chart.pillars[pos].zhi));
    const yearsSummary = annual.map(({ year: y, startTimestamp, span }) => {
      const gz = getYearSixtyCycle(y);
      const yp = buildPillarFact(gz, chart.pillars.day.gan, false, rules.earthRule);
      const dayHits = comparePillars(yp, chart.pillars.day)
        .filter((r) => ['fuyin', 'tiankediChong', 'liuchong', 'tianchong', 'liuhe', 'tianhe'].includes(r.kind))
        .map((r) => `${r.name}日柱`);
      const natalStemHits = (['year', 'month', 'hour'] as const).flatMap((pos) => {
        const posLabel = pos === 'year' ? '年干' : pos === 'month' ? '月干' : '时干';
        return comparePillars(yp, chart.pillars[pos])
          .filter((r) => r.kind === 'tianhe' || r.kind === 'tianchong')
          .map((r) => `${r.kind === 'tianhe' ? '合' : '冲'}${posLabel}${chart.pillars[pos].gan}`);
      });
      const yCycle = cycleAt(fortune.cycles, startTimestamp);
      const cycleHits = yCycle
        ? [
            ...(curCycle && yCycle.ganZhi !== curCycle.ganZhi
              ? [`转入大运${yCycle.ganZhi}(${senseTag(yCycle.pillar.stemElement, yCycle.pillar.branchElement)})`]
              : []),
            ...comparePillars(yp, yCycle.pillar)
              .filter((r) => ['fuyin', 'tiankediChong', 'liuchong', 'tianchong', 'tianhe'].includes(r.kind))
              .map((r) => `${r.name}大运${yCycle.ganZhi}`),
          ]
        : [];
      const natalWithCycle = new Set([...natalBranches, ...(yCycle ? [yCycle.pillar.zhi] : [])]);
      const cycleFormHits = yCycle
        ? branchFormationGroups
            .filter((g) => {
              const ms = [...g.members];
              return !ms.includes(yp.zhi) && ms.includes(yCycle.pillar.zhi) && !ms.every((b) => natalBranches.has(b)) && ms.every((b) => natalWithCycle.has(b));
            })
            .map((g) => `合大运${yCycle.ganZhi}成${g.members}${g.name}${fav.has(g.element) ? '喜' : unfav.has(g.element) ? '忌' : ''}${g.element}`)
        : [];
      const combinedBranches = new Set([...natalBranches, yp.zhi, ...(yCycle ? [yCycle.pillar.zhi] : [])]);
      const formHits = branchFormationGroups
        .filter((g) => {
          const ms = [...g.members];
          return ms.includes(yp.zhi) && !ms.every((b) => natalBranches.has(b)) && ms.every((b) => combinedBranches.has(b));
        })
        .map((g) => `${g.members}${g.name}${fav.has(g.element) ? '喜' : unfav.has(g.element) ? '忌' : ''}${g.element}`);
      const notes = [`透${yp.tenGod}`, senseTag(yp.stemElement, yp.branchElement), ...dayHits, ...natalStemHits, ...cycleHits, ...formHits, ...cycleFormHits].join('·');
      return `${y}${gz}${span}(${yCycle ? yCycle.ganZhi + '运' : '童限'}·${notes})`;
    }).join('；');
    return `${persons[id]}：${cycleText}${transitionText}；流年：${yearsSummary}`;
  };
  const relationship = resolveSynastryRelationship(data.input.relationship, question);
  const effectiveRel = restrictRomance && ['general', 'marriage', 'inlaws'].includes(relationship) ? 'children' : relationship;
  const qCtx = effectiveRel === 'general' ? parseQuestionContext(question) : undefined;
  const deviatedFromMarriage = Boolean(
    qCtx
    && ['shiye', 'caifu', 'academic', 'health', 'guaishen'].includes(qCtx.inferredTopic)
    && !/(?:婚|恋|感情|桃花|夫妻|伴侣|对象|复合|领证|婚姻)/u.test(question),
  );
  const allowMarriageTrigger = effectiveRel === 'marriage' || (effectiveRel === 'general' && !deviatedFromMarriage);

  const p1Text = fmtSide('person1');
  const p2Text = fmtSide('person2');
  const crossTimingLine = (() => {
    const f1 = first.fortune, f2 = second.fortune;
    const syms: string[] = [];
    const cur1 = first.located.cycle, cur2 = second.located.cycle;
    for (const [owner, cycle, otherName, otherDay] of [
      [persons.person1, cur1, persons.person2, charts.person2!.pillars.day] as const,
      [persons.person2, cur2, persons.person1, charts.person1!.pillars.day] as const,
    ]) {
      if (!cycle) continue;
      const hits = comparePillars(cycle.pillar, otherDay)
        .filter((r) => r.kind === 'fuyin' || r.kind === 'tiankediChong' || r.kind === 'liuchong')
        .map((r) => r.name);
      if (hits.length) {
        syms.push(`${owner}大运${cycle.ganZhi}${hits.join('/')}${otherName}日柱${otherDay.ganZhi}`);
      }
    }
    const gonghe = compatibility.spousePalaceDeep.gonghe;
    const archedEl = gonghe?.element;
    const missingBr = gonghe?.missingBranch;
    for (const { year: y, startTimestamp, span } of annual) {
      const yGz = getYearSixtyCycle(y);
      const yBr = yGz[1]!;
      const yp1 = buildPillarFact(yGz, charts.person1!.pillars.day.gan, false, rules.earthRule);
      const yp2 = buildPillarFact(yGz, charts.person2!.pillars.day.gan, false, rules.earthRule);
      const c1 = cycleAt(f1.cycles, startTimestamp);
      const c2 = cycleAt(f2.cycles, startTimestamp);
      const yrCrossNotes: string[] = [];
      const crossHitsFor = (owner: string, cycle: typeof cur1 | undefined, otherName: string, otherChart: NonNullable<typeof charts.person1>) => {
        if (!cycle) return;
        for (const pos of ['day', 'month', 'year', 'hour'] as const) {
          const hits = comparePillars(cycle.pillar, otherChart.pillars[pos])
            .filter((r) => r.kind === 'tiankediChong' || r.kind === 'liuchong' || r.kind === 'fuyin' || r.kind === 'xing')
            .map((r) => r.name);
          if (hits.length && (pos === 'day' || pos === 'month' || hits.some((h) => h === '天克地冲' || h === '伏吟'))) {
            yrCrossNotes.push(`${owner}大运${cycle.ganZhi}${hits.join('/')}${otherName}${labels[pos]}${otherChart.pillars[pos].ganZhi}`);
          }
        }
      };
      crossHitsFor(persons.person1, c1, persons.person2, charts.person2!);
      crossHitsFor(persons.person2, c2, persons.person1, charts.person1!);
      if (c1 && c2) {
        const ccHits = comparePillars(c1.pillar, c2.pillar)
          .filter((r) => r.kind === 'tiankediChong' || r.kind === 'liuchong' || r.kind === 'fuyin')
          .map((r) => r.name);
        if (ccHits.length) {
          yrCrossNotes.push(`双大运${c1.ganZhi}×${c2.ganZhi}${ccHits.join('/')}`);
        }
      }
      const collectStemSync = (pName: string, pChart: NonNullable<typeof charts.person1>) =>
        (['year', 'month', 'day', 'hour'] as const).flatMap((pos) => {
          if (!isStemHe(yp1.gan, pChart.pillars[pos].gan)) return [];
          const pLabel = pos === 'year' ? '年' : pos === 'month' ? '月' : pos === 'day' ? '日' : '时';
          return [`${pName}${pLabel}干${pChart.pillars[pos].gan}`];
        });
      const p1StemSync = collectStemSync(persons.person1, charts.person1!);
      const p2StemSync = collectStemSync(persons.person2, charts.person2!);
      if (p1StemSync.length && p2StemSync.length) {
        yrCrossNotes.push(`流年干${yp1.gan}同合双盘（${p1StemSync.join('、')}×${p2StemSync.join('、')}）`);
      }
      if (archedEl && missingBr) {
        const hits1 = c1?.pillar.zhi === missingBr || yBr === missingBr;
        const hits2 = c2?.pillar.zhi === missingBr || yBr === missingBr;
        if (hits1 || hits2) {
          const fillers = [
            c1?.pillar.zhi === missingBr ? `${persons.person1}大运${c1.ganZhi}` : '',
            c2?.pillar.zhi === missingBr ? `${persons.person2}大运${c2.ganZhi}` : '',
            yBr === missingBr ? `流年${yGz}` : '',
          ].filter(Boolean).join('、');
          const p1Unfav = (charts.person1!.usefulGod.unfavorableWuxing ?? []).includes(archedEl);
          const p2Unfav = (charts.person2!.usefulGod.unfavorableWuxing ?? []).includes(archedEl);
          const elTone = p1Unfav && p2Unfav ? `双方忌${archedEl}` : p1Unfav ? `${persons.person1}忌${archedEl}` : p2Unfav ? `${persons.person2}忌${archedEl}` : archedEl;
          const fuyin1 = yGz === charts.person1!.pillars.day.ganZhi ? `且${persons.person1}逢日柱${yGz}伏吟` : '';
          const fuyin2 = yGz === charts.person2!.pillars.day.ganZhi ? `且${persons.person2}逢日柱${yGz}伏吟` : '';
          yrCrossNotes.push(`${fillers}填实双方日支暗拱「${elTone}」${fuyin1}${fuyin2}`);
        }
      }
      const t1 = synastryYearSignals(yp1, c1, charts.person1!, data.input.person1.gender);
      const t2 = synastryYearSignals(yp2, c2, charts.person2!, data.input.person2.gender);
      const { resonanceWindow } = synastryYearWindow(t1, t2);
      if (resonanceWindow === '同步冲克高压') {
        yrCrossNotes.unshift('同步冲克高压（双方同见日柱冲刑或流年忌神）');
      } else if (allowMarriageTrigger && resonanceWindow) {
        const pair = [t1, t2].map((item, index) => `${index ? persons.person2 : persons.person1}日柱${item.evidence.spousePalaceRelations.join('/') || '无直接合冲刑害'}`);
        yrCrossNotes.unshift(`${resonanceWindow}（${pair.join('、')}）`);
      }
      yrCrossNotes.push(...collectRelationshipYearSignals(effectiveRel, yBr, charts.person1!, charts.person2!, yp1, yp2, rules, persons));
      if (yrCrossNotes.length) {
        syms.push(`${y}${yGz}年${span}：${[...new Set(yrCrossNotes)].join('；')}`);
      }
    }
    return syms.length ? `\n跨盘岁运联动：${syms.join('；')}。` : '';
  })();
  const omitted = targetYears.filter(year => !annual.some(row => row.year === year));
  const limits = omitted.length ? `；${omitted.join('/')} 年无共同岁运区间，略去` : '';
  const periodNote = windows ? `${scope.calendarPeriods?.note ?? ''}按题中日期窗截取实际岁运，仅论大运及流年。${synastryCoverage(windows, annual)}` : '';
  return { hasTiming: true, text: `【双方当前大运与目标流年参考】\n基准日期：${refDateStr}。按双方有效流年及交运分段（北京时，含起不含止）${limits}。${periodNote}\n${p1Text}\n${p2Text}${crossTimingLine}` };
}
