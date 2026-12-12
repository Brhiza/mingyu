import { getPrimaryLiuyaoChangeRelation, type LiuyaoFullChangeRelation } from './change';
import tables from './data/evidence-data.json';
import { matchRules, type DeclarativeRule } from '../shared/declarative';
import { renderNote } from '../school-algorithms/shared';
import { classifyLiuyaoVoidStatus, evaluateLiuyaoMonthBreakStatus, isEffectiveLiuyaoMover } from './line-strength';
import type { LiuyaoChart } from './chart';
import type { LiuyaoData, LiuyaoHiddenSpirit, LiuyaoYaoDetail } from './types';
import { inspectSixLinePositions } from './line-index';
import { getBranchWuxing, getSeasonState, isKe, isLiuchong, isLiuhai, isLiuhe, isSanxing, isSheng } from './relations';
import { evidenceText } from './evidence-text';
import type {
  LiuyaoYaoReference, LiuyaoLineFact, LiuyaoHiddenSpiritFact,
  LiuyaoLineCoverageFact, LiuyaoHiddenSpiritCoverageFact,
} from './evidence-types';

const effectiveStages = new Set(tables.LIUYAO_EFFECTIVE_LIFE_STAGES);
const text = tables.lineText;
const strength = (stage?: string) => stage === '长生' || stage === '帝旺';
const strongSeason = (season?: string) => season === '旺' || season === '相';
const stageLabel = ({ position, branch, stage }: NonNullable<LiuyaoYaoDetail['movingLifeStages']>[number]) =>
  `第${position}爻${branch}${stage}`;
type Flag = 'isChanging' | 'isHiddenMove' | 'isWorld' | 'isResponse' | 'isRiMu' | 'isDongMu' | 'isHuaMu';
const flagRules = (flags: Partial<Record<Flag, string>>): DeclarativeRule<LiuyaoYaoDetail, string>[] =>
  (Object.entries(flags) as [Flag, string][]).map(([flag, produce]) => ({ when: (line) => Boolean(line[flag]), produce }));
const supportRules = flagRules(text.supportFlags);
const constraintRules = flagRules(text.constraintFlags);

export function getChangeRelations(yao: LiuyaoYaoDetail): LiuyaoFullChangeRelation[] {
  return [...new Set(yao.changeRelations ?? [])];
}

/** 《增删卜易·生旺墓绝章》：土爻有气，遇巳火论生。 */
function earthCanReceiveSiFire(
  yao: LiuyaoYaoDetail, monthBranch: string, dayBranch: string, activeYaos: readonly LiuyaoYaoDetail[],
) {
  if (yao.wuxing !== '土') return false;
  const dayElement = getBranchWuxing(dayBranch);
  return strongSeason(yao.seasonState) || getBranchWuxing(monthBranch) === '火'
    || dayElement === '土' || (dayBranch !== '巳' && isSheng(dayElement, yao.wuxing))
    || activeYaos.some((other) => other.position !== yao.position
      && other.najiaDizhi !== '巳' && isEffectiveLiuyaoMover(other) && isSheng(other.wuxing, yao.wuxing));
}

