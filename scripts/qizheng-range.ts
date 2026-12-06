import { qizhengRangeInput } from '../src/schemas/index';
import { collectQizhengRange } from '../src/core/qizheng-range-client';
import { buildQizhengRangePromptMeta, qizhengRange, renderQizhengRange } from '../src/systems/qizheng-range';
import { runRangeCli } from './range-cli';

await runRangeCli({
  method: 'qizheng-range', parse: (value) => qizhengRangeInput.parse(value),
  calculate: async (input) => (await qizhengRange(input)).data, collect: collectQizhengRange,
  render: (data, question, options, referenceTime) => renderQizhengRange(data, question, qizhengRangeInput.shape.prompt.parse(options), referenceTime),
  promptMeta: buildQizhengRangePromptMeta,
});
