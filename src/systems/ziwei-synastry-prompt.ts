import catalog from './ziwei/data/independent-ziwei-synastry-catalog.json';
import { trueSolarTime } from './astronomy/true-solar';
import { dedupeExcerpts, formatClassicExcerpts, selectZiweiClassics } from './classics/index';
import { bulletList, formatSections, substituteSynastryNames } from './shared/declarative';
import { addCivilDays, formatCivilDate, parseIsoTimestamp } from './shared/civil-time';
import { buildMethodSituationDigest } from './situation-digest';
import { selectZiweiClassicsForPalaces } from './ziwei';
import { formatCrossFlying, locateCrossFlying } from './ziwei-cross-flying';
import { formatNatalFlying, formatZiweiFocusPalaceSummary } from './ziwei-flying';
import { readNatalAstrolabe } from './ziwei/horoscope-range';
import { normalizeZiweiPalaceName } from './ziwei/index';
import { renderZiweiSynastryAnnualSync, renderZiweiSynastryHoroscopeSection } from './ziwei-synastry-flow';
import {
  buildZiweiSynastryRelationshipBlock,
  isMinorZiweiSynastryCase,
  resolveEffectiveZiweiSynastryRelationship,
} from './ziwei-synastry-topic';
import { sanitizeMinorRomanceWording } from './minor-guard';
import { scoreZiweiSynastry } from './ziwei-synastry-balance';
import type {
  ZiweiSynastryData,
  ZiweiSynastryFact,
  ZiweiSynastryFlyingBalance,
  ZiweiSynastryPersonId,
  ZiweiSynastryPromptOptions,
} from './ziwei-synastry';

const roles = catalog.roles;
const schools = catalog.schools;

function mergeFlyingRelief(factors: readonly string[]): string[] {
  const merged = new Map<string, { owner: string; palaces: string[]; suffix: string }>();
  const order: string[] = [];
  for (const r of factors) {
    const m = /^(第一人|第二人|对方)(.+?)飞([禄科])(\([^)]+\)同宫缓解(?:（[^）]+）)?)$/.exec(r);
    if (m) {
      const key = `${m[1]}|${m[3]}${m[4]}`;
      let g = merged.get(key);
      if (!g) {
        g = { owner: m[1], palaces: [], suffix: `${m[3]}${m[4]}` };
        merged.set(key, g);
        order.push(`__FLY__${key}`);
      }
      if (!g.palaces.includes(m[2]!)) g.palaces.push(m[2]!);
    } else if (!order.includes(r)) {
      order.push(r);
    }
  }
  return order.map((item) => {
    if (!item.startsWith('__FLY__')) return item;
    const g = merged.get(item.slice(7))!;
    return `${g.owner}${g.palaces.join('/')}飞${g.suffix}`;
  });
}

