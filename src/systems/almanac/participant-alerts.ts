import { getBranchIndex, isBranch, isLiuchong, isStemChong, ZODIACS } from '../ganzhi-foundation';
import { formatPromptInstant } from '../shared/fixed-offset-time';
import type { calculateAlmanacData } from '../almanac';

export type AlmanacData = Awaited<ReturnType<typeof calculateAlmanacData>>;

const OPPOSITE_DIRECTION: Record<string, string> = {
  东: '西', 西: '东', 南: '北', 北: '南',
  正东: '西', 正西: '东', 正南: '北', 正北: '南',
  东北: '西南', 西南: '东北', 东南: '西北', 西北: '东南',
};

function computeOutcomeRatios(
  outcomes: readonly { intervals?: readonly { startTimestamp: number; endTimestamp: number }[] }[],
): number[] {
  const durations = outcomes.map((o) => {
    const span = o.intervals?.reduce((sum, it) => sum + Math.max(0, it.endTimestamp - it.startTimestamp), 0) ?? 0;
    return span > 0 ? span : 1;
  });
  const totalDuration = durations.reduce((sum, d) => sum + d, 0) || 1;
  return durations.map((d) => d / totalDuration);
}

export function formatOutcomeBranchConflicts(
  outcomes: readonly { conflicts: readonly { scope: string; targetBranch: string; type: string }[]; intervals?: readonly { startTimestamp: number; endTimestamp: number }[] }[],
  prefixName = '',
): string[] {
  if (!outcomes.length) return [];
  const labelOf = (c: { scope: string; targetBranch: string; type: string }) => `${c.scope === 'year' ? '年' : '日'}支${c.targetBranch}${c.type}`;
  if (outcomes.length === 1) {
    return [...new Set(outcomes[0]!.conflicts.map((c) => `${prefixName}${labelOf(c)}`))];
  }
  const ratios = computeOutcomeRatios(outcomes);
  const labelRatios = new Map<string, number>();
  for (let i = 0; i < outcomes.length; i++) {
    const seenInOutcome = new Set(outcomes[i]!.conflicts.map(labelOf));
    for (const lbl of seenInOutcome) {
      labelRatios.set(lbl, (labelRatios.get(lbl) ?? 0) + ratios[i]!);
    }
  }
  const common: string[] = [];
  const conditional: string[] = [];
  for (const [lbl, ratio] of labelRatios.entries()) {
    if (ratio >= 0.99) {
      common.push(`${prefixName}${lbl}`);
    } else {
      conditional.push(`${lbl}(约${Math.max(1, Math.round(ratio * 100))}%时段)`);
    }
  }
  if (conditional.length >= 2) {
    common.push(`${prefixName}${conditional.join('／')}（二者互斥）`);
  } else if (conditional.length === 1) {
    common.push(`${prefixName}${conditional[0]}`);
  }
  return common;
}

/** 汇总单日针对全部参与人的天克地冲及年日支冲刑害破冲突。 */
export function collectParticipantDayConflicts(
  day: AlmanacData['days'][number] | undefined,
  participants: AlmanacData['participants'],
): string[] {
  if (!day || !participants.length) return [];
  const stem = day.ganzhi.day[0] ?? '';
  const branch = day.ganzhi.day[1] ?? '';
  const out: string[] = [];
  for (const p of participants) {
    const rel = p.relationsByBranch.find((item) => item.candidateBranch === branch);
    const hits = rel ? formatOutcomeBranchConflicts(rel.outcomes, p.name) : [];
    const tkdcHits = p.variants.flatMap((v) => {
      const res: string[] = [];
      const ys = (v as { yearStem?: string }).yearStem;
      const ds = (v as { dayStem?: string }).dayStem;
      if (stem && ys && isStemChong(stem, ys) && isLiuchong(branch, v.yearBranch)) res.push(`${p.name}年柱${ys}${v.yearBranch}天克地冲`);
      if (stem && ds && isStemChong(stem, ds) && isLiuchong(branch, v.dayBranch)) res.push(`${p.name}日柱${ds}${v.dayBranch}天克地冲`);
      return res;
    });
    for (const h of [...tkdcHits, ...hits]) {
      if (!out.includes(h)) out.push(h);
    }
  }
  return out;
}

/** 将「冲申，煞北」转为包含生肖与坐向红线的白话避忌提示。 */
export function formatClashSafetyHint(clash: string): string {
  const m = clash.match(/冲([子丑寅卯辰巳午未申酉戌亥])[，,\s]*煞([东南西北]+)/u);
  if (!m) return clash;
  const [, branch, shaDir] = m;
  const zodiac = isBranch(branch) ? ZODIACS[getBranchIndex(branch)]! : branch;
  const oppDir = OPPOSITE_DIRECTION[shaDir] ?? '对向';
  return `冲${zodiac}(${branch}·属${zodiac}避主事)、煞${shaDir}(坐${shaDir}向${oppDir}宅忌)`;
}

