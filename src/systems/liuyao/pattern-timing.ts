import tables from './data/liuyao-data.json';
import { renderNote } from '../school-algorithms/shared';
import { getBranchWuxing, isChong, isHe, isKe, isSheng } from '../calendar';
import { KE_BY_MAP, LIUCHONG_MAP, LIUHE_MAP } from '../ganzhi-foundation';
import { brokenMonthTiming, formatNearestBranchDates, remainingMonthWindow } from './timing-calendar';
import { getShiErGong } from './life-stage';
import type { LiuyaoData } from './types';
import type { HiddenSpirit, Line } from './pattern-chains';

const text = tables.patternText;

const SANHE_WAIT_GROUPS = [
  { name: '水局', elem: '水', branches: ['申', '子', '辰'] as const },
  { name: '火局', elem: '火', branches: ['寅', '午', '戌'] as const },
  { name: '木局', elem: '木', branches: ['亥', '卯', '未'] as const },
  { name: '金局', elem: '金', branches: ['巳', '酉', '丑'] as const },
];

export function formatNearestExitVoidDate(data: LiuyaoData, voidBranch: string): string {
  return formatNearestBranchDates(data, [voidBranch], { requireNextXun: true, verbose: true });
}

export function buildYingQiHints(params: {
  data: LiuyaoData;
  monthBranch: string;
  dayBranch: string;
  activeYaos: readonly Line[];
  movingYaos: readonly Line[];
  targetVisibleYaos: readonly Line[];
  targetHiddenSpirits: readonly HiddenSpirit[];
  targetElem: string;
  byPosition: ReadonlyMap<number, Line>;
  heBanHints: readonly string[];
  question?: string;
}): string[] {
  const {
    data, monthBranch, dayBranch, activeYaos, movingYaos,
    targetVisibleYaos, targetHiddenSpirits, targetElem, byPosition, heBanHints, question,
  } = params;

  const yingQiHints: string[] = [];
  const seenYingQiBranches = new Set<string>();
  for (const yao of targetVisibleYaos) {
    const branch = yao.najiaDizhi;
    const clash = LIUCHONG_MAP[branch as keyof typeof LIUCHONG_MAP];
    const combine = LIUHE_MAP[branch as keyof typeof LIUHE_MAP];
    const kind = data.voidBranches.includes(branch) ? 'void'
      : monthBranch && isChong(branch, monthBranch) ? 'broken'
      : isHe(branch, dayBranch) || isHe(branch, monthBranch) ? 'combined'
      : yao.isChanging || yao.isHiddenMove ? 'moving' : 'static';
    const mode = yao.isChanging ? '明动' : yao.isHiddenMove ? '暗动' : '静';
    const key = `${branch}:${kind}:${mode}`;
    if (seenYingQiBranches.has(key)) continue;
    seenYingQiBranches.add(key);
    if (kind === 'static' && monthBranch && branch === monthBranch) {
      yingQiHints.push(
        `${branch}值月旺→看${branch}日/${clash}冲起(${formatNearestBranchDates(data, [branch, clash])})`,
      );
    } else if (kind === 'void') {
      const clashBranch = clash;
      const clashElem = clashBranch ? getBranchWuxing(clashBranch) : '';
      const clashOvercomesTarget = Boolean(clashElem && targetElem && isKe(clashElem, targetElem));
      const clashIsBroken = Boolean(yao.isMonthBreak && clashBranch === monthBranch);
      const exitDateNote = formatNearestExitVoidDate(data, branch);
      if (clashOvercomesTarget || clashIsBroken) {
        const constraint = [clashOvercomesTarget && '冲克防受制', clashIsBroken && '月破未解'].filter(Boolean).join('、');
        const wait = clashIsBroken ? `；另候${brokenMonthTiming(data, branch, combine)}` : '';
        const state = mode === '静' ? '静空' : `旬空→${mode}不作真空，`;
        yingQiHints.push(`用神/主轴${branch}${state}待${exitDateNote}填实（逢${clashBranch}日${constraint}${wait}）`);
      } else {
        const baseVoid = renderNote(text.timing[kind], {
          branch,
          clash: clashBranch,
          combine: LIUHE_MAP[branch as keyof typeof LIUHE_MAP],
        });
        yingQiHints.push(`${mode}爻·${baseVoid}（出空：${exitDateNote}；逢冲：${formatNearestBranchDates(data, [clash])}）`);
      }
    } else {
      const baseHint = renderNote(text.timing[kind], { branch, clash, combine });
      const near = kind === 'broken' ? brokenMonthTiming(data, branch, combine)
        : formatNearestBranchDates(data, kind === 'combined' ? [clash]
          : kind === 'moving' ? [branch, combine] : [branch, clash]);
      yingQiHints.push(`${mode}爻·${baseHint}(${near})`);
    }
  }

  const activeBranchSet = new Set(activeYaos.map((y) => y.najiaDizhi));
  const chartSanheEls = new Set(
    [data.sanheWithDay?.group, data.sanheWithMonth?.group, ...data.sanheInHexagramAll.map((x) => x.group)]
      .filter((g): g is string => Boolean(g))
      .map((g) => g[0] ?? ''),
  );
  const timeBranchSet = new Set([monthBranch, dayBranch].filter(Boolean));
  for (const group of SANHE_WAIT_GROUPS) {
    if (chartSanheEls.has(group.elem)) continue;
    const hitActive = group.branches.filter((b) => activeBranchSet.has(b));
    if (!hitActive.length) continue;
    const hitTime = group.branches.filter((b) => !activeBranchSet.has(b) && timeBranchSet.has(b));
    const totalPresent = [...hitActive, ...hitTime];
    if (totalPresent.length === 2) {
      const missing = group.branches.find((b) => !totalPresent.includes(b));
      if (missing) {
        const jiElem = targetElem ? (KE_BY_MAP as Record<string, string>)[targetElem] : undefined;
        const rel = targetElem
          ? (group.elem === targetElem
              ? '助主'
              : isSheng(group.elem, targetElem)
                ? '生主'
                : isKe(group.elem, targetElem)
                  ? '克主'
                  : isSheng(targetElem, group.elem)
                    ? '泄主'
                    : jiElem && isSheng(group.elem, jiElem)
                      ? `仇神${group.elem}生忌${jiElem}`
                      : '耗主')
          : '';
        const positions = data.yaosDetail.filter(y => y.najiaDizhi === missing).map(y => y.position).join('、');
        const subjectPulled = targetVisibleYaos.some((t) => (hitActive as readonly string[]).includes(t.najiaDizhi)) && Boolean(jiElem && isSheng(group.elem, jiElem));
        const relWithSelf = [rel, subjectPulled ? '用神自入仇局' : ''].filter(Boolean).join('·');
        const clashMissing = LIUCHONG_MAP[missing as keyof typeof LIUCHONG_MAP];
        const nearMissing = formatNearestBranchDates(data, [missing, ...(clashMissing ? [clashMissing] : [])]);
        const nearTag = nearMissing ? `，近${nearMissing}` : '';
        yingQiHints.push(positions
          ? hitActive.length === 1
            ? `虚合(仅一动支+日月+静${positions}爻${missing}，非三合，待${missing}日/月填实或${clashMissing}冲动成${group.name}${relWithSelf ? `·${relWithSelf}` : ''}${nearTag})`
            : `三合待引：${totalPresent.join('')}+静${positions}爻${missing}合${group.name}(待${missing}日值/冲动成局${relWithSelf ? `·${relWithSelf}` : ''}${nearTag})`
          : `虚一：${totalPresent.join('')}半合${group.name.replace(/局$/u, '')}(待${missing}${relWithSelf ? `·${relWithSelf}` : ''}${nearTag})`);
      }
    }
  }

  for (const h of targetHiddenSpirits) {
    const fly = byPosition.get(h.position);
    const chongFly = fly ? LIUCHONG_MAP[fly.najiaDizhi as keyof typeof LIUCHONG_MAP] : '';
    const near = formatNearestBranchDates(data, [h.najiaDizhi, chongFly].filter(Boolean));
    yingQiHints.push(
      `伏神${h.sixRelative}${h.najiaDizhi}→待${h.najiaDizhi}（值日透出）${chongFly ? `或${chongFly}（冲开飞神${fly?.najiaDizhi}）` : ''}月/日${near ? `(${near})` : ''}`,
    );
  }
  if (!yingQiHints.length && movingYaos.length === 1) {
    const m = movingYaos[0];
    const near = formatNearestBranchDates(data, [m.najiaDizhi, LIUHE_MAP[m.najiaDizhi as keyof typeof LIUHE_MAP]]);
    yingQiHints.push(`独发第${m.position}爻${m.najiaDizhi}→看${m.najiaDizhi}（逢值）或${LIUHE_MAP[m.najiaDizhi as keyof typeof LIUHE_MAP]}（逢合）月/日${near ? `(${near})` : ''}`);
  } else if (movingYaos.length === 5) {
    const staticYaos = data.yaosDetail.filter((y) => !y.isChanging);
    if (staticYaos.length === 1) {
      const s = staticYaos[0]!;
      const near = formatNearestBranchDates(data, [s.najiaDizhi, LIUCHONG_MAP[s.najiaDizhi as keyof typeof LIUCHONG_MAP]]);
      yingQiHints.push(`独静第${s.position}爻${s.najiaDizhi}（制衡焦点）→看${s.najiaDizhi}逢值或${LIUCHONG_MAP[s.najiaDizhi as keyof typeof LIUCHONG_MAP]}冲动月/日${near ? `(${near})` : ''}`);
    }
  }

  const seenChangedTiming = new Set<string>();
  for (const yao of activeYaos) {
    const chBr = yao.isChanging ? yao.changedYao?.dizhi : undefined;
    if (!chBr) continue;
    if (data.voidBranches.includes(chBr) && !seenChangedTiming.has(`${chBr}:void`)) {
      seenChangedTiming.add(`${chBr}:void`);
      const exitDateNote = formatNearestExitVoidDate(data, chBr);
      yingQiHints.push(`动变空：第${yao.position}爻${yao.najiaDizhi}化${chBr}落旬空→待${exitDateNote}填实`);
    }
    if (monthBranch && isChong(chBr, monthBranch) && !seenChangedTiming.has(`${chBr}:broken`)) {
      seenChangedTiming.add(`${chBr}:broken`);
      const chHe = LIUHE_MAP[chBr as keyof typeof LIUHE_MAP];
      yingQiHints.push(`动变月破：第${yao.position}爻${yao.najiaDizhi}化${chBr}月破→${brokenMonthTiming(data, chBr, chHe)}`);
    }
  }

  for (const hint of heBanHints) {
    const explicit = [...hint.matchAll(/([子丑寅卯辰巳午未申酉戌亥])冲/gu)].map((m) => m[1]!);
    const fallback = !explicit.length
      ? [...hint.slice(0, 2)].map((br) => LIUCHONG_MAP[br as keyof typeof LIUCHONG_MAP]).filter(Boolean)
      : [];
    const near = formatNearestBranchDates(data, explicit.length ? explicit : fallback);
    yingQiHints.push(near ? `${hint}(${near})` : hint);
  }

  if (question && monthBranch) {
    const targets = [...new Set([...targetVisibleYaos, ...targetHiddenSpirits].map(t => t.najiaDizhi))];
    const window = remainingMonthWindow(data, question, (b) => {
      const tags: string[] = [];
      if (targetElem && getShiErGong(targetElem, b) === '墓') {
        if (targetElem !== '土') tags.push(`${targetElem}墓`);
        else if (targets.some((br) => br !== b)) tags.push('土库(休囚方论墓)');
      }
      const el = getBranchWuxing(b);
      if (targetElem && isKe(el, targetElem)) {
        const clashes = targets.filter(t => isChong(b, t));
        tags.push(clashes.length ? `克主·冲${clashes.join('、')}` : '克主');
      } else if (targetElem === '火' && b === '丑') {
        tags.push('晦火');
      } else if (targetElem && isSheng(el, targetElem)) {
        tags.push('生主');
      }
      return tags.length ? `${b}(${tags.join('·')})` : b;
    });
    if (window) yingQiHints.push(window);
  }

  return yingQiHints;
}
