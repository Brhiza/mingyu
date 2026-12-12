import { inferFortuneScope } from '../router-model/fortune-scope';
import { EARTHLY_BRANCHES, getYearSixtyCycle, isLiuchong, isStemHe } from './ganzhi-foundation';
import { resolveBaziRules } from './defaults';
import { calculateBaziFortune, locateBaziFortune } from './bazi/fortune';
import { annualYearsForCivilScope } from './bazi/fortune-compact';
import { branchFormationGroups, comparePillars, getSpouseTenGods } from './bazi/natal-facts';
import { pillarLabels as labels, pillarPositions as positions } from './bazi/pillar-labels';
import { buildPillarFact } from './bazi/pillars';
import { parseQuestionContext } from './question-context';
import { BEIJING_TIMEZONE_HOURS, formatCivilDate, getCivilDateTimeAtFixedOffset, HOUR_MS, parseIsoTimestamp } from './shared/civil-time';
import { hongluanBranch, SANHE_SHENSHA, tianxiBranch, wenchangBranch } from './shared/shensha-tables';
import { resolveSynastryRelationship, WEALTH_TREASURY_BY_DAY_ELEMENT } from './bazi-synastry-topic';
import type { BaziSynastryData } from './bazi-synastry';

const personIds = ['person1', 'person2'] as const;
type PersonId = typeof personIds[number];
type ExactSynastryChart = NonNullable<BaziSynastryData['charts']['person1']>;
type YearPillarFact = ReturnType<typeof buildPillarFact>;

