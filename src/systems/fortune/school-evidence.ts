import type { ComputedFortune, FortunePromptOptions } from '../fortune';
import { formatBaziRuleSummary } from '../bazi/rule-summary';
import { baziRulesForBirth } from '../bazi/range-rules';
import { fortuneFlowLayers } from './flow-layers';
import { resolveZiweiRules } from '../defaults';
import { formatZiweiRulesSummary } from '../ziwei/rule-summary';

export function fortuneSchoolEvidence(data: ComputedFortune, schools: NonNullable<FortunePromptOptions>['schools']) {
  const { input, baziSummary: bz, ziweiSummary: zw, calendar: day, overview } = data;
  const lines: string[] = [];
  const baziRules = baziRulesForBirth(input.baziRules, input.birthRange);
  if (baziRules) {
    lines.push(`八字排盘口径：${formatBaziRuleSummary(baziRules, 'fortune')}。通用黄历日期依北京时间正午，个人匹配在原盘各换柱时刻分段。`);
  }
  const hasZiweiMonths = data.timeline.months?.some(m => m.segments.some(p => p.ziweiPalace));
  if (input.ziweiRules && (zw || hasZiweiMonths)) lines.push(`紫微排盘口径：${formatZiweiRulesSummary(resolveZiweiRules(input.ziweiRules))}。`);
  for (const school of schools ?? []) {
    if (school === 'huangli') {
      const scope = data.scope === 'daily' ? '' : '宜忌仅限该基准日。';
      lines.push(`黄历择时：基准日${day.targetDate}（${day.lunarDate}，${day.weekday}），${day.ganzhi.day}日，${day.dayOfficer}日、${day.twelveStar}。宜${day.recommends.join('、') || '未列'}，忌${day.avoids.join('、') || '未列'}。${scope}`);
    }
    if (school === 'suiyun') {
      if (data.mixed) {
        lines.push(`基准时刻不推个人流运，已确认出生后的八字匹配${hasZiweiMonths ? '与紫微流月叠宫' : ''}见时间轴分段。`);
        continue;
      }
      const layers = bz && { year: `流年${bz.flowYearGanZhi}`, month: `流月${bz.flowMonthGanZhi}`, day: `流日${bz.flowDayGanZhi}` };
      lines.push(bz && layers ? `个人岁运：日主${bz.dayMaster ?? '待定'}，大运${bz.dayunGanZhi ?? '未定'}，${fortuneFlowLayers(data.scope).map(k => layers[k]).join('、')}。` : '未得个人八字，不判断命局岁运。');
      lines.push(zw ? `紫微命宫在${zw.natalMingPalace}，${zw.periodName}落${zw.decadalPalace ?? '未列'}，流年落${zw.yearlyPalace ?? '未列'}。` : '未得个人紫微运限，不补推落宫。');
    }
    if (school === 'hecan') {
      const entries = overview.scoreFactors.map(f => `${f.label}（${f.impact > 0 ? '+' : ''}${f.impact}）`);
      lines.push(`多盘合参：已列评分因子 ${entries.join('、') || '无'}。仅按可用子盘作相对比较，权重不代表概率。`);
    }
  }
  return lines;
}
