import type { GlobalRulesSettings } from '../../../web/web-settings';
import { residential } from '../../../systems/residential';
import { guaGroup, mingGuaBoundaryLabel, bazhaiPalaces, bazhaiStarGuidance, birthYearCandidates, compareMingHouse, mingGuaForYear, trigramProfiles } from '../../../systems/bazhai/foundation';
import { describeMountain } from '../../../systems/compass';
import { resolveXuankongEvaluationYun } from '../../../systems/xuankong';
import { castleGateStatus } from '../../../systems/xuankong/castle-gate-status';
import { xuankongFlowScope } from '../../../systems/xuankong/flow-scope';
import { LUOSHU_DIR_BY_EARTH, LUOSHU_GRID_ORDER, TRIGRAM_BY_EARTH,
  evaluatePalaceFiveTwoSha, formatZhengLing, isGoodStarTime, starTimeliness, xuankongCycleIndex,
} from '../../../systems/xuankong/rules';
import { FLOOR_MARKER_META, type HouseProfile, type ResidentMember } from './fengshui-store';

export {
  BAZHAI_PLAIN_LABEL, buildComprehensiveFengShuiPrompt, buildPlainLayoutSummary,
  evaluateFloorPlanMarkers, evaluateRoomPlacements,
  type FloorMarkerDiagnosis, type RoomPlacementDiagnosis, type PlainPalaceCard, type PlainLayoutSummary,
} from './fengshui-report';

export {
  LUOSHU_DIR_BY_EARTH, LUOSHU_GRID_ORDER, NINE_STAR_SHORT, TRIGRAM_BY_EARTH,
  computeAnnualFengShuiSha, type AnnualFengShuiSha,
} from '../../../systems/xuankong/rules';

export const TRIGRAM_SYMBOLS: Record<string, string> = {
  乾: '☰', 兑: '☱', 离: '☲', 震: '☳', 巽: '☴', 坎: '☵', 艮: '☶', 坤: '☷', 中: '☯',
};

export interface PalaceViewModel {
  earth: number; palaceName: string; direction: string; trigramSymbol: string;
  familyRole: string; bodyParts: string;
  bazhai?: {
    mingLabel: string; mingLuck: '吉' | '凶'; houseLabel: string; houseLuck: '吉' | '凶';
    starName: string; starElement: string; palaceElement: string; relation: string;
    rank: string; domain: string; layoutAdvice: string;
  };
  xuankong?: {
    periodStar: number; mountainStar: number; waterStar: number;
    mountainTimeliness: string; waterTimeliness: string;
    yearStar?: number; monthStar?: number; dayStar?: number; hourStar?: number;
    doubleStarNote?: string; doubleStarKind?: 'good' | 'bad';
    hasFiveSha: boolean; hasTwoSha: boolean; remedies: string[];
  };
  statusTone: 'good' | 'warn' | 'neutral';
  roomSuitability: string;
}

export type ResidentAnalysis = ReturnType<typeof analyzeResident>;
export type WorkbenchSnapshot = ReturnType<typeof computeWorkbenchSnapshot>;

function buildFlowInput(profile: HouseProfile) {
  const date = profile.flowGranularity === 'date' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(profile.flowDate);
  const inRange = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
  if (date) {
    const [, year, month, day] = date.map(Number);
    return {
      kind: 'date' as const, year: inRange(year!, 1900, 2100),
      month: inRange(month!, 1, 12), day: inRange(day!, 1, 31),
      ...(profile.flowHour !== undefined ? { hour: profile.flowHour, minute: profile.flowMinute ?? 0, second: profile.flowSecond ?? 0 } : {}),
    };
  }
  return { kind: 'year' as const, year: inRange(profile.flowYear, 1900, 2100) };
}

function residentBirthDetails(member: ResidentMember) {
  if (!member.birthMonth || !member.birthDay) return {};
  return { month: member.birthMonth, day: member.birthDay, ...(member.clock && { clock: member.clock }),
    ...(member.timeZoneId && { timeZoneId: member.timeZoneId }),
    ...(member.timezone !== undefined || !member.timeZoneId ? { timezone: member.timezone ?? 8 } : {}),
    ...(member.applyChinaDst ? { applyChinaDst: true } : {}),
  };
}

