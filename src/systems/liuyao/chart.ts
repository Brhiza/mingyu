import referenceData from './data/chart-data.json';
// 六爻排盘：起卦结果和历法是输入，证据由调用方独立生成。
import type { LiuyaoData, LiuyaoGuaShenMatch } from './types';
export type { LiuyaoFanFuKind, LiuyaoFanFuRelationItem, LiuyaoFanFuRelations, LiuyaoFanFuScope } from './types';
import { trueSolarTime } from '../astronomy/true-solar';
import { getTrueSolarDayHour, projectTrueSolarClock } from '../shared/divination-clock';
import { resolveLiuyaoZiHourMode } from '../defaults';
import { getDivinationTime, getVoidBranches } from '../calendar';
import { castLiuyao } from './cast';
import { getSixAnimals, isSheng, isKe, isLiuhe, isLiuhai, isSanxing, getSanxingType, getSeasonState, isLiuchong } from './relations';
import { getShiErGong } from './life-stage';
import {
  collectLiuyaoInHexagramSanhe,
  getLiuyaoSanheWithTriggerFromEntries,
} from './sanhe';
import { getPrimaryLiuyaoChangeRelation, getLiuyaoChangeDirection, getLiuyaoChangeRelations } from './change';
import { matchRules } from '../shared/declarative';
import { isEffectiveLiuyaoMover, isLiuyaoHiddenMove, voidCanRise } from './line-strength';
import {
  collectSanxingInBranches, findPalace, getLiuyaoFanFuRelations, getLiuyaoHexagramRelations,
  getNaJiaAndLiuQin, getLiuyaoPalaceStage, getSpecialPattern, hexagramsByBinary, palaceHexagrams, worldByStage,
} from './hexagram';
export {
  collectSanxingInBranches, getLiuyaoFanFuRelations, getLiuyaoHexagramRelation, getLiuyaoHexagramRelations,
  getLiuyaoPalaceStage, getSpecialPattern, type LiuyaoHexagramRelation, type LiuyaoPalaceStage,
} from './hexagram';

const GUA_SHEN_BRANCHES = referenceData.GUA_SHEN_BRANCHES;

export function getLiuyaoGuaShenBranch(shiPosition: number, shiYaoIsYang: boolean): string {
  if (!Number.isInteger(shiPosition) || shiPosition < 1 || shiPosition > 6) {
    throw new Error(`六爻世爻位置无效：${shiPosition}`);
  }
  if (typeof shiYaoIsYang !== 'boolean') throw new Error('六爻世爻阴阳标记必须是布尔值');
  const branch = (shiYaoIsYang ? GUA_SHEN_BRANCHES.yang : GUA_SHEN_BRANCHES.yin)[shiPosition - 1];
  if (!branch) throw new Error(`六爻月卦身资料缺失：世爻${shiPosition}，${shiYaoIsYang ? '阳' : '阴'}`);
  return branch;
}

export function findLiuyaoGuaShenMatches(
  lines: LiuyaoData['yaosDetail'], branch: string,
): LiuyaoGuaShenMatch[] {
  return lines
    .filter((line) => line.najiaDizhi === branch)
    .map(({ position, sixRelative }) => ({ branch, position, sixRelative }));
}

export {
  classifyLiuyaoVoidStatus, evaluateLiuyaoMonthBreakStatus, isLiuyaoHiddenMove,
  type LiuyaoVoidAssessment, type LiuyaoMonthBreakAssessment,
} from './line-strength';
type Line = LiuyaoData['yaosDetail'][number];

/**
 * 记录飞伏生克与空破条件（依据《增删卜易·飞伏神章》与《卜筮正宗》）。
 * 当前参数不足以完成出伏或成败判定，因此只返回条件事实及所需的后续核验。
 */
export function evaluateLiuyaoHiddenSpiritInteraction(params: {
  hiddenWuxing: string;
  hiddenVoid: boolean;
  flyingWuxing: string;
  flyingDizhi: string;
  flyingVoid: boolean;
  monthBranch?: string;
}): string {
  const { hiddenWuxing, hiddenVoid, flyingWuxing, flyingDizhi, flyingVoid, monthBranch } = params;
  const text = referenceData.hiddenSpiritInteraction;
  const conditions = matchRules(params, [
    { when: () => hiddenVoid, produce: text.hiddenVoid },
    { when: () => flyingVoid, produce: text.flyingVoid },
    { when: () => Boolean(monthBranch && isLiuchong(flyingDizhi, monthBranch)), produce: text.flyingMonthBroken },
  ]);
  const relation = [
    [isSheng(flyingWuxing, hiddenWuxing), text.flyingGenerates],
    [isKe(hiddenWuxing, flyingWuxing), text.hiddenControls],
    [isKe(flyingWuxing, hiddenWuxing), text.flyingControls],
    [isSheng(hiddenWuxing, flyingWuxing), text.hiddenGenerates],
    [hiddenWuxing === flyingWuxing, text.equal],
  ].find(([matches]) => matches)?.[1] ?? text.noRelation;
  return [...conditions, relation, text.review].join('；');
}

