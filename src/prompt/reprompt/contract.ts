import { z } from 'zod';
import type { Method } from '../../method-meta';
import { randomDivinationMethods } from '../../core/random-methods';
import { POINT_CLOCK_VERSION, POINT_SNAPSHOT_METHODS } from '../../core/method-capabilities';
import { TOPIC_IDS } from '../../router-model/topic-domain-map';
import { isoTime } from '../../schemas/shared';
import { BEI_KINDS } from '../../systems/shared/shengbei';

const object = z.looseObject({});
const objects = z.array(object);

function savedInput(message: string) {
  return z.looseObject({ input: z.looseObject({}, { error: message }) });
}

const isRange = { required: ['kind'], properties: { kind: { const: 'range' } } };

const branchTimestamp = z.number().int().min(-8.64e15).max(8.64e15);
const originalClock = z.strictObject({ currentTime: isoTime, divinationTime: isoTime.optional() });
const timeBasis = z.strictObject({
  currentTime: isoTime, divinationTime: isoTime, source: z.enum(['current-time', 'explicit']),
});
// 只在整张点盘上校验占时信封，时段分支中的单张盘不单独签发。
const pointClock = z.looseObject({
  pointTimeInput: originalClock,
  timeBasis: timeBasis.extend({ originalInput: originalClock }),
  data: z.looseObject({
    timestamp: branchTimestamp,
    pointSnapshotTime: originalClock.extend({ version: z.literal(POINT_CLOCK_VERSION), timestamp: branchTimestamp }),
  }),
});
export const pointClockCondition = {
  if: { required: ['method', 'data'], properties: { method: { enum: [...POINT_SNAPSHOT_METHODS] }, data: { not: isRange } } },
  then: embeddedInputSchema(pointClock),
};
export function checkPointClock(value: { method: Method; data: Record<string, unknown> }, ctx: z.RefinementCtx) {
  if (!POINT_SNAPSHOT_METHODS.has(value.method) || value.data.kind === 'range') return;
  const parsed = pointClock.safeParse(value);
  if (!parsed.success) for (const issue of parsed.error.issues) {
    ctx.addIssue({ code: 'custom', path: issue.path, message: '原盘占时资料缺失或无效，请使用完整结果或重新排盘。',
      params: { domainCode: 'REPROMPT_SNAPSHOT_TAMPERED' } });
  }
}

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

export const qimenPointSnapshotSchema = z.looseObject({ timestamp: branchTimestamp, jiuGongGe: objects });
const manualOrRandom = z.enum(['manual', 'random']);
const ziHourMode = z.enum(['23:00', '00:00']);

