import { z } from 'zod';
import type { Method } from '../../method-meta';
import { randomDivinationMethods } from '../../core/random-methods';
import { isoTime } from '../../schemas/shared';

const object = z.looseObject({});
const objects = z.array(object);

function savedInput(message: string) {
  return z.looseObject({ input: z.looseObject({}, { error: message }) });
}

const isRange = { required: ['kind'], properties: { kind: { const: 'range' } } };

const branchTimestamp = z.number().int().min(-8.64e15).max(8.64e15);

export function rangeBranchesSchema(chartSchema: z.ZodObject = object, chartKey: 'data' | 'chart' = 'data') {
  return z.array(z.looseObject({
    [chartKey]: chartSchema,
    startTimestamp: branchTimestamp,
    endTimestamp: branchTimestamp,
    endExclusive: z.literal(true),
  }).refine((branch) => branch.startTimestamp < branch.endTimestamp, {
    path: ['endTimestamp'], message: '分支结束时间必须晚于起始时间。',
  })).min(1);
}

function pointOrRange(point: z.ZodObject, chartKey?: 'chart') {
  const branches = chartKey ? rangeBranchesSchema(object, chartKey) : rangeBranchesSchema(point);
  const range = z.looseObject({ kind: z.literal('range'), input: object, branches });
  return object.superRefine((value, ctx) => {
    const checked = (value.kind === 'range' ? range : point).safeParse(value);
    if (!checked.success) for (const issue of checked.error.issues) ctx.addIssue({ ...issue });
  }).meta({ if: isRange, then: embeddedInputSchema(range), else: embeddedInputSchema(point) });
}

export const qimenPointSnapshotSchema = z.looseObject({ jiuGongGe: objects });

const cards = z.looseObject({
  cards: z.array(z.looseObject({ id: z.number().int() })),
  spreadType: z.string(),
  draw: object,
  // The system verifier checks the saved time against the original calculation.
});
const nestedResult = z.looseObject({
  method: z.enum(randomDivinationMethods),
  currentTime: isoTime,
  data: object.meta({ not: isRange }),
});

// Only fields needed to read the original chart belong here. Each system
// verifies the remaining fields against the current calculation.
export const snapshotDataSchemas = {
  instant: savedInput('即时盘缺少起盘资料。'),
  'random-divination': z.looseObject({
    selectedMethod: z.enum(randomDivinationMethods),
    candidates: z.array(z.enum(randomDivinationMethods)).min(1).meta({ uniqueItems: true }),
    result: nestedResult,
  })
    .superRefine((value, ctx) => {
      if (value.selectedMethod !== value.result.method) {
        ctx.addIssue({ code: 'custom', path: ['result', 'method'],
          message: '随机占法结果缺少一致的已选术数和盘面。', params: { domainCode: 'REPROMPT_SNAPSHOT_TAMPERED' } });
      }
      if (!value.candidates.includes(value.selectedMethod) || new Set(value.candidates).size !== value.candidates.length) {
        ctx.addIssue({ code: 'custom', path: ['candidates'],
          message: '随机占法候选须互不重复并包含已选术数。', params: { domainCode: 'REPROMPT_SNAPSHOT_TAMPERED' } });
      }
    }).meta({ allOf: randomDivinationMethods.map((method) => ({
      if: { properties: { selectedMethod: { const: method } } },
      then: { properties: { candidates: { contains: { const: method } }, result: { properties: { method: { const: method } } } } },
    })) }),
  calendar: savedInput('历法结果缺少输入资料。'),
  zhouyi: savedInput('周易结果缺少查询资料。'),
  'number-energy': savedInput('数字能量结果缺少号码资料。'),
  'character-query': z.looseObject({ query: object }),
  'chinese-name': savedInput('姓名结果缺少输入资料。'),
  'chinese-naming': savedInput('姓名结果缺少输入资料。'),
  'bazi-reverse': savedInput('四柱反推结果缺少输入资料。'),
  tarot: cards,
  lenormand: cards.extend({
    cards: z.array(z.looseObject({ id: z.number().int({ error: '雷诺曼牌面资料格式无效。' }) },
      { error: '雷诺曼牌面资料格式无效。' })),
  }),
  xiaoliuren: pointOrRange(z.looseObject({ primary: object })),
  ssgw: z.looseObject({ number: z.number().int(), draw: object }),
  'sanshan-shengbei': z.looseObject({ draw: z.looseObject({ casts: z.array(z.string()).length(4) }) }),
  zhuge: z.union([z.looseObject({ symbol: z.string(), draw: object }),
    z.looseObject({ numbers: z.array(z.number()).length(3) }), z.looseObject({ text: z.string() })],
    { error: '诸葛神数结果缺少有效取数或卦象资料。' }),
  runes: z.looseObject({ spread: z.string(), drawn: objects }),
  'ziwei-cards': z.looseObject({ drawn: objects }),
  yapai: z.looseObject({ spread: z.string(), tiles: objects }),
  horary: savedInput('卜卦占星结果缺少原始起盘输入。'),
  'wuyun-liuqi': savedInput('五运六气结果缺少原始输入。'),
  'huangji-jingshi': pointOrRange(savedInput('皇极经世结果缺少原始输入。'), 'chart'),
  jinkoujue: pointOrRange(z.looseObject({ calculation: object })),
  liuren: pointOrRange(z.looseObject({ timestamp: z.number().int() })),
  meihua: pointOrRange(z.looseObject({ calculation: object })),
  liuyao: pointOrRange(z.looseObject({ generation: object })),
  taiyi: pointOrRange(savedInput('太乙结果缺少原始输入。'), 'chart'),
  qimen: pointOrRange(qimenPointSnapshotSchema),
  'qimen-lifetime': savedInput('奇门终身局结果缺少原始出生资料。'),
  bazi: savedInput('八字预览结果缺少原始出生资料。'),
  'bazi-synastry': savedInput('八字双盘结果缺少双方出生资料。'),
  bazhai: savedInput('八宅结果缺少原始资料。'),
  xuankong: savedInput('玄空结果缺少原始资料。'),
  residential: savedInput('住宅风水结果缺少原始资料。'),
  almanac: savedInput('黄历结果缺少原始资料。'),
  qizheng: savedInput('七政四余结果缺少出生资料。'),
  'qizheng-range': savedInput('七政出生范围结果缺少输入。'),
  ziwei: savedInput('紫微结果缺少出生资料。'),
  'ziwei-synastry': savedInput('紫微双盘结果缺少双方出生资料。'),
  'bazi-ziwei': savedInput('合参结果缺少出生资料。'),
  astrolabe: savedInput('星盘结果缺少出生资料。'),
  'astrolabe-synastry': savedInput('双盘结果缺少出生资料。'),
  'astrolabe-range': savedInput('星盘出生范围结果缺少输入。'),
  vedic: savedInput('印占结果缺少出生资料。'),
  suyao: savedInput('宿曜结果缺少出生资料。'),
  'human-design': savedInput('人类图结果缺少出生资料。'),
  maya: savedInput('玛雅历结果缺少出生资料。'),
  minglu: savedInput('命录结果缺少出生资料。'),
  fortune: savedInput('运势结果缺少输入资料。'),
} satisfies Record<Method, z.ZodType>;

export function embeddedInputSchema(schema: z.ZodType) {
  const { $schema: _dialect, ...keywords } = z.toJSONSchema(schema, { io: 'input' });
  return keywords;
}

export function whenMethod(method: Method, then: object) {
  return { if: { required: ['method'], properties: { method: { const: method } } }, then };
}
