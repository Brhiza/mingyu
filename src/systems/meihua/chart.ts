import { inputError } from '../../core/domain-error-base';
import referenceData from './data/chart-data.json';
import type { MeihuaSettings } from './types';
import { renderNote } from '../school-algorithms/shared';
import { createLunarDateReader } from '../lunar-calendar';
import { trueSolarTime } from '../astronomy/true-solar';
import { getCivilDateTimeAtFixedOffset } from '../shared/civil-time';
import { buildTrueSolarTimeContext } from '../shared/divination-clock';
import {
  getDivinationTime,
  getHistoricalBeijingSolarDayAt,
  getSolarTermName,
  getBranchWuxing,
  getSeasonState,
} from '../calendar';
import { VALID_WUXING, stepSixtyCycle, tryGetElementRelation } from '../ganzhi-foundation';
import { trigrams } from './trigrams';
import { findHexagramByTrigrams, resolveTiYongByMovingYao } from './hexagram';
import { estimateYingQiText } from './timing';
import { resolveTimeMethod, resolveNumberMethod, resolveSoundMethod, resolveCharacterMethod, resolveDirectionMethod, resolveRandomMethod, type MeihuaMethodResult } from './methods';

const seasonalTerms = referenceData.seasonalTerms;
const seasonByTerm = new Map(seasonalTerms.flatMap(([season, terms]) =>
  terms.split(' ').map((term) => [term, season] as const),
));

function seasonByMonth(month: number) {
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new Error('农历月份无效。');
  return (['春', '夏', '秋', '冬'] as const)[Math.floor((month - 1) / 3)];
}

const MOVING_YAO_NAMES = referenceData.MOVING_YAO_NAMES;
const MEIHUA_INPUT_FIELDS = referenceData.MEIHUA_INPUT_FIELDS as (keyof MeihuaSettings)[];
const MEIHUA_METHOD_INPUTS = referenceData.methodInputs;

const ELEMENT_DIRECTION_BY_RELATION = {
  比和: 'equal',
  生: 'generates',
  被生: 'generated-by',
  克: 'controls',
  被克: 'controlled-by',
} as const;

function elementRelationDirection(source: string, target: string) {
  const relation = tryGetElementRelation(source, target);
  return relation ? ELEMENT_DIRECTION_BY_RELATION[relation] : 'mixed';
}

const tiYongLabels = referenceData.tiYongLabels;

function tiYongDirection(yongElement: string, tiElement: string) {
  if (!VALID_WUXING.has(yongElement) || !VALID_WUXING.has(tiElement)) {
    throw new Error(`梅花易数体用五行无效：用${yongElement || '空'}、体${tiElement || '空'}。`);
  }
  return elementRelationDirection(yongElement, tiElement);
}

function getTiYongRelation(yongElement: string, tiElement: string): string {
  return tiYongLabels[tiYongDirection(yongElement, tiElement)];
}

function chartRelation(relation: string, yong: string, ti: string) {
  if (relation === '杂') throw new Error(`无法判断用卦${yong}与体卦${ti}的五行关系。`);
  return relation === '比和' ? '体用比和' : relation;
}

function interRelationToOriginalTi(
  sourceLabel: '体互' | '用互',
  sourceElement: string,
  originalTiElement: string,
) {
  if (!VALID_WUXING.has(sourceElement) || !VALID_WUXING.has(originalTiElement)) {
    throw new Error(`梅花易数${sourceLabel}五行无效：${sourceLabel}${sourceElement || '空'}、原体${originalTiElement || '空'}。`);
  }
  const direction = elementRelationDirection(sourceElement, originalTiElement);
  if (direction === 'mixed') throw new Error(`梅花易数无法判断${sourceLabel}${sourceElement}与原体${originalTiElement}的关系。`);
  const labels = {
    equal: `${sourceLabel}与原体比和`, generates: `${sourceLabel}生原体`, 'generated-by': `原体生${sourceLabel}`,
    controls: `${sourceLabel}克原体`, 'controlled-by': `原体克${sourceLabel}`,
  };
  return { direction, label: labels[direction] } as const;
}

export function getMeihuaTiYongSeasonEvaluation(
  relation: string,
  tiSeason: string,
  yongSeason: string,
): string {
  const tiStrong = tiSeason === '旺' || tiSeason === '相';
  const yongStrong = yongSeason === '旺' || yongSeason === '相';
  const { seasonContext: context, mutualControl, seasonNotes } = referenceData;
  const seasonContext = renderNote(context, { tiSeason, yongSeason });
  if (relation === '用克体') {
    return renderNote(mutualControl.template, {
      seasonContext, comparison: mutualControl.notes[Number(tiStrong) * 2 + Number(yongStrong)],
    });
  }
  const spec = Object.hasOwn(seasonNotes, relation) ? seasonNotes[relation as keyof typeof seasonNotes] : seasonNotes.default;
  const strong = spec.focus === 'yong' ? yongStrong : tiStrong;
  return renderNote(spec.template, { seasonContext, note: strong ? spec.strong : spec.weak });
}

