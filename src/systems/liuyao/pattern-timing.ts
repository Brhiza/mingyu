import tables from './data/liuyao-data.json';
import { renderNote } from '../school-algorithms/shared';
import { getBranchWuxing, isChong, isHe, isKe, isSheng } from '../calendar';
import { getSixtyCycleIndex, getSixtyCycleName, KE_BY_MAP, LIUCHONG_MAP, LIUHE_MAP } from '../ganzhi-foundation';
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

const SOLAR_YEAR_MONTHS = ['寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥', '子', '丑'] as const;

export function formatNearestExitVoidDate(data: LiuyaoData, voidBranch: string): string {
  return formatNearestBranchDates(data, [voidBranch], { requireNextXun: true, verbose: true });
}

/** 扫描未来 30 日内命中目标地支的最近干支公历月日（复用真太阳时与晚子时口径）。 */
export function formatNearestBranchDates(
  data: LiuyaoData,
  targetBranches: readonly string[],
  options?: { requireNextXun?: boolean; maxDays?: number; limit?: number; verbose?: boolean },
): string {
  if (!Number.isFinite(data.timestamp) || !data.ganzhi?.day || !targetBranches.length) return '';
  let curIdx: number;
  try {
    curIdx = getSixtyCycleIndex(data.ganzhi.day);
  } catch {
    return '';
  }
  const targets = new Set(targetBranches.filter(Boolean));
  if (!targets.size) return '';
  const isTrueSolar = data.timeContext?.standard === 'true-solar' && Number.isFinite(data.timeContext.totalCorrectionMinutes);
  const baseTimestamp = isTrueSolar
    ? Math.floor((data.timestamp + data.timeContext!.totalCorrectionMinutes * 60_000) / 1000) * 1000
    : data.timestamp;
  const offsetMs = (isTrueSolar ? 480 : (data.timezoneOffsetMinutes ?? 480)) * 60_000;
  const startCivil = new Date(baseTimestamp + offsetMs);
  const lateZiShift = (data.ziHourMode ?? '23:00') === '23:00' && startCivil.getUTCHours() >= 23 ? 1 : 0;
  const maxDays = options?.maxDays ?? (options?.requireNextXun ? 12 : 30);
  const limit = options?.limit ?? 1;
  const hits: string[] = [];
  for (let d = 1; d <= maxDays; d += 1) {
    const nextIdx = (curIdx + d) % 60;
    const nextGz = getSixtyCycleName(nextIdx);
    if (!targets.has(nextGz[1]!)) continue;
    if (options?.requireNextXun && Math.floor(nextIdx / 10) === Math.floor(curIdx / 10)) continue;
    const targetCivil = new Date(baseTimestamp + (d + lateZiShift) * 86_400_000 + offsetMs);
    const m = targetCivil.getUTCMonth() + 1;
    const dNum = targetCivil.getUTCDate();
    hits.push(options?.verbose ? `${m}/${dNum} ${nextGz}日` : `${m}/${dNum}${nextGz}`);
    if (hits.length >= limit) break;
  }
  return hits.join('、');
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
  for (const yao of targetVisibleYaos.slice(0, 2)) {
    const branch = yao.najiaDizhi;
    if (seenYingQiBranches.has(branch)) continue;
    seenYingQiBranches.add(branch);
    const kind = data.voidBranches.includes(branch) ? 'void'
      : monthBranch && isChong(branch, monthBranch) ? 'broken'
      : isHe(branch, dayBranch) || isHe(branch, monthBranch) ? 'combined'
      : yao.isChanging ? 'moving' : 'static';
    if (kind === 'static' && monthBranch && branch === monthBranch) {
      yingQiHints.push(
        `${branch}值月旺→看${branch}日/${LIUCHONG_MAP[branch as keyof typeof LIUCHONG_MAP]}冲起`,
      );
    } else if (kind === 'void') {
      const clashBranch = LIUCHONG_MAP[branch as keyof typeof LIUCHONG_MAP] ?? '';
      const clashElem = clashBranch ? getBranchWuxing(clashBranch) : '';
      const clashOvercomesTarget = Boolean(clashElem && targetElem && isKe(clashElem, targetElem));
      const clashIsBroken = Boolean(yao.isMonthBreak && clashBranch === monthBranch);
      const exitDateNote = formatNearestExitVoidDate(data, branch);
      if (clashOvercomesTarget || clashIsBroken) {
        const movingVoidLines = data.yaosDetail.filter((y) => y.najiaDizhi === branch && (y.isChanging || y.isHiddenMove));
        const hasMovingVoid = movingVoidLines.length > 0;
        const movingModeText = movingVoidLines.some((y) => y.isChanging) && movingVoidLines.some((y) => y.isHiddenMove)
          ? '明动与暗动并见'
          : movingVoidLines.some((y) => y.isChanging)
            ? '明动'
            : '暗动';
        yingQiHints.push(hasMovingVoid
          ? `用神/主轴${branch}旬空→${movingModeText}不作真空，待${exitDateNote || `出旬${branch}`}填实（逢${clashBranch}日冲克防受制）`
          : `用神/主轴${branch}静空待${exitDateNote || `出旬${branch}`}填实（逢${clashBranch}冲克防受制）`);
      } else {
        const baseVoid = renderNote(text.timing[kind], {
          branch,
          clash: clashBranch,
          combine: LIUHE_MAP[branch as keyof typeof LIUHE_MAP],
        });
        yingQiHints.push(exitDateNote ? `${baseVoid}（出空：${exitDateNote}）` : baseVoid);
      }
    } else {
      const baseHint = renderNote(text.timing[kind], {
        branch,
        clash: LIUCHONG_MAP[branch as keyof typeof LIUCHONG_MAP],
        combine: LIUHE_MAP[branch as keyof typeof LIUHE_MAP],
      });
      const near = formatNearestBranchDates(data, [LIUHE_MAP[branch as keyof typeof LIUHE_MAP], branch], { limit: 1 });
      yingQiHints.push(near && !baseHint.includes(near) ? `${baseHint}(${near})` : baseHint);
    }
  }

  const activeBranchSet = new Set(activeYaos.map((y) => y.najiaDizhi));
  const staticYaoByBranch = new Map<string, Line>();
  for (const y of data.yaosDetail) {
    if (!activeBranchSet.has(y.najiaDizhi) && !staticYaoByBranch.has(y.najiaDizhi)) {
      staticYaoByBranch.set(y.najiaDizhi, y);
    }
  }
  const chartSanheEls = new Set(
    [data.sanheWithDay?.group, data.sanheWithMonth?.group, data.sanheInHexagram?.group,
      ...(data.sanheInHexagramAll ?? []).map((x) => x.group)]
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
        const stYao = staticYaoByBranch.get(missing);
        const subjectPulled = targetVisibleYaos.some((t) => (hitActive as readonly string[]).includes(t.najiaDizhi)) && Boolean(jiElem && isSheng(group.elem, jiElem));
        const relWithSelf = [rel, subjectPulled ? '用神自入仇局' : ''].filter(Boolean).join('·');
        yingQiHints.push(stYao
          ? hitActive.length === 1
            ? `虚合(仅1动+日月+静${stYao.position}爻${missing}，非三合，待${missing}日/月填实或${LIUCHONG_MAP[missing as keyof typeof LIUCHONG_MAP]}冲动成${group.name}${relWithSelf ? `·${relWithSelf}` : ''})`
            : `三合待引：${totalPresent.join('')}+静${stYao.position}爻${missing}合${group.name}(待${missing}日值/冲动成局${relWithSelf ? `·${relWithSelf}` : ''})`
          : `虚一：${totalPresent.join('')}半合${group.name.replace(/局$/u, '')}(待${missing}${relWithSelf ? `·${relWithSelf}` : ''})`);
      }
    }
  }

  for (const h of targetHiddenSpirits.slice(0, 1)) {
    const fly = byPosition.get(h.position);
    const chongFly = fly ? LIUCHONG_MAP[fly.najiaDizhi as keyof typeof LIUCHONG_MAP] : '';
    const near = formatNearestBranchDates(data, [h.najiaDizhi, chongFly].filter(Boolean), { limit: 1 });
    yingQiHints.push(
      `伏神${h.sixRelative}${h.najiaDizhi}→待${h.najiaDizhi}（值日透出）${chongFly ? `或${chongFly}（冲开飞神${fly?.najiaDizhi}）` : ''}月/日${near ? `(${near})` : ''}`,
    );
  }
  if (!yingQiHints.length && movingYaos.length === 1) {
    const m = movingYaos[0];
    const near = formatNearestBranchDates(data, [m.najiaDizhi, LIUHE_MAP[m.najiaDizhi as keyof typeof LIUHE_MAP]], { limit: 1 });
    yingQiHints.push(`独发第${m.position}爻${m.najiaDizhi}→看${m.najiaDizhi}（逢值）或${LIUHE_MAP[m.najiaDizhi as keyof typeof LIUHE_MAP]}（逢合）月/日${near ? `(${near})` : ''}`);
  } else if (movingYaos.length === 5) {
    const staticYaos = data.yaosDetail.filter((y) => !y.isChanging);
    if (staticYaos.length === 1) {
      const s = staticYaos[0]!;
      const near = formatNearestBranchDates(data, [s.najiaDizhi, LIUCHONG_MAP[s.najiaDizhi as keyof typeof LIUCHONG_MAP]], { limit: 1 });
      yingQiHints.push(`独静第${s.position}爻${s.najiaDizhi}（制衡焦点）→看${s.najiaDizhi}逢值或${LIUCHONG_MAP[s.najiaDizhi as keyof typeof LIUCHONG_MAP]}冲动月/日${near ? `(${near})` : ''}`);
    }
  }

  if (heBanHints.length) yingQiHints.push(...heBanHints);

  if (question && /(?:年底前|今年底|年内)/u.test(question) && monthBranch) {
    const mIdx = SOLAR_YEAR_MONTHS.indexOf(monthBranch as (typeof SOLAR_YEAR_MONTHS)[number]);
    if (mIdx >= 0 && mIdx < SOLAR_YEAR_MONTHS.length - 1) {
      const primaryBranch = targetVisibleYaos[0]?.najiaDizhi ?? targetHiddenSpirits[0]?.najiaDizhi;
      const excludeChou = /年底前|今年底/u.test(question);
      const remSlice = SOLAR_YEAR_MONTHS.slice(mIdx + 1).filter((b) => !(excludeChou && b === '丑'));
      const remNotes = remSlice.map((b) => {
        const tags: string[] = [];
        if (targetElem && getShiErGong(targetElem, b) === '墓' && targetElem !== '土') tags.push(`${targetElem}墓`);
        const el = getBranchWuxing(b);
        if (targetElem && el && isKe(el, targetElem)) {
          tags.push(primaryBranch && isChong(b, primaryBranch) ? `克主·冲${primaryBranch}` : '克主');
        } else if (targetElem === '火' && b === '丑') {
          tags.push('晦火');
        } else if (targetElem && el && isSheng(el, targetElem)) {
          tags.push('生主');
        }
        return tags.length ? `${b}(${tags.join('·')})` : b;
      });
      if (remNotes.length) {
        const nextYearChou = excludeChou && SOLAR_YEAR_MONTHS.slice(mIdx + 1).includes('丑') ? '（丑月入次年1月小寒后）' : '';
        yingQiHints.push(`年内余月节气窗(${monthBranch}后)：${remNotes.join('/')}月${nextYearChou}`);
      }
    }
  }

  return yingQiHints;
}