function buildVisibleReference(
  yao: LiuyaoYaoDetail,
  monthBranch: string,
  dayBranch: string,
  activeYaos: readonly LiuyaoYaoDetail[],
): LiuyaoYaoReference {
  const changeRelations = getChangeRelations(yao);
  const voidAssessment = yao.isVoid
    ? classifyLiuyaoVoidStatus({ yao, monthBranch, dayBranch, activeYaos })
    : null;
  const monthBreakAssessment = yao.isMonthBreak
    ? evaluateLiuyaoMonthBreakStatus({ yao, dayBranch, activeYaos })
    : null;
  const movingStages = yao.movingLifeStages ?? [];
  const monthBreakReasons = monthBreakAssessment?.reasons.join('、');
  const receiveSiFire = earthCanReceiveSiFire(yao, monthBranch, dayBranch, activeYaos);
  const daySiSupport = receiveSiFire && dayBranch === '巳' && yao.dayLifeStage === '绝';
  const changedSiSupport = receiveSiFire && yao.changedYao?.dizhi === '巳' && yao.changedLifeStage === '绝';
  const suppressEarthZiProsperous = yao.wuxing === '土' && dayBranch === '子' && yao.dayLifeStage === '帝旺';
  const support = [
    ...matchRules(yao, supportRules),
    strongSeason(yao.seasonState) ? `月令${yao.seasonState}` : '',
    yao.najiaDizhi === monthBranch ? '值月建' : '',
    yao.najiaDizhi === dayBranch ? '值日辰' : '',
    isLiuhe(yao.najiaDizhi, monthBranch) ? '合月建' : '',
    isLiuhe(yao.najiaDizhi, dayBranch) ? '合日辰' : '',
    changeRelations.includes('回头生') ? '回头生' : '',
    yao.changeDirection === '化进神' ? '化进神' : '',
    !suppressEarthZiProsperous && strength(yao.dayLifeStage) && `日辰${yao.dayLifeStage}`,
    daySiSupport && '日辰巳火生扶',
    ...movingStages.filter(({ position: moverPos, branch, stage }) =>
      receiveSiFire && branch === '巳' && stage === '绝'
      && activeYaos.some((other) => other.position === moverPos && isEffectiveLiuyaoMover(other)))
      .map(({ position: moverPos }) => `第${moverPos}爻巳火生扶`),
    strength(yao.changedLifeStage) && `化${yao.changedLifeStage}`,
    monthBreakAssessment?.hasRescue && renderNote(text.breakSupport, { reasons: monthBreakReasons }),
  ].filter((item): item is string => Boolean(item));
  const constraints = [
    voidAssessment && renderNote(text.voidText, { status: voidAssessment.status, reasons: voidAssessment.reasons.join('、') }),
    monthBreakAssessment && (monthBreakAssessment.hasRescue
      ? renderNote(text.rescuedBreak, { reasons: monthBreakReasons }) : text.broken),
    yao.isDayBreak && '日破',
    ['休', '囚', '死'].includes(yao.seasonState ?? '') && `月令${yao.seasonState}`,
    ...matchRules(yao, constraintRules),
    yao.dayLifeStage === '绝' && !daySiSupport && '日辰逢绝',
    yao.changedLifeStage === '绝' && !changedSiSupport && '动而化绝',
    changeRelations.includes('回头克') && '回头克',
    changeRelations.includes('回头冲') && '回头冲',
    (changeRelations.includes('化空') || yao.changedYao?.isVoid) && '变爻空亡',
    yao.changeDirection === '化退神' && '化退神',
  ].filter((item): item is string => Boolean(item));
  const changed = yao.changedYao;
  const changedYao = changed ? {
    sixRelative: changed.liuqin, branch: changed.dizhi, wuxing: changed.wuxing, isVoid: changed.isVoid,
    relation: getPrimaryLiuyaoChangeRelation(changeRelations), relations: changeRelations, direction: yao.changeDirection,
  } : undefined;
  return {
    key: `liuyao:reference:line:${yao.position}`,
    factKey: `本卦:第${yao.position}爻`,
    source: '本卦',
    status: '已匹配',
    position: yao.position,
    sixRelative: yao.sixRelative,
    branch: yao.najiaDizhi,
    wuxing: yao.wuxing,
    isWorld: yao.isWorld,
    isResponse: yao.isResponse,
    isChanging: yao.isChanging,
    isVoid: yao.isVoid,
    support,
    constraints,
    ...(changedYao ? { changedYao } : {}),
  };
}

