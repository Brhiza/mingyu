import { detectFengshuiScenario, type FengshuiScenario } from '../xuankong';
import { stripNegatedClauses, stripQuestionBackground } from '../question-context';
import type { BazhaiCalculationData } from '../bazhai';

type Data = BazhaiCalculationData;

export function dedupeComparisonsByHouseGua(comparisons: Data['comparisons']) {
  const grouped = new Map<string, { mountains: string[]; item: Data['comparisons'][number] }>();
  for (const item of comparisons) {
    const key = `${item.year ?? 'gua'}-${item.mingGua}-${item.houseGua}`;
    const cur = grouped.get(key);
    if (cur) cur.mountains.push(item.sitMountain);
    else grouped.set(key, { mountains: [item.sitMountain], item });
  }
  return [...grouped.values()].map(({ mountains, item }) => ({
    ...item,
    sitLabel: mountains.join('/'),
  }));
}

/** 同宅卦合并坐山，异宅卦和立春换年候选分别评价。 */
export function bazhaiScopes(data: Data) {
  const groups = dedupeComparisonsByHouseGua(data.comparisons);
  if (groups.length) return groups.map(comparison => ({
    comparison,
    house: data.housePalaces.find(h => h.sitMountain === comparison.sitMountain),
    ming: data.mingPalaces.find(m => m.year === comparison.year && m.gua === comparison.mingGua),
    label: groups.length > 1 ? `${comparison.year == null ? '' : comparison.year + '年'}${comparison.mingGua}命·${comparison.sitLabel}山${comparison.houseGua}宅` : '',
  }));
  return data.mingPalaces.map(ming => ({
    comparison: undefined, house: undefined, ming,
    label: data.mingPalaces.length > 1 ? `${ming.year ?? ''}年${ming.gua}命` : '',
  }));
}

export const LUCKY_STAR_RANK: Record<string, number> = { 生气: 4, 延年: 3, 天医: 2, 伏位: 1 };
export const BED_STAR_RANK: Record<string, number> = { 延年: 4, 天医: 3, 伏位: 2, 生气: 1 };
export const BAD_PRESS_RANK: Record<string, number> = { 绝命: 4, 五鬼: 3, 六煞: 2, 祸害: 1 };

const isBadEarthStovePair = (x: Data['housePalaces'][number]['starPalaces'][number]) =>
  x.starElement === '土' && (x.relation === '星与宫比和' || x.relation === '宫生星');

/** 统一按压凶优先级与乾兑/土生凶星回避筛选灶座，供三要素与理论三要复用。 */
export function selectStovePressPool(
  pool: Data['housePalaces'][number]['starPalaces'],
  filterFn: (x: Data['housePalaces'][number]['starPalaces'][number]) => boolean = (x) => x.label in BAD_PRESS_RANK,
) {
  const safePool = pool.filter(filterFn);
  const stoveCleanPool = safePool.filter((x) => x.direction !== '西北' && x.direction !== '西' && !(x.gua === '兑' && x.label === '五鬼') && !isBadEarthStovePair(x));
  const stovePool = stoveCleanPool.length
    ? stoveCleanPool
    : safePool.filter((x) => x.direction !== '西北' && x.direction !== '西' && !(x.gua === '兑' && x.label === '五鬼'));
  const stoveNoQian = stovePool.length ? stovePool : safePool.filter((x) => x.direction !== '西北');
  const stoveBase = stoveNoQian.length ? stoveNoQian : (safePool.length ? safePool : pool);
  const ranked = stoveBase.slice().sort((a, b) => (BAD_PRESS_RANK[b.label] ?? 0) - (BAD_PRESS_RANK[a.label] ?? 0));
  return {
    safePool,
    stoveCleanPool,
    stoveBase,
    ranked,
    qianWarn: stoveBase.some((x) => x.direction === '西北'),
    fireEarthWarn: stoveCleanPool.length === 0 && stoveBase.some((x) => isBadEarthStovePair(x)),
  };
}

