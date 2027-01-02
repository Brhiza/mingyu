import { formatCappedList } from '../shared/list-format';
import { getBranchIndex, isBranch, isLiuchong, isStemChong, ZODIACS } from '../ganzhi-foundation';
import { formatPromptInstant } from '../shared/fixed-offset-time';
import { chinaDstCivilOffsetAt } from '../birth-time';
import { promptInlineValue } from '../../prompt/prompt-question';
import type { calculateAlmanacData } from '../almanac';
import { computeOutcomeRatios, conflictCoverage, coverageText } from './participant-evidence';

export type AlmanacData = Awaited<ReturnType<typeof calculateAlmanacData>>;

const OPPOSITE_DIRECTION: Record<string, string> = {
  东: '西', 西: '东', 南: '北', 北: '南',
  正东: '西', 正西: '东', 正南: '北', 正北: '南',
  东北: '西南', 西南: '东北', 东南: '西北', 西北: '东南',
};

function coverageLabels(items: ReturnType<typeof conflictCoverage>, prefix: string) {
  return items.map(({ label, common, ratio }) => prefix + label + (common ? '' : `(${coverageText(ratio)}时段)`));
}

export function formatOutcomeBranchConflicts(
  outcomes: readonly { conflicts: readonly { scope: string; targetBranch: string; type: string }[]; intervals?: readonly { startTimestamp: number; endTimestamp: number }[] }[],
  prefixName = '',
): string[] {
  if (!outcomes.length) return [];
  const labelOf = (c: { scope: string; targetBranch: string; type: string }) => `${c.scope === 'year' ? '年' : '日'}支${c.targetBranch}${c.type}`;
  return coverageLabels(conflictCoverage(outcomes, o => o.conflicts.map(labelOf)), prefixName);
}

function stemBranchHits(person: AlmanacData['participants'][number], stem: string, branch: string, name = '') {
  return coverageLabels(conflictCoverage(person.variants, v => {
    const hits: string[] = [];
    if (stem && v.yearStem && isStemChong(stem, v.yearStem) && isLiuchong(branch, v.yearBranch)) hits.push(`年柱${v.yearStem}${v.yearBranch}天克地冲`);
    if (stem && v.dayStem && isStemChong(stem, v.dayStem) && isLiuchong(branch, v.dayBranch)) hits.push(`日柱${v.dayStem}${v.dayBranch}天克地冲`);
    return hits;
  }), name);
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
    if (day.participation?.excludedIds.includes(p.id)) continue;
    const rel = p.relationsByBranch.find((item) => item.candidateBranch === branch);
    const name = promptInlineValue(p.name);
    const hits = rel ? formatOutcomeBranchConflicts(rel.outcomes, name) : [];
    const tkdcHits = stemBranchHits(p, stem, branch, name);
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
    if (selectedDays?.length && selectedDays.every(day => day.participation?.excludedIds.includes(participant.id))) {
      return `参与人编号${participant.id}：所选日期无可确认其已出生的完整候选时辰，不作日级比对。`;
    }
    const fmtClock = (ts: number) => formatPromptInstant(new Date(ts).toISOString(), {
      timezone: participant.basis.applyChinaDst ? chinaDstCivilOffsetAt(ts) : participant.basis.timezone ?? 8,
      timeZoneId: participant.basis.timeZoneId,
    });
    const variantRatios = participant.variants.length > 1
      ? computeOutcomeRatios(participant.variants)
      : [1];
    const variants = participant.variants.map((variant, i) => {
      const pctNote = participant.variants.length > 1
        ? `·${coverageText(variantRatios[i]!)}候选时段`
        : '';
      return `${participant.variants.length > 1 ? `候选${i + 1}：` : ''}年支${variant.yearBranch}、日支${variant.dayBranch}${variant.intervals.length ? `（${variant.intervals.map((interval) => `${fmtClock(interval.startTimestamp)}至${fmtClock(interval.endTimestamp)}（不含终点）`).join('、')}${pctNote}）` : ''}`;
    }).join('；');
    const conflictItems = participant.relationsByBranch.flatMap((item) => {
      const ratios = item.outcomes.length > 1 ? computeOutcomeRatios(item.outcomes) : [1];
      const outcomeParts = item.outcomes.flatMap((outcome, i) => {
        if (!outcome.conflicts.length) return [];
        const prefix = item.outcomes.length > 1 ? `候选${i + 1}[${coverageText(ratios[i]!)}时段]:` : '';
        return [`${prefix}${outcome.conflicts.map((conflict) => `${conflict.scope === 'year' ? '年' : '日'}支${conflict.targetBranch}${conflict.type}${'detail' in conflict ? `:${conflict.detail}` : ''}`).join('、')}`];
      });
      return outcomeParts.length ? [`${item.candidateBranch}支（${item.stability}：${outcomeParts.join('/')}）`] : [];
    });
    const hitDates = (selectedDays ?? []).flatMap((day) => {
      if (day.participation?.excludedIds.includes(participant.id)) return [];
      const stem = day.ganzhi.day[0];
      const branch = day.ganzhi.day[1];
      const rel = participant.relationsByBranch.find((item) => item.candidateBranch === branch);
      const hits = rel ? formatOutcomeBranchConflicts(rel.outcomes) : [];
      const tkdcHits = stemBranchHits(participant, stem, branch);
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
    const basis = [participant.basis.precision,
      participant.basis.excludedSeconds && `排除${participant.basis.excludedSeconds}秒`,
      participant.basis.applyChinaDst && '按中国历史夏令时表核时',
      participant.basis.trueSolarLongitude !== undefined && `八字用真太阳时（经度${participant.basis.trueSolarLongitude}°）`,
    ].filter(Boolean).join('；');
    return `${promptInlineValue(participant.name)}（${basis}）：${variants}。${baziText}\n命中冲刑害破地支：${conflictText}。${hitText}`;
  });
  if (participants.length >= 2 && selectedDays?.length) {
    const safeSharedDays = selectedDays.filter((day) => {
      if (day.participation?.excludedIds.length) return false;
      const branch = day.ganzhi.day[1];
      return participants.every((p) => {
        const rel = p.relationsByBranch.find((item) => item.candidateBranch === branch);
        return (rel?.outcomes.flatMap((o) => o.conflicts) ?? []).length === 0;
      });
    });
    personLines.push(
      safeSharedDays.length
        ? `多参与人共同无直接冲刑害破交集日（${safeSharedDays.length}天）：${formatCappedList(safeSharedDays, 10, { unit: '天', render: (d) => `${d.date}(${d.ganzhi.day})` })}`
        : selectedDays.every(day => day.participation?.excludedIds.length)
          ? '所选日期无全员已出生的完整候选时辰，不计算共同交集。'
          : '多参与人交集提示：所选日期中暂无所有参与人均零地支冲刑害破之日，须按主事人优先避开天克地冲及正冲。',
    );
    if (safeSharedDays.length && participants.some((p) => p.baziUsefulGod)) {
      const zeroPrimaryBaziDays = safeSharedDays.filter((day) => !day.baziMatch?.hasPrimaryUnfavorable);
      personLines.push(
        zeroPrimaryBaziDays.length
          ? `多参与人无冲且零主忌神交集日（${zeroPrimaryBaziDays.length}天）：${formatCappedList(zeroPrimaryBaziDays, 10, { unit: '天', render: (d) => `${d.date}(${d.ganzhi.day})` })}`
          : '多参与人无冲且零主忌神交集日：所选日期内暂无全员既无地支冲刑害破又零主忌神之日。',
      );
    }
  }
  return personLines;
}