const cards = z.looseObject({
  cards: z.array(z.looseObject({ id: z.number().int() })),
  spreadType: z.string(), spreadName: z.string(), timestamp: branchTimestamp,
  draw: z.looseObject({ deckSize: z.number().int().positive(), method: z.string(), order: objects.min(1) }),
  evidenceAnalysis: object,
});
const nestedResult = z.looseObject({
  method: z.enum(randomDivinationMethods),
  currentTime: isoTime,
  // 随机入口只转发 currentTime，不接受子盘另定占时。
  timeBasis: z.looseObject({ source: z.literal('current-time', { error: '随机占法必须按原计算时间起局。' }) }).optional(),
  data: object.meta({ not: isRange }),
}).superRefine((value, ctx) => {
  if (value.data.kind === 'range') {
    ctx.addIssue({ code: 'custom', path: ['data', 'kind'], message: '随机占法不能使用时段盘。' });
  } else {
    checkPointClock(value, ctx);
  }
}).meta(pointClockCondition);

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
  tarot: cards.extend({ cards: z.array(z.looseObject({ id: z.number().int(), reversed: z.boolean() })).min(1) }),
  lenormand: cards.extend({
    cards: z.array(z.looseObject({ id: z.number().int({ error: '雷诺曼牌面资料格式无效。' }) },
      { error: '雷诺曼牌面资料格式无效。' })).min(1),
    combinations: objects, layoutEvidence: z.array(z.string()),
    grandTableauLayout: z.enum(['9x4', '8x4+4']).optional(), focusTopic: z.enum(TOPIC_IDS).optional(),
  }).superRefine((value, ctx) => {
    for (const field of ['grandTableauLayout', 'focusTopic'] as const) {
      if ((value.spreadType === 'grandTableau') !== (value[field] !== undefined)) {
        ctx.addIssue({ code: 'custom', path: [field], message: '雷诺曼原牌阵与大桌布局或原题域不一致。',
          params: { domainCode: 'REPROMPT_SNAPSHOT_TAMPERED' } });
      }
    }
  }).meta({
    if: { properties: { spreadType: { const: 'grandTableau' } } },
    then: { required: ['grandTableauLayout', 'focusTopic'] },
    else: { properties: { grandTableauLayout: false, focusTopic: false } },
  }),
  xiaoliuren: pointOrRange(z.looseObject({ primary: object, timestamp: branchTimestamp })),
  ssgw: z.looseObject({
    number: z.number().int().min(1).max(92), timestamp: branchTimestamp, timeBasis,
    draw: z.looseObject({ method: manualOrRandom, selectedNumber: z.number().int(), poolSize: z.number().int().positive() }),
  }),
  'sanshan-shengbei': z.looseObject({
    timestamp: branchTimestamp, timeBasis, timeStandard: z.enum(['beijing', 'true-solar']),
    draw: z.looseObject({ method: z.enum(['random', 'manual', 'interactive']), casts: z.array(z.enum(BEI_KINDS)).length(4) }),
  }),
  zhuge: z.discriminatedUnion('mode', [
    z.looseObject({ mode: z.literal('coins'), symbol: z.string().regex(/^[●○]{5}$/u), draw: z.looseObject({ method: manualOrRandom }) }),
    z.looseObject({ mode: z.literal('numbers'), numbers: z.array(z.number().int().nonnegative()).length(3) }),
    z.looseObject({ mode: z.literal('text'), text: z.string().min(1) }),
  ], { error: '诸葛神数结果缺少有效取数或卦象资料。' }),
  runes: z.looseObject({ spread: z.string(), drawn: objects.min(1), timestamp: branchTimestamp,
    allowReversed: z.boolean(), drawMethod: z.string() }),
  'ziwei-cards': z.looseObject({ drawn: objects.min(1), timestamp: branchTimestamp, timeBasis,
    snapshot: z.looseObject({ divinationTime: isoTime, cardIds: z.array(z.string()).min(1),
      selectionMode: z.string(), deckScope: z.string() }) }),
  yapai: z.looseObject({ spread: z.string(), tiles: objects.min(1), timestamp: branchTimestamp,
    drawMode: z.string(), selectionMode: z.string(), integrity: z.string() }),
  horary: savedInput('卜卦占星结果缺少原始起盘输入。'),
  'wuyun-liuqi': savedInput('五运六气结果缺少原始输入。'),
  'huangji-jingshi': pointOrRange(savedInput('皇极经世结果缺少原始输入。'), 'chart'),
  jinkoujue: pointOrRange(z.looseObject({ calculation: object, timestamp: branchTimestamp })),
  liuren: pointOrRange(z.looseObject({ timestamp: branchTimestamp })),
  meihua: pointOrRange(z.looseObject({
    timestamp: branchTimestamp,
    calculation: z.looseObject({ ziHourMode, methodKey: z.enum(['time', 'number', 'sound', 'character', 'direction', 'random']) }),
  })),
  liuyao: pointOrRange(z.looseObject({
    timestamp: branchTimestamp, generation: z.looseObject({ method: z.enum(['time', 'manual', 'coins', 'yarrow']) }),
    yaoArray: z.array(z.number().int().min(6).max(9)).length(6), guaShenAll: objects,
    pendingSanhe: objects, sanheInHexagramAll: objects,
  })),
  taiyi: pointOrRange(savedInput('太乙结果缺少原始输入。').extend({ chart: object }), 'chart'),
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