function buildHiddenReference(
  spirit: LiuyaoHiddenSpirit,
  flyingLine?: LiuyaoYaoDetail,
): LiuyaoYaoReference {
  const { underYao: fly } = spirit;
  const flying = fly.sixRelative + fly.najiaDizhi;
  const flyGeneratesHide = isSheng(fly.wuxing, spirit.wuxing);
  const flyControlsHide = isKe(fly.wuxing, spirit.wuxing);
  const hideGeneratesFly = isSheng(spirit.wuxing, fly.wuxing);
  const hideControlsFly = isKe(spirit.wuxing, fly.wuxing);
  const flyEmergenceTags = [
    flyingLine?.isVoid ? '飞神旬空' : '',
    flyingLine?.isMonthBreak ? '飞神月破' : '',
    flyingLine?.isDayBreak ? '飞神日破' : flyingLine?.isDayClash ? '飞神受日冲' : '',
  ].filter(Boolean);

  return {
    key: `liuyao:reference:hidden:${spirit.position}:${spirit.sixRelative}`,
    factKey: `伏神:第${spirit.position}爻:${spirit.sixRelative}`,
    source: '伏神',
    status: '已匹配',
    position: spirit.position,
    sixRelative: spirit.sixRelative,
    branch: spirit.najiaDizhi,
    wuxing: spirit.wuxing,
    isVoid: spirit.isVoid,
    support: [
      flyGeneratesHide ? renderNote(text.flyingSupport, { flying }) : '',
      hideControlsFly ? `伏克飞神（出暴利透出）` : '',
      flyEmergenceTags.length ? renderNote(text.flyingEmerged, { tags: flyEmergenceTags.join('、') }) : '',
    ].filter(Boolean),
    constraints: [
      '伏藏待透',
      renderNote(text.hiddenCover, { flying: flying + fly.wuxing }),
      flyControlsHide ? `飞神克伏（压制较重）` : '',
      hideGeneratesFly ? '伏生飞神（泄气）' : '',
      spirit.isVoid ? '伏神空亡' : '',
    ].filter(Boolean),
  };
}

export function buildReferences(
  data: LiuyaoData, monthBranch: string, dayBranch: string,
  byPosition: ReadonlyMap<number, LiuyaoYaoDetail>,
) {
  const activeYaos = data.yaosDetail.filter((y) => y.isChanging || y.isHiddenMove);
  const visible = data.yaosDetail.map((yao) => buildVisibleReference(yao, monthBranch, dayBranch, activeYaos));
  const hidden = (data.hiddenSpirits ?? []).map((spirit) => buildHiddenReference(spirit, byPosition.get(spirit.position)));
  return { visible, hidden, activeYaos };
}

