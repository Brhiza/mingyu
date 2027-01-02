import { formatCappedList } from './shared/list-format';
import { natalSchoolEvidence } from './shared/natal-school-evidence';
import { promptSynastryNames } from '../prompt/prompt-question';
import { evaluateZiweiSchoolAlgorithms } from './school-algorithms/ziwei';
import { formatZiweiDstWarning, formatZiweiRulesSummary } from './ziwei/rule-summary';
import { resolveZiweiRules } from './defaults';
import catalog from './ziwei/data/independent-ziwei-synastry-catalog.json';
import { alternateDstClock, previousShichenLongitude, shichenBoundaryMinutes } from './shared/natal-boundary';
import { dedupeExcerpts, formatClassicExcerpts } from './classics/types';
import { selectZiweiClassics } from './classics/ziwei';
import { bulletList, formatSections, substituteSynastryNames } from './shared/declarative';
import { formatZiweiWindow } from './ziwei/window';
import { parseIsoTimestamp } from './shared/civil-time';
import { parseQuestionContext } from './question-context';
import { digestZiweiSynastry } from './situation-digest/synastry-ziwei';
import type { DigestRecord } from './situation-digest/types';
import { selectZiweiClassicsForPalaces } from './ziwei';
import { formatCrossFlying, locateCrossFlying } from './ziwei-cross-flying';
import { formatNatalFlying, formatZiweiFocusPalaceSummary } from './ziwei-flying';
import { timeIndex, readNatalAstrolabe } from './ziwei/horoscope-range';
import { hourBranchIndex } from './shared/shichen';
import { normalizeZiweiPalaceName } from './ziwei/index';
import { renderZiweiSynastryAnnualSync, renderZiweiSynastryHoroscopeSection } from './ziwei-synastry-flow';
import {
  buildZiweiSynastryRelationshipBlock,
  isMinorZiweiSynastryCase,
  resolveEffectiveZiweiSynastryRelationship,
} from './ziwei-synastry-topic';
import { sanitizeMinorRomanceWording } from './minor-guard';
import { scoreZiweiSynastry, summarizeQuanKeCrossBalance } from './ziwei-synastry-balance';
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
  options?: { compact?: boolean; extraOverlays?: readonly string[]; crossFlying?: ReturnType<typeof locateCrossFlying> },
): string {
  const replaceNames = (text: string) => substituteSynastryNames(text, people);
  const scoreLine = scoreZiweiSynastry(balance).summary;
  const quanKe = options?.crossFlying ? summarizeQuanKeCrossBalance(options.crossFlying, balance.relationship) : undefined;
  const quanKeLine = quanKe && (quanKe.p1ToP2Count > 0 || quanKe.p2ToP1Count > 0)
    ? `权/科助力项（只读辅助，不计入上方分值）：${people.person1}→${people.person2} ${quanKe.p1ToP2Count}路[${quanKe.p1ToP2Summary.join('、') || '无'}] ｜ ${people.person2}→${people.person1} ${quanKe.p2ToP1Count}路[${quanKe.p2ToP1Summary.join('、') || '无'}]`
    : '';
  const luLine = [
    scoreLine,
    quanKeLine,
    `互禄与飞禄牵引方向：${replaceNames(balance.luPattern)}`,
    `  - ${people.person1}→${people.person2}：${formatCappedList(balance.p1ToP2Lu, 6) || catalog.prompt.noCoreLu}`,
    `  - ${people.person2}→${people.person1}：${formatCappedList(balance.p2ToP1Lu, 6) || catalog.prompt.noCoreLu}`,
  ].filter(Boolean).join('\n');

  const formatSideJi = (source: ZiweiSynastryPersonId, target: ZiweiSynastryPersonId, limit = 12) => {
    const from = people[source];
    const to = people[target];
    const list = [...balance.jiModulations.filter((item) => item.direction === `${source}->${target}`)]
      .sort((a, b) => Number(b.status === '叠忌承压') - Number(a.status === '叠忌承压'));
    if (options?.compact && list.length) {
      const grouped = new Map<string, { sources: string[]; jiStars: Set<string>; relief: string[]; aggr: string[]; status: string }>();
      for (const item of list.slice(0, limit)) {
        const displayTargetPalace = item.oppClashTarget ? `${item.targetPalace}［忌冲${item.oppClashTarget}］` : item.targetPalace;
        const key = `${to}${displayTargetPalace}${item.targetBody ? '(身)' : ''}(${item.targetBranch})`;
        const entry = grouped.get(key) ?? { sources: [], jiStars: new Set<string>(), relief: [], aggr: [], status: item.status };
        entry.sources.push(`${item.sourcePalace}${item.sourceType}(${item.star})`);
        entry.jiStars.add(item.star);
        for (const r of item.reliefFactors) if (!entry.relief.includes(r)) entry.relief.push(r);
        for (const a of (item.aggravationFactors ?? [])) if (!entry.aggr.includes(a)) entry.aggr.push(a);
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
        const uniqueAggr = [...new Set(finalAggr)];
        const aggrText = formatCappedList(uniqueAggr, 4, { render: replaceNames });
        const aggr = aggrText ? `｜叠险：${aggrText}` : '';
        const rawRelief = mergeFlyingRelief(g.relief).map((r) => {
          if (r.startsWith('仅同星禄忌交战')) return replaceNames(r);
          const m = /(?:飞禄|化禄)\(([^)]+)\)同宫缓解/.exec(r);
          if (m?.[1] && g.jiStars.has(m[1])) {
            return replaceNames(`${r}（兼与他路${m[1]}忌同星交战，缓冲减力）`);
          }
          return replaceNames(r);
        });
        const relief = formatCappedList(rawRelief, 6) || catalog.prompt.noRelief;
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
      const aggrText = aggravationFactors?.length ? formatCappedList(aggravationFactors, 3, { render: replaceNames }) : '';
      const aggr = aggrText ? `｜叠险：${aggrText}` : '';
      const relief = formatCappedList(mergeFlyingRelief(reliefFactors), 6, { render: replaceNames }) || catalog.prompt.noRelief;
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

export async function renderZiweiSynastryPrompt(
  data: ZiweiSynastryData,
  question: string,
  options?: ZiweiSynastryPromptOptions,
  currentTime?: string,
  flows?: import('./ziwei-synastry-flow').SynastryFlows,
  preparedCrossFlying?: ReturnType<typeof locateCrossFlying>,
) {
  const people = promptSynastryNames(data.input);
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
  const isMinorSyn = isMinorZiweiSynastryCase(data, question, currentTime);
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
      ? `【宫干化星跨盘定位】\n按来源宫干四化表在对方本命盘定位同名星曜，附跨盘互飞闭环、连环转忌、暗合宫与目标宫离心自化标注；不计算运限跨盘飞化。\n${formatCrossFlying(selected.evidence.crossFlying ?? preparedCrossFlying ?? locateCrossFlying(selected.natal.person1, selected.natal.person2), people)}`
      : '【宫干化星跨盘定位】\n尚未选定双方出生候选；全部候选比较不汇总此项，选定双方候选后可查看。'
    : '';
  const crossFlying = suppressRomantic && rawCrossFlying ? sanitizeMinorRomanceWording(rawCrossFlying) : rawCrossFlying;
  const horoscopeText = await renderZiweiSynastryHoroscopeSection(data, people, question, currentTime, flows);
  const comparison = data.comparison;
  const factLine = (item: NonNullable<typeof comparison>['common'][number]) =>
    `${factText(item.fact)}（${item.count}/${comparison!.total} 组；示例候选 ${item.example.person1Index ?? '精确'} / ${item.example.person2Index ?? '精确'}）`;
  const variable = comparison && options?.detailMode !== 'full' ? comparison.variable.slice(0, 30) : comparison?.variable;
  const comparing = comparison
    ? `【全部出生候选比较】\n${people.person1} ${comparison.person1Candidates} 段、${people.person2} ${comparison.person2Candidates} 段，共 ${comparison.total} 组。\n每组共同事实：\n${comparison.common.map(factLine).join('\n') || '无'}\n部分组合事实（当前页 ${comparison.variable.length} / 全部 ${comparison.variableTotal} 项，偏移 ${comparison.page.offset}）：\n${variable!.map(factLine).join('\n') || '无'}${comparison.variable.length > variable!.length ? `\n本页另有 ${comparison.variable.length - variable!.length} 项，展开完整模式可列出本页全部。` : ''}${comparison.page.nextOffset === null ? '' : `\n可传翻页偏移 ${comparison.page.nextOffset} 查看下一页。`}\n${comparison.limitation}`
    : '';
  const taskRel = isMinorSyn && data.input.relationship === 'marriage' ? 'children' : data.input.relationship;
  const task = roles[taskRel];
  const situationLines = digestZiweiSynastry(data as unknown as DigestRecord, parseQuestionContext(question));
  const schoolText = [
    ...(['person1', 'person2'] as const).flatMap(id =>
      data.input[id].rules || options?.schools?.length
        ? [`${people[id]}排盘口径：${formatZiweiRulesSummary(resolveZiweiRules(data.input[id].rules))}。`] : []),
    ...(options?.schools ?? []).map(school => schools[school]),
    ...(selected
      ? natalSchoolEvidence(options?.schools, (['person1', 'person2'] as const).map(id =>
          ({ name: people[id], chart: {
            natal: selected.natal[id],
            reference: data.horoscopeComparison && flows ? { layers: flows[id] } : null,
          } })), evaluateZiweiSchoolAlgorithms)
      : options?.schools?.length ? ['双方时段未全部选定，只比较候选共性，不代取第一盘。'] : []),
  ].join('\n');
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
    ? `【双向飞化与宫位制衡关系】\n${formatZiweiSynastryFlyingBalance(selected.evidence.flyingBalance, people, {
        compact: !isFull,
        extraOverlays: extraMobilityOverlays,
        crossFlying: selected.evidence.crossFlying ?? preparedCrossFlying ?? locateCrossFlying(selected.natal.person1, selected.natal.person2),
      })}`
    : '';
  const flyingBalanceText = suppressRomantic && rawFlyingBalance ? sanitizeMinorRomanceWording(rawFlyingBalance) : rawFlyingBalance;
  const g1 = data.input.person1.gender === 'male' ? '（男）' : data.input.person1.gender === 'female' ? '（女）' : '';
  const g2 = data.input.person2.gender === 'male' ? '（男）' : data.input.person2.gender === 'female' ? '（女）' : '';
  const calendarWarnings = data.limitation
    .split('\n')
    .filter((line) => /香港天文台|历表|相差一天/u.test(line));
  const birthDetail = (id: ZiweiSynastryPersonId) => {
    const ch = data.charts[id];
    const index = data.input[id].candidateIndex;
    const window = 'unknown' in ch && index !== undefined ? ch.unknown.candidates[index] : undefined;
    const birthTime = 'basis' in ch ? ch.basis.localDateTime.replace('T', ' ').slice(0, 16)
      : window ? `当地公历${formatZiweiWindow(window.startTimestamp, window.endTimestamp, window.timezone)}`
      : `当地公历${ch.unknown.source.solarDate}（候选未定）`;
    const cDate = selected ? selected.natal[id].chineseDate : '';
    return `${birthTime}${cDate ? `｜${cDate}` : ''}`;
  };
  const dstWarnings = (['person1', 'person2'] as const).flatMap((id) => {
    const ch = data.charts[id];
    if ('basis' in ch && 'chinaDstWarning' in ch.basis && ch.basis.chinaDstWarning) {
      const base = formatZiweiDstWarning(ch.basis.chinaDstWarning);
      const alternate = !ch.basis.trueSolarCorrection && alternateDstClock(ch.basis.localDateTime);
      let extra = '';
      if (alternate) {
        const { shifted: { hour: shiftedH, minute, second }, adjacent, crosses, timestamp } = alternate;
        const branchNames = ['早子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥', '晚子'] as const;
        const adjIdx = timeIndex(adjacent.hour);
        const adj = readNatalAstrolabe(adjacent, adjIdx, data.input[id].gender, ch.basis.rules, timestamp);
        const sp = adj.palaces.find((pal) => pal.earthlyBranch === adj.earthlyBranchOfSoulPalace);
        const spOpp = sp ? adj.palaces[(sp.index + 6) % 12] : undefined;
        const spStars = sp?.majorStars.map((s) => s.name).join('·')
          || (spOpp?.majorStars.length ? `空借${spOpp.majorStars.map((s) => s.name).join('·')}` : '空宫');
        const cut = crosses ? null : previousShichenLongitude(timestamp, ch.basis.timezone, minute + second / 60);
        const boundaryLonNote = cut ? `约${cut.label}以西折真太阳时即` : '将';
        extra = `\n  （扣夏令时1小时为${String(shiftedH).padStart(2, '0')}:${String(minute).padStart(2, '0')}，${boundaryLonNote}退入${branchNames[adjIdx]}时：命宫${adj.earthlyBranchOfSoulPalace}[${spStars}]、${adj.fiveElementsClass}）`;
      }
      return [`${people[id]}：⚠️ ${base}。${extra}`];
    }
    if ('basis' in ch && data.input[id].birth.clock.kind === 'exact' && !ch.basis.trueSolarCorrection) {
      const cm = ch.basis.correctedLocalDateTime.match(/T(\d{2}):(\d{2})/);
      const hour = cm ? Number(cm[1]) : NaN;
      const minute = cm ? Number(cm[2]) : NaN;
      if (Number.isFinite(hour) && Number.isFinite(minute)) {
        const { distToPrevOdd } = shichenBoundaryMinutes(hour, minute);
        if (distToPrevOdd > 0 && distToPrevOdd <= 75) {
          const branchNames = ['早子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const;
          const prevIdx = (hourBranchIndex(hour) + 11) % 12;
          const dstTs = parseIsoTimestamp(ch.basis.utcDateTime);
          const cut = previousShichenLongitude(dstTs, ch.basis.timezone, distToPrevOdd + Number(ch.basis.correctedLocalDateTime.slice(17, 19)) / 60);
          if (!cut) return [`${people[id]}：未经真太阳时校正，请结合当地经度与日期分界复核时辰。`];
          return [`${people[id]}：未经真太阳时校正（当地 ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}，约${cut.label}以西折真太阳时将退入${branchNames[prevIdx]}时重排命身宫）。`];
        }
      }
    }
    return [];
  });
  const relationshipBlock = buildZiweiSynastryRelationshipBlock(data, question, people, currentTime, preparedCrossFlying);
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
