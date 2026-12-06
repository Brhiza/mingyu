import { astrolabeRangeInput } from '../schemas/index';
import { createRangeCollector } from './range-client';
import { remoteAstrolabeRangePageSize } from './worker-budget';
import { astrolabeRangeFingerprint, astrolabeRangeSamples, buildAstrolabeRangePromptMeta, renderAstrolabeRange } from '../systems/astrolabe-range';

export const createAstrolabeRangeCollector = () => createRangeCollector({
  method: 'astrolabe-range',
  schema: astrolabeRangeInput,
  defaultPageSize: (input) => input.flow ? 1 : 10,
  remotePageSize: remoteAstrolabeRangePageSize,
  inputKeys: ['birth', 'options', 'flow', 'prompt'],
  timestampOf: (chart) => Date.parse(chart?.basis?.utcDateTime),
  fingerprint: astrolabeRangeFingerprint,
  samples: (chart: Parameters<typeof astrolabeRangeSamples>[0]) => astrolabeRangeSamples(chart),
  savedInput: (input) => ({
    birth: input.birth,
    range: input.range,
    ...(input.options ? { options: input.options } : {}),
    ...(input.flow ? { flow: input.flow } : {}),
    ...(input.prompt ? { prompt: input.prompt } : {}),
  }),
  limitation: (input) => `已按整秒覆盖完整出生区间；首末盘为候选秒，不代表确定出生时刻。连续指标为逐秒采样最小值和最大值，圆周值按顺序展开，可能超出 0–360。${input.flow?.period ? '周期事件只覆盖当前周期页，事件时刻范围来自各出生秒采样。' : '未启用出生范围的周期事件扫描。'}收集器只校验分页一致性，不证明来源真实性。`,
  title: '西洋星盘出生范围（完整收集）',
  render: renderAstrolabeRange,
  promptMeta: (data, _input, timingMode) => buildAstrolabeRangePromptMeta(data, timingMode),
});

export const collectAstrolabeRange = createAstrolabeRangeCollector();