export function formatZiweiSynastryFlyingBalance(
  balance: ZiweiSynastryFlyingBalance,
  people: Record<ZiweiSynastryPersonId, string>,
  options?: { compact?: boolean; extraOverlays?: readonly string[] },
): string {
  const replaceNames = (text: string) => substituteSynastryNames(text, people);
  const scoreLine = scoreZiweiSynastry(balance).summary;
  const luLine = [
    scoreLine,
    `互禄与飞禄牵引方向：${replaceNames(balance.luPattern)}`,
    `  - ${people.person1}→${people.person2}：${balance.p1ToP2Lu.slice(0, 6).join('、') || catalog.prompt.noCoreLu}`,
    `  - ${people.person2}→${people.person1}：${balance.p2ToP1Lu.slice(0, 6).join('、') || catalog.prompt.noCoreLu}`,
  ].join('\n');

  const formatSideJi = (source: ZiweiSynastryPersonId, target: ZiweiSynastryPersonId, limit = 12) => {
    const from = people[source];
    const to = people[target];
    const list = balance.jiModulations.filter((item) => item.direction === `${source}->${target}`);
    if (options?.compact && list.length) {
      const grouped = new Map<string, { sources: string[]; jiStars: Set<string>; relief: string[]; aggr: string[]; status: string }>();
      for (const item of list.slice(0, limit)) {
        const displayTargetPalace = item.oppClashTarget ? `${item.targetPalace}［忌冲${item.oppClashTarget}］` : item.targetPalace;
        const key = `${to}${displayTargetPalace}${item.targetBody ? '(身)' : ''}(${item.targetBranch})`;
        const entry = grouped.get(key) ?? { sources: [], jiStars: new Set<string>(), relief: [], aggr: [], status: item.status };
        entry.sources.push(`${item.sourcePalace}${item.sourceType}(${item.star})`);
        entry.jiStars.add(item.star);
        for (const r of item.reliefFactors) if (!entry.relief.includes(r)) entry.relief.push(r);
        for (const a of (item.aggravationFactors ?? []).slice(0, 3)) if (!entry.aggr.includes(a)) entry.aggr.push(a);
        grouped.set(key, entry);
      }
      const items = [...grouped.entries()].map(([targetKey, g]) => {
        const hasMultiStack = g.sources.length >= 2;
        const cleanAggr = g.aggr
          .filter((a) => !(hasMultiStack && a.includes('多路化忌同入')))
          .map((a) => a
            .replace(/^同宫(.+?(?:飞禄|本命.+?化禄)\([^)]+\))与忌同星（禄忌交战）$/, '$1禄忌交战')
            .replace(/^同宫.+?(?:飞禄|本命.+?化禄)\(([^)]+)\)与([^忌]+)忌同宫（吉煞交错\/禄忌交战）$/, '同宫禄($1)+$2忌交错')
            .replace(/^同宫.+?化禄（禄忌交战）$/, '同宫禄忌交错'));
        const finalAggr = hasMultiStack ? [`跨盘${g.sources.length}路叠忌`, ...cleanAggr] : cleanAggr;
        const uniqueAggr = [...new Set(finalAggr)].slice(0, 4);
        const aggr = uniqueAggr.length ? `｜叠险：${uniqueAggr.map(replaceNames).join('、')}` : '';
        const rawRelief = mergeFlyingRelief(g.relief).slice(0, 6).map((r) => {
          if (r.startsWith('仅同星禄忌交战')) return replaceNames(r);
          const m = /(?:飞禄|化禄)\(([^)]+)\)同宫缓解/.exec(r);
          if (m?.[1] && g.jiStars.has(m[1])) {
            return replaceNames(`${r}（兼与他路${m[1]}忌同星交战，缓冲减力）`);
          }
          return replaceNames(r);
        });
        const relief = rawRelief.join('、') || catalog.prompt.noRelief;
        return `${from}${g.sources.join('/')}→${targetKey}［${g.status}：${relief}${aggr}］`;
      });
      if (list.length > limit) items.push(`${from}侧另有 ${list.length - limit} 项飞忌`);
      return items;
    }
    const shown = list.slice(0, limit).map(({
      sourcePalace, sourceType, star, targetPalace, oppClashTarget, targetBody, targetBranch,
      status, reliefFactors, aggravationFactors,
    }) => {
      const displayTargetPalace = oppClashTarget ? `${targetPalace}［忌冲${oppClashTarget}］` : targetPalace;
      const aggr = aggravationFactors?.length ? `｜叠险：${aggravationFactors.slice(0, 3).map(replaceNames).join('、')}` : '';
      const relief = mergeFlyingRelief(reliefFactors).slice(0, 6).map(replaceNames).join('、') || catalog.prompt.noRelief;
      return `${from}${sourcePalace}${sourceType}(${star})→${to}${displayTargetPalace}${targetBody ? '(身)' : ''}(${targetBranch})［${status}：${relief}${aggr}］`;
    });
    if (list.length > limit) shown.push(`${from}侧另有 ${list.length - limit} 项飞忌`);
    return shown;
  };
  const ji = [...formatSideJi('person1', 'person2'), ...formatSideJi('person2', 'person1')];
  const jiBlock = ji.length
    ? `飞忌冲击与缓解制衡：\n  注：双盘宫干四化交叉常见多处飞忌，实断重在筛选无解的「叠忌承压」宫位，勿将普通飞忌孤立恐吓。\n${ji.map((item) => `  - ${item}`).join('\n')}`
    : `飞忌冲击与缓解制衡：${catalog.prompt.noJi}。`;
  const extraOverlays = [...new Set((options?.extraOverlays ?? []).map((s) => replaceNames(s).trim()))];
  return bulletList([
    luLine,
    jiBlock,
    ...(extraOverlays.length ? [`核心宫位叠合：\n${extraOverlays.map((o) => `  - ${o}`).join('\n')}`] : []),
  ]).join('\n');
}