export function pickPreferredStoveDir(items: Data['housePalaces'][number]['starPalaces']): string | undefined {
  return selectStovePressPool(items).ranked[0]?.direction;
}

function bazhaiStarStrength(label: string, relation: string) {
  if (label === '伏位') {
    if (relation === '宫克星') return { tier: 2, note: '本宫归位' };
    if (relation === '星生宫' || relation === '星克宫' || relation === '宫生星') return { tier: 2, note: '本宫归位纯气' };
    return { tier: 3, note: relation };
  }
  if (relation === '宫生星' || relation === '星与宫比和') return { tier: 3, note: relation };
  if (relation === '星生宫' || relation === '星克宫') return { tier: 2, note: relation };
  return { tier: 1, note: `${relation}降档` };
}

export function rankBazhaiLuckyEntries(
  items: Data['mingPalaces'][number]['starPalaces'],
  rankMap: Record<string, number> = LUCKY_STAR_RANK,
  prioritizeStarFirst: boolean | 'safe-star-first' = false,
) {
  return items
    .filter((x) => x.label in rankMap)
    .map((x) => ({ x, ...bazhaiStarStrength(x.label, x.relation), rank: rankMap[x.label] ?? 0, formatted: '' }))
    .sort((a, b) => prioritizeStarFirst === true
      ? ((b.rank - a.rank) || (b.tier - a.tier))
      : prioritizeStarFirst === 'safe-star-first'
        ? ((Number(b.tier >= 2) - Number(a.tier >= 2)) || (b.rank - a.rank) || (b.tier - a.tier))
        : ((b.tier - a.tier) || (b.rank - a.rank)))
    .map((entry) => ({ ...entry, formatted: `${entry.x.direction}（${entry.x.label}·${entry.note}）` }));
}

function rankBazhaiLuckyDirs(
  items: Data['mingPalaces'][number]['starPalaces'],
  rankMap: Record<string, number> = LUCKY_STAR_RANK,
  prioritizeStarFirst: boolean | 'safe-star-first' = false,
) {
  return rankBazhaiLuckyEntries(items, rankMap, prioritizeStarFirst).map((e) => e.formatted);
}

function rankBazhaiBadDirs(items: Data['mingPalaces'][number]['starPalaces']) {
  return items
    .filter((x) => x.label in BAD_PRESS_RANK)
    .map((x) => ({
      x,
      rank: BAD_PRESS_RANK[x.label] ?? 0,
      note: x.relation === '宫克星' ? '宫克受制' : (x.relation === '宫生星' || x.relation === '星与宫比和') ? `${x.relation}增凶` : x.relation,
    }))
    .sort((a, b) => b.rank - a.rank)
    .map(({ x, note }) => `${x.direction}（${x.label}·${note}）`);
}

function formatBazhaiScenarioLine(
  items: Data['mingPalaces'][number]['starPalaces'],
  scenario: FengshuiScenario | null,
  scopeLabel: string,
  opts?: { houseItems?: Data['housePalaces'][number]['starPalaces']; roomPick?: string; healthRankMode?: boolean | 'safe-star-first' },
): string {
  if (!scenario) return '';
  const targetByScenario: Record<FengshuiScenario, { title: string; stars: Record<string, number> }> = {
    wealth: { title: '催财/财位', stars: LUCKY_STAR_RANK },
    academic: { title: '书房/学业', stars: { 生气: 4, 伏位: 3, 延年: 2, 天医: 1 } },
    love: { title: '桃花/感情和合', stars: { 延年: 4, 生气: 3, 天医: 2, 伏位: 1 } },
    health: { title: '健康/静养卧房', stars: { 天医: 4, 延年: 3, 伏位: 2, 生气: 1 } },
  };
  const cfg = targetByScenario[scenario];
  const rankMode = scenario === 'health' ? (opts?.healthRankMode ?? false) : true;
  const ranked = rankBazhaiLuckyEntries(items, cfg.stars, rankMode);
  const houseAtTop = opts?.houseItems?.find((h) => h.direction === ranked[0]?.x.direction);
  if (houseAtTop && (houseAtTop.label === '绝命' || houseAtTop.label === '五鬼')) {
    return `场景聚焦（${cfg.title}·桌床朝向优先）：首选朝向 ${ranked[0]!.formatted}（次选 ${ranked[1]!.formatted}）；该方属宅卦${houseAtTop.label}位，宜作个人书桌/床头朝向而非重压全宅大门，实际房间落宫仍以 ${opts?.roomPick ?? ranked[0]!.formatted} 为稳。`;
  }
  return `场景聚焦（${cfg.title}·${scopeLabel}）：首选 ${ranked[0]!.formatted}（次选 ${ranked[1]!.formatted}）。`;
}