type LineIdentity = Pick<Line, 'position' | 'sixRelative' | 'najiaDizhi' | 'wuxing'>;

function buildHiddenSpirits(
  originalName: string, palace: LiuyaoData['palace'],
  yaosDetail: readonly Line[], voidBranches: string[], monthBranch: string,
) {
  const home = palaceHexagrams[palace.name]?.[0];
  if (!home || home === originalName) return [];
  const appeared = new Set(yaosDetail.map(({ sixRelative }) => sixRelative));
  return getNaJiaAndLiuQin(home, palace).flatMap(({ liuqin, dizhi, wuxing }, index) => {
    if (appeared.has(liuqin)) return [];
    const { position, sixRelative, najiaDizhi, wuxing: flyingWuxing } = yaosDetail[index];
    const underYao: LineIdentity = { position, sixRelative, najiaDizhi, wuxing: flyingWuxing };
    const isVoid = voidBranches.includes(dizhi);
    return [{
      sixRelative: liuqin, position: index + 1, najiaDizhi: dizhi, wuxing, isVoid, underYao,
      interactionEffect: evaluateLiuyaoHiddenSpiritInteraction({
        hiddenWuxing: wuxing, hiddenVoid: isVoid, flyingWuxing, flyingDizhi: najiaDizhi,
        flyingVoid: voidBranches.includes(najiaDizhi), monthBranch,
      }),
    }];
  });
}

/**
 * 生成一个代表世应位置的字符串数组
 * @param shiYing 世应位置对象
 * @returns 一个六元素的数组，在世应位置上标记“世”或“应”
 */
function getWorldAndResponseArray(shiYing: { shi: number; ying: number }): string[] {
  const result = ['', '', '', '', '', ''];
  result[shiYing.shi - 1] = '世';
  result[shiYing.ying - 1] = '应';
  return result;
}

function toHexagramBinary(yaos: string[]): string {
  if (yaos.length !== 6) throw new Error(`六爻卦象必须恰好包含 6 爻，实际 ${yaos.length} 爻。`);
  if (!yaos.every((yao) => yao === '阳' || yao === '阴')) throw new Error('六爻卦象只能包含阴爻或阳爻。');
  const lines = yaos.map((yao) => (yao === '阳' ? '1' : '0'));
  // 六十四卦编码按“上卦、下卦”，每个经卦内部仍按初爻到三爻排列。
  return [...lines.slice(3, 6), ...lines.slice(0, 3)].join('');
}

export type LiuyaoHiddenMoveBasis =
  | { kind: '月令旺相'; seasonState: '旺' | '相' }
  | { kind: '旬空冲起' }
  | { kind: '明动生扶'; positions: number[] };

declare const chartBrand: unique symbol;
export type LiuyaoChart = Omit<LiuyaoData, 'yaosDetail'> & {
  readonly [chartBrand]: true;
  readonly guaShenAll: readonly LiuyaoGuaShenMatch[];
  readonly guaShenBranch: string;
  yaosDetail: Array<LiuyaoData['yaosDetail'][number] & {
    changeCombination?: '合中带克';
    hiddenMoveBasis?: LiuyaoHiddenMoveBasis[];
  }>;
};

export type LiuyaoZiHourMode = '23:00' | '00:00';

