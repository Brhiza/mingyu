import { astrolabeRangeInput } from '../src/schemas/index';
import { collectAstrolabeRange } from '../src/core/astrolabe-range-client';
import { astrolabeRange, buildAstrolabeRangePromptMeta, renderAstrolabeRange } from '../src/systems/astrolabe-range';
import { runRangeCli } from './range-cli';

await runRangeCli({
  method: 'astrolabe-range', parse: (value) => astrolabeRangeInput.parse(value),
  calculate: async (input) => (await astrolabeRange(input)).data, collect: collectAstrolabeRange,
  render: (data, question, options, referenceTime) => renderAstrolabeRange(data, question, astrolabeRangeInput.shape.prompt.parse(options), referenceTime),
  promptMeta: buildAstrolabeRangePromptMeta,
});
