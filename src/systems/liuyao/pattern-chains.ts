import { getBranchWuxing, getSeasonState, isChong, isHe, isKe, isSheng, isXing } from '../calendar';
import { isLiuhai, LIUCHONG_MAP, SHENG_BY_MAP } from '../ganzhi-foundation';
import { collectSanxingInBranches } from './chart';
import { hasReturnSupport } from './change-labels';
import type { adjudicateHiddenSpirits } from './hidden-spirit-verdict';
import { assessLiuyaoTransfer, classifyLiuyaoVoidStatus, evaluateLiuyaoMonthBreakStatus,
  isEffectiveLiuyaoMover, moverLimits, sourceStageLimit } from './line-strength';
import type { LiuyaoData } from './types';

export type Line = LiuyaoData['yaosDetail'][number];
export type HiddenSpirit = NonNullable<LiuyaoData['hiddenSpirits']>[number];
export type ClockEntry = readonly [label: string, branch: string, element: string];

const isHai = (a?: string, b?: string) => Boolean(a && b && isLiuhai(a, b));

const SIX_HE_ELEM: Record<string, string> = {
  子丑: '土', 丑子: '土', 寅亥: '木', 亥寅: '木', 卯戌: '火', 戌卯: '火',
  辰酉: '金', 酉辰: '金', 巳申: '水', 申巳: '水', 午未: '火土', 未午: '火土',
};

export function lineLabel(
  line: Pick<Line, 'position' | 'sixRelative' | 'najiaDizhi' | 'wuxing'>,
  withElement = true,
) {
  return `第${line.position}爻${line.sixRelative}${line.najiaDizhi}${withElement ? line.wuxing : ''}`;
}

export function isCompletePairSanxing(a: string, b: string, allBranches?: ReadonlySet<string>) {
  if (!isXing(a, b)) return false;
  if (['寅', '巳', '申'].includes(a) && ['寅', '巳', '申'].includes(b)) {
    return Boolean(allBranches && ['寅', '巳', '申'].every((x) => allBranches.has(x)));
  }
  if (['丑', '戌', '未'].includes(a) && ['丑', '戌', '未'].includes(b)) {
    return Boolean(allBranches && ['丑', '戌', '未'].every((x) => allBranches.has(x)));
  }
  return true;
}

