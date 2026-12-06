import { z } from 'zod';
import { randomDivinationInput } from '../schemas/divination';
import { inputError } from '../core/domain-error-base';
import { enabledRandomDivinationMethods, randomDivinationLabels, randomDivinationMethods } from '../core/random-methods';
import type { RuntimeContext } from '../core/runtime-context';
import { randomContext } from './random';
import { BEIJING_TIMEZONE_HOURS, HOUR_MS, parseIsoTimestamp } from './shared/fixed-offset-time';

type Input = z.infer<typeof randomDivinationInput>;
export type RandomDivinationMethod = typeof randomDivinationMethods[number];
type Prompt = { text: string };
type SelectedResult = { version: string; method: string; currentTime: string; data: object; summary: { lines: string[] } };
type RandomResult = { data: { selectedMethod: RandomDivinationMethod; candidates: RandomDivinationMethod[]; result: SelectedResult }; summary: { title: string; lines: string[] }; prompt: Prompt };
export type RandomDivinationExecutor = (method: RandomDivinationMethod, input: unknown, context?: RuntimeContext) => Promise<SelectedResult & { prompt: Prompt }>;

export const suppliedCardDrawMethods = {
  interactive: '用户逐张抽取牌面', manual: '用户按牌位手工录入', random: '界面随机抽取牌面',
} as const;

/** Shuffle an owned deck from the end so the random draws keep their original order. */
export function shuffleDeck<T>(deck: T[], randomIndex: (max: number) => number): T[] {
  for (let index = deck.length - 1; index > 0; index--) {
    const target = randomIndex(index + 1);
    [deck[index], deck[target]] = [deck[target], deck[index]];
  }
  return deck;
}

/** Use the forward partial Fisher–Yates algorithm for draws that only shuffle the selected prefix. */
export function drawWithoutReplacement<T>(deck: T[], count: number, randomIndex: (max: number) => number): T[] {
  for (let index = 0; index < count; index++) {
    const target = index + randomIndex(deck.length - index);
    [deck[index], deck[target]] = [deck[target], deck[index]];
  }
  return deck.slice(0, count);
}

export function randomDivinationSchema(enabled: readonly string[]) {
  const candidates = enabledRandomDivinationMethods(enabled);
  return randomDivinationInput.extend({
    methods: z.array(z.enum(candidates)).min(1).max(candidates.length)
      .refine((methods) => new Set(methods).size === methods.length, '候选术数不能重复。')
      .optional().describe(randomDivinationInput.shape.methods.description!),
  }).describe(randomDivinationInput.description!);
}

export function randomCandidates(input: Input, context?: RuntimeContext) {
  const enabled = context?.enabledMethods;
  if (input.methods && enabled && input.methods.some((method) => !enabled.includes(method))) {
    throw inputError('候选术数包含当前服务未启用的方法。', 'methods');
  }
  const candidates = input.methods ?? enabledRandomDivinationMethods(enabled);
  if (!candidates.length) throw inputError('当前服务没有启用可供随机选择的术数。', 'methods');
  return candidates;
}

export function randomTaiyiYear(currentTime: string) {
  return new Date(parseIsoTimestamp(currentTime) + BEIJING_TIMEZONE_HOURS * HOUR_MS).getUTCFullYear();
}

export async function randomDivination(input: Input, currentTime: string, context: RuntimeContext | undefined, executeRaw: RandomDivinationExecutor, randomSource?: () => number): Promise<RandomResult> {
  const candidates = randomCandidates(input, context);
  const selectedMethod = candidates[randomContext(randomSource).integer(candidates.length)];
  const common = { question: input.question, currentTime };
  // 太乙随机选择沿用年计，以北京时间所在公历年起局。
  const selectedInput = selectedMethod === 'taiyi'
    ? { ...common, taiyi: { scope: 'year', year: randomTaiyiYear(currentTime) } }
    : common;
  const { prompt, ...result } = await executeRaw(selectedMethod, selectedInput, context);
  return { data: { selectedMethod, candidates, result },
    summary: { title: `随机选用${randomDivinationLabels[selectedMethod]}`, lines: result.summary.lines }, prompt };
}