export function generateLiuyaoChart(
  date: Date,
  cast: ReturnType<typeof castLiuyao>,
  timezoneOffsetMinutes = 480,
  ziHourMode: LiuyaoZiHourMode = resolveLiuyaoZiHourMode(),
  timeOptions?: { timeStandard?: 'beijing' | 'true-solar'; longitude?: number },
): LiuyaoChart {
  if (ziHourMode !== '23:00' && ziHourMode !== '00:00') throw new Error(`未知的早晚子时换日口径：${String(ziHourMode)}`);
  const useTrueSolar =
    timeOptions?.timeStandard === 'true-solar' && timeOptions.longitude !== undefined;
  const correction = useTrueSolar ? trueSolarTime(date, timeOptions.longitude!) : undefined;
  const { ganzhi: actualGanzhi, timestamp } = getDivinationTime(date, timezoneOffsetMinutes);
  const local = new Date(timestamp + timezoneOffsetMinutes * 60_000);
  let ganzhi = actualGanzhi;
  if (correction) {
    ganzhi = { ...actualGanzhi, ...getTrueSolarDayHour(projectTrueSolarClock(timestamp, correction.longitude, correction.equationOfTimeMinutes), ziHourMode) };
  } else if (ziHourMode === '00:00' && local.getUTCHours() === 23) {
    ganzhi = { ...actualGanzhi, day: getDivinationTime(new Date(timestamp - 2 * 3_600_000), timezoneOffsetMinutes).ganzhi.day };
  }
  const rawYaos = cast.yaos;
  const mainYaos = rawYaos.map((yao) => (yao === 7 || yao === 9 ? '阳' : '阴'));
  const changedYaos = rawYaos.map((yao, index) => yao === 6 ? '阳' : yao === 9 ? '阴' : mainYaos[index]);

  const mainBinary = toHexagramBinary(mainYaos);
  const changedBinary = toHexagramBinary(changedYaos);

  const interBinary = toHexagramBinary([...mainYaos.slice(1, 4), ...mainYaos.slice(2, 5)]);

  const mainHexagram = hexagramsByBinary.get(mainBinary);
  const changedHexagram = hexagramsByBinary.get(changedBinary);
  const interHexagram = hexagramsByBinary.get(interBinary);

  if (!mainHexagram || !changedHexagram || !interHexagram) {
    throw new Error(`卦象查找失败: 主=${mainBinary}, 变=${changedBinary}, 互=${interBinary}`);
  }

  const dayGan = ganzhi.day.substring(0, 1);
  const dayBranch = ganzhi.day.substring(1);
  const monthBranch = ganzhi.month.substring(1);
  const animals = getSixAnimals(dayGan);
  const palace = findPalace(mainHexagram.name);
  const yaosInfo = getNaJiaAndLiuQin(mainHexagram.name, palace);
  const palaceStage = getLiuyaoPalaceStage(mainHexagram.name, palace.name);
  const shi = worldByStage[palaceStage];
  const shiYing = { shi, ying: shi > 3 ? shi - 3 : shi + 3 };
  const voids = getVoidBranches(ganzhi.day);

  // 变爻六亲仍以主卦的宫位五行为“我”。
  const changedYaosInfo = getNaJiaAndLiuQin(changedHexagram.name, palace);
  const isMoving = (yao: number) => yao === 6 || yao === 9;
  const changeType = (yao: number) => yao === 6 ? '老阴' : yao === 9 ? '老阳' : '静爻';

  const changingYaosResult = rawYaos.flatMap((yao, index) => isMoving(yao)
    ? [{ position: index + 1, isChanging: true, type: changeType(yao) }] : []);
  const { specialPattern, specialAdvice, isChaotic, chaoticReason } =
    getSpecialPattern(changingYaosResult.length, mainHexagram.name);

  const relationInput = [mainHexagram.name, changedHexagram.name, changingYaosResult.length > 0] as const;
  const hexagramRelations = getLiuyaoHexagramRelations(...relationInput);
  const fanfuRelations = getLiuyaoFanFuRelations(...relationInput);

  const movingBranches = changingYaosResult.map(({ position }) => ({ position, branch: yaosInfo[position - 1].dizhi }));
  const lineStates = yaosInfo.map((info, index) => {
    const isChanging = isMoving(rawYaos[index]);
    const changedInfo = isChanging ? changedYaosInfo[index] : null;
    const seasonState = getSeasonState(info.wuxing, monthBranch);
    const changeRelations = changedInfo
      ? getLiuyaoChangeRelations(info.wuxing, changedInfo.wuxing, info.dizhi, changedInfo.dizhi, voids.includes(changedInfo.dizhi))
      : [];
    const canSupport = isEffectiveLiuyaoMover({ isChanging, seasonState, changeRelations });
    return { isChanging, changedInfo, seasonState, changeRelations, canSupport };
  });

  const yaosDetail: LiuyaoChart['yaosDetail'] = yaosInfo.map((info, index) => {
    const { isChanging, changedInfo, seasonState, changeRelations } = lineStates[index];
    const isDayClashFlag = isLiuchong(info.dizhi, dayBranch);
    const isMonthBreakFlag = isLiuchong(info.dizhi, monthBranch);
    const changeDirection = changedInfo
      ? getLiuyaoChangeDirection(info.dizhi, changedInfo.dizhi)
      : null;

    const isVoid = voids.includes(info.dizhi);
    const supportingPositions = !isChanging && isDayClashFlag && !isMonthBreakFlag
      ? yaosInfo.flatMap((other, otherIndex) => lineStates[otherIndex].canSupport && isSheng(other.wuxing, info.wuxing) ? [otherIndex + 1] : [])
      : [];
    // 动爻逢日冲另属“动散章”，原文强调不能见冲即断散，因此只记录日辰冲动事实。
    const isHiddenMove = isLiuyaoHiddenMove(
      info.dizhi,
      monthBranch,
      dayBranch,
      isChanging,
      isVoid,
      supportingPositions.length > 0,
    );
    const hiddenMoveBasis: LiuyaoHiddenMoveBasis[] = [];
    if (isHiddenMove) {
      if (seasonState === '旺' || seasonState === '相') hiddenMoveBasis.push({ kind: '月令旺相', seasonState });
      if (isVoid && voidCanRise(info.wuxing, dayBranch, monthBranch)) hiddenMoveBasis.push({ kind: '旬空冲起' });
      if (supportingPositions.length) hiddenMoveBasis.push({ kind: '明动生扶', positions: supportingPositions });
    }
    const isDayBreakFlag = !isChanging && isDayClashFlag && !isHiddenMove;
    const changeRelation = getPrimaryLiuyaoChangeRelation(changeRelations);
    const dayLifeStage = getShiErGong(info.wuxing, dayBranch);
    // 动爻对本爻的生旺墓绝须来自另一爻；本爻自身的十二长生已由 shiErGong 单独记录。
    const movingLifeStages = movingBranches
      .filter(({ position }) => position !== index + 1)
      .map(({ position, branch }) => ({
        position,
        branch,
        stage: getShiErGong(info.wuxing, branch),
      }));
    const changedLifeStage = changedInfo ? getShiErGong(info.wuxing, changedInfo.dizhi) : undefined;
    const isDongMu = movingLifeStages.some(({ stage }) => stage === '墓');
    const isHuaMu = changedLifeStage === '墓';
    const isRiMuFlag = dayLifeStage === '墓';

    const liuhePartner = [dayBranch, monthBranch].find((branch) => isLiuhe(info.dizhi, branch));
    const yaoSanxing = [dayBranch, monthBranch].some((branch) =>
      info.dizhi !== branch && isSanxing(info.dizhi, branch));

    const line: LiuyaoChart['yaosDetail'][number] = {
      position: index + 1,
      rawValue: rawYaos[index],
      yaoType: mainYaos[index] as '阳' | '阴',
      isChanging,
      changeType: changeType(rawYaos[index]),
      sixGod: animals[index],
      sixRelative: info.liuqin,
      najiaDizhi: info.dizhi,
      wuxing: info.wuxing,
      isWorld: shiYing.shi === index + 1,
      isResponse: shiYing.ying === index + 1,
      isVoid,
      isDayClash: isDayClashFlag,
      isDayBreak: isDayBreakFlag,
      isMonthBreak: isMonthBreakFlag,
      isHiddenMove,
      seasonState,
      changeDirection,
      changeRelation,
      // 旧调用方的盘型保留原关系类型，完整数组保留新增的回头合。
      changeRelations: changeRelations as LiuyaoData['yaosDetail'][number]['changeRelations'],
      ...(changeRelations.includes('回头合') && changeRelations.includes('回头克') ? { changeCombination: '合中带克' as const } : {}),
      // 新增长支关系检测（临月建或日辰得令时不误标自刑）
      isSanxing: yaoSanxing,
      sanxingType: yaoSanxing ? getSanxingType(info.dizhi) || undefined : undefined,
      isLiuhe: liuhePartner !== undefined,
      liuhePartner,
      isLiuhai: isLiuhai(info.dizhi, dayBranch) || isLiuhai(info.dizhi, monthBranch),
      isRuMu: isRiMuFlag || isDongMu || isHuaMu,
      dayLifeStage,
      movingLifeStages,
      changedLifeStage,
      isDongMu,
      isHuaMu,
      shiErGong: getShiErGong(info.wuxing, info.dizhi),
      isRiMu: isRiMuFlag,
      changedYao: changedInfo ? { ...changedInfo, isVoid: voids.includes(changedInfo.dizhi) } : null,
    };
    // Keep the saved chart shape stable. The evidence payload serializes this derived basis.
    if (hiddenMoveBasis.length) Object.defineProperty(line, 'hiddenMoveBasis', { value: hiddenMoveBasis });
    return line;
  });
  const hiddenSpirits = buildHiddenSpirits(mainHexagram.name, palace, yaosDetail, voids, monthBranch);

  // 三合局取有力明动、暗动及变爻，且须至少两处不同爻位参与。
  const yaoBranches = yaosInfo.map((i) => i.dizhi);
  const sanheYaos = yaosDetail.filter((yao, index) => lineStates[index].canSupport || yao.isHiddenMove);
  const sanheEntries = sanheYaos.map((yao) => ({
    position: yao.position, branch: yao.najiaDizhi, isChanging: yao.isChanging,
    isVoid: yao.isVoid, isBroken: yao.isMonthBreak || yao.isDayBreak, isTomb: yao.isRuMu,
    isExternalTomb: yao.isRiMu || yao.isHuaMu,
    dongMuPositions: (yao.movingLifeStages ?? []).filter(({ stage }) => stage === '墓').map(({ position }) => position),
    changedEntry: yao.changedYao ? {
      position: yao.position, branch: yao.changedYao.dizhi, isVoid: yao.changedYao.isVoid,
      isBroken: isLiuchong(yao.changedYao.dizhi, monthBranch),
      isTomb: getShiErGong(yao.changedYao.wuxing, dayBranch) === '墓',
    } : undefined,
  }));
  const activeEntries = sanheEntries.flatMap((entry) => entry.changedEntry ? [entry, entry.changedEntry] : [entry]);
  const sanheWithDay = getLiuyaoSanheWithTriggerFromEntries(activeEntries, dayBranch, '日辰');
  const sanheWithMonth = getLiuyaoSanheWithTriggerFromEntries(activeEntries, monthBranch, '月建');
  const sanheInHexagramAll = collectLiuyaoInHexagramSanhe(sanheEntries);

  const firstSanhe = sanheInHexagramAll[0];
  const sanheInHexagram = firstSanhe && { group: firstSanhe.group, members: [...firstSanhe.members], description: firstSanhe.description };

  const sanxingInYaos = collectSanxingInBranches(yaoBranches);

  // 月卦身：“阳世从子月起，阴世从午月生，从初数至世方真”。
  const shiYaoType = mainYaos[shiYing.shi - 1];
  if (shiYaoType !== '阳' && shiYaoType !== '阴') throw new Error(`六爻世爻资料缺失：第${shiYing.shi}爻`);
  const guaShenBranch = getLiuyaoGuaShenBranch(shiYing.shi, shiYaoType === '阳');
  const guaShenAll = findLiuyaoGuaShenMatches(yaosDetail, guaShenBranch);
  const guaShen = guaShenAll[0] ? { ...guaShenAll[0] } : null;

  const result: LiuyaoData = {
    originalName: mainHexagram.name,
    changedName: changedHexagram.name,
    interName: interHexagram.name,
    yaoArray: rawYaos,
    changingYaos: changingYaosResult,
    sixGods: animals,
    sixRelatives: yaosInfo.map((info) => info.liuqin),
    najiaDizhi: yaosInfo.map((info) => info.dizhi),
    wuxing: yaosInfo.map((info) => info.wuxing),
    worldAndResponse: getWorldAndResponseArray(shiYing),
    voidBranches: voids,
    palace,
    palaceStage,
    ganzhi,
    specialPattern,
    specialAdvice,
    isChaotic,
    chaoticReason,
    yaosDetail,
    hiddenSpirits,
    hexagramRelations,
    fanfuRelations,
    sanheWithDay,
    sanheWithMonth,
    ...(sanheInHexagram ? { sanheInHexagram, sanheInHexagramAll } : {}),
    sanxingInYaos,
    guaShen,
    generation: cast.generation,
    timestamp,
    timezoneOffsetMinutes,
    ...(ziHourMode === '00:00' ? { ziHourMode } : {}),
    ...(correction ? { timeContext: {
      standard: 'true-solar' as const, longitude: correction.longitude, referenceTimestamp: timestamp,
      longitudeCorrectionMinutes: correction.longitudeCorrectionMinutes,
      equationOfTimeMinutes: correction.equationOfTimeMinutes, totalCorrectionMinutes: correction.totalCorrectionMinutes,
    } } : {}),
  };
  // Keep saved point and range charts compatible. Evidence serializes the full list.
  return Object.defineProperties(result, {
    guaShenAll: { value: guaShenAll },
    guaShenBranch: { value: guaShenBranch },
  }) as LiuyaoChart;
}
