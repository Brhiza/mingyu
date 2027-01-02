// 六爻排盘：起卦结果和历法是输入，证据由调用方独立生成。
import type { LiuyaoData } from './types';
import { trueSolarTime } from '../astronomy/true-solar';
import { projectTrueSolarClock } from '../shared/divination-clock';
import { getCivilDateTimeAtFixedOffset } from '../shared/civil-time';
import { fromBottomUpLines, isMovingYao, isYangYao, mutualLines } from '../shared/hexagram-lines';
import { resolveLiuyaoZiHourMode } from '../defaults';
import { getDivinationTime, getVoidBranches } from '../calendar';
import { civilDayGanZhi, dayHourFromCivilDay } from '../shared/day-cycle';
import { castLiuyao } from './cast';
import { getSixAnimals, isLiuhe, isLiuhai, isSanxing, getSanxingType, getSeasonState, isLiuchong } from './relations';
import { getShiErGong } from './life-stage';
import { collectLiuyaoInHexagramSanhe, collectLiuyaoPendingSanhe, getLiuyaoSanheWithTriggerFromEntries } from './sanhe';
import { getLiuyaoChangeDirection, getLiuyaoChangeRelations } from './change';
import { canLiuyaoLineEnterTomb, isEffectiveLiuyaoMover, resolveLiuyaoStageEffects } from './line-strength';
import { collectSanxingInBranches, eightPalacePlacement, getLiuyaoFanFuRelations, getLiuyaoHexagramRelations, getNaJiaAndLiuQin, getSpecialPattern, hexagramsByBinary } from './hexagram';
import { buildHiddenSpirits, findLiuyaoGuaShenMatches, getLiuyaoGuaShenBranch } from './gua-shen-and-hidden-spirits';
export type { LiuyaoFanFuKind, LiuyaoFanFuRelationItem, LiuyaoFanFuRelations, LiuyaoFanFuScope } from './types';
export {
  collectSanxingInBranches, getLiuyaoFanFuRelations, getLiuyaoHexagramRelation, getLiuyaoHexagramRelations,
  getLiuyaoPalaceStage, getSpecialPattern, type LiuyaoHexagramRelation, type LiuyaoPalaceStage,
} from './hexagram';

export { evaluateLiuyaoHiddenSpiritInteraction, findLiuyaoGuaShenMatches, getLiuyaoGuaShenBranch } from './gua-shen-and-hidden-spirits';

export {
  classifyLiuyaoVoidStatus, evaluateLiuyaoMonthBreakStatus, isLiuyaoHiddenMove,
  type LiuyaoVoidAssessment, type LiuyaoMonthBreakAssessment,
} from './line-strength';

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

