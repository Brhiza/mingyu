import catalog from './ziwei/data/independent-ziwei-synastry-catalog.json';
import { bulletList, formatSections, substituteSynastryNames } from './shared/declarative';
import { selectZiweiClassicsForPalaces } from './ziwei';
import { formatNatalFlying, formatScopeMutagens } from './ziwei-flying';
import { formatCrossFlying, locateCrossFlying } from './ziwei-cross-flying';
import { dedupeExcerpts, formatClassicExcerpts, selectZiweiClassics } from './classics/index';
import { buildMethodSituationDigest } from './situation-digest';
import type {
  ZiweiSynastryData,
  ZiweiSynastryFact,
  ZiweiSynastryFlyingBalance,
  ZiweiSynastryPersonHoroscope,
  ZiweiSynastryPersonId,
  ZiweiSynastryPromptOptions,
} from './ziwei-synastry';

const roles = catalog.roles;
const schools = catalog.schools;

const periodName = (period: ZiweiSynastryPersonHoroscope['decadalPeriod']) =>
  period.kind === 'childhood' ? '童限' : '大限';
const periodLabel = (period: ZiweiSynastryPersonHoroscope['decadalPeriod']) =>
  `${periodName(period)}（${period.range.join('–')}岁）`;

export function formatZiweiSynastryFlyingBalance(
  balance: ZiweiSynastryFlyingBalance,
  people: Record<ZiweiSynastryPersonId, string>,
  options?: { compact?: boolean },
): string {
  const replaceNames = (text: string) => substituteSynastryNames(text, people);
  const luLine = `互禄与飞禄牵引方向：${replaceNames(balance.luPattern)}；${people.person1}→${people.person2}：${balance.p1ToP2Lu.slice(0, 4).join('、') || catalog.prompt.noCoreLu}；${people.person2}→${people.person1}：${balance.p2ToP1Lu.slice(0, 4).join('、') || catalog.prompt.noCoreLu}。`;

  const formatSideJi = (source: ZiweiSynastryPersonId, target: ZiweiSynastryPersonId, limit = 5) => {
    const from = people[source];
    const to = people[target];
    const list = balance.jiModulations.filter((item) => item.direction === `${source}->${target}`);
    if (options?.compact && list.length) {
      const grouped = new Map<string, { sources: string[]; relief: string[]; aggr: string[]; status: string }>();
      for (const item of list.slice(0, limit)) {
        const key = `${to}${item.targetPalace}${item.targetBody ? '(身)' : ''}(${item.targetBranch})`;
        const entry = grouped.get(key) ?? { sources: [], relief: [], aggr: [], status: item.status };
        entry.sources.push(`${item.sourcePalace}${item.sourceType}(${item.star})`);
        for (const r of item.reliefFactors.slice(0, 3)) if (!entry.relief.includes(r)) entry.relief.push(r);
        for (const a of (item.aggravationFactors ?? []).slice(0, 2)) if (!entry.aggr.includes(a)) entry.aggr.push(a);
        grouped.set(key, entry);
      }
      const items = [...grouped.entries()].map(([targetKey, g]) => {
        const aggr = g.aggr.length ? `｜叠险：${g.aggr.join('、')}` : '';
        const relief = g.relief.join('、') || catalog.prompt.noRelief;
        return `${from}${g.sources.join('/')}→${targetKey}［${g.status}：${relief}${aggr}］`;
      });
      if (list.length > limit) items.push(`${from}侧另有 ${list.length - limit} 项飞忌`);
      return items;
    }
    const shown = list.slice(0, limit).map(({
      sourcePalace, sourceType, star, targetPalace, targetBody, targetBranch,
      status, reliefFactors, aggravationFactors,
    }) => {
      const aggr = aggravationFactors?.length ? `｜叠险：${aggravationFactors.slice(0, 3).join('、')}` : '';
      const relief = reliefFactors.slice(0, 4).join('、') || catalog.prompt.noRelief;
      return `${from}${sourcePalace}${sourceType}(${star})→${to}${targetPalace}${targetBody ? '(身)' : ''}(${targetBranch})［${status}：${relief}${aggr}］`;
    });
    if (list.length > limit) shown.push(`${from}侧另有 ${list.length - limit} 项飞忌`);
    return shown;
  };
  const ji = [...formatSideJi('person1', 'person2'), ...formatSideJi('person2', 'person1')];
  return bulletList([
    luLine,
    `飞忌冲击与缓解制衡：${ji.join('；') || catalog.prompt.noJi}。`,
    `核心宫位叠合：${balance.coreOverlays.slice(0, 6).map(replaceNames).join('；') || '无'}。`,
  ]).join('\n');
}