export function collectTargetAxisChains(params: {
  data: LiuyaoData;
  clocks: readonly ClockEntry[];
  monthBranch: string;
  dayBranch: string;
  monthElem: string;
  dayElem: string;
  activeYaos: readonly Line[];
  movingYaos: readonly Line[];
  targetVisibleYaos: readonly Line[];
  primaryLine?: Line;
  targetHiddenSpirits: readonly HiddenSpirit[];
  targetPositions: ReadonlySet<number>;
  targetElem: string;
  hiddenVerdicts: ReturnType<typeof adjudicateHiddenSpirits>;
  shiYao?: Line;
  yingYao?: Line;
}) {
  const {
    data, clocks, monthBranch, dayBranch, dayElem, activeYaos, movingYaos,
    targetVisibleYaos, targetHiddenSpirits, targetPositions, targetElem, hiddenVerdicts, shiYao, yingYao,
  } = params;

  const supportChain: string[] = [];
  const resistanceChain: string[] = [];
  const rescueConditions: string[] = [];
  const secondaryChains: string[] = [];

  for (const yao of targetVisibleYaos) {
    const tag = lineLabel(yao);
    const yaoSupports: string[] = [];
    const yaoResists: string[] = [];

    if (yao.seasonState === '旺' || yao.seasonState === '相') yaoSupports.push(`月${yao.seasonState}`);
    else if (yao.seasonState) yaoResists.push(`月${yao.seasonState}`);

    for (const [label, branch, element] of clocks) {
      if (yao.najiaDizhi === branch) yaoSupports.push(`值${label}`);
      else if (element && isSheng(element, yao.wuxing) && !(branch === dayBranch && yao.isRiJue)) yaoSupports.push(`${label}${branch}生扶`);
      else if (element && isKe(element, yao.wuxing)) yaoResists.push(`${label}${branch}克制`);
    }

    if (isHe(yao.najiaDizhi, monthBranch)) yaoSupports.push('合月建');
    if (isHe(yao.najiaDizhi, dayBranch)) yaoSupports.push('合日辰');

    if (yao.isChanging) {
      const rels = yao.changeRelations ?? [];
      const changedStage = yao.changedLifeStage;
      yaoSupports.push(...[
        yao.changeDirection === '化进神' && '发动化进神',
        hasReturnSupport(yao) && '化回头生',
        (changedStage === '长生' || changedStage === '帝旺') && `化${changedStage}`,
      ].filter((value): value is string => Boolean(value)));
      yaoResists.push(...[
        rels.includes('回头克') && '化回头克', rels.includes('回头冲') && '化回头冲',
        yao.changeDirection === '化退神' && '化退神', yao.isHuaMu && '动而化墓',
        yao.isHuaJue && '动而化绝',
        (rels.includes('化空') || yao.changedYao?.isVoid) && '化空',
      ].filter((value): value is string => Boolean(value)));
    }

    if (yao.isMonthBreak) {
      yaoResists.push('月破');
      const mb = evaluateLiuyaoMonthBreakStatus({ yao, dayBranch, activeYaos });
      rescueConditions.push(`${tag}月破：${mb.condition}`);
    }
    if (yao.isDayBreak) yaoResists.push('日破');
    if (yao.isRiJue) yaoResists.push('日辰逢绝');
    if (yao.isRiMu) yaoResists.push('入日墓');
    if (yao.isDongMu) yaoResists.push('入动墓');
    if (yao.isVoid) {
      const va = classifyLiuyaoVoidStatus({ yao, monthBranch, dayBranch, activeYaos });
      yaoResists.push(`旬空（${va.status}）`);
      rescueConditions.push(`${tag}${va.status}（${va.reasons.join('、')}）：${va.condition}`);
    }

    if (yaoSupports.length) supportChain.push(`${tag}得${yaoSupports.join('、')}`);
    if (yaoResists.length) resistanceChain.push(`${tag}见${yaoResists.join('、')}`);
  }

  for (const hidden of targetHiddenSpirits) {
    const hTag = `伏神${lineLabel(hidden)}`;
    const fTag = `飞神${hidden.underYao.sixRelative}${hidden.underYao.najiaDizhi}${hidden.underYao.wuxing}`;
    const verdict = hiddenVerdicts.find(v => v.position === hidden.position && v.sixRelative === hidden.sixRelative);
    if (!verdict) continue;
    if (verdict.conditions.length) supportChain.push(`${hTag}见${verdict.conditions.join('、')}`);
    if (verdict.counters.length) resistanceChain.push(`${hTag}见${verdict.counters.join('、')}`);
    if (verdict.pending.length) rescueConditions.push(`${hTag}伏藏于${fTag}下：${verdict.pending.join('、')}`);
  }

  if (targetElem) {
    const target = params.primaryLine ?? { wuxing: targetElem };
    const { sources: activeYuanShen, taboos: activeJiShen, readySources, readyTaboos, connected } =
      assessLiuyaoTransfer(activeYaos, target, monthBranch);

    for (const ys of activeYuanShen) {
      const mode = ys.isChanging ? '明动' : '暗动';
      const ysImpairTags = moverLimits(ys, monthBranch);
      if (!isEffectiveLiuyaoMover(ys)) {
        resistanceChain.push(`原神${lineLabel(ys)}${mode}见${ysImpairTags.join('、')}，失令无力生用`);
        continue;
      }
      const stageLimit = sourceStageLimit(ys, target, monthBranch);
      if (stageLimit) {
        resistanceChain.push(`原神${lineLabel(ys)}${mode}，${stageLimit}，不计生扶`);
        continue;
      }
      const metalOnChouNote = targetElem === '金' && ys.najiaDizhi === '丑'
        && targetVisibleYaos.some((t) => t.seasonState === '旺' || t.seasonState === '相'
          || isHe(t.najiaDizhi, monthBranch) || isHe(t.najiaDizhi, dayBranch))
        ? '；旺金见丑论生不论墓'
        : '';
      const impairNote = ysImpairTags.length
        ? `（${ysImpairTags.join('、')}减力${metalOnChouNote}）`
        : metalOnChouNote
          ? `（${metalOnChouNote.slice(1)}）`
          : '';
      supportChain.push(`原神${lineLabel(ys)}${mode}生扶${impairNote}`);
    }

    for (const js of activeJiShen) {
      const mode = js.isChanging ? '明动' : '暗动';
      const selfImpairTags = moverLimits(js, monthBranch);
      const impact = !isEffectiveLiuyaoMover(js) ? '受制无力克用' : selfImpairTags.length ? '克力受限' : '克制';
      resistanceChain.push(`忌神${lineLabel(js)}${mode}${impact}`);
      if (selfImpairTags.length) {
        rescueConditions.push(`忌${lineLabel(js, false)}动见${selfImpairTags.join('、')}，克力受限`);
      }
    }

    if (connected) {
      const jsList = readyTaboos.map((line) => lineLabel(line)).join('、');
      const ysList = readySources.map((line) => lineLabel(line)).join('、');
      rescueConditions.push(`贪生忘克通关：${jsList}动生${ysList}`);
    } else if (activeJiShen.length && activeYuanShen.length) {
      resistanceChain.push('原忌虽同动但受制，未成通关');
    }

    const activeChouShen = activeYaos.filter(
      (y) => !targetPositions.has(y.position) && isEffectiveLiuyaoMover(y) && isKe(targetElem, y.wuxing),
    );
    const allJiInChart = data.yaosDetail.filter((y) => !targetPositions.has(y.position) && isKe(y.wuxing, targetElem));
    for (const cs of activeChouShen) {
      const mode = cs.isChanging ? '明动' : '暗动';
      const fedJi = allJiInChart.filter((j) => isSheng(cs.wuxing, j.wuxing));
      if (fedJi.length) {
        resistanceChain.push(`仇${cs.position}${cs.sixRelative}${cs.najiaDizhi}${mode}生忌${fedJi.map((j) => `${j.position}${j.sixRelative}${j.najiaDizhi}`).join('、')}`);
      }
    }

    for (const aux of movingYaos) {
      if (targetPositions.has(aux.position)) continue;
      const changedHitsTarget = Boolean(targetElem && aux.changedYao?.wuxing && isKe(aux.changedYao.wuxing, targetElem));
      const changedClashesTarget = Boolean(changedHitsTarget && aux.changedYao && targetVisibleYaos.some((t) => isChong(aux.changedYao!.dizhi, t.najiaDizhi)));
      const changedJiTag = changedHitsTarget && aux.changedYao
        ? `化出忌(${aux.changedYao.liuqin}${aux.changedYao.dizhi}${aux.changedYao.wuxing}${changedClashesTarget ? '冲克主' : '克主'})`
        : '';
      const isRelatedToAxis = isSheng(aux.wuxing, targetElem) || isKe(aux.wuxing, targetElem);
      if (isRelatedToAxis && !aux.isResponse && !changedHitsTarget) continue;
      const isJiShen = isKe(aux.wuxing, targetElem);
      const rels = aux.changeRelations ?? [];
      const chSeason = aux.isChanging && aux.changedYao?.wuxing ? getSeasonState(aux.changedYao.wuxing, monthBranch) : '';
      const chDayKe = Boolean(dayElem && aux.isChanging && aux.changedYao?.wuxing && isKe(dayElem, aux.changedYao.wuxing));
      const changedImpair = chSeason === '死' && chDayKe
        ? `变${aux.changedYao!.dizhi}遭月死日克`
        : (aux.isResponse || changedHitsTarget) && (chSeason === '死' || chDayKe)
          ? `变${aux.changedYao!.dizhi}${chSeason === '死' ? '月死' : ''}${chDayKe ? '日克' : ''}`
          : '';
      const auxImpair = isJiShen ? [] : [
        rels.includes('回头克') ? `化${aux.changedYao?.liuqin ?? ''}回头克` : '',
        rels.includes('化空') || aux.changedYao?.isVoid ? '化空' : '',
        changedImpair,
        aux.isResponse && aux.changeDirection === '化退神' ? '化退神' : '',
        aux.isResponse && aux.isHuaJue ? '化绝' : '',
        aux.isResponse && aux.isHuaMu ? '化墓' : '',
        aux.isMonthBreak ? '月破' : '',
        aux.isDayBreak ? '日破' : '',
      ].filter(Boolean);
      const yingOnShi = aux.isResponse && shiYao && isEffectiveLiuyaoMover(aux) && !targetPositions.has(shiYao.position)
        ? (isKe(aux.wuxing, shiYao.wuxing) ? '克世' : isSheng(shiYao.wuxing, aux.wuxing) ? '耗世' : '')
        : '';
      if ((yingOnShi || auxImpair.length) && !(isJiShen && !yingOnShi)) {
        const prefix = aux.isResponse ? '应爻' : '';
        const notes = [yingOnShi ? `动而${yingOnShi}` : '', auxImpair.length ? `见${auxImpair.join('、')}` : ''].filter(Boolean).join('且');
        resistanceChain.push(`${prefix}${lineLabel(aux)}明动${notes}`);
      }
      if (changedHitsTarget && changedJiTag) {
        secondaryChains.push(`${lineLabel(aux, false)}${changedJiTag}`);
      }
    }
    if (yingYao && !yingYao.isChanging && yingYao.isHiddenMove && !targetPositions.has(yingYao.position) && shiYao) {
      const yingOnShi = isKe(yingYao.wuxing, shiYao.wuxing) ? '克世' : isSheng(shiYao.wuxing, yingYao.wuxing) ? '耗世' : '';
      if (yingOnShi) resistanceChain.push(`应爻${lineLabel(yingYao)}暗动${yingOnShi}`);
    }
  }

  return { supportChain, resistanceChain, rescueConditions, secondaryChains };
}

