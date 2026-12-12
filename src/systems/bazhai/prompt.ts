import tables from './data/prompt.json';
import type { z } from 'zod';
import type { bazhaiInput } from '../../schemas/index';
import { formatSchoolGuidance, type SchoolGuidanceEntry } from '../../prompt/prompt-selection';
import { selectBazhaiClassics } from '../classics/fengshui';
import { formatClassicExcerpts } from '../classics/types';
import { evaluateBazhaiSchoolAlgorithms, formatSchoolAlgorithmSection } from '../school-algorithms';
import { buildMethodSituationDigest } from '../situation-digest';
import { mountainAt, mountains, mountainTrigram } from '../compass';
import { bazhaiStarGuidance, guaGroup, selectBazhaiFocusStars, trigramProfiles } from './foundation';
import { buildBazhaiSanYaoLines } from './sanyao-prompt';
import { buildBazhaiTopicFocus } from './topic-focus';
import { stripNegatedClauses, stripQuestionBackground } from '../question-context';
import { formatCivilDate } from '../shared/fixed-offset-time';
import type { BazhaiCalculationData } from '../bazhai';
import { dedupeComparisonsByHouseGua, BED_STAR_RANK, BAD_PRESS_RANK, LUCKY_STAR_RANK, rankBazhaiLuckyEntries, buildBazhaiThreeEssentials } from './three-essentials';

type Input = z.infer<typeof bazhaiInput>;
type Data = BazhaiCalculationData;
const schoolGuidance: Record<'bazhaimingjing' | 'yangzhaisanyao', SchoolGuidanceEntry> = tables.schoolGuidance;

function starPalaceScopes(data: Data) {
  if (!data.housePalaces.length) {
    return data.mingPalaces.map((p) => ({ scope: `${p.year === null ? '指定' : `${p.year}年`}命卦${p.gua}`, items: p.starPalaces }));
  }
  const grouped = new Map<string, { mountains: string[]; houseGua: string; items: Data['housePalaces'][number]['starPalaces'] }>();
  for (const hp of data.housePalaces) {
    const cur = grouped.get(hp.houseGua);
    if (cur) cur.mountains.push(hp.sitMountain);
    else grouped.set(hp.houseGua, { mountains: [hp.sitMountain], houseGua: hp.houseGua, items: hp.starPalaces });
  }
  return [...grouped.values()].map(({ mountains, houseGua, items }) => ({
    scope: mountains.length > 1
      ? `${mountains.join('/')}山${houseGua}宅（同属${houseGua}宅，游年盘面一致）`
      : `${mountains[0]}山${houseGua}宅`,
    items,
  }));
}

