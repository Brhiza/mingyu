import { z } from 'zod';
import { randomDivinationInput } from '../schema';
import { randomDivinationLabels, randomDivinationMethods } from '../random-methods';
import type { RuntimeContext } from '../runtime-context';
import { randomContext } from './random';

type Input = z.infer<typeof randomDivinationInput>;
export type RandomDivinationMethod = typeof randomDivinationMethods[number];
type Prompt = { text: string };
type SelectedResult = { version: string; method: string; currentTime: string; data: object; summary: { lines: string[] } };
type RandomResult = { data: { selectedMethod: RandomDivinationMethod; candidates: RandomDivinationMethod[]; result: SelectedResult }; summary: { title: string; lines: string[] }; prompt: Prompt };
type Executor = (method: RandomDivinationMethod, input: unknown, context?: RuntimeContext) => Promise<SelectedResult & { prompt: Prompt }>;

export function enabledRandomDivinationMethods(enabled?: readonly string[]): RandomDivinationMethod[] {
  return randomDivinationMethods.filter((method) => !enabled || enabled.includes(method));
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
    throw new Error('候选术数包含当前服务未启用的方法。');
  }
  const candidates = input.methods ?? enabledRandomDivinationMethods(enabled);
  if (!candidates.length) throw new Error('当前服务没有启用可供随机选择的术数。');
  return candidates;
}

export function randomTaiyiYear(currentTime: string) {
  return new Date(Date.parse(currentTime) + 8 * 3_600_000).getUTCFullYear();
}

export async function randomDivination(input: Input, currentTime: string, context: RuntimeContext | undefined, execute: Executor, randomSource?: () => number): Promise<RandomResult> {
  const candidates = randomCandidates(input, context);
  const selectedMethod = candidates[randomContext(randomSource).integer(candidates.length)];
  const common = { question: input.question, currentTime };
  // 太乙随机选择沿用年计，以北京时间所在公历年起局。
  const selectedInput = selectedMethod === 'taiyi'
    ? { ...common, taiyi: { scope: 'year', year: randomTaiyiYear(currentTime) } }
    : common;
  const { prompt, ...result } = await execute(selectedMethod, selectedInput, context);
  return { data: { selectedMethod, candidates, result },
    summary: { title: `随机选用${randomDivinationLabels[selectedMethod]}`, lines: result.summary.lines }, prompt };
}