function romanceStarsAtBranch(natalYearBranch: string, targetBranch: string): string[] {
  const hongluan = hongluanBranch(natalYearBranch) ?? '';
  const tianxi = tianxiBranch(natalYearBranch) ?? '';
  const taohua = SANHE_SHENSHA[natalYearBranch]?.taohua ?? '';
  return [
    targetBranch === hongluan ? '红鸾' : '',
    targetBranch === tianxi ? '天喜' : '',
    targetBranch === taohua ? '桃花' : '',
  ].filter(Boolean);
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
): string[] {
  const notes: string[] = [];
  if (effectiveRel === 'marriage') {
    const r1 = romanceStarsAtBranch(c1.pillars.year.zhi, yBr);
    const r2 = romanceStarsAtBranch(c2.pillars.year.zhi, yBr);
    if (r1.length && r2.length) {
      const shared = (['红鸾', '天喜', '桃花'] as const).filter((s) => r1.includes(s) || r2.includes(s));
      if (shared.length) notes.push(`流年${shared.join('/')}双造同值引动(${yBr})`);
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
    const wc1 = wenchangBranch(c1.pillars.year.gan) === yBr || wenchangBranch(c1.pillars.day.gan) === yBr;
    const wc2 = wenchangBranch(c2.pillars.year.gan) === yBr || wenchangBranch(c2.pillars.day.gan) === yBr;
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
): string {
  const { charts, compatibility } = data;
  if (!compatibility || !charts.person1 || !charts.person2) return '';
  if (compatibility.fortuneComparison || compatibility.annualSync) return '';
  const anchorStr = data.input.referenceTime ?? currentTime;
  const rawAnchorTs = anchorStr ? parseIsoTimestamp(anchorStr) : NaN;
  if (!Number.isFinite(rawAnchorTs)) return '';
  const anchorTs = Math.floor(rawAnchorTs / 1000) * 1000;
  if (charts.person1.candidate || charts.person2.candidate) return '';
  if (!data.input.person1.gender || !data.input.person2.gender) return '';

  const rules = resolveBaziRules(data.input.rules);
  const civil = getCivilDateTimeAtFixedOffset(new Date(anchorTs), BEIJING_TIMEZONE_HOURS);
  const refDateStr = formatCivilDate(civil);
  const scope = inferFortuneScope(question, civil.year, anchorTs);
  const targetYears = annualYearsForCivilScope(scope, civil.year).slice(0, 4);
  const fortuneCache = new Map<PersonId, ReturnType<typeof calculateBaziFortune>>();

  const fmtSide = (id: PersonId) => {
    const chart = charts[id]!;
    if (chart.candidate !== null) return '';
    const exactChart = { ...chart, input: { ...chart.input, clock: chart.input.clock } };
    const gender = data.input[id].gender!;
    const fortune = 'fortune' in chart && chart.fortune
      ? chart.fortune
      : calculateBaziFortune(exactChart, gender, { fortuneRule: rules.fortuneRule, solarTermMode: rules.solarTermMode });
    fortuneCache.set(id, fortune);
    const located = locateBaziFortune(exactChart, fortune, anchorTs, rules);
    const fav = new Set(chart.usefulGod.favorableWuxing);
    const unfav = new Set(chart.usefulGod.unfavorableWuxing);
    const senseTag = (stemEl: string, branchEl: string) => {
      const s = fav.has(stemEl) ? '喜' : unfav.has(stemEl) ? '忌' : '平';
      const b = fav.has(branchEl) ? '喜' : unfav.has(branchEl) ? '忌' : '平';
      return `${s}${stemEl}/${b}${branchEl}`;
    };
    const curCycle = located.cycle;
    const startAgeBase = fortune.startAge.years + (curCycle?.index ?? 0) * 10;
    const endAgeVal = startAgeBase + (fortune.startAge.months >= 6 ? 10 : 9);
    const startAgeNote = fortune.startAge.months ? `·${fortune.startAge.years}岁${fortune.startAge.months}月起运` : '';
    const curAgeRange = curCycle ? `${startAgeBase}-${endAgeVal}岁${startAgeNote}` : '';
    const cycleSpan = curCycle ? `${new Date(curCycle.startTimestamp + BEIJING_TIMEZONE_HOURS * HOUR_MS).getUTCFullYear()}-${new Date(curCycle.endTimestamp + BEIJING_TIMEZONE_HOURS * HOUR_MS).getUTCFullYear()}年` : '';
    const minTs = targetYears.length ? Date.UTC(targetYears[0]!, 0, 1) : 0;
    const maxTs = targetYears.length ? Date.UTC(targetYears.at(-1)!, 11, 31, 23, 59, 59) : 0;
    const transitions: string[] = [];
    for (let i = 1; i < fortune.cycles.length; i++) {
      const c = fortune.cycles[i]!;
      if (targetYears.length && c.startTimestamp >= minTs && c.startTimestamp <= maxTs) {
        const d = new Date(c.startTimestamp + BEIJING_TIMEZONE_HOURS * HOUR_MS);
        transitions.push(`${d.getUTCFullYear()}/${d.getUTCMonth() + 1}月${fortune.cycles[i - 1]!.ganZhi}→${c.ganZhi}`);
      }
    }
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
      ? `当前大运${curCycle.ganZhi}(${curAgeRange}，${cycleSpan}，${cycleSense})`
      : '童限';
    const natalBranches = new Set(positions.map((pos) => chart.pillars[pos].zhi));
    const yearsSummary = targetYears.map((y) => {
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
      const midTs = Date.UTC(y, 5, 15);
      const yCycle = fortune.cycles.find((c) => c.startTimestamp <= midTs && midTs < c.endTimestamp);
      const cycleHits = yCycle
        ? [
            ...(curCycle && yCycle.ganZhi !== curCycle.ganZhi
              ? [`转入大运${yCycle.ganZhi}(${senseTag(yCycle.pillar.stemElement, yCycle.pillar.branchElement)})`]
              : []),
            ...comparePillars(yp, yCycle.pillar)
              .filter((r) => ['fuyin', 'tiankediChong', 'liuchong', 'tianchong', 'tianhe'].includes(r.kind))
              .map((r) => `${r.name}大运${yCycle.ganZhi}`),
            ...(isStemHe(yp.gan, yCycle.pillar.gan) && !comparePillars(yp, yCycle.pillar).some((r) => r.kind === 'tianhe') ? [`合大运${yCycle.ganZhi}`] : []),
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
      return `${y}${gz}(${notes})`;
    }).join('；');
    return `${persons[id]}：${cycleText}${transitionText}；流年：${yearsSummary}`;
  };
  const effectiveRel = resolveSynastryRelationship(data.input.relationship, question);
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
    const f1 = fortuneCache.get('person1');
    const f2 = fortuneCache.get('person2');
    if (!f1 || !f2) return '';
    const syms: string[] = [];
    const cur1 = locateBaziFortune({ ...charts.person1!, input: { ...charts.person1!.input, clock: charts.person1!.input.clock } }, f1, anchorTs, rules).cycle;
    const cur2 = locateBaziFortune({ ...charts.person2!, input: { ...charts.person2!.input, clock: charts.person2!.input.clock } }, f2, anchorTs, rules).cycle;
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
    const archedMatch = !gonghe ? compatibility.spousePalaceDeep.judgment.match(/暗拱([木火土金水])(?:局)?(?:[（(]待([^）)]+)填实)?/) : null;
    const missingMatch = !gonghe ? (compatibility.spousePalaceDeep.judgment.match(/待[^）)\n]*?([子丑寅卯辰巳午未申酉戌亥])填实/)
      ?? compatibility.spousePalaceDeep.judgment.match(/填实([子丑寅卯辰巳午未申酉戌亥])/)) : null;
    const archedEl = gonghe?.element ?? archedMatch?.[1];
    const missingBr = gonghe?.missingBranch ?? missingMatch?.[1];
    for (const y of targetYears) {
      const yGz = getYearSixtyCycle(y);
      const yBr = yGz[1]!;
      const yp1 = buildPillarFact(yGz, charts.person1!.pillars.day.gan, false, rules.earthRule);
      const yp2 = buildPillarFact(yGz, charts.person2!.pillars.day.gan, false, rules.earthRule);
      const midTs = Date.UTC(y, 5, 15);
      const c1 = f1.cycles.find((c) => c.startTimestamp <= midTs && midTs < c.endTimestamp);
      const c2 = f2.cycles.find((c) => c.startTimestamp <= midTs && midTs < c.endTimestamp);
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
      const hasSpouseStar = (gender: 'male' | 'female' | undefined, tenGod: string, mainTenGod?: string) => {
        const targets = getSpouseTenGods(gender);
        return targets.includes(tenGod) || (mainTenGod ? targets.includes(mainTenGod) : false);
      };
      const isSpouseTriggerFor = (
        gender: 'male' | 'female' | undefined,
        cycle: typeof cur1 | undefined,
        natalDay: typeof charts.person1.pillars.day,
        yearPillar: typeof yp1,
      ) => {
        const yStar = hasSpouseStar(gender, yearPillar.tenGod, yearPillar.hiddenStems[0]?.tenGod);
        const cStar = Boolean(cycle && hasSpouseStar(gender, cycle.pillar.tenGod, cycle.pillar.hiddenStems[0]?.tenGod));
        const dayRels = comparePillars(yearPillar, natalDay);
        const dayHarm = dayRels.some((r) => r.kind === 'liuhe' || r.kind === 'tianhe' || r.kind === 'fuyin');
        const dayClash = dayRels.some((r) => r.kind === 'tiankediChong' || r.kind === 'liuchong');
        return {
          marriage: (yStar && (dayHarm || cStar)) || (dayHarm && !dayClash),
          clash: dayClash,
        };
      };
      if (allowMarriageTrigger) {
        const t1 = isSpouseTriggerFor(data.input.person1.gender, c1, charts.person1!.pillars.day, yp1);
        const t2 = isSpouseTriggerFor(data.input.person2.gender, c2, charts.person2!.pillars.day, yp2);
        if (t1.marriage && t2.marriage && !t1.clash && !t2.clash) {
          yrCrossNotes.push('同步动婚引动（双造同引配偶星或合动夫妻宫）');
        } else if (t1.clash && t2.clash) {
          yrCrossNotes.push('同步冲克共振（双造日柱同见流年冲克）');
        }
      } else {
        const dayClash1 = comparePillars(yp1, charts.person1!.pillars.day).some((r) => r.kind === 'tiankediChong' || r.kind === 'liuchong');
        const dayClash2 = comparePillars(yp2, charts.person2!.pillars.day).some((r) => r.kind === 'tiankediChong' || r.kind === 'liuchong');
        if (dayClash1 && dayClash2) {
          yrCrossNotes.push('同步冲克共振（双造日柱同见流年冲克）');
        }
      }
      yrCrossNotes.push(...collectRelationshipYearSignals(effectiveRel, yBr, charts.person1!, charts.person2!, yp1, yp2));
      if (yrCrossNotes.length) {
        syms.push(`${y}${yGz}年：${[...new Set(yrCrossNotes)].slice(0, 4).join('；')}`);
      }
    }
    return syms.length ? `\n跨盘岁运联动：${syms.join('；')}。` : '';
  })();
  return `【双方当前大运与目标流年参考】\n基准日期：${refDateStr}。\n${p1Text}\n${p2Text}${crossTimingLine}`;
}