export function buildLineFacts(
  data: LiuyaoChart,
  monthBranch: string,
  dayBranch: string,
  references: LiuyaoYaoReference[],
): LiuyaoLineFact[] {
  return data.yaosDetail.map((yao, index) => {
    const reference = references[index];
    const roles: LiuyaoLineFact['roles'] = [
      ...(yao.isWorld ? (['世爻'] as const) : []),
      ...(yao.isResponse ? (['应爻'] as const) : []),
    ];
    const monthRelations = [
      yao.najiaDizhi === monthBranch ? '值月建' : '',
      isLiuhe(yao.najiaDizhi, monthBranch) ? '合月建' : '',
      yao.isMonthBreak ? '月破' : '',
      yao.najiaDizhi !== monthBranch && isSanxing(yao.najiaDizhi, monthBranch) ? '与月建成刑' : '',
    ].filter(Boolean);
    const dayElem = getBranchWuxing(dayBranch);
    const hasDayShengNote = isLiuhe(yao.najiaDizhi, dayBranch) || yao.najiaDizhi === dayBranch || reference.support.includes('日辰巳火生扶');
    const hasDayClashControl = yao.isHiddenMove || yao.isDayBreak || (yao.isChanging && yao.isDayClash);
    const dayRelations = [
      yao.najiaDizhi === dayBranch ? '值日辰' : '',
      isLiuhe(yao.najiaDizhi, dayBranch) ? '合日辰' : '',
      yao.isHiddenMove
        ? '日冲暗动'
        : yao.isDayBreak
          ? '日冲成破'
          : yao.isChanging && yao.isDayClash
            ? '日辰冲动'
            : '',
      yao.isRiMu ? '入日墓' : '',
      yao.najiaDizhi !== dayBranch && isSanxing(yao.najiaDizhi, dayBranch) ? '与日辰成刑' : '',
      reference.support.includes('日辰巳火生扶') ? '日辰巳火生扶' : '',
      !hasDayShengNote && isSheng(dayElem, yao.wuxing) ? '日生(五行)' : '',
      !hasDayClashControl && isKe(dayElem, yao.wuxing) ? '日克' : '',
    ].filter(Boolean);
    const movingRelations = [yao.isDongMu ? '入动墓' : '', yao.isHuaMu ? '动而化墓' : ''].filter(
      Boolean,
    );
    const activity: LiuyaoLineFact['activity'] = yao.isChanging
      ? '明动'
      : yao.isHiddenMove
        ? '暗动'
        : '静爻';
    const effectiveMovingLifeStages = undefined as typeof yao.movingLifeStages;
    const effectiveDayLifeStage = (yao.dayLifeStage === '绝' && !reference.constraints.includes('日辰逢绝'))
      || (yao.dayLifeStage === '墓' && !yao.isRiMu)
      ? undefined : yao.dayLifeStage;
    const effectiveChangedLifeStage = yao.changedLifeStage === '绝' && !reference.constraints.includes('动而化绝')
      ? undefined : yao.changedLifeStage;
    const changedYao = reference.changedYao && { ...reference.changedYao, relations: [...reference.changedYao.relations] };
    const promptText = [
      `第${yao.position}爻${yao.sixRelative}${yao.najiaDizhi}${yao.wuxing}`,
      `六神${yao.sixGod}`,
      roles.length ? roles.join('、') : '',
      activity,
      yao.seasonState ? `月令${yao.seasonState}` : '',
      monthRelations.join('、'),
      dayRelations.join('、'),
      movingRelations.join('、'),
      yao.isVoid ? '本爻空亡' : '',
      effectiveDayLifeStage && (effectiveStages.has(effectiveDayLifeStage) || (effectiveDayLifeStage === '死' && (yao.isWorld || yao.isResponse)))
        && !(effectiveDayLifeStage === '墓' && dayRelations.includes('入日墓'))
        && !(yao.wuxing === '土' && dayBranch === '子' && effectiveDayLifeStage === '帝旺')
        ? (effectiveDayLifeStage === '死' ? '长生日死' : `长生日${effectiveDayLifeStage}`)
        : '',
      effectiveMovingLifeStages ? '' : '',
      changedYao
        ? (() => {
            const changedSeason = getSeasonState(changedYao.wuxing, monthBranch);
            const changedMonthBreak = isLiuchong(changedYao.branch, monthBranch);
            const changedDayClash = isLiuchong(changedYao.branch, dayBranch);
            const changedDayBreak = changedDayClash && ['休', '囚', '死'].includes(changedSeason);
            const changedDayRel = isKe(dayElem, changedYao.wuxing)
              ? '变爻受日克'
              : isSheng(dayElem, changedYao.wuxing)
                ? '变爻得日生(五行)'
                : '';
            const changedStrengthTag = [
              changedMonthBreak
                ? '化月破'
                : changedDayBreak
                  ? '变日破'
                  : (changedSeason === '囚' || changedSeason === '死')
                    ? `月${changedSeason}`
                    : '',
              changedDayRel,
            ].filter(Boolean).join('、');
            const sameLineXing = isSanxing(yao.najiaDizhi, changedYao.branch)
              && !(['寅', '巳', '申'].includes(yao.najiaDizhi) && ['寅', '巳', '申'].includes(changedYao.branch)
                && !['寅', '巳', '申'].every((b) => data.yaosDetail.some((l) => l.najiaDizhi === b || (l.isChanging && l.changedYao?.dizhi === b))))
              && !(['丑', '戌', '未'].includes(yao.najiaDizhi) && ['丑', '戌', '未'].includes(changedYao.branch)
                && !['丑', '戌', '未'].every((b) => data.yaosDetail.some((l) => l.najiaDizhi === b || (l.isChanging && l.changedYao?.dizhi === b))));
            const sameLineHai = isLiuhai(yao.najiaDizhi, changedYao.branch);
            const extraChangeRels = [
              ...changedYao.relations,
              ...(sameLineXing ? ['动变相刑'] : []),
              ...(sameLineHai ? ['动变相害'] : []),
            ];
            return `化${changedYao.sixRelative}${changedYao.branch}${changedYao.wuxing}${effectiveChangedLifeStage && effectiveStages.has(effectiveChangedLifeStage) ? `、化${effectiveChangedLifeStage}` : ''}${changedStrengthTag ? `、${changedStrengthTag}` : ''}${changedYao.direction ? `、${changedYao.direction}` : ''}${extraChangeRels.length ? `、${extraChangeRels.join('、')}` : changedYao.isVoid ? '、变爻空亡' : ''}`;
          })()
        : '',
    ]
      .filter(Boolean)
      .join('；');
    return {
      key: reference.factKey,
      status: '已计算',
      position: yao.position,
      rawValue: yao.rawValue,
      yaoType: yao.yaoType,
      changeType: yao.changeType,
      sixGod: yao.sixGod,
      sixRelative: yao.sixRelative,
      najia: { branch: yao.najiaDizhi, wuxing: yao.wuxing },
      roles,
      activity,
      ...(yao.hiddenMoveBasis ? { hiddenMoveBasis: yao.hiddenMoveBasis } : {}),
      monthState: {
        branch: monthBranch,
        seasonState: yao.seasonState,
        relations: monthRelations,
      },
      dayState: { branch: dayBranch, relations: dayRelations },
      traditionalRelations: {
        twelveStage: yao.shiErGong,
        dayLifeStage: yao.dayLifeStage,
        movingLifeStages: yao.movingLifeStages,
        changedLifeStage: yao.changedLifeStage,
        sanxingType: yao.isSanxing ? yao.sanxingType : undefined,
        liuhePartner: yao.isLiuhe ? yao.liuhePartner : undefined,
        isLiuhai: Boolean(yao.isLiuhai),
        isRuMu: Boolean(yao.isRuMu),
      },
      isVoid: yao.isVoid,
      support: [...reference.support],
      constraints: [...reference.constraints],
      ...(changedYao ? { changedYao } : {}),
      promptText,
      ...evidenceText('line'),
    };
  });
}

