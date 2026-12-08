import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { collectFeatureTokens, prepareQuery } from '../src/router-model/features';
import { getModelMethods, predictMultiTaskFromTokens } from '../src/router-model/neural-engine';
import type { MethodId } from '../src/router-model/features';

interface EvalRow {
  text: string;
  method: MethodId;
  topic: string;
  framework: string;
  relationship: string;
  time_intent: string;
  has_stage: boolean;
  has_time: boolean;
  interaction_mode: string;
  emotional_tone: string;
  bt: string;
  trad: string;
  depth: string;
  has_manual_cast?: boolean;
  has_house_facing?: boolean;
}

function loadJsonl(relPath: string): EvalRow[] {
  const full = join(process.cwd(), relPath);
  return readFileSync(full, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as EvalRow);
}

function argmax(arr: Float64Array): number {
  let best = 0;
  for (let i = 1; i < arr.length; i++) {
    if (arr[i] > arr[best]) best = i;
  }
  return best;
}

function evaluateSplit(name: string, rows: EvalRow[]) {
  const methods = getModelMethods();
  let methodOk = 0;
  let topicOk = 0;
  let fwOk = 0;
  let relOk = 0;
  let relTotal = 0;
  let tiOk = 0;
  let stageOk = 0;
  let timeOk = 0;
  let imOk = 0;
  let toneOk = 0;

  const t0 = performance.now();
  for (const row of rows) {
    const prep = prepareQuery(row.text);
    const toks = collectFeatureTokens(
      {
        query: row.text,
        birthTimeStatus: row.bt as 'exact' | 'range' | 'unknown' | 'not_provided',
        traditionPref: row.trad as 'any' | 'eastern' | 'western_cards' | 'folk_signs',
        depthPref: row.depth as 'quick' | 'standard' | 'deep',
        hasManualCast: row.has_manual_cast,
        hasHouseFacing: row.has_house_facing,
      },
      prep,
    );
    const pred = predictMultiTaskFromTokens(toks);
    const predMethod = methods[argmax(pred.methodLogits)];
    if (predMethod === row.method) methodOk++;
    if (pred.topic.top === row.topic) topicOk++;
    if (pred.framework.top === row.framework) fwOk++;
    if (row.interaction_mode === 'two_person' || row.relationship !== 'general') {
      relTotal++;
      if (pred.relationship.top === row.relationship) relOk++;
    }
    if (pred.timeIntent.top === row.time_intent) tiOk++;
    if ((pred.qualityFlags.hasStage >= 0.5) === row.has_stage) stageOk++;
    if ((pred.qualityFlags.hasTime >= 0.5) === row.has_time) timeOk++;
    if (pred.interactionMode.top === row.interaction_mode) imOk++;
    if (pred.emotionalTone.top === row.emotional_tone) toneOk++;
  }
  const elapsedMs = performance.now() - t0;
  const n = rows.length;
  console.log(`\n=== TS INT8 Evaluation: ${name} (n=${n}) ===`);
  console.log(`Avg TS neural inference latency: ${(elapsedMs / n).toFixed(4)} ms/sample`);
  console.log({
    method_acc: +(methodOk / n).toFixed(4),
    topic_acc: +(topicOk / n).toFixed(4),
    framework_acc: +(fwOk / n).toFixed(4),
    relationship_acc: relTotal ? +(relOk / relTotal).toFixed(4) : 1,
    time_intent_acc: +(tiOk / n).toFixed(4),
    has_stage_acc: +(stageOk / n).toFixed(4),
    has_time_acc: +(timeOk / n).toFixed(4),
    interaction_mode_acc: +(imOk / n).toFixed(4),
    emotional_tone_acc: +(toneOk / n).toFixed(4),
  });
}

// Warm up lazy weight decoding
predictMultiTaskFromTokens(['1:测']);
evaluateSplit('val.jsonl', loadJsonl('ml/data/generated/val.jsonl'));
evaluateSplit('wave3_adversarial_eval.jsonl', loadJsonl('ml/data/aistudio/wave3_adversarial_eval.jsonl'));
