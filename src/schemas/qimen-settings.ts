import { z } from 'zod';

/** 时家本命、时局和命录子盘用同一套排局参数。 */
export const qimenLayoutFields = {
  method: z.enum(['zhuanpan', 'feipan']).optional(),
  feipanMode: z.enum(['star-only', 'all-fly']).optional().describe('飞盘细分子口径（仅 method=feipan 适用）：默认 star-only（九星飞宫、八门八神环转）；all-fly 为九星、八门加中门、九神皆按洛书九宫飞布。'),
  juMethod: z.enum(['chaibu', 'zhirun', 'maoshan']).optional().describe('拆补、置闰或茅山道人法，仅时家和日家可选。'),
  centerPalace: z.enum(['kun2', 'yang-gen8-yin-kun2']).optional().describe('中五宫寄宫口径：默认 kun2（一律寄坤二）；yang-gen8-yin-kun2 为阳遁寄艮八、阴遁寄坤二。九宫全飞实落中宫，不用寄宫。'),
};
