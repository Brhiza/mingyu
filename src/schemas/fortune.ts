import { z } from 'zod';
import { fortuneBaziRules, ziweiRulesSchema } from './natal-rules';
import {
  baziBirth,
  baziBirthRange,
  classicsPromptFields,
  detailMode,
  integer,
  latitude,
  longitude,
  optionalGender,
  optionalName,
  requiredQuestionBase,
  targetDateSchema,
  uniqueSchools,
} from './shared';

export const fortuneInput = z.object({
  ...requiredQuestionBase,
  scope: z.enum(['daily', 'monthly', 'yearly']).optional().describe('运势周期：daily 日运（默认）、monthly 月运、yearly 年运。'),
  target: z.object({
    year: integer(1900, 2100),
    month: integer(1, 12).optional(),
    day: integer(1, 31).optional(),
  }).strict().superRefine((value, ctx) => {
    if (
      value.day !== undefined
      && value.month !== undefined
      && !targetDateSchema.safeParse({ year: value.year, month: value.month, day: value.day }).success
    ) {
      ctx.addIssue({ code: 'custom', message: `${value.year}年${value.month}月没有第 ${value.day} 日。` });
    }
  }).optional().describe('日运按公历日期，月运按公历月，年运按指定年份立春至下次立春。历法基准取北京正午，月运默认15日，年运默认6月15日，可显式指定月日。年运一月及立春前日期取该节气年尾段。省略目标时按当前北京时间定位。'),
  birth: baziBirth.optional().describe('可选个人出生资料；提供时生成结合个人命局喜忌、紫微流运与星盘行运的定制运势。'),
  birthRange: baziBirthRange.optional().describe('可选出生时间范围；提供时对各候选时段比较通用共性与差异。'),
  gender: optionalGender,
  baziRules: fortuneBaziRules.optional().describe('个人运势八字排盘规则，不改变通用黄历。'),
  ziweiRules: ziweiRulesSchema.optional().describe('个人运势紫微规则，须有出生资料和性别。'),
  caseName: optionalName.describe('可选案例名称，用于定制化报告与提示词称呼。'),
  location: z.object({
    latitude,
    longitude,
    locationName: z.string().trim().min(1).max(200).optional(),
  }).strict().optional().describe('可选出生地经纬度；提供精确出生资料与经纬度时叠加西洋星盘行运。'),
  prompt: z.object({
    topic: z.enum(['general', 'career', 'wealth', 'relationship', 'academic', 'health', 'decision']).optional(),
    detailMode,
    schools: uniqueSchools(['huangli', 'suiyun', 'hecan']).optional(),
    ...classicsPromptFields('fortune'),
  }).strict().optional(),
}).strict()
  .refine((value) => !value.baziRules || !!value.birth || !!value.birthRange, '八字规则需要个人出生资料。')
  .refine((value) => !value.ziweiRules || (!!value.birth && !!value.gender), '紫微规则需要出生资料和性别。')
  .refine((value) => !(value.birth && value.birthRange), '出生资料与出生范围不能同时提供')
  .refine((value) => {
    if (!value.target) return true;
    const scope = value.scope ?? 'daily';
    if (scope === 'daily') return value.target.month !== undefined && value.target.day !== undefined;
    if (scope === 'monthly') return value.target.month !== undefined;
    return value.target.day === undefined || value.target.month !== undefined;
  }, '日运目标需提供年/月/日，月运目标需提供年/月，年运指定基准日时须同时提供月份')
  .describe('运势推演（日运/月运/年运）：支持通用流时运势与选择个人案例的定制化运势，提供本地算法五维速览、时间轴趋势与定制 AI 报告提示词。');