type FengRules = Pick<GlobalRulesSettings, 'bazhai' | 'xuankong'>;

function buildPersonInput(member: ResidentMember, rules?: FengRules) {
  return { kind: 'birth' as const, year: Math.min(2100, Math.max(1900, member.birthYear)),
    gender: member.gender, ...residentBirthDetails(member),
    ...(rules?.bazhai.yearBoundary === 'lunar-new-year' && { yearBoundary: rules.bazhai.yearBoundary }),
  };
}

function analyzeResident(
  member: ResidentMember, primaryId: string, sitMountain: string, houseGua: string, houseGroup: '东四' | '西四', rules?: FengRules,
  previewYear?: number,
) {
  const candidates = birthYearCandidates(buildPersonInput(member, rules));
  const guas = candidates.years.map((y) => mingGuaForYear(y, member.gender));
  const selectedBirthYear = previewYear !== undefined && candidates.years.includes(previewYear) ? previewYear : Math.max(...candidates.years);
  const primaryGua = guas.find(({ year }) => year === selectedBirthYear)!;
  const comp = compareMingHouse(primaryGua.gua, sitMountain);
  const palacesForMing = bazhaiPalaces(primaryGua.gua);
  const byLuck = (luck: '吉' | '凶') => palacesForMing.filter((palace) => palace.luck === luck)
    .map(({ direction, gua, label }) => ({ direction, gua, label }));
  const luckyDirections = byLuck('吉');
  const unluckyDirections = byLuck('凶');

  const findDir = (lbl: string) =>
    luckyDirections.find((d) => d.label === lbl)?.direction ?? luckyDirections[0]?.direction ?? '—';

  const bestDoorDir = comp.match === '同组' ? `${findDir('生气')} / ${findDir('延年')}`
    : `外局顺宅(${comp.directions.filter((d) => d.houseLuck === '吉').map((d) => d.direction).join('、')})`;
  const bestSleepDir = `${findDir('延年')} / ${findDir('天医')}`;
  const bestStudyDir = `${findDir('生气')} / ${findDir('伏位')}`;

  const layeredAdvice = comp.match === '同组'
    ? `与${houseGua}宅同属${primaryGua.group}，人宅相生相合；卧室床头宜朝${findDir('延年')}或${findDir('天医')}，书桌办公宜向${findDir('生气')}。`
    : `命卦(${primaryGua.group})与${houseGua}宅(${houseGroup})异组；按“外事从宅、内事从命”法，大门客厅顺宅吉方，个人卧室及床头/书桌优先取命卦${findDir('延年')}、${findDir('生气')}。`;
  const boundaryNote = candidates.status === '交界双候选'
    ? `${mingGuaBoundaryLabel(rules?.bazhai.yearBoundary)}候选为${guas.map(({ year, gua }) => `${year}年${gua}命`).join('、')}，当前按${primaryGua.year}年${primaryGua.gua}命预览。`
    : '';

  return {
    member, isPrimary: member.id === primaryId, mingGua: primaryGua.gua, mingGroup: primaryGua.group,
    birthBoundaryStatus: candidates.status, candidateYears: candidates.years, selectedBirthYear,
    candidateGuas: [...new Set(guas.map(({ gua }) => gua))], matchWithHouse: comp.match,
    luckyDirections, unluckyDirections, bestSleepDir, bestStudyDir, bestDoorDir, layeredAdvice: boundaryNote + layeredAdvice,
  };
}

export type FengshuiPreview = { chart?: string; birthYears?: Record<string, number> };