export function renderZiweiSynastryPrompt(
  data: ZiweiSynastryData,
  question: string,
  options?: ZiweiSynastryPromptOptions,
) {
  const people = { person1: data.input.person1.name ?? '第一人', person2: data.input.person2.name ?? '第二人' };
  const isFull = options?.detailMode === 'full';
  const focusPalaceNames = new Set(['命宫', '身宫', '夫妻', '官禄', '财帛', '福德', '迁移']);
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
    ? `${people.person1}：命宫${selected.natal.person1.soulBranch}、身宫${selected.natal.person1.bodyBranch}、命主${selected.natal.person1.soul}、身主${selected.natal.person1.body}、${selected.natal.person1.fiveElementsClass}；${people.person2}：命宫${selected.natal.person2.soulBranch}、身宫${selected.natal.person2.bodyBranch}、命主${selected.natal.person2.soul}、身主${selected.natal.person2.body}、${selected.natal.person2.fiveElementsClass}。`
    : '';
  const selectNatalFlying = (palaces: NonNullable<typeof selected>['natal']['person1']['palaces']) =>
    isFull || options?.schools?.includes('feixing')
      ? palaces
      : palaces.filter((p) => focusPalaceNames.has(p.name) || p.isBodyPalace);
  const chosen = selected
    ? `【所选双盘】\n候选索引 ${selected.person1Index ?? '精确'} / ${selected.person2Index ?? '精确'}；若为时段候选，仅代表各自所选时段。\n${chosenHeader}\n【同支宫位】\n${selected.evidence.overlays.filter((item) => item.sourcePerson === 'person1').map(factText).join('\n')}\n【跨盘生年四化】\n${selected.evidence.crossMutagens.map(factText).join('\n') || '未形成可定位的跨盘四化。'}\n【${isFull || options?.schools?.includes('feixing') ? '双方各自本命宫干四化' : '双方重点宫干四化'}】\n${people.person1}：\n${formatNatalFlying(selectNatalFlying(selected.natal.person1.palaces))}\n${people.person2}：\n${formatNatalFlying(selectNatalFlying(selected.natal.person2.palaces))}\n【定位缺口】\n${selected.evidence.gaps.map(factText).join('\n') || '未见缺口。'}`
    : '';
  const crossFlying = options?.schools?.includes('feixing')
    ? selected
      ? `【宫干化星跨盘定位】\n按来源宫干四化表，在对方本命盘查找同名星曜；不判断跨盘自化，也不计算运限。\n${formatCrossFlying(selected.evidence.crossFlying ?? locateCrossFlying(selected.natal.person1, selected.natal.person2), people)}`
      : '【宫干化星跨盘定位】\n尚未选定双方出生候选；全部候选比较不汇总此项，选定双方候选后可查看。'
    : '';
  const formatHoroscopePerson = (label: string, h: ZiweiSynastryPersonHoroscope) =>
    `${label}（当地 ${h.localDateTime}，UTC${h.timezone >= 0 ? '+' : ''}${h.timezone}）：\n`
    + `  ${periodName(h.decadalPeriod)}：${h.decadal.heavenlyStem}${h.decadal.earthlyBranch}（本命${h.decadal.natalPalace}，${h.decadalPeriod.range.join('–')}岁），四化禄权科忌依序为${h.decadal.mutagen.join('、')}；${formatScopeMutagens(h.decadal.mutagenPlacements)}\n`
    + `  流年：${h.yearly.heavenlyStem}${h.yearly.earthlyBranch}（本命${h.yearly.natalPalace}），四化禄权科忌依序为${h.yearly.mutagen.join('、')}；${formatScopeMutagens(h.yearly.mutagenPlacements)}`;
  const horoscopeText = data.horoscopeComparison
    ? `【运限合参】\n参考时刻 ${data.horoscopeComparison.referenceTime}\n${formatHoroscopePerson(people.person1, data.horoscopeComparison.person1)}\n${formatHoroscopePerson(people.person2, data.horoscopeComparison.person2)}\n${data.horoscopeComparison.limitation}`
    : data.input.referenceTime
      ? '【运限合参】\n尚未选定双方出生候选；全部候选比较不汇总运限合参，选定双方候选后可查看。'
      : '';
  const comparison = data.comparison;
  const factLine = (item: NonNullable<typeof comparison>['common'][number]) =>
    `${factText(item.fact)}（${item.count}/${comparison!.total} 组；示例候选 ${item.example.person1Index ?? '精确'} / ${item.example.person2Index ?? '精确'}）`;
  const variable = comparison && options?.detailMode !== 'full' ? comparison.variable.slice(0, 30) : comparison?.variable;
  const comparing = comparison
    ? `【全部出生候选比较】\n${people.person1} ${comparison.person1Candidates} 段、${people.person2} ${comparison.person2Candidates} 段，共 ${comparison.total} 组。\n每组共同事实：\n${comparison.common.map(factLine).join('\n') || '无'}\n部分组合事实（当前页 ${comparison.variable.length} / 全部 ${comparison.variableTotal} 项，偏移 ${comparison.page.offset}）：\n${variable!.map(factLine).join('\n') || '无'}${comparison.variable.length > variable!.length ? `\n本页另有 ${comparison.variable.length - variable!.length} 项见结构化结果，可用 detailMode=full 列出本页。` : ''}${comparison.page.nextOffset === null ? '' : `\n下一页 comparisonPage.offset=${comparison.page.nextOffset}。`}\n${comparison.limitation}`
    : '';
  const task = roles[data.input.relationship];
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
  const sync = data.annualSync;
  const hasChildhood = sync?.years.some((item) => item.status !== 'no_overlap'
    && [item.person1, item.person2].some(({ decadalPeriod }) => decadalPeriod.kind === 'childhood'));
  const syncText = sync
    ? [
        `【多年${hasChildhood ? '运限' : '大限'}与流年同步（${sync.startYear}–${sync.endYear}）】`,
        ...sync.years.map((item) => {
          if (item.status === 'no_overlap') return `${item.year}年：${item.reason}`;
          const { person1, person2, decadalOverlap, yearlyOverlap } = item;
          const summarize = (person: typeof person1) => `${periodLabel(person.decadalPeriod)}${person.decadal}，流年${person.yearly}，四化${person.yearlyMutagen.join('、')}`;
          const overlap = `${people.person1}${periodName(person1.decadalPeriod)}入${people.person2}本命${decadalOverlap.person1DecadalOnPerson2Palace}，${people.person2}${periodName(person2.decadalPeriod)}入${people.person1}本命${decadalOverlap.person2DecadalOnPerson1Palace}`;
          const yearlyOverlapText = yearlyOverlap.sameBranch
            ? `太岁同临（${yearlyOverlap.yearlyBranch}）：${people.person1}本命${yearlyOverlap.person2YearlyOnPerson1Palace} / ${people.person2}本命${yearlyOverlap.person1YearlyOnPerson2Palace}`
            : `流年互落（${people.person1}${person1.yearly} / ${people.person2}${person2.yearly}）：${people.person2}流年入${people.person1}本命${yearlyOverlap.person2YearlyOnPerson1Palace} / ${people.person1}流年入${people.person2}本命${yearlyOverlap.person1YearlyOnPerson2Palace}`;
          return `${item.year}年：${people.person1}[${summarize(person1)}]；${people.person2}[${summarize(person2)}]；${[person1, person2].every(({ decadalPeriod }) => decadalPeriod.kind === 'decadal') ? '大限' : '运限'}互落：${overlap}${decadalOverlap.sameDecadalBranch ? '（同支叠合）' : ''}；${yearlyOverlapText}。`;
        }),
        sync.limitation,
      ].join('\n')
    : data.input.syncYears
      ? '【多年运限与流年同步】\n尚未选定双方出生候选；选定双方候选后可查看。'
      : '';
  const flyingBalanceText = selected
    ? `【双向飞化与宫位制衡关系】\n${formatZiweiSynastryFlyingBalance(selected.evidence.flyingBalance, people, { compact: !isFull })}`
    : '';
  const g1 = data.input.person1.gender === 'male' ? '（男）' : data.input.person1.gender === 'female' ? '（女）' : '';
  const g2 = data.input.person2.gender === 'male' ? '（男）' : data.input.person2.gender === 'female' ? '（女）' : '';
  const calendarWarnings = data.limitation
    .split('\n')
    .filter((line) => /香港天文台|历表|相差一天/u.test(line));
  const sections = [
    `【紫微双人合盘】\n${people.person1}${g1}与${people.person2}${g2}；${catalog.prompt.header}`,
    situationLines.length ? `【局势要点】\n${situationLines.join('\n')}` : '',
    calendarWarnings.length ? `【历法差异】\n${calendarWarnings.join('\n')}` : '',
    chosen, flyingBalanceText, crossFlying, horoscopeText, syncText, comparing,
    schoolText ? `【解读口径】\n${schoolText}` : '', classics,
    data.input.relationship !== 'general' ? `【${task.label}重点】\n${task.task}` : '',
    `【问题】\n${question}`,
  ];
  return { text: formatSections(sections.map((body) => ({ lines: [body] }))) };
}