/** 按宫星生克强弱排定八宅三要素（大门/主卧/灶位 或 办公入口/工位/财位）精确落位结论（纯渲染期函数）。 */
export function buildBazhaiThreeEssentials(data: Data, question = ''): string[] {
  const scenario = detectFengshuiScenario(question);
  const semanticQuestion = stripNegatedClauses(stripQuestionBackground(question));
  const hasResidentialCue = /住宅|住房|卧室|主卧|睡觉|床头|床位|灶|厨卫|客厅|入户|家人|全家|家宅|家居|居所/u.test(semanticQuestion);
  const hasHomeDesk = hasResidentialCue && /工位|办公桌|书桌|办公/u.test(semanticQuestion);
  const isOfficeScenario = !hasResidentialCue && /办公|公司|工位|办公室|写字楼|商业|商铺|店铺|门店|工作室/u.test(semanticQuestion);
  const deskTag = hasHomeDesk ? '' : '/书桌';
  const bedRankMode = isOfficeScenario ? undefined : 'safe-star-first';
  const groupedComparisons = dedupeComparisonsByHouseGua(data.comparisons);
  const pickStovePressDirs = (pool: Data['housePalaces'][number]['starPalaces'], filterFn: (x: Data['housePalaces'][number]['starPalaces'][number]) => boolean) => {
    const { safePool, ranked: stoveRanked, qianWarn, fireEarthWarn } = selectStovePressPool(pool, filterFn);
    const stoveDirs = rankBazhaiBadDirs(stoveRanked);
    const stoveTopDir = stoveRanked[0]?.direction;
    const bathBestPool = safePool.filter((x) => x.direction !== '西北' && x.label !== '六煞' && x.direction !== stoveTopDir);
    const bathSplitPool = bathBestPool.length
      ? bathBestPool
      : safePool.filter((x) => x.direction !== '西北' && x.direction !== stoveTopDir);
    const bathNoQian = bathSplitPool.length ? bathSplitPool : safePool.filter((x) => x.direction !== '西北');
    const bathBase = bathNoQian.length ? bathNoQian : (safePool.length ? safePool : pool);
    return {
      stoveDirs,
      bathDirs: rankBazhaiBadDirs(bathBase),
      qianWarn,
      fireEarthWarn,
      bathQianWarn: bathBase.some((x) => x.direction === '西北'),
      bathLiuShaWarn: bathBestPool.length === 0 && bathBase.some((x) => x.label === '六煞'),
    };
  };
  const hasConcreteRoomDir = /(?:入户门|大门|主卧|卧室|厨房|卫生间|灶位)[^\n，。；]{0,6}[东南西北中坎离震巽乾坤艮兑]/u.test(question);
  const facingHint = data.houses.length === 1 ? `（坐${data.houses[0]!.sitMountain}向${data.houses[0]!.facingMountain}，外气纳${data.houses[0]!.facingMountain}向）` : '';
  const floorplanCaveat = !hasConcreteRoomDir
    ? (isOfficeScenario
      ? `〔注：未提供实测户型大门与各室落宫方位${facingHint}，以下入口、工位及功能区方位均属理论落宫选址参考；若实测各室与大门错位或落凶方，再按实测户型与门主规则核定化解〕`
      : `〔注：未提供实测户型大门与各室落宫方位${facingHint}，以下大门、主卧及厨灶方位均属理论落宫选址参考；静宅本盘依《八宅明镜》以坐山定宅卦为底色，存量房若入户门与厨灶固定不可拆改，实操须按《阳宅三要》“门主相配”以实测入户门落宫起游年复核主卧与灶位生克（外纳气看坐向本盘、室内动线看实测门主相配），并依小太极原则调理床头与书桌朝向〕`)
    : '';
  if (groupedComparisons.length > 0) {
    const candidateLines = groupedComparisons.map((item) => {
      const prefix = groupedComparisons.length > 1
        ? `［${item.year === null ? '指定' : `${item.year}年`}命${item.mingGua}配${item.sitLabel}山${item.houseGua}宅］`
        : '';
      const houseScope = data.housePalaces.find((h) => h.sitMountain === item.sitMountain)!;
      const mingScope = data.mingPalaces.find((m) => m.year === item.year && m.gua === item.mingGua)!;
      const houseLucky = rankBazhaiLuckyDirs(houseScope.starPalaces, LUCKY_STAR_RANK);
      const mingLuckyEntries = rankBazhaiLuckyEntries(mingScope.starPalaces, LUCKY_STAR_RANK);
      const mingLucky = mingLuckyEntries.map((e) => e.formatted);
      if (item.match === '同组') {
        const bedRanked = rankBazhaiLuckyDirs(houseScope.starPalaces, BED_STAR_RANK, bedRankMode);
        const { stoveDirs, bathDirs, qianWarn, fireEarthWarn, bathQianWarn, bathLiuShaWarn } = pickStovePressDirs(houseScope.starPalaces, (x) => x.label in BAD_PRESS_RANK);
        const scenarioLine = formatBazhaiScenarioLine(houseScope.starPalaces, scenario, '命宅同吉', { healthRankMode: bedRankMode });
        const stoveWarn = [qianWarn ? '无余位谨防西北' : '', fireEarthWarn ? '防阳火生助凶土' : ''].filter(Boolean).join('·');
        const bathWarn = [bathQianWarn ? '无余位忌污乾天门' : '', bathLiuShaWarn ? '防阴水助六煞水，重干湿分离通风' : ''].filter(Boolean).join('·');
        const deskClause = hasHomeDesk ? `；居家工位/书桌优选 ${houseLucky.slice(0, 2).join(' ＞ ')}（与主卧分宫取吉即可，无需硬挤同宫）` : '';
        const mainLine = isOfficeScenario
          ? `${prefix}同组办公三要素：入口/前台理论宅卦参考 ${houseLucky.slice(0, 2).join(' ＞ ')}（次选 ${houseLucky.slice(2).join('、')}）；核心工位优选 ${bedRanked.slice(0, 2).join(' ＞ ')}；档案/杂物压凶 ${bathDirs.slice(0, 2).join('、')}，坐向朝 ${houseLucky[0]}。`
          : `${prefix}同组三要素：〔理论宅卦四吉参考，待实测外气正前纳气口与户型复核〕大门/纳气理论参考 ${houseLucky.slice(0, 2).join(' ＞ ')}（次选 ${houseLucky.slice(2).join('、')}）；主卧/静室优选 ${bedRanked.slice(0, 2).join(' ＞ ')}${deskClause}；灶座/厨卫压凶：灶座(阳火避乾天门与兑金)宜压 ${stoveDirs.slice(0, 2).join('、')}${stoveWarn ? `（${stoveWarn}）` : ''}，卫浴/排污(阴水)可压 ${bathDirs.slice(0, 2).join('、')}${bathWarn ? `（${bathWarn}）` : ''}，灶口朝向 ${houseLucky[0]}。`;
        return [mainLine, scenarioLine].filter(Boolean).join('\n');
      }
      const bedEntries = rankBazhaiLuckyEntries(mingScope.starPalaces, BED_STAR_RANK, bedRankMode);
      const bedTop2 = bedEntries.slice(0, 2);
      const bedTopDirs = new Set(bedTop2.map((e) => e.x.direction));
      const remainingMingLucky = mingLuckyEntries.filter((e) => !bedTopDirs.has(e.x.direction)).map((e) => e.formatted);
      const mingStarByDir = new Map(mingScope.starPalaces.map((x) => [x.direction, x.label]));
      const { stoveDirs: stoveSafe, bathDirs: bathSafe, qianWarn: iQianWarn, fireEarthWarn: iFireWarn, bathQianWarn: iBathQianWarn, bathLiuShaWarn: iBathLiuShaWarn } = pickStovePressDirs(
        houseScope.starPalaces,
        (x) => x.label in BAD_PRESS_RANK && mingStarByDir.get(x.direction) !== '生气' && mingStarByDir.get(x.direction) !== '延年',
      );
      const scenarioLine = formatBazhaiScenarioLine(mingScope.starPalaces, scenario, '命卦本位', {
        houseItems: houseScope.starPalaces,
        roomPick: bedTop2[0]?.formatted,
        healthRankMode: bedRankMode,
      });
      const iStoveWarn = [iQianWarn ? '无余位谨防西北' : '', iFireWarn ? '防阳火生助凶土' : ''].filter(Boolean).join('·');
      const iBathWarn = [iBathQianWarn ? '无余位忌污乾天门' : '', iBathLiuShaWarn ? '防阴水助六煞水，重干湿分离通风' : ''].filter(Boolean).join('·');
      const homeDeskLine = hasHomeDesk ? `；居家工位/书桌优选命四吉 ${mingLucky.slice(0, 2).join(' ＞ ')}` : '';
      const mainLine = isOfficeScenario
        ? `${prefix}异组办公三要素：公司入口/前台理论宅四吉参考 ${houseLucky.join(' ＞ ')}；个人工位/办公桌从命四吉 ${bedTop2.map((e) => e.formatted).join(' ＞ ')}${remainingMingLucky.length ? `（其余命吉 ${remainingMingLucky.join('、')}）` : ''}；机房/杂物间压宅凶 ${bathSafe.slice(0, 2).join('、')}（已避命主生气/延年方，工位朝向 ${mingLucky[0]}）。`
        : `${prefix}异组三要素：外局大门/客厅理论宅四吉参考 ${houseLucky.join(' ＞ ')}；内局主卧${deskTag}从命四吉 ${bedTop2.map((e) => e.formatted).join(' ＞ ')}${remainingMingLucky.length ? `（其余命吉 ${remainingMingLucky.join('、')}）` : ''}${homeDeskLine}；灶座/厨卫压宅凶：灶座(阳火避乾兑)压 ${stoveSafe.slice(0, 2).join('、')}${iStoveWarn ? `（${iStoveWarn}）` : ''}，卫浴(阴水)压 ${bathSafe.slice(0, 2).join('、')}${iBathWarn ? `（${iBathWarn}）` : ''}（已自动排除命主生气/延年，灶口朝向 ${mingLucky[0]}）。`;
      return [mainLine, scenarioLine].filter(Boolean).join('\n');
    });
    return floorplanCaveat ? [...candidateLines, floorplanCaveat] : candidateLines;
  }
  return data.mingPalaces.map((mp) => {
    const prefix = data.mingPalaces.length > 1 ? `［${mp.year === null ? '指定' : `${mp.year}年`}命卦${mp.gua}］` : '';
    const lucky = rankBazhaiLuckyDirs(mp.starPalaces, LUCKY_STAR_RANK);
    const bad = rankBazhaiBadDirs(mp.starPalaces);
    const scenarioLine = formatBazhaiScenarioLine(mp.starPalaces, scenario, '个人命卦');
    return [`${prefix}个人朝向三要素：${isOfficeScenario ? '工位/办公桌' : '门床桌'}朝向优选 ${lucky.join(' ＞ ')}；宜避凶方 ${bad.join('、')}。`, scenarioLine].filter(Boolean).join('\n');
  });
}