function wrapLongFocusLines(summary: string): string {
  return summary
    .split('\n')
    .map((line) => (line.length > 320 ? line.replace(/｜飞\[/, '\n  飞[') : line))
    .join('\n');
}

export function renderZiweiSynastryPrompt(
  data: ZiweiSynastryData,
  question: string,
  options?: ZiweiSynastryPromptOptions,
  currentTime?: string,
) {
  const people = { person1: data.input.person1.name?.trim() || '第一人', person2: data.input.person2.name?.trim() || '第二人' };
  const isFull = options?.detailMode === 'full';
  const factText = (fact: ZiweiSynastryFact) => {
    const from = people[fact.sourcePerson];
    const to = people[fact.targetPerson];
    const body = fact.sourceBody ? (isFull ? '（身宫同宫）' : '(身)') : '';
    const toBody = 'targetBody' in fact && fact.targetBody ? (isFull ? '（身宫同宫）' : '(身)') : '';
    if (fact.kind === 'palace-overlay') {
      return isFull
        ? `${from}${fact.sourcePalace}${body}与${to}${fact.targetPalace}${toBody}同处${fact.earthlyBranch}支；双方主星分别为${fact.sourceMajorStars.join('、') || '无'} / ${fact.targetMajorStars.join('、') || '无'}`
        : `${from}${fact.sourcePalace}${body}↔${to}${fact.targetPalace}${toBody}（${fact.earthlyBranch}）：${fact.sourceMajorStars.join('、') || '空'} / ${fact.targetMajorStars.join('、') || '空'}`;
    }
    if (fact.kind === 'cross-mutagen') return `${from}${fact.sourcePalace}${body}的${fact.star}生年化${fact.mutagen}；同名星在${to}${fact.targetPalace}${toBody}（${fact.targetEarthlyBranch}）`;
    return `${from}${fact.sourcePalace}${body}的${fact.star}化${fact.mutagen}：${fact.reason}${fact.candidatePalaces.length ? `（${fact.candidatePalaces.join('、')}）` : ''}`;
  };
  const selected = data.selected;
  const chosenHeader = selected
    ? `${people.person1}：命宫${selected.natal.person1.soulBranch}、身宫${selected.natal.person1.bodyBranch}、命主${selected.natal.person1.soul}、身主${selected.natal.person1.body}、${selected.natal.person1.fiveElementsClass}。\n${people.person2}：命宫${selected.natal.person2.soulBranch}、身宫${selected.natal.person2.bodyBranch}、命主${selected.natal.person2.soul}、身主${selected.natal.person2.body}、${selected.natal.person2.fiveElementsClass}。`
    : '';
  const fullFlying = isFull || Boolean(options?.schools?.includes('feixing'));
  const effectiveRelationship = resolveEffectiveZiweiSynastryRelationship(data.input.relationship, question);
  const isMinorSyn = isMinorZiweiSynastryCase(data, question);
  const suppressRomantic = isMinorSyn;
  const synastryFocusNames = ['命宫', '身宫', '夫妻', '官禄', '财帛', '福德', '迁移', '田宅'] as const;
  const relKey = suppressRomantic && effectiveRelationship === 'marriage' ? 'children' : effectiveRelationship;
  const relFocusPalaces = (catalog.RELATION_FOCUS_PALACES[relKey] ?? []) as readonly string[];
  const focusNamesFor = (palaces: NonNullable<typeof selected>['natal']['person1']['palaces']) => {
    const names: string[] = [...synastryFocusNames];
    const covered = new Set(names.filter((n) => n !== '身宫').map((n) => normalizeZiweiPalaceName(n === '人际互动位' ? '夫妻' : n)));
    for (const relName of relFocusPalaces) {
      const norm = normalizeZiweiPalaceName(relName);
      if (covered.has(norm)) continue;
      covered.add(norm);
      const matched = palaces.find((p) => normalizeZiweiPalaceName(p.name) === norm);
      names.push(matched ? matched.name : relName === '命' ? '命宫' : relName);
    }
    const orig = palaces.find((p) => p.isOriginalPalace)?.name;
    if (orig && !names.includes(orig)) names.push(orig);
    return names;
  };
  const rawChosen = selected
    ? `【所选双盘】\n${selected.person1Index !== null || selected.person2Index !== null ? `候选索引 ${selected.person1Index ?? '精确'} / ${selected.person2Index ?? '精确'}；若为时段候选，仅代表各自所选时段。\n` : ''}${chosenHeader}\n【同支宫位】\n${selected.evidence.overlays.filter((item) => item.sourcePerson === 'person1').map(factText).join('\n')}\n【跨盘生年四化】\n${selected.evidence.crossMutagens.map(factText).join('\n') || '未形成可定位的跨盘四化。'}\n【${fullFlying ? '双方各自本命宫干四化' : '双方重点宫干四化'}】\n${people.person1}：\n${fullFlying ? formatNatalFlying(selected.natal.person1.palaces) : wrapLongFocusLines(formatZiweiFocusPalaceSummary(selected.natal.person1.palaces, focusNamesFor(selected.natal.person1.palaces)))}\n${people.person2}：\n${fullFlying ? formatNatalFlying(selected.natal.person2.palaces) : wrapLongFocusLines(formatZiweiFocusPalaceSummary(selected.natal.person2.palaces, focusNamesFor(selected.natal.person2.palaces)))}${selected.evidence.gaps.length ? `\n【定位缺口】\n${selected.evidence.gaps.map(factText).join('\n')}` : ''}`
    : '';
  const chosen = suppressRomantic && rawChosen ? sanitizeMinorRomanceWording(rawChosen) : rawChosen;
  const rawCrossFlying = options?.schools?.includes('feixing')
    ? selected
      ? `【宫干化星跨盘定位】\n按来源宫干四化表，在对方本命盘查找同名星曜；不判断跨盘自化，也不计算运限。\n${formatCrossFlying(selected.evidence.crossFlying ?? locateCrossFlying(selected.natal.person1, selected.natal.person2), people)}`
      : '【宫干化星跨盘定位】\n尚未选定双方出生候选；全部候选比较不汇总此项，选定双方候选后可查看。'
    : '';
  const crossFlying = suppressRomantic && rawCrossFlying ? sanitizeMinorRomanceWording(rawCrossFlying) : rawCrossFlying;
  const horoscopeText = renderZiweiSynastryHoroscopeSection(data, people, question, currentTime);
  const comparison = data.comparison;
  const factLine = (item: NonNullable<typeof comparison>['common'][number]) =>
    `${factText(item.fact)}（${item.count}/${comparison!.total} 组；示例候选 ${item.example.person1Index ?? '精确'} / ${item.example.person2Index ?? '精确'}）`;
  const variable = comparison && options?.detailMode !== 'full' ? comparison.variable.slice(0, 30) : comparison?.variable;
  const comparing = comparison
    ? `【全部出生候选比较】\n${people.person1} ${comparison.person1Candidates} 段、${people.person2} ${comparison.person2Candidates} 段，共 ${comparison.total} 组。\n每组共同事实：\n${comparison.common.map(factLine).join('\n') || '无'}\n部分组合事实（当前页 ${comparison.variable.length} / 全部 ${comparison.variableTotal} 项，偏移 ${comparison.page.offset}）：\n${variable!.map(factLine).join('\n') || '无'}${comparison.variable.length > variable!.length ? `\n本页另有 ${comparison.variable.length - variable!.length} 项，展开完整模式可列出本页全部。` : ''}${comparison.page.nextOffset === null ? '' : `\n可传翻页偏移 ${comparison.page.nextOffset} 查看下一页。`}\n${comparison.limitation}`
    : '';
  const taskRel = isMinorSyn && data.input.relationship === 'marriage' ? 'children' : data.input.relationship;
  const task = roles[taskRel];
  const situationLines = buildMethodSituationDigest('ziwei-synastry', data, question);
  const schoolText = options?.schools?.map((school) => schools[school]).join('\n');
  const classics = options?.includeClassics
    ? (() => {
        const excerpts = selected
          ? [
              ...selectZiweiClassicsForPalaces(selected.natal.person1.palaces, {
                schools: options?.schools,
                isUnknownTime: selected.person1Index !== null,
              }),
              ...selectZiweiClassicsForPalaces(selected.natal.person2.palaces, {
                schools: options?.schools,
                isUnknownTime: selected.person2Index !== null,
              }),
            ]
          : [
              ...(['person1', 'person2'] as const).flatMap((id) =>
                'natal' in data.charts[id]
                  ? selectZiweiClassicsForPalaces(data.charts[id].natal.palaces, {
                      schools: options?.schools,
                      isUnknownTime: true,
                    })
                  : [],
              ),
              ...(data.comparison
                ? [...data.comparison.common, ...data.comparison.variable]
                    .map((item) => item.fact)
                    .filter((fact): fact is Extract<ZiweiSynastryFact, { kind: 'palace-overlay' }> => fact.kind === 'palace-overlay')
                    .flatMap((fact) =>
                      selectZiweiClassics(
                        [
                          ...(fact.sourcePalace === '命宫' || fact.sourceBody ? fact.sourceMajorStars : []),
                          ...(fact.targetPalace === '命宫' || fact.targetBody ? fact.targetMajorStars : []),
                        ],
                        4,
                        {
                          hasZiFuSamePalace: false,
                          hasHuoTanSamePalace: false,
                          hasChangQuOrFuBiFocus: false,
                          hasYangTuoJiaJi: false,
                          isUnknownTime: true,
                          schools: options?.schools,
                          topicLabel: task.label,
                        },
                      ),
                    )
                : []),
            ];
        return formatClassicExcerpts(
          dedupeExcerpts(excerpts).slice(0, 8),
          '典籍片段',
          { showEmptyNote: true, emptyNote: catalog.prompt.classicsEmpty },
        );
      })()
    : '';
  const syncText = renderZiweiSynastryAnnualSync(data, people, suppressRomantic);
  const extraMobilityOverlays = !suppressRomantic && selected && data.input.relationship === 'marriage' && /(?:异地|跨城|同城|定居|搬迁|迁居|两地|出差|出海)/u.test(question)
    ? selected.evidence.overlays
        .filter((o) => o.sourcePerson === 'person1' && /(?:迁移|田宅)/u.test(o.sourcePalace + o.targetPalace))
        .map((o) => `${people.person1}${o.sourcePalace}${o.sourceBody ? '(身)' : ''}（${o.sourceMajorStars.join('、') || '空宫'}）叠${people.person2}${o.targetPalace}${o.targetBody ? '(身)' : ''}（${o.targetMajorStars.join('、') || '空宫'}）于${o.earthlyBranch}宫`)
    : [];
  const rawFlyingBalance = selected
    ? `【双向飞化与宫位制衡关系】\n${formatZiweiSynastryFlyingBalance(selected.evidence.flyingBalance, people, { compact: !isFull, extraOverlays: extraMobilityOverlays })}`
    : '';
  const flyingBalanceText = suppressRomantic && rawFlyingBalance ? sanitizeMinorRomanceWording(rawFlyingBalance) : rawFlyingBalance;
  const g1 = data.input.person1.gender === 'male' ? '（男）' : data.input.person1.gender === 'female' ? '（女）' : '';
  const g2 = data.input.person2.gender === 'male' ? '（男）' : data.input.person2.gender === 'female' ? '（女）' : '';
  const calendarWarnings = data.limitation
    .split('\n')
    .filter((line) => /香港天文台|历表|相差一天/u.test(line));
  const birthDetail = (id: ZiweiSynastryPersonId) => {
    const ch = data.charts[id];
    const birthTime = 'basis' in ch ? ch.basis.localDateTime.replace('T', ' ').slice(0, 16) : formatCivilDate(data.input[id].birth);
    const cDate = selected ? selected.natal[id].chineseDate : '';
    return `${birthTime}${cDate ? `｜${cDate}` : ''}`;
  };
  const dstWarnings = (['person1', 'person2'] as const).flatMap((id) => {
    const ch = data.charts[id];
    if ('basis' in ch && 'chinaDstWarning' in ch.basis && ch.basis.chinaDstWarning) {
      const base = ch.basis.chinaDstWarning
        .replace(/，请核对后在出生地选择中国城市.*$/, '')
        .replace(/可能影响时柱、起运或命宫/u, '可能影响出生时辰与命身宫排布');
      const cm = ch.basis.correctedLocalDateTime.match(/T(\d{2}):(\d{2})/);
      const hour = cm ? Number(cm[1]) : NaN;
      const minute = cm ? Number(cm[2]) : NaN;
      const branchIdx = (h: number) => Math.floor(((h + 1) % 24) / 2);
      const shiftedH = (hour + 23) % 24;
      const crosses = Number.isFinite(hour) && branchIdx(hour) !== branchIdx(shiftedH);
      const nearShifted = Number.isFinite(hour) && shiftedH % 2 === 1 && minute <= 20;
      let extra = '';
      if (crosses || nearShifted) {
        const branchNames = ['早子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const;
        const curIdx = branchIdx(hour);
        const adjIdx = crosses ? branchIdx(shiftedH) : (curIdx + 11) % 12;
        const g = (data.input[id].gender === 'male' || data.input[id].gender === 'female') ? data.input[id].gender : 'male';
        const dstTs = 'utcTimestamp' in ch.basis && typeof ch.basis.utcTimestamp === 'number'
          ? ch.basis.utcTimestamp
          : 'utcDateTime' in ch.basis && typeof ch.basis.utcDateTime === 'string'
            ? parseIsoTimestamp(ch.basis.utcDateTime)
            : Date.parse(ch.basis.correctedLocalDateTime);
        let effDate = ch.basis.effectiveDate;
        let effAdjTs = dstTs;
        if ((crosses && hour === 23 && shiftedH === 22 && ch.basis.rules.dayDivide === 'forward') || (hour === 0 && adjIdx === 11)) {
          const m = /^(-?\d+)-(\d{2})-(\d{2})$/u.exec(effDate.trim());
          if (m) {
            const prev = addCivilDays({ year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) }, -1);
            effDate = `${String(prev.year).padStart(4, '0')}-${String(prev.month).padStart(2, '0')}-${String(prev.day).padStart(2, '0')}`;
          }
          effAdjTs -= 3_600_000;
        }
        const adj = readNatalAstrolabe(effDate, adjIdx, g, ch.basis.rules, effAdjTs);
        const sp = adj.palaces.find((pal) => pal.earthlyBranch === adj.earthlyBranchOfSoulPalace);
        const spOpp = sp ? adj.palaces[(sp.index + 6) % 12] : undefined;
        const spStars = sp?.majorStars.map((s) => s.name).join('·')
          || (spOpp?.majorStars.length ? `空借${spOpp.majorStars.map((s) => s.name).join('·')}` : '空宫');
        const eotMin = trueSolarTime(new Date(dstTs), 120).equationOfTimeMinutes;
        const cutLonVal = (ch.basis.timezone * 15 + (0 - minute - eotMin) / 4).toFixed(1);
        const boundaryLonNote = !crosses ? `约东经${cutLonVal}°以西折真太阳时即` : '将';
        extra = `\n  （扣夏令时1小时为${String(shiftedH).padStart(2, '0')}:${String(minute).padStart(2, '0')}，${boundaryLonNote}退入${branchNames[adjIdx]}时：命宫${adj.earthlyBranchOfSoulPalace}[${spStars}]、${adj.fiveElementsClass}）`;
      }
      return [`${people[id]}：⚠️ ${base}。${extra}`];
    }
    if ('basis' in ch && data.input[id].birth.clock.kind === 'exact' && !ch.basis.trueSolarCorrection) {
      const cm = ch.basis.correctedLocalDateTime.match(/T(\d{2}):(\d{2})/);
      const hour = cm ? Number(cm[1]) : NaN;
      const minute = cm ? Number(cm[2]) : NaN;
      if (Number.isFinite(hour) && Number.isFinite(minute)) {
        const totalMin = hour * 60 + minute;
        let distToPrevOdd = Infinity;
        for (let h = 1; h <= 23; h += 2) {
          const d = (totalMin - h * 60 + 1440) % 1440;
          if (d < distToPrevOdd) distToPrevOdd = d;
        }
        if (distToPrevOdd > 0 && distToPrevOdd <= 75) {
          const branchNames = ['早子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const;
          const prevIdx = (Math.floor(((hour + 1) % 24) / 2) + 11) % 12;
          const dstTs = 'utcTimestamp' in ch.basis && typeof ch.basis.utcTimestamp === 'number'
            ? ch.basis.utcTimestamp
            : 'utcDateTime' in ch.basis && typeof ch.basis.utcDateTime === 'string'
              ? parseIsoTimestamp(ch.basis.utcDateTime)
              : Date.parse(ch.basis.correctedLocalDateTime);
          const eotMin = trueSolarTime(new Date(dstTs), 120).equationOfTimeMinutes;
          const westCutLon = (ch.basis.timezone * 15 - (distToPrevOdd + eotMin) / 4).toFixed(1);
          return [`${people[id]}：未经真太阳时校正（当地 ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}，约东经${westCutLon}°以西折真太阳时将退入${branchNames[prevIdx]}时重排命身宫）。`];
        }
      }
    }
    return [];
  });
  const relationshipBlock = buildZiweiSynastryRelationshipBlock(data, question, people);
  const sections = [
    `【紫微双人合盘】\n${people.person1}${g1}与${people.person2}${g2}（${birthDetail('person1')} × ${birthDetail('person2')}）`,
    dstWarnings.length ? `【时辰与夏令时提醒】\n${dstWarnings.join('\n')}` : '',
    situationLines.length ? `【局势要点】\n${situationLines.join('\n')}` : '',
    calendarWarnings.length ? `【历法差异】\n${calendarWarnings.join('\n')}` : '',
    chosen, flyingBalanceText, relationshipBlock, crossFlying, horoscopeText, syncText, comparing,
    schoolText ? `【解读口径】\n${schoolText}` : '', classics,
    taskRel !== 'general' ? `【${task.label}重点】\n${task.task}` : '',
    `【问题】\n${question}`,
  ];
  return { text: formatSections(sections.map((body) => ({ lines: [body] }))) };
}