export type LiuyaoChart = LiuyaoData;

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
  const local = correction
    ? projectTrueSolarClock(timestamp, correction.longitude, correction.equationOfTimeMinutes)
    : getCivilDateTimeAtFixedOffset(date, timezoneOffsetMinutes / 60);
  const lateZi = ziHourMode === '00:00' && local.hour === 23;
  let ganzhi = actualGanzhi;
  if (correction || lateZi) {
    // 六爻的零点换日约定以盘上日干起时。真太阳时只改变钟表，不切换五鼠遁取日。
    ganzhi = { ...actualGanzhi, ...dayHourFromCivilDay(civilDayGanZhi(local), local.hour, ziHourMode, 'current-day') };
  }
  const rawYaos = cast.yaos;
  if (rawYaos.length !== 6) throw new Error(`六爻卦象必须恰好包含 6 爻，实际 ${rawYaos.length} 爻。`);
  const mainLines = rawYaos.map(value => Number(isYangYao(value)));
  const changedLines = mainLines.map((line, i) => isMovingYao(rawYaos[i]) ? 1 - line : line);
  const mainBinary = fromBottomUpLines(mainLines);
  const changedBinary = fromBottomUpLines(changedLines);
  const interBinary = fromBottomUpLines(mutualLines(mainLines));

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
  const { palace, palaceStage, shiYing } = eightPalacePlacement(mainHexagram.name);
  const yaosInfo = getNaJiaAndLiuQin(mainHexagram.name, palace);
  const voids = getVoidBranches(ganzhi.day);

  // 变爻六亲仍以主卦的宫位五行为“我”。
  const changedYaosInfo = getNaJiaAndLiuQin(changedHexagram.name, palace);
  const changeType = (yao: number) => yao === 6 ? '老阴' : yao === 9 ? '老阳' : '静爻';

  const changingYaosResult = rawYaos.flatMap((yao, index) => isMovingYao(yao)
    ? [{ position: index + 1, isChanging: true, type: changeType(yao) }] : []);
  const { specialPattern, specialAdvice, isChaotic, chaoticReason } =
    getSpecialPattern(changingYaosResult.length, mainHexagram.name);

  const relationInput = [mainHexagram.name, changedHexagram.name, changingYaosResult.length > 0] as const;
  const hexagramRelations = getLiuyaoHexagramRelations(...relationInput);
  const fanfuRelations = getLiuyaoFanFuRelations(...relationInput);

  const movingBranches = changingYaosResult.map(({ position }) => ({ position, branch: yaosInfo[position - 1].dizhi }));
  const yaosDetail: LiuyaoChart['yaosDetail'] = yaosInfo.map((info, index) => {
    const isChanging = isMovingYao(rawYaos[index]);
    const changedInfo = isChanging ? changedYaosInfo[index] : null;
    const seasonState = getSeasonState(info.wuxing, monthBranch);
    const changeRelations = changedInfo
      ? getLiuyaoChangeRelations(info.wuxing, changedInfo.wuxing, info.dizhi, changedInfo.dizhi, voids.includes(changedInfo.dizhi))
      : [];
    const isDayClashFlag = isLiuchong(info.dizhi, dayBranch);
    const isMonthBreakFlag = isLiuchong(info.dizhi, monthBranch);
    const changeDirection = changedInfo
      ? getLiuyaoChangeDirection(info.dizhi, changedInfo.dizhi)
      : null;

    const isVoid = voids.includes(info.dizhi);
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
    const isRiMuFlag = dayLifeStage === '墓' && canLiuyaoLineEnterTomb({
      wuxing: info.wuxing,
      najiaDizhi: info.dizhi,
      seasonState,
    });

    const liuhePartner = [dayBranch, monthBranch].find((branch) => isLiuhe(info.dizhi, branch));
    const yaoSanxing = [dayBranch, monthBranch].some((branch) =>
      info.dizhi !== branch && isSanxing(info.dizhi, branch));

    const line: LiuyaoChart['yaosDetail'][number] = {
      position: index + 1,
      rawValue: rawYaos[index],
      yaoType: mainLines[index] ? '阳' : '阴',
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
      // 先列日冲事实。暗动、日破须等其余明动爻和生墓关系齐备。
      isDayBreak: false,
      isMonthBreak: isMonthBreakFlag,
      isHiddenMove: false,
      seasonState,
      changeDirection,
      changeRelations,
      ...(changeRelations.includes('回头合') && changeRelations.includes('回头克') ? { changeCombination: '合中带克' as const } : {}),
      // 新增长支关系检测（临月建或日辰得令时不误标自刑）
      isSanxing: yaoSanxing,
      sanxingType: yaoSanxing ? getSanxingType(info.dizhi) || undefined : undefined,
      isLiuhe: liuhePartner !== undefined,
      liuhePartner,
      isLiuhai: isLiuhai(info.dizhi, dayBranch) || isLiuhai(info.dizhi, monthBranch),
      dayLifeStage,
      movingLifeStages,
      changedLifeStage,
      isHuaMu: false,
      shiErGong: getShiErGong(info.wuxing, info.dizhi),
      isRiMu: isRiMuFlag,
      changedYao: changedInfo ? { ...changedInfo, isVoid: voids.includes(changedInfo.dizhi) } : null,
    };
    return line;
  });
  resolveLiuyaoStageEffects(yaosDetail, monthBranch, dayBranch);
  const hiddenSpirits = buildHiddenSpirits(mainHexagram.name, palace, yaosDetail, voids, monthBranch);

  // 三合局取有力明动、暗动及变爻，且须至少两处不同爻位参与。
  const yaoBranches = yaosInfo.map((i) => i.dizhi);
  const sanheYaos = yaosDetail.filter(isEffectiveLiuyaoMover);
  const sanheEntries = sanheYaos.map((yao) => ({
    position: yao.position, branch: yao.najiaDizhi, isChanging: yao.isChanging,
    isVoid: yao.isVoid, isBroken: yao.isMonthBreak || yao.isDayBreak, isTomb: yao.isRuMu,
    isExternalTomb: yao.isRiMu || yao.isHuaMu,
    isHuaJue: Boolean(yao.isHuaJue),
    isRetreating: yao.changeDirection === '化退神',
    dongMuPositions: yao.dongMuPositions,
    changedEntry: yao.changedYao ? {
      position: yao.position, branch: yao.changedYao.dizhi,
      changedIsVoid: yao.changedYao.isVoid,
      changedIsBroken: isLiuchong(yao.changedYao.dizhi, monthBranch) || isLiuchong(yao.changedYao.dizhi, dayBranch),
      isTomb: canLiuyaoLineEnterTomb({
        wuxing: yao.changedYao.wuxing,
        najiaDizhi: yao.changedYao.dizhi,
        seasonState: getSeasonState(yao.changedYao.wuxing, monthBranch),
      })
        && !isLiuchong(yao.najiaDizhi, yao.changedYao.dizhi)
        && getShiErGong(yao.changedYao.wuxing, dayBranch) === '墓',
    } : undefined,
  }));
  // 日月三合局仅取本爻明动/暗动支，不混入变爻；卦内初三/四六合变在 collectLiuyaoInHexagramSanhe 独立核验。
  const sanheWithDay = getLiuyaoSanheWithTriggerFromEntries(sanheEntries, dayBranch, '日辰');
  const sanheWithMonth = getLiuyaoSanheWithTriggerFromEntries(sanheEntries, monthBranch, '月建');
  const sanheInHexagramAll = collectLiuyaoInHexagramSanhe(sanheEntries);
  const pendingSanhe = collectLiuyaoPendingSanhe(sanheYaos, [sanheWithDay, sanheWithMonth, ...sanheInHexagramAll]);

  const sanxingInYaos = collectSanxingInBranches(yaoBranches);

  // 月卦身：“阳世从子月起，阴世从午月生，从初数至世方真”。
  const shiLine = mainLines[shiYing.shi - 1];
  if (shiLine === undefined) throw new Error(`六爻世爻资料缺失：第${shiYing.shi}爻`);
  const guaShenBranch = getLiuyaoGuaShenBranch(shiYing.shi, shiLine === 1);
  const guaShenAll = findLiuyaoGuaShenMatches(yaosDetail, guaShenBranch);
  return {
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
    sanheInHexagramAll,
    pendingSanhe,
    sanxingInYaos,
    guaShenBranch,
    guaShenAll,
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
}