export function computeWorkbenchSnapshot(profile: HouseProfile, rules?: FengRules, preview?: FengshuiPreview) {
  const primaryResident = profile.residents.find((r) => r.id === profile.primaryResidentId)
    ?? profile.residents[0];
  if (!primaryResident) throw new Error('请先填写居住人资料再进行命宅比较。');

  const measurement = {
    reading: profile.degreeReading, degree: profile.degree, northReference: profile.northReference,
    ...(profile.northReference === 'magnetic' && { magneticDeclinationDegrees: profile.magneticDeclination }),
    uncertaintyDegrees: profile.uncertaintyDegrees,
  };
  const orientation = profile.orientationKind === 'mountain'
    ? { kind: 'mountain' as const, sitMountain: profile.sitMountain }
    : { kind: 'degree' as const, ...measurement };

  const construction = { year: profile.constructionYear };
  const flow = buildFlowInput(profile);
  const roomEntries = Object.entries(profile.roomPlacements ?? {})
    .filter(([, dir]) => Boolean(dir))
    .map(([k, dir]) => `${FLOOR_MARKER_META.find((m) => m.kind === k)?.label ?? k}在${dir === '中' ? '房子中心' : `${dir}方`}`);
  const contextBits = [
    `建于${construction.year}年`,
    profile.moveInYear ? `${profile.moveInYear}年入住/翻新` : '',
    roomEntries.length ? `已标房间位置：${roomEntries.join('、')}` : '',
  ].filter(Boolean);
  const baseQ = profile.notes.trim() || '这套住宅的坐向格局与居住人是否相合，布局上需要注意什么？';
  const question = contextBits.length ? `${baseQ}（补充：${contextBits.join('；')}）` : baseQ;

  let fallbackNotice: string | null = null;
  let effectiveMode: '下卦' | '替卦' = profile.xuankongMode;
  const basePayload = { question, person: buildPersonInput(primaryResident, rules), orientation, construction,
    ...(rules?.xuankong.hourDunMode === 'nearest-jiazi' && { hourDunMode: rules.xuankong.hourDunMode }) };
  const payloadForMode = (mode: HouseProfile['xuankongMode']) =>
    ({ ...basePayload, mode, ...(mode === '替卦' && { confirmJianXiang: true }), flow });
  let residentialPayload = payloadForMode(effectiveMode);
  let resResult: ReturnType<typeof residential>;
  try {
    resResult = residential(residentialPayload as Parameters<typeof residential>[0]);
  } catch (err) {
    if (effectiveMode !== '替卦') throw err;
    effectiveMode = '下卦';
    fallbackNotice = err instanceof Error && err.message
      ? `未满足替卦条件（${err.message}），当前已暂按下卦显示预览。`
      : '当前度数或误差范围未满足兼向替卦条件，已暂按下卦显示预览。';
    residentialPayload = payloadForMode(effectiveMode);
    resResult = residential(residentialPayload as Parameters<typeof residential>[0]);
  }

  const resData = resResult.data;
  const charts = resData.xuankong?.charts ?? [];
  const { showMonthFlow, showDayFlow } = xuankongFlowScope(resData.xuankong?.flow ?? null, question);
  const chartKey = (chart: typeof charts[number]) => `${chart.period.startYear}-${chart.sitMountain}`;
  const xkChart = charts.find(chart => chartKey(chart) === preview?.chart) ?? charts.find(chart => chart.isCenterReading) ?? charts[0];
  const chartNotice = charts.length > 1 && xkChart
    ? `宅运或坐向未唯一确定，共${charts.length}盘（${charts.map(c => `${c.period.yun}运${c.sitMountain}山`).join('、')}）。本页按${xkChart.period.yun}运${xkChart.sitMountain}山预览，房间建议仅适用于此盘。`
    : null;
  const primaryHouse = resData.houses.find((house) => house.sitMountain === xkChart?.sitMountain)
    ?? resData.houses.find((house) => 'isCenterReading' in house && house.isCenterReading)
    ?? resData.houses[0] ?? describeMountain(profile.sitMountain);

  const sitMountain = xkChart?.sitMountain ?? primaryHouse.sitMountain;
  const facingMountain = xkChart?.facingMountain ?? primaryHouse.facingMountain;
  const houseGua = primaryHouse.houseGua;
  const houseGroup = guaGroup(houseGua);
  const measurementInfo = resData.measurement;

  const yun = xkChart?.period.yun ?? 9;
  const evaluationYun = resolveXuankongEvaluationYun(resData.xuankong?.flow?.year.year) ?? yun;
  const yuan = xkChart?.period.yuan ?? '下元';
  const periodRange = xkChart ? `${xkChart.period.startYear}–${xkChart.period.endYear}` : '';

  const primaryAnalysis = analyzeResident(primaryResident, primaryResident.id, sitMountain, houseGua, houseGroup, rules, preview?.birthYears?.[primaryResident.id]);
  const primaryComp = resData.bazhai?.comparisons.find((item) =>
    item.sitMountain === sitMountain && item.year === primaryAnalysis.selectedBirthYear);
  const primaryMingPalace = resData.bazhai?.mingPalaces.find((item) => item.year === primaryAnalysis.selectedBirthYear);
  const primaryHousePalace = resData.housePalaces.find((item) => item.sitMountain === sitMountain);

  const dirCompMap = new Map((primaryComp?.directions ?? []).map((d) => [d.direction, d]));
  const starRelMap = new Map(
    (primaryMingPalace?.starPalaces ?? primaryHousePalace?.starPalaces ?? []).map((s) => [s.direction, s]),
  );
  const xkByEarth = new Map((xkChart?.palaces ?? []).map((p) => [p.earth, p]));

  const palaces: PalaceViewModel[] = LUOSHU_GRID_ORDER.map((earth) => {
    const direction = LUOSHU_DIR_BY_EARTH[earth]!;
    const trigram = TRIGRAM_BY_EARTH[earth]!;
    const profileMeta = trigram !== '中' ? trigramProfiles[trigram] : undefined;
    const compDir = dirCompMap.get(direction);
    const starRel = starRelMap.get(direction);
    const xp = xkByEarth.get(earth);

    const guidance = compDir && bazhaiStarGuidance[compDir.ming];
    const bazhaiInfo = earth !== 5 && compDir && starRel ? {
      mingLabel: compDir.ming, mingLuck: compDir.mingLuck,
      houseLabel: compDir.house, houseLuck: compDir.houseLuck,
      starName: starRel.star, starElement: starRel.starElement, palaceElement: starRel.palaceElement,
      relation: starRel.relation, rank: guidance?.rank ?? '', domain: guidance?.domain ?? '',
      layoutAdvice: guidance?.layoutAdvice ?? '',
    } : undefined;

    let xkInfo: PalaceViewModel['xuankong'];
    if (xp) {
      const { period, mountain, water, yearStar, monthStar, dayStar, hourStar } = xp;
      const { pair, hasFive: fiveSha, hasTwo: twoSha } = evaluatePalaceFiveTwoSha(
        { mountain, water, year: yearStar, month: showMonthFlow ? monthStar : undefined, day: showDayFlow ? dayStar : undefined },
        evaluationYun,
        'short',
        { ignoreNineYunNatal: true },
      );
      const remedies = [fiveSha || twoSha ? '金属器物/铜铃/素白金气静泄土煞，忌红黄火土色与动土修造' : '', pair?.remedy].filter((value): value is string => Boolean(value));
      xkInfo = {
        periodStar: period, mountainStar: mountain, waterStar: water,
        mountainTimeliness: starTimeliness(mountain, evaluationYun), waterTimeliness: starTimeliness(water, evaluationYun),
        ...(yearStar !== undefined && { yearStar }), ...(monthStar !== undefined && { monthStar }),
        ...(dayStar !== undefined && { dayStar }), ...(hourStar !== undefined && { hourStar }),
        ...(pair && { doubleStarNote: pair.label, doubleStarKind: pair.kind }),
        hasFiveSha: fiveSha, hasTwoSha: twoSha, remedies,
      };
    }

    const mingGood = bazhaiInfo?.mingLuck === '吉';
    const houseGood = bazhaiInfo?.houseLuck === '吉';
    const xkGood = xkInfo && (isGoodStarTime(xkInfo.mountainTimeliness) || isGoodStarTime(xkInfo.waterTimeliness));
    const hasHardSha = Boolean(xkInfo && (xkInfo.hasFiveSha || xkInfo.hasTwoSha || xkInfo.doubleStarKind === 'bad'));

    let statusTone: PalaceViewModel['statusTone'] = 'neutral';
    if (earth !== 5 && (hasHardSha || (!mingGood && bazhaiInfo?.houseLuck === '凶'))) statusTone = 'warn';
    else if (earth !== 5 && mingGood && (xkGood || houseGood)) statusTone = 'good';

    let roomSuitability = '中宫太极枢纽，宜开阔通明、保持整洁，忌设卫生间或重物堆压。';
    if (earth !== 5 && bazhaiInfo) {
      if (hasHardSha) {
        roomSuitability = `本宫带${xkInfo?.hasFiveSha ? '五黄' : xkInfo?.hasTwoSha ? '二黑' : '凶星组合'}煞气，先以五行静化，宜作储物/走道/卫浴，慎作主卧与大动土。`;
      } else if (mingGood && houseGood) {
        roomSuitability = `人宅同吉（${bazhaiInfo.mingLabel}/${bazhaiInfo.houseLabel}），${xkGood ? '且当令旺气加持，' : ''}优先作大门、主卧、客厅或书房核心区。`;
      } else if (mingGood) {
        roomSuitability = `人吉宅凶（命${bazhaiInfo.mingLabel}/宅${bazhaiInfo.houseLabel}），宜作个人床头、书桌朝向，不宜作全宅总门纳气。`;
      } else if (houseGood) {
        roomSuitability = `宅吉人凶（宅${bazhaiInfo.houseLabel}/命${bazhaiInfo.mingLabel}），宜作外局客厅、入户动线，避作本人长期卧室。`;
      } else {
        roomSuitability = `人宅均临凶星（${bazhaiInfo.mingLabel}/${bazhaiInfo.houseLabel}），宜作卫浴、杂物间或次要通道镇压静置。`;
      }
    }

    return {
      earth,
      palaceName: trigram === '中' ? '中宫' : `${trigram}宫`,
      direction,
      trigramSymbol: TRIGRAM_SYMBOLS[trigram] ?? '',
      familyRole: profileMeta?.familyRole ?? '太极中心',
      bodyParts: profileMeta?.bodyParts ?? '整体气脉枢纽',
      ...(bazhaiInfo ? { bazhai: bazhaiInfo } : {}),
      ...(xkInfo ? { xuankong: xkInfo } : {}),
      statusTone, roomSuitability,
    };
  });

  const residentAnalyses = [primaryAnalysis, ...profile.residents
    .filter((member) => member.id !== primaryResident.id)
    .map((member) => analyzeResident(member, primaryResident.id, sitMountain, houseGua, houseGroup, rules, preview?.birthYears?.[member.id]))];
  const castleGateSummary = xkChart?.castleGate.candidates
    .map((c) => `${c.role}${c.mountain}（${c.gongName}宫·原局${c.status}·${castleGateStatus(c.classification, c.evidence.waterStar, yun, evaluationYun).label}）`).join('；') || '暂无';
  const { moveInYear } = profile;
  const moveInCycleNotice = moveInYear && xuankongCycleIndex(moveInYear) > xuankongCycleIndex(construction.year)
    ? `该房建于 ${construction.year} 年、于 ${moveInYear} 年入住或翻新（跨入新周期），整体主结构仍以建成年份为主，同时兼顾新周期运势变化。`
    : null;

  return {
    sitMountain, facingMountain, houseGua, houseGroup,
    selectedChart: xkChart && chartKey(xkChart),
    chartOptions: charts.map(chart => ({ value: chartKey(chart), label: `${chart.period.yun}运${chart.sitMountain}山${chart.facingMountain}向` })),
    ...(measurementInfo ? { correctedDegree: measurementInfo.correctedDegree } : {}),
    stabilityText: measurementInfo?.stability ?? '坐山已定',
    measurementWarnings: measurementInfo?.warnings ?? [],
    yun, evaluationYun, yuan, periodRange, effectiveMode,
    formation: xkChart?.formation ?? '—',
    shanToMountain: Boolean(xkChart?.arrival.shanToMountain),
    xiangToFacing: Boolean(xkChart?.arrival.xiangToFacing),
    zhengLing: formatZhengLing(evaluationYun),
    castleGateSummary,
    combinations: xkChart?.combinations ?? [],
    fallbackNotice, chartNotice, moveInCycleNotice, palaces, residentAnalyses,
    agreements: resData.agreements, advice: resData.advice, residentialPayload, rawResidentialResult: resResult,
  };
}