/**
 * 依据《梅花易数》“用为始，互为中，变为终”的事态三阶段演化趋势机
 */
export function evaluateMeihuaTimelineTrend(params: {
  tiElement: string;
  originalYongElement: string;
  interTiElement: string;
  interYongElement: string;
  changedYongElement: string;
  changedTiElement?: string;
}): {
  trend: '先难后易' | '先顺后阻' | '始末顺畅' | '始终受制' | '中途多阻' | '未形成单向走势';
  summary: string;
} {
  const {
    tiElement,
    originalYongElement,
    interTiElement,
    interYongElement,
    changedYongElement,
    changedTiElement = tiElement,
  } = params;

  const start = tiYongDirection(originalYongElement, tiElement);
  const interTi = interRelationToOriginalTi('体互', interTiElement, tiElement);
  const interYong = interRelationToOriginalTi('用互', interYongElement, tiElement);
  const end = tiYongDirection(changedYongElement, changedTiElement);
  const favorable = (direction: ReturnType<typeof elementRelationDirection>) =>
    direction === 'generates' || direction === 'equal' || direction === 'controlled-by';
  const difficult = (direction: ReturnType<typeof elementRelationDirection>) =>
    direction === 'controls' || direction === 'generated-by';
  const startFavorable = favorable(start), endFavorable = favorable(end);
  const startDifficult = difficult(start), endDifficult = difficult(end);
  const midFavorable = favorable(interTi.direction) && favorable(interYong.direction);
  const midDifficult = difficult(interTi.direction) || difficult(interYong.direction);
  const summary = `主卦用/体：${tiYongLabels[start]}；互卦：${interTi.label}、${interYong.label}；变卦用/体：${tiYongLabels[end]}`;

  const trend = startDifficult && endFavorable ? '先难后易'
    : startFavorable && endDifficult ? '先顺后阻'
    : startFavorable && endFavorable && midFavorable ? '始末顺畅'
    : startDifficult && endDifficult && midDifficult ? '始终受制'
    : midDifficult ? '中途多阻' : '未形成单向走势';
  return { trend, summary };
}

type Trigram = (typeof trigrams)[number];

const trigramsByLines = new Map(Object.entries(trigrams).map(([index, trigram]) => [
  trigram.lines.join(''), { index: Number(index), trigram },
]));

function findTrigramByBottomUpLines(lines: number[]) {
  return trigramsByLines.get(lines.join(''));
}

function composeHexagram(lower: number[], upper: number[], kind: '互卦' | '变卦') {
  const lowerResult = findTrigramByBottomUpLines(lower);
  const upperResult = findTrigramByBottomUpLines(upper);
  if (!lowerResult || !upperResult) {
    const lowerLabel = kind === '互卦' ? '下互' : '下卦';
    const upperLabel = kind === '互卦' ? '上互' : '上卦';
    throw new Error(`梅花易数${kind}经卦匹配失败：${lowerLabel}${lower.join('')}、${upperLabel}${upper.join('')}。`);
  }
  const hexagram = findHexagramByTrigrams(upperResult.index, lowerResult.index);
  return { hexagram, upper: upperResult.trigram, lower: lowerResult.trigram };
}

function summarizeTrigram({ name, element, nature }: Trigram) {
  return { name, element, nature };
}

function summarizeHexagram(
  { name, symbol, description, yaoCi, yongCi }: ReturnType<typeof findHexagramByTrigrams>,
  upper: Trigram,
  lower: Trigram,
) {
  return { name, symbol, upper: upper.name, lower: lower.name, description, yaoCi, yongCi };
}