function buildBazhaiPatternRelations(data: Data): string {
  const lines: string[] = [];
  const luckyLabels = new Set(['生气', '延年', '天医', '伏位']);

  for (const entry of starPalaceScopes(data)) {
    const luckyStrong = entry.items
      .filter((x) => luckyLabels.has(x.label) && (x.label === '伏位' || x.relation === '宫生星' || x.relation === '星与宫比和'))
      .map((x) => `${x.direction}(${x.label}${x.label === '伏位' ? '·本宫归位' : `·${x.relation}`})`);
    const luckyGenerates = entry.items
      .filter((x) => luckyLabels.has(x.label) && x.label !== '伏位' && x.relation === '星生宫')
      .map((x) => `${x.direction}(${x.label})`);
    const luckyChecked = entry.items
      .filter((x) => luckyLabels.has(x.label) && x.label !== '伏位' && (x.relation === '宫克星' || x.relation === '星克宫'))
      .map((x) => `${x.direction}(${x.label}·${x.relation})`);
    const badChecked = entry.items
      .filter((x) => !luckyLabels.has(x.label) && x.relation === '宫克星')
      .map((x) => `${x.direction}(${x.label}·宫克)`);
    const badDrained = entry.items
      .filter((x) => !luckyLabels.has(x.label) && x.relation === '星生宫')
      .map((x) => `${x.direction}(${x.label}·泄凶)`);
    const badHarming = entry.items
      .filter((x) => !luckyLabels.has(x.label) && x.relation === '星克宫')
      .map((x) => `${x.direction}(${x.label}·伤宫)`);
    const badBoosted = entry.items
      .filter((x) => !luckyLabels.has(x.label) && (x.relation === '宫生星' || x.relation === '星与宫比和'))
      .map((x) => `${x.direction}(${x.label}·增凶)`);
    lines.push(
      `${entry.scope}星宫制衡：吉星得势（${luckyStrong.join('、') || '无'}）；吉星生宫（养宫略泄：${luckyGenerates.join('、') || '无'}）；吉星受克/耗（${luckyChecked.join('、') || '无'}）；凶星受宫克制（${badChecked.join('、') || '无'}）；凶星生宫泄凶（${badDrained.join('、') || '无'}）；凶星克宫伤宫（${badHarming.join('、') || '无'}）；凶星得生比增凶（${badBoosted.join('、') || '无'}）。`,
    );
  }

  for (const item of dedupeComparisonsByHouseGua(data.comparisons)) {
    const bothGood = item.directions
      .filter((d) => d.mingLuck === '吉' && d.houseLuck === '吉')
      .map((d) => `${d.direction}（命${d.ming}/宅${d.house}）`);
    const bothBad = item.directions
      .filter((d) => d.mingLuck === '凶' && d.houseLuck === '凶')
      .map((d) => `${d.direction}（命${d.ming}/宅${d.house}）`);
    const mingGoodHouseBad = item.directions
      .filter((d) => d.mingLuck === '吉' && d.houseLuck === '凶')
      .map((d) => `${d.direction}（命${d.ming}/宅${d.house}）`);
    const houseGoodMingBad = item.directions
      .filter((d) => d.mingLuck === '凶' && d.houseLuck === '吉')
      .map((d) => `${d.direction}（宅${d.house}/命${d.ming}）`);
    const prefix = `命卦${item.mingGua}（${item.mingGroup}）配${item.sitLabel}山${item.houseGua}宅（${item.houseGroup}·${item.match}）`;
    if (item.match === '同组') {
      if (item.mingGua === item.houseGua) {
        const goodDirs = item.directions.filter((d) => d.mingLuck === '吉' && d.houseLuck === '吉').map((d) => d.direction).join('/');
        const badDirs = item.directions.filter((d) => d.mingLuck === '凶' && d.houseLuck === '凶').map((d) => d.direction).join('/');
        lines.push(`${prefix}：命宅同卦，人宅同吉方（${goodDirs}）与人宅同凶压制方（${badDirs}）完全重合，无冲突方。`);
      } else {
        lines.push(`${prefix}：人宅同吉方 ${bothGood.join('、')}；人宅同凶压制方 ${bothBad.join('、')}。`);
      }
    } else {
      lines.push(
        `${prefix}：人吉宅凶冲突方 ${mingGoodHouseBad.join('、')}（仅宜个人床头/书桌朝向，忌作全宅大门纳气）；宅吉人凶冲突方 ${houseGoodMingBad.join('、')}（宜作外局大门/客厅纳气，避作命主主卧）。`,
      );
    }
  }
  return lines.join('\n');
}

function formatBazhaiBirthNote(data: Data): string | undefined {
  if (data.input.person.kind !== 'birth') return data.birth?.rule;
  const p = data.input.person;
  if (p.month === undefined || p.day === undefined) {
    return `出生年份：${p.year}（未提供月日，已保留立春前后双命卦候选）。`;
  }
  const dateText = formatCivilDate({ year: p.year, month: p.month, day: p.day });
  if (data.birth?.status === '已核定') {
    const resolvedYear = data.persons[0]?.year ?? p.year;
    return `出生日期：${dateText}（${resolvedYear === p.year ? '立春后' : '立春前'}，命卦已核定）。`;
  }
  return `出生日期：${dateText}（跨立春交界，保留双候选）。`;
}

