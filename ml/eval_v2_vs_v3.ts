/**
 * Compare old v2 baseline (39-class linear + pure regex rules) vs new v3 (8-head neural + rules)
 * on the 100% unseen AI Studio Wave 3 adversarial evaluation set.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { collectFeatureTokens, matchExplicitMethod, prepareQuery, type MethodId } from '../src/router-model/features';
import { registerMultiTaskPredictor } from '../src/router-model/runtime-hook';
import { scoreDomain, scoreFramework } from '../src/router-model/frameworks';
import { parseQuestionContext } from '../src/systems/question-context';
import { TOPIC_TO_DOMAIN, type TopicId } from '../src/router-model/topic-domain-map';
import { inferFortuneScope } from '../src/router-model/fortune-scope';

interface EvalRow {
  text: string;
  method: MethodId;
  topic: TopicId;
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
}

const wave3: EvalRow[] = readFileSync(join(process.cwd(), 'ml/data/aistudio/wave3_adversarial_eval.jsonl'), 'utf8')
  .split('\n')
  .filter((l) => l.trim())
  .map((l) => JSON.parse(l) as EvalRow);

// --- 1. Evaluate OLD v2 baseline (weights.v2.backup.json + pure regex rules, NO neural hook) ---
registerMultiTaskPredictor(null);

interface V2Artifact {
  methods: MethodId[];
  vocab: string[];
  idf: number[];
  bias: number[];
  weightScale: number;
  weightsInt8Base64: string;
}

const v2Art = JSON.parse(readFileSync(join(process.cwd(), 'ml/artifacts/weights.v2.backup.json'), 'utf8')) as V2Artifact;
const v2Vocab = new Map(v2Art.vocab.map((w, i) => [w, i]));
const v2Bytes = Uint8Array.from(atob(v2Art.weightsInt8Base64), (c) => c.charCodeAt(0));
const v2Weights = new Int8Array(v2Bytes.buffer);
const v2InvScale = 1 / v2Art.weightScale;

function predictV2Method(row: EvalRow): MethodId {
  const prep = prepareQuery(row.text);
  const explicit = matchExplicitMethod(row.text, prep.text);
  if (explicit) return explicit;
  const tokens = collectFeatureTokens(
    {
      query: row.text,
      birthTimeStatus: row.bt as 'exact' | 'range' | 'unknown' | 'not_provided',
      traditionPref: row.trad as 'any' | 'eastern' | 'western_cards' | 'folk_signs',
      depthPref: row.depth as 'quick' | 'standard' | 'deep',
    },
    prep,
  );
  const freq = new Map<number, number>();
  for (const t of tokens) {
    const idx = v2Vocab.get(t);
    if (idx !== undefined) freq.set(idx, (freq.get(idx) ?? 0) + 1);
  }
  let normSq = 0;
  for (const [idx, c] of freq) {
    const w = (1 + Math.log(c)) * v2Art.idf[idx];
    freq.set(idx, w);
    normSq += w * w;
  }
  const norm = Math.sqrt(normSq) || 1;
  const scores = Float64Array.from(v2Art.bias);
  for (const [idx, w] of freq) {
    const off = idx * scores.length;
    const val = (w / norm) * v2InvScale;
    for (let col = 0; col < scores.length; col++) scores[col] += v2Weights[off + col] * val;
  }
  let best = 0;
  for (let i = 1; i < scores.length; i++) if (scores[i] > scores[best]) best = i;
  return v2Art.methods[best];
}

function evalV2() {
  let mOk = 0, topOk = 0, fwOk = 0, relOk = 0, relTot = 0, tiOk = 0, stageOk = 0, timeOk = 0, imOk = 0;
  for (const row of wave3) {
    const pm = predictV2Method(row);
    if (pm === row.method) mOk++;
    const prep = prepareQuery(row.text);
    const ctx = parseQuestionContext(row.text);
    if (ctx.inferredTopic === row.topic) topOk++;
    const dom = scoreDomain(prep.text, row.method);
    const fw = scoreFramework(prep.text, row.method, dom).id;
    if (fw === row.framework) fwOk++;
    if (row.interaction_mode === 'two_person' || row.relationship !== 'general') {
      relTot++;
      if ((ctx.synastryRelationship ?? 'general') === row.relationship) relOk++;
    }
    const scope = inferFortuneScope(row.text, 2026);
    const predTi = scope.focus === 'lifetime' ? 'lifetime' : scope.focus === 'medium-term' ? 'medium_term' : (scope.focus === 'short-term' || scope.focus === 'month-term') ? 'short_term' : (scope.focus === 'day-term' ? 'instant_event' : 'none');
    if (predTi === row.time_intent) tiOk++;
    const hasStage = Boolean(ctx.lifeStageContext || /单身|恋爱|已婚|分手|暧昧|在职|离职|待业|创业|学生|备考|谈婚论嫁|合伙/.test(row.text));
    const hasTime = Boolean(ctx.timeHorizon || scope.focus !== 'default');
    if (hasStage === row.has_stage) stageOk++;
    if (hasTime === row.has_time) timeOk++;
    const isTwo = Boolean(prep.twoPerson || row.method.endsWith('-synastry'));
    const im = isTwo ? 'two_person' : 'single_event';
    if (im === row.interaction_mode) imOk++;
  }
  const n = wave3.length;
  return {
    method_acc: +(mOk / n).toFixed(4),
    topic_acc: +(topOk / n).toFixed(4),
    framework_acc: +(fwOk / n).toFixed(4),
    relationship_acc: +(relOk / relTot).toFixed(4),
    time_intent_acc: +(tiOk / n).toFixed(4),
    has_stage_acc: +(stageOk / n).toFixed(4),
    has_time_acc: +(timeOk / n).toFixed(4),
    interaction_mode_acc: +(imOk / n).toFixed(4),
    emotional_tone_acc: 'N/A (无此能力)',
  };
}

const v2Scores = evalV2();

// --- 2. Evaluate NEW v3 (8-head neural + rule guardrails) ---
async function evalV3() {
  const { recommendMethods } = await import('../src/router-model/index');
  const { predictQueryMultiTask } = await import('../src/router-model/neural-engine');
  let mOk = 0, topOk = 0, fwOk = 0, relOk = 0, relTot = 0, tiOk = 0, stageOk = 0, timeOk = 0, imOk = 0, toneOk = 0;
  const errors: Array<Record<string, unknown>> = [];

  for (const row of wave3) {
    const rec = recommendMethods({
      query: row.text,
      birthTimeStatus: row.bt as 'exact' | 'range' | 'unknown' | 'not_provided',
      traditionPref: row.trad as 'any' | 'eastern' | 'western_cards' | 'folk_signs',
      depthPref: row.depth as 'quick' | 'standard' | 'deep',
      disabledMethods: [],
    });
    const pm = rec.recommendations[0]?.method;
    if (pm === row.method) mOk++;
    const pred = predictQueryMultiTask(row.text, {
      birthTimeStatus: row.bt,
      traditionPref: row.trad,
      depthPref: row.depth,
    });
    const ctx = parseQuestionContext(row.text);
    const predTopic = ctx.inferredTopic !== 'general' ? ctx.inferredTopic : pred.topic.top;
    if (predTopic === row.topic) topOk++;
    const prep = prepareQuery(row.text);
    const dom = scoreDomain(prep.text, row.method);
    const fw = scoreFramework(prep.text, row.method, dom).id;
    if (fw === row.framework) fwOk++;
    if (row.interaction_mode === 'two_person' || row.relationship !== 'general') {
      relTot++;
      const predRel = ctx.synastryRelationship ?? pred.relationship.top;
      if (predRel === row.relationship) relOk++;
    }
    const scope = inferFortuneScope(row.text, 2026);
    const predTi = scope.focus === 'lifetime' ? 'lifetime'
      : scope.focus === 'medium-term' ? 'medium_term'
        : (scope.focus === 'short-term' || scope.focus === 'month-term') ? 'short_term'
          : (scope.focus === 'day-term' ? 'instant_event' : pred.timeIntent.top);
    if (predTi === row.time_intent) tiOk++;
    const hasStage = Boolean(ctx.lifeStageContext || /单身|恋爱|已婚|分手|暧昧|在职|离职|待业|创业|学生|备考|谈婚论嫁|合伙/.test(row.text) || pred.qualityFlags.hasStage >= 0.65);
    const hasTime = Boolean(ctx.timeHorizon || scope.focus !== 'default' || pred.qualityFlags.hasTime >= 0.85);
    if (hasStage === row.has_stage) stageOk++;
    if (hasTime === row.has_time) timeOk++;
    if (pred.interactionMode.top === row.interaction_mode) imOk++;
    if (pred.emotionalTone.top === row.emotional_tone) toneOk++;

    if (pm !== row.method || predTopic !== row.topic || fw !== row.framework) {
      errors.push({
        text: row.text.slice(0, 48),
        method: pm !== row.method ? `${row.method}->${pm}` : 'ok',
        topic: predTopic !== row.topic ? `${row.topic}->${predTopic}(${pred.topic.confidence.toFixed(2)})` : 'ok',
        fw: fw !== row.framework ? `${row.framework}->${fw}(${pred.framework.confidence.toFixed(2)})` : 'ok',
        rel: row.relationship !== 'general' && (ctx.synastryRelationship ?? pred.relationship.top) !== row.relationship ? `${row.relationship}->${ctx.synastryRelationship ?? pred.relationship.top}` : 'ok',
      });
    }
  }
  const n = wave3.length;
  console.log('\n=== V2 Baseline vs V3 Hybrid on 100% Unseen Wave 3 (n=100) ===');
  console.log('V2 Baseline:', v2Scores);
  console.log('V3 Hybrid:  ', {
    method_acc: +(mOk / n).toFixed(4),
    topic_acc: +(topOk / n).toFixed(4),
    framework_acc: +(fwOk / n).toFixed(4),
    relationship_acc: +(relOk / relTot).toFixed(4),
    time_intent_acc: +(tiOk / n).toFixed(4),
    has_stage_acc: +(stageOk / n).toFixed(4),
    has_time_acc: +(timeOk / n).toFixed(4),
    interaction_mode_acc: +(imOk / n).toFixed(4),
    emotional_tone_acc: +(toneOk / n).toFixed(4),
  });
  console.log(`\nSample errors (${errors.length} total):`);
  for (const e of errors.slice(0, 20)) console.log(e);
}

void evalV3();
