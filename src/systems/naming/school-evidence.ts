import type { z } from 'zod';
import type { chineseNameInput } from '../../schemas/reference';
import { nameReadingTones, type nameStructure } from '../naming-foundation';
import { formatBaziRuleSummary } from '../bazi/rule-summary';
import { baziRulesForBirth } from '../bazi/range-rules';
import guides from '../../prompt/schools/a.json';

type Input = z.infer<typeof chineseNameInput>;
type Analysis = ReturnType<typeof nameStructure>;
type School = NonNullable<NonNullable<Input['prompt']>['schools']>[number];

function evidence(analysis: Analysis, school: School, userGoal: boolean) {
  const a = analysis;
  switch (school) {
    case 'wuge': return a.gridDerivations.map(g => `${g.name}${g.expression}`).join('，');
    case 'sancai': return [...a.sancaiEvidence.positions, ...a.sancaiEvidence.relations].map(item => item.explanation).join('，');
    case 'yinxingyi': return a.chars.map(c => `${c.char}（${nameReadingTones(c).join('；') || '读音待核'}，${c.structure || '字形待核'}）`).join('→');
    case 'mingli': return `逐字五行${a.chars.map(c => c.char + (c.wuxing ?? '待核')).join('、')}。${userGoal ? '用户目标' : '稳定方向'}${a.preferredElements.join('、') || '未定'}，对应${a.elementMatches.join('、') || '无'}。条件方向${a.conditionalPreferredElements.join('、') || '未定'}，对应${a.conditionalElementMatches.join('、') || '无'}`;
  }
}

export function namingSchoolEvidence(input: Pick<Input, 'birthRange' | 'birth' | 'baziRules' | 'preferredElements'>, analyses: readonly Analysis[], schools?: readonly School[], selected?: readonly number[]) {
  const rules = baziRulesForBirth(input.baziRules, input.birthRange);
  if (!rules && !schools?.length) return '';
  const lines = rules ? [`出生八字排盘口径：${formatBaziRuleSummary(rules, 'natal')}。`] : [];
  if (schools?.length) {
    const focus = selected?.length ? selected.map(index => analyses[index]) : analyses.slice(0, 3);
    lines.push(selected?.length ? `按专轴优选的原表候选 ${selected.map(index => index + 1).join('、')} 取证，不改变生成顺序。`
      : analyses.length > 3 ? '按原排序取前三名对照，其余候选见原表。解读法不改变生成顺序。' : '逐项按原表核对。');
    for (const school of schools) {
      lines.push(`【${guides['chinese-name'][school].label}取证】`);
      if (school === 'yinxingyi' && focus.some(a => a.chars.some(c => nameReadingTones(c).length > 1))) {
        lines.push('多音字的平仄组合按首读暂计，姓名实际读音待核。');
      }
      if (school === 'mingli') {
        if (!input.birth && !input.birthRange) lines.push('未提供出生资料，不能推定命局喜忌。');
        if (input.preferredElements?.length) lines.push('所列目标五行由用户指定，不能反推命局。');
      }
      for (const a of focus) lines.push(`${a.surname}${a.given}：${evidence(a, school, Boolean(input.preferredElements?.length))}。`);
    }
  }
  return lines.join('\n');
}