export function renderBazhaiPrompt(data: Data, question: string, options?: Input['prompt']) {
  const people = data.mingPalaces.map((person, idx) => `${person.year === null ? '指定命卦' : `命卦年份${person.year}`}：${person.gua}（${data.persons[idx]?.group ?? guaGroup(person.gua)}命）`);
  const starPalaces = starPalaceScopes(data);
  const northRefLabel: Record<string, string> = tables.northRefLabel;
  const trueNorthFlipCandidate = data.measurement?.input.northReference === 'true'
    ? (() => {
        const deg = data.measurement.correctedDegree;
        const curM = mountainAt(deg);
        const curGua = mountainTrigram(curM.mountain);
        const curGroup = guaGroup(curGua);
        const arc = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
        return mountains
          .map((m, idx) => ({ m, idx, dist: Math.max(0, arc(deg, idx * 15) - 7.5), gua: mountainTrigram(m), grp: guaGroup(mountainTrigram(m)), curM, curGua, curGroup, deg }))
          .filter((item) => item.grp !== curGroup && item.dist >= 0 && item.dist <= 10)
          .sort((a, b) => a.dist - b.dist)[0];
      })()
    : undefined;
  const trueNorthHint = data.measurement?.input.northReference === 'true'
    ? (trueNorthFlipCandidate
        ? `（⚠️真北未纠磁偏红线：传统罗盘以磁北为准，当前真北${trueNorthFlipCandidate.deg}°［${trueNorthFlipCandidate.curM.mountain}山${trueNorthFlipCandidate.curGua}宅·${trueNorthFlipCandidate.curGroup}］距邻山「${trueNorthFlipCandidate.m}山${trueNorthFlipCandidate.gua}宅·${trueNorthFlipCandidate.grp}」仅${trueNorthFlipCandidate.dist.toFixed(1)}°；中国常见西偏磁偏角约3°–10°可致罗盘实测跨入${trueNorthFlipCandidate.gua}宅并使东/西四宅全盘翻转，须先按住宅所在地磁偏角折算，远离钢制防盗门框及大件铁磁物，沿建筑主体外墙/梁柱轴线水平复测）`
        : '（传统罗盘以磁北为准，若用真北读数须结合住宅所在地磁偏角折算复核，尤须核对坐山临界度数）')
    : '';
  const stabilityDisplay = data.measurement
    ? (trueNorthFlipCandidate
        ? `未纠磁偏角前属高翻转风险（${data.measurement.stability}仅指未纠偏读数本身；须按住宅所在地磁偏角纠偏并远离钢制门框、沿建筑主体轴线水平复测）`
        : `${data.measurement.stability}（须远离钢制门框与铁磁物，沿建筑主体轴线水平实测复核）`)
    : '';
  const bazhaiWarnings = data.measurement?.warnings.length
    ? `${data.measurement.warnings.map((w) => w.replace(/。+$/u, '')).join('；')}。`
    : '';
  const measurement = data.measurement
    ? `读数${data.measurement.input.degree}°（${data.measurement.reading === 'sit' ? `背靠坐山方位角，对应向首约${((data.measurement.correctedDegree + 180) % 360).toFixed(1)}°` : '大门朝屋内读数'}）；${northRefLabel[String(data.measurement.input.northReference)] ?? `基准${data.measurement.input.northReference}`}${trueNorthHint}；修正后坐山${data.measurement.correctedDegree}°；误差±${data.measurement.input.uncertaintyDegrees}°；${stabilityDisplay.replace(/。+$/u, '')}。${bazhaiWarnings}`
    : data.houses.length ? '按用户指定坐山。' : '未提供住宅坐山，无法比较命宅。';
  const schools = formatSchoolGuidance(options?.schools, schoolGuidance);
  const bazhaiFocusStars = selectBazhaiFocusStars(data.comparisons, {
    includeMismatchPair: true,
    limit: 4,
    fallback: ['生气', '延年', '天医', '绝命'],
  });
  const classics = options?.includeClassics
    ? formatClassicExcerpts(
        selectBazhaiClassics(bazhaiFocusStars, {
          schools: options?.schools,
          scopeNote: data.comparisons.length ? '命宅对照核心吉凶方位' : '命卦核心吉凶方位',
        }),
        '典籍片段',
        { showEmptyNote: true },
      )
    : '';
  const isIdenticalMingHouse = data.comparisons.length === 1 && data.comparisons[0]!.mingGua === data.comparisons[0]!.houseGua;
  const includeBodyParts = /(?:健康|生病|病|身体|体质|养生|调养|失眠|睡眠|休养|脏腑|康复)/u.test(stripNegatedClauses(stripQuestionBackground(question)));
  const compactKinshipLine = isIdenticalMingHouse
    ? data.mingPalaces.map((person) =>
        person.palaces.map((p) => {
          const prof = trigramProfiles[p.gua];
          return `${p.direction}${p.gua}宫(${prof.familyRole}${includeBodyParts ? `·${prof.bodyParts}` : ''})→${p.label}`;
        }).join('、')
      ).join('｜')
    : '';
  const starGuidanceLines = isIdenticalMingHouse
    ? []
    : data.mingPalaces.flatMap((person) => {
        const scopePrefix = data.mingPalaces.length > 1
          ? `［${person.year === null ? '指定' : `${person.year}年`}命卦${person.gua}］`
          : '';
        return person.palaces.map((p) => {
          const g = bazhaiStarGuidance[p.label];
          const prof = trigramProfiles[p.gua];
          return `${scopePrefix}${p.direction}（${p.gua}宫·${prof.familyRole}${includeBodyParts ? `·${prof.bodyParts}` : ''}）临「${p.label}」：${g.rank}，主${g.domain}。`;
        });
      });
  const threeEssentials = buildBazhaiThreeEssentials(data, question);
  const firstComp = dedupeComparisonsByHouseGua(data.comparisons)[0];
  const firstHouseScope = firstComp ? data.housePalaces.find((h) => h.sitMountain === firstComp.sitMountain) : undefined;
  const firstMingScope = firstComp ? data.mingPalaces.find((m) => m.year === firstComp.year && m.gua === firstComp.mingGua) : undefined;
  const houseLuckyDirs = firstHouseScope ? rankBazhaiLuckyEntries(firstHouseScope.starPalaces, LUCKY_STAR_RANK).map((e) => e.x.direction) : [];
  const mingLuckyDirs = firstMingScope ? rankBazhaiLuckyEntries(firstMingScope.starPalaces, LUCKY_STAR_RANK).map((e) => e.x.direction) : [];
  const sanYaoLines = buildBazhaiSanYaoLines({
    question,
    firstComparison: firstComp,
    houseLuckyDirs,
    mingLuckyDirs,
    bedDir: firstComp?.match === '同组'
      ? (firstHouseScope ? rankBazhaiLuckyEntries(firstHouseScope.starPalaces, BED_STAR_RANK, 'safe-star-first')[0]?.x.direction : undefined)
      : mingLuckyDirs[0],
    stoveDir: firstHouseScope?.starPalaces.find((x) => x.label in BAD_PRESS_RANK && x.direction !== '西北' && x.direction !== '西')?.direction
      ?? firstHouseScope?.starPalaces.find((x) => x.label in BAD_PRESS_RANK)?.direction,
    fallbackGua: data.housePalaces[0]?.houseGua ?? data.mingPalaces[0]?.gua,
  });
  const digestLines = buildMethodSituationDigest('bazhai', data, question);
  const hasHouses = data.houses.length > 0;
  const headerLines = [formatBazhaiBirthNote(data), ...people, hasHouses ? '' : '住宅方向：未提供，仅列个人命卦与八方对照。'].filter(Boolean);
  const houseLabels = (() => {
    const byGua = new Map<string, string[]>();
    for (const h of data.houses) {
      const list = byGua.get(h.houseGua) ?? [];
      list.push(`${h.sitMountain}山${h.facingMountain}向`);
      byGua.set(h.houseGua, list);
    }
    return [...byGua.entries()].map(([gua, pairs]) => `${pairs.join('／')}（同属${gua}宅）`).join('；');
  })();
  const text = [`【八宅】\n${headerLines.join('\n')}`,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    hasHouses ? `【住宅测量】\n${measurement}\n${houseLabels}` : '',
    `【星宫生克】\n以下按${isIdenticalMingHouse ? '命宅同卦共用' : data.housePalaces.length ? '宅卦' : '命卦'}游年计八方星宫生克：\n${starPalaces.map((p) => `${p.scope}：${p.items.map((x) => `${x.direction}${x.gua}宫${x.palaceElement}，${x.label}${x.star}${x.starElement}，${x.label === '伏位' ? (x.relation === '星生宫' ? `${x.star}${x.starElement}顺生本宫${x.palaceElement}，随本宫火气归位纯气，不作木泄论` : x.relation === '星克宫' ? '随本宫土气归位纯气，不作木克论' : x.relation === '宫克星' ? '名虽木克实作本宫归位纯气' : x.relation === '宫生星' ? '随本宫水气归位纯气，不作水泄论' : x.relation) : x.relation}`).join('；')}`).join('\n')}`,
    `【八方六亲归宫与门主灶布局指引】\n${isIdenticalMingHouse ? `命宅同卦（同属${data.comparisons[0]!.mingGua}卦），八方六亲归宫：${compactKinshipLine}。\n门主灶核心裁定如下：` : '以下按命卦游年列八方六亲归宫与布局指引：'}\n${starGuidanceLines.join('\n')}${starGuidanceLines.length && threeEssentials.length ? '\n' : ''}${[...threeEssentials, ...sanYaoLines].join('\n')}`,
    `【方位格局与理气制衡关系】\n${buildBazhaiPatternRelations(data)}`,
    buildBazhaiTopicFocus(data, question),
    formatSchoolAlgorithmSection(evaluateBazhaiSchoolAlgorithms(data, options?.schools)),
    schools,
    classics,
    `【问题】\n${question}`].filter(Boolean).join('\n\n');
  return { text };
}

export { buildBazhaiThreeEssentials } from './three-essentials';