export function collectActiveLineInteractions(params: {
  activeYaos: readonly Line[];
  monthBranch: string;
  dayBranch: string;
  targetElem: string;
}) {
  const { activeYaos, monthBranch, dayBranch, targetElem } = params;
  const primaryChains: string[] = [];
  const secondaryChains: string[] = [];
  const extraResistance: string[] = [];
  const heBanHints: string[] = [];

  const heMonthElem = monthBranch ? getBranchWuxing(monthBranch) : '';
  const isStrongBreaker = (br: string, paired: string) => {
    const brEl = getBranchWuxing(br);
    const pEl = getBranchWuxing(paired);
    const pSupported = paired === monthBranch || paired === dayBranch || (heMonthElem && isSheng(heMonthElem, pEl));
    const brSupported = br === monthBranch || br === dayBranch || (heMonthElem && isSheng(heMonthElem, brEl));
    if (monthBranch && isChong(br, monthBranch)) return false;
    if (pSupported && !brSupported && isKe(pEl, brEl)) return false;
    return true;
  };

  for (const yao of activeYaos) {
    if (yao.isChanging && yao.changedYao?.dizhi && isHai(yao.najiaDizhi, yao.changedYao.dizhi)) {
      primaryChains.push(`动变害：${yao.position}${yao.najiaDizhi}变${yao.changedYao.dizhi}害`);
    }
  }
  const baseActiveBranchCounts = new Map<string, number>();
  for (const y of activeYaos) {
    baseActiveBranchCounts.set(y.najiaDizhi, (baseActiveBranchCounts.get(y.najiaDizhi) ?? 0) + 1);
  }
  const activeSanxing = collectSanxingInBranches([
    ...activeYaos.map((y) => y.najiaDizhi),
    ...activeYaos.flatMap((y) => (y.isChanging && y.changedYao?.dizhi ? [y.changedYao.dizhi] : [])),
  ]);
  for (const sx of activeSanxing) {
    const needed = new Map<string, number>();
    for (const b of sx.branches) needed.set(b, (needed.get(b) ?? 0) + 1);
    const allInActive = [...needed.entries()].every(([b, count]) => (baseActiveBranchCounts.get(b) ?? 0) >= count);
    if (allInActive) {
      primaryChains.push(`动变刑：${sx.branches.join('')}${sx.type}`);
    } else {
      secondaryChains.push(`跨爻变刑：${sx.branches.join('')}${sx.type}`);
    }
  }

  for (let i = 0; i < activeYaos.length; i++) {
    for (let j = i + 1; j < activeYaos.length; j++) {
      const a = activeYaos[i]!;
      const b = activeYaos[j]!;
      if (isHe(a.najiaDizhi, b.najiaDizhi)) {
        const heEl = SIX_HE_ELEM[a.najiaDizhi + b.najiaDizhi] ?? '';
        const yuanElem = targetElem ? (SHENG_BY_MAP as Record<string, string>)[targetElem] : undefined;
        const heDirNote = heEl && targetElem
          ? (isKe(heEl, targetElem)
            ? `·合化忌${heEl}克主`
            : yuanElem && isKe(heEl, yuanElem)
              ? `·合化${heEl}克原神`
              : isSheng(heEl, targetElem)
                ? '·合化生主'
                : '')
          : '';
        extraResistance.push(`动合绊：${a.position}${a.najiaDizhi}合${b.position}${b.najiaDizhi}${heEl ? `(${heEl}绊${heDirNote})` : ''}`);
        const chA = LIUCHONG_MAP[a.najiaDizhi as keyof typeof LIUCHONG_MAP];
        const chB = LIUCHONG_MAP[b.najiaDizhi as keyof typeof LIUCHONG_MAP];
        const fmt = (br?: string, paired?: string) => {
          if (!br || !paired || !isStrongBreaker(br, paired)) return '';
          const el = getBranchWuxing(br);
          const warn = el && targetElem && isKe(el, targetElem) ? '·克主' : '';
          return `${br}冲${paired}${warn}`;
        };
        const choices = [fmt(chB, b.najiaDizhi), fmt(chA, a.najiaDizhi)].filter(Boolean);
        heBanHints.push(choices.length
          ? `${a.najiaDizhi}${b.najiaDizhi}绊待${choices.join('/')}`
          : `${a.najiaDizhi}${b.najiaDizhi}${heEl}绊待冲/泄`);
      }
      const bCh = b.isChanging ? b.changedYao?.dizhi : undefined;
      const aCh = a.isChanging ? a.changedYao?.dizhi : undefined;
      if (bCh && isChong(a.najiaDizhi, bCh)) {
        secondaryChains.push(`动变冲：${a.position}${a.najiaDizhi}与${b.position}${b.najiaDizhi}变${bCh}冲`);
      }
      if (aCh && isChong(b.najiaDizhi, aCh)) {
        secondaryChains.push(`动变冲：${b.position}${b.najiaDizhi}与${a.position}${a.najiaDizhi}变${aCh}冲`);
      }
      if (aCh && bCh && isHe(aCh, bCh)) {
        secondaryChains.push(`变合：${a.position}${aCh}合${b.position}${bCh}`);
      }
    }
  }

  return { primaryChains, secondaryChains, extraResistance, heBanHints };
}