// savedRandom is only for rebuilding a previously drawn chart, never a public input.
export function generateMeihuaChart(date: Date, settings?: MeihuaSettings, savedRandom?: { upperTrigramIndex: number; lowerTrigramIndex: number; movingYaoIndex: number }) {
  const actualDiv = getDivinationTime(date);
  const timestamp = actualDiv.timestamp;
  const useTrueSolar =
    settings?.timeStandard === 'true-solar' && settings.longitude !== undefined;
  const correction = useTrueSolar ? trueSolarTime(date, settings.longitude!) : undefined;
  const effectiveDiv = correction
    ? getDivinationTime(new Date(correction.effectiveTimestamp))
    : actualDiv;
  const baseGanzhi = correction
    ? {
        year: actualDiv.ganzhi.year,
        month: actualDiv.ganzhi.month,
        day: effectiveDiv.ganzhi.day,
        hour: effectiveDiv.ganzhi.hour,
      }
    : actualDiv.ganzhi;
  const ziHourMode = settings?.ziHourMode ?? '23:00';
  const effectiveWall = getCivilDateTimeAtFixedOffset(new Date(effectiveDiv.timestamp), 8);
  const isLateZi = effectiveWall.hour === 23;
  // getDivinationTime 已在 23 时将 day 顺推至次日；00:00 口径需退回当日日柱。
  const ganzhi = isLateZi && ziHourMode === '00:00'
    ? { ...baseGanzhi, day: stepSixtyCycle(baseGanzhi.day, -1) }
    : baseGanzhi;
  const dayTimestamp = isLateZi && ziHourMode === '23:00'
    ? effectiveDiv.timestamp + 86_400_000
    : effectiveDiv.timestamp;
  const solarDay = getHistoricalBeijingSolarDayAt(dayTimestamp);
  const readLunarDate = createLunarDateReader();
  const lunarMonth = Math.abs(readLunarDate(solarDay).signedMonth);
  const timeInfo = { jieQi: getSolarTermName(timestamp) };
  const method = settings?.method ?? 'time';
  const acceptedInputs = Object.hasOwn(MEIHUA_METHOD_INPUTS, method) ? MEIHUA_METHOD_INPUTS[method] : undefined;
  if (acceptedInputs) for (const field of MEIHUA_INPUT_FIELDS) {
    if (settings?.[field] !== undefined && !acceptedInputs.includes(field)) throw inputError(`梅花易数${method}起卦不接受 ${field}。`, `meihua.${field}`);
  }
  const methodResult: MeihuaMethodResult = (() => {
    switch (method) {
      case 'number':
        return resolveNumberMethod(settings?.number ?? 0, ganzhi.hour.slice(-1));
      case 'sound':
        return resolveSoundMethod(settings?.soundCount ?? 0, ganzhi.hour.slice(-1));
      case 'character':
        return resolveCharacterMethod(settings ?? {});
      case 'direction': {
        if (!settings?.direction || !settings.objectType) throw inputError('方位起卦必须提供 direction 和 objectType', 'meihua');
        return resolveDirectionMethod(
          settings.direction,
          settings.objectType,
          ganzhi.hour.slice(-1),
        );
      }
      case 'random':
        return resolveRandomMethod(savedRandom);
      case 'time':
        return resolveTimeMethod(ganzhi, solarDay);
      default:
        throw inputError(`未知的梅花易数起卦方式: ${method}`, 'meihua.method');
    }
  })();

  const { upperTrigramIndex, lowerTrigramIndex, movingYaoIndex, calculation } = methodResult;
  calculation.timezoneOffsetMinutes = 480;
  if (correction) {
    calculation.timeStandard = 'true-solar';
    calculation.longitude = correction.longitude;
  }

  // 3. 确定主卦、互卦、变卦
  const upperTrigram = trigrams[upperTrigramIndex];
  const lowerTrigram = trigrams[lowerTrigramIndex];
  if (!upperTrigram || !lowerTrigram) {
    throw new Error(`梅花易数卦象索引越界: upper=${upperTrigramIndex}, lower=${lowerTrigramIndex}`);
  }
  const mainHexagram = findHexagramByTrigrams(upperTrigramIndex, lowerTrigramIndex);

  const mainLines = [...lowerTrigram.lines, ...upperTrigram.lines];
  const changedLines = [...mainLines];
  changedLines[movingYaoIndex - 1] = 1 - changedLines[movingYaoIndex - 1];

  // 《梅花易数》卷一《互卦起例》载“乾坤无互，互其变卦”：主卦为纯乾或纯坤时，改取变卦中间四爻。
  const mutualSourceLines =
    upperTrigramIndex === lowerTrigramIndex && (upperTrigramIndex === 1 || upperTrigramIndex === 8)
      ? changedLines
      : mainLines;
  const inter = composeHexagram(mutualSourceLines.slice(1, 4), mutualSourceLines.slice(2, 5), '互卦');
  const changed = composeHexagram(changedLines.slice(0, 3), changedLines.slice(3, 6), '变卦');

  // 定体用之法，以动爻为准：动爻所在的经卦为“用”，静止的另一经卦为“体”。
  // 动爻在四、五、上爻时，上卦为用、下卦为体；反之则下卦为用、上卦为体。
  const { tiGua, yongGua } = resolveTiYongByMovingYao(upperTrigram, lowerTrigram, movingYaoIndex);

  // 互卦与变卦均沿用原体方位，卷三《体用互变之诀》称“体在上，则上互为体互”。
  const movingInLower = movingYaoIndex <= 3;
  const { tiGua: interTiGua, yongGua: interYongGua } = resolveTiYongByMovingYao(inter.upper, inter.lower, movingYaoIndex);
  const { tiGua: changedTi, yongGua: changedYong } = resolveTiYongByMovingYao(changed.upper, changed.lower, movingYaoIndex);
  const movingYaoName = MOVING_YAO_NAMES[movingYaoIndex - 1];
  if (!movingYaoName) throw new Error(`梅花易数动爻层位无效：${movingYaoIndex}。`);
  const movingYaoCi = mainHexagram.yaoCi?.[movingYaoIndex - 1];
  if (!movingYaoCi) throw new Error(`梅花易数${mainHexagram.name}缺少第${movingYaoIndex}爻爻辞。`);

  const yaosDetail = mainLines.map((line, index) => {
    const isYong = index < 3 ? movingInLower : !movingInLower;
    return {
      position: index + 1,
      yaoType: (line === 1 ? '阳' : '阴') as '阳' | '阴',
      isChanging: index === movingYaoIndex - 1,
      tiYong: (isYong ? '用' : '体') as '用' | '体',
    };
  });

  // 四时旺衰：按《梅花易数》以月建地支定旺相休囚死，比季节粗分更精确。
  // 复用六爻的 getSeasonState（同令→旺，令生我→相，我生令→休，我克令→囚，令克我→死）。
  const monthBranch = ganzhi.month.slice(-1);
  const monthElement = getBranchWuxing(monthBranch);
  const tiSeasonState = getSeasonState(tiGua.element, monthBranch);
  const yongSeasonState = getSeasonState(yongGua.element, monthBranch);
  const season = seasonByTerm.get(timeInfo.jieQi) ?? seasonByMonth(lunarMonth);
  const tiYongRaw = getTiYongRelation(yongGua.element, tiGua.element);
  const changedRelation = chartRelation(getTiYongRelation(changedYong.element, changedTi.element), changedYong.element, changedTi.element);

  return {
    originalName: mainHexagram.name,
    changedName: changed.hexagram.name,
    interName: inter.hexagram.name,
    tiGua: summarizeTrigram(tiGua),
    yongGua: summarizeTrigram(yongGua),
    changedTiGua: summarizeTrigram(changedTi),
    changedYongGua: summarizeTrigram(changedYong),
    interTiGua: summarizeTrigram(interTiGua),
    interYongGua: summarizeTrigram(interYongGua),
    mainHexagram: {
      ...summarizeHexagram(mainHexagram, upperTrigram, lowerTrigram),
      movingYaoCi,
    },
    changedHexagram: summarizeHexagram(changed.hexagram, changed.upper, changed.lower),
    interHexagram: summarizeHexagram(inter.hexagram, inter.upper, inter.lower),

    // 动爻信息
    movingYao: {
      position: movingYaoIndex,
      description: `第${movingYaoIndex}爻动`,
      yaoName: movingYaoName,
    },

    analysis: {
      season,
      monthBranch,
      monthElement,
      tiYongRelation: chartRelation(tiYongRaw, yongGua.element, tiGua.element),
      tiSeasonState,
      yongSeasonState,
      // 体互最紧、用互次之，二者分别与原体核验，不把上下互的位置写反。
      inter1Relation: interRelationToOriginalTi('体互', interTiGua.element, tiGua.element).label,
      inter2Relation: interRelationToOriginalTi('用互', interYongGua.element, tiGua.element).label,
      changedRelation,
      changedTiYongRelation: changedRelation,
      tiYongRaw,
      tiYongSeasonEvaluation: getMeihuaTiYongSeasonEvaluation(tiYongRaw, tiSeasonState, yongSeasonState),
      timelineTrend: evaluateMeihuaTimelineTrend({
        tiElement: tiGua.element,
        originalYongElement: yongGua.element,
        interTiElement: interTiGua.element,
        interYongElement: interYongGua.element,
        changedYongElement: changedYong.element,
        changedTiElement: changedTi.element,
      }),
      yingQi: estimateYingQiText({
        movingYaoIndex,
        tiElement: tiGua.element,
        yongElement: yongGua.element,
        seasonState: tiSeasonState,
      }),
    },

    ganzhi,
    timestamp,
    ...(correction ? { timeContext: buildTrueSolarTimeContext(correction, timestamp) } : {}),
    yaosDetail,
    calculation,
  };
}