/** 仅提炼参与人存在实质冲刑害破的地支与所选日期命中冲突清单（纯渲染期函数）。 */
export function formatAlmanacParticipantAlerts(
  participants: AlmanacData['participants'],
  selectedDays?: readonly AlmanacData['days'][number][],
): string[] {
  const personLines = participants.map((participant) => {
    const fmtClock = (ts: number) => formatPromptInstant(new Date(ts).toISOString(), {
      timezone: participant.basis.timezone ?? 8,
      timeZoneId: participant.basis.timeZoneId,
    });
    const variantRatios = participant.variants.length > 1
      ? computeOutcomeRatios(participant.variants)
      : [1];
    const variants = participant.variants.map((variant, i) => {
      const pctNote = participant.variants.length > 1
        ? `·约${Math.max(1, Math.round((variantRatios[i] ?? 0) * 100))}%候选时段`
        : '';
      return `${participant.variants.length > 1 ? `候选${i + 1}：` : ''}年支${variant.yearBranch}、日支${variant.dayBranch}${variant.intervals.length ? `（${variant.intervals.map((interval) => `${fmtClock(interval.startTimestamp)}至${fmtClock(interval.endTimestamp)}（不含终点）`).join('、')}${pctNote}）` : ''}`;
    }).join('；');
    const conflictItems = participant.relationsByBranch.flatMap((item) => {
      const ratios = item.outcomes.length > 1 ? computeOutcomeRatios(item.outcomes) : [1];
      const outcomeParts = item.outcomes.flatMap((outcome, i) => {
        if (!outcome.conflicts.length) return [];
        const pct = Math.max(1, Math.round((ratios[i] ?? 0) * 100));
        const prefix = item.outcomes.length > 1 ? `候选${i + 1}[${pct}%时段]:` : '';
        return [`${prefix}${outcome.conflicts.map((conflict) => `${conflict.scope === 'year' ? '年' : '日'}支${conflict.targetBranch}${conflict.type}${'detail' in conflict ? `:${conflict.detail}` : ''}`).join('、')}`];
      });
      return outcomeParts.length ? [`${item.candidateBranch}支（${item.stability}：${outcomeParts.join('/')}）`] : [];
    });
    const hitDates = (selectedDays ?? []).flatMap((day) => {
      const stem = day.ganzhi.day[0];
      const branch = day.ganzhi.day[1];
      const rel = participant.relationsByBranch.find((item) => item.candidateBranch === branch);
      const hits = rel ? formatOutcomeBranchConflicts(rel.outcomes) : [];
      const tkdcHits = participant.variants.flatMap((v) => {
        const res: string[] = [];
        const ys = (v as { yearStem?: string }).yearStem;
        const ds = (v as { dayStem?: string }).dayStem;
        if (stem && ys && isStemChong(stem, ys) && isLiuchong(branch, v.yearBranch)) res.push(`年柱${ys}${v.yearBranch}天克地冲`);
        if (stem && ds && isStemChong(stem, ds) && isLiuchong(branch, v.dayBranch)) res.push(`日柱${ds}${v.dayBranch}天克地冲`);
        return res;
      });
      const uniqueHits = [...new Set([...tkdcHits, ...hits])];
      return uniqueHits.length ? [`${day.date}(${day.ganzhi.day}日:${uniqueHits.join('、')})`] : [];
    });
    const baziText = participant.baziUsefulGod
      ? `\n八字喜忌（日主${participant.baziUsefulGod.dayMaster}${participant.baziUsefulGod.dayMasterElement}）：喜用${participant.baziUsefulGod.favorable.join('、') || '无'}；避忌${participant.baziUsefulGod.unfavorable.join('、') || '无'}。`
      : participant.baziUsefulGodNote
        ? `\n八字喜忌：${participant.baziUsefulGodNote}`
        : '';
    const chunkJoin = (items: string[], perLine: number, sep: string) => {
      if (items.length <= perLine) return items.join(sep);
      const rows: string[] = [];
      for (let i = 0; i < items.length; i += perLine) {
        rows.push(items.slice(i, i + perLine).join(sep));
      }
      return `\n  ${rows.join('\n  ')}`;
    };
    const conflictText = conflictItems.length ? chunkJoin(conflictItems, 4, '；') : '十二地支均无直接冲刑害破';
    const hitText = hitDates.length ? `\n所选日期命中冲突：${chunkJoin(hitDates, 5, '、')}。` : '';
    return `${participant.name}（${participant.basis.precision}${participant.basis.excludedSeconds ? `；排除${participant.basis.excludedSeconds}秒` : ''}）：${variants}。${baziText}\n命中冲刑害破地支：${conflictText}。${hitText}`;
  });
  if (participants.length >= 2 && selectedDays?.length) {
    const safeSharedDays = selectedDays.filter((day) => {
      const branch = day.ganzhi.day[1];
      return participants.every((p) => {
        const rel = p.relationsByBranch.find((item) => item.candidateBranch === branch);
        return (rel?.outcomes.flatMap((o) => o.conflicts) ?? []).length === 0;
      });
    });
    personLines.push(
      safeSharedDays.length
        ? `多参与人共同无直接冲刑害破交集日（${safeSharedDays.length}天）：${safeSharedDays.slice(0, 10).map((d) => `${d.date}(${d.ganzhi.day})`).join('、')}`
        : '多参与人交集提示：所选日期中暂无所有参与人均零地支冲刑害破之日，须按主事人优先避开天克地冲及正冲。',
    );
  }
  return personLines;
}