export function buildHiddenSpiritFacts(data: LiuyaoData, references: LiuyaoYaoReference[]): LiuyaoHiddenSpiritFact[] {
  return (data.hiddenSpirits ?? []).map((spirit, index) => {
    const reference = references[index];
    const { sixRelative, najiaDizhi, wuxing } = spirit.underYao;
    return {
      key: reference.factKey,
      status: '已计算',
      position: spirit.position,
      sixRelative: spirit.sixRelative,
      najia: { branch: spirit.najiaDizhi, wuxing: spirit.wuxing },
      isVoid: spirit.isVoid,
      coveringLine: spirit.underYao,
      support: [...reference.support],
      constraints: [...reference.constraints],
      promptText: renderNote(text.hiddenLine, {
        position: spirit.position, sixRelative: spirit.sixRelative, branch: spirit.najiaDizhi, wuxing: spirit.wuxing,
        flying: sixRelative + najiaDizhi + wuxing, voidNote: spirit.isVoid ? '，伏神空亡' : '',
        interaction: spirit.interactionEffect ? `，${spirit.interactionEffect}` : '',
      }),
      ...evidenceText('hiddenSpirit'),
    };
  });
}

export function buildLineCoverageFact(lineFacts: LiuyaoLineFact[]): LiuyaoLineCoverageFact {
  const coverage = inspectSixLinePositions(lineFacts);
  const { missingPositions, duplicatePositions, invalidPositions } = coverage;
  const status = duplicatePositions.length || invalidPositions.length ? '爻位异常'
    : missingPositions.length ? '缺少爻位' : '完整';
  return {
    key: 'liuyao:line-coverage', status, ...coverage, lineFactKeys: lineFacts.map(({ key }) => key),
    promptText: renderNote(tables.lineCoverageText[status], {
      missing: missingPositions.join('、'), duplicate: duplicatePositions.join('、') || '无',
      invalid: invalidPositions.join('、') || '无',
    }),
    ...evidenceText('lineCoverage'),
  };
}

export function buildHiddenSpiritCoverageFact(
  data: LiuyaoData, facts: LiuyaoHiddenSpiritFact[],
): LiuyaoHiddenSpiritCoverageFact {
  const status = !Array.isArray(data.hiddenSpirits) ? '字段缺失' : facts.length ? '有伏神' : '无伏神';
  return {
    key: 'liuyao:hidden-spirit-coverage', status, hiddenSpiritFactKeys: facts.map(({ key }) => key),
    promptText: renderNote(tables.hiddenCoverageText[status], { count: facts.length }),
    ...evidenceText('hiddenSpiritCoverage'),
  };
}
