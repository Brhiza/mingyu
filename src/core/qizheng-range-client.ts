import { qizhengRangeInput } from '../schemas/index';
import { createRangeCollector } from './range-client';
import { remoteQizhengRangePageSize } from './worker-budget';
import { buildQizhengRangePromptMeta, qizhengRangeFingerprint, qizhengRangeSamples, renderQizhengRange } from '../systems/qizheng-range';

export const collectQizhengRange = createRangeCollector({
  method: 'qizheng-range',
  schema: qizhengRangeInput,
  defaultPageSize: (input) => input.periodEvents ? 1 : 30,
  remotePageSize: remoteQizhengRangePageSize,
  inputKeys: ['birth', 'options', 'prompt', 'flow', 'gender', 'periodEvents'],
  timestampOf: (chart) => chart?.basis?.utcTimestamp,
  fingerprint: qizhengRangeFingerprint,
  samples: qizhengRangeSamples,
  savedInput: (input) => ({
    birth: input.birth,
    range: input.range,
    ...(input.options ? { options: input.options } : {}),
    ...(input.gender ? { gender: input.gender } : {}),
    ...(input.flow ? { flow: input.flow } : {}),
    ...(input.periodEvents !== undefined ? { periodEvents: input.periodEvents } : {}),
    ...(input.prompt ? { prompt: input.prompt } : {}),
  }),
  limitation: (input) => `已按整秒覆盖完整区间；连续指标为采样最小最大值。圆周指标从首值开始逐秒展开，可能超出 0–360。${input.periodEvents ? '周期事件仅覆盖结果列出的星曜与相位；时间范围为出生采样所得最小值和最大值。' : '流曜仅为指定瞬时，未扫描周期事件。'}收集器只校验分页一致性，不证明来源真实性。`,
  title: '七政四余出生范围（完整收集）',
  render: renderQizhengRange,
  promptMeta: (data, _input, timingMode) => buildQizhengRangePromptMeta(data, timingMode),
});
