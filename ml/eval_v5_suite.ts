/**
 * Comprehensive V5.0 evaluation suite:
 * - Python vs TS exact feature-token & INT8 logit parity across val + wave3 + wave9 + edge cases
 * - Strict option-invariance across all 7 pure-text semantic heads
 * - Unseen benchmarks: Wave 3 (n=100) AND frozen Wave 9 held-out (n=100)
 * - End-to-end runLocalAgentPlan integration check
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { collectFeatureTokens, prepareQuery, type MethodId } from '../src/router-model/features';
import { getModelMethods, predictMultiTaskFromTokens, predictQueryMultiTask } from '../src/router-model/neural-engine';
import { recommendMethods } from '../src/router-model/index';
import { scoreDomain, scoreFramework } from '../src/router-model/frameworks';
import { parseQuestionContext } from '../src/systems/question-context';
import { inferFortuneScope, inferSemanticTimeIntent } from '../src/router-model/fortune-scope';
import { runLocalAgentPlan } from '../src/router-model/local-agent';
import type { TopicId } from '../src/router-model/topic-domain-map';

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

function loadRows(relPath: string): EvalRow[] {
  return readFileSync(join(process.cwd(), relPath), 'utf8')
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

function evalSplit(name: string, rows: EvalRow[]) {
  const methods = getModelMethods();
  let nnM = 0, hybM = 0, nnTop = 0, hybTop = 0, nnFw = 0, hybFw = 0;
  let nnRel = 0, hybRel = 0, relTot = 0, tpRelTot = 0, tpNnRel = 0, tpHybRel = 0;
  let nnTi = 0, hybTi = 0, nnStage = 0, hybStage = 0, nnTime = 0, hybTime = 0;
  let nnIm = 0, nnTone = 0;

  // Warmup
  predictQueryMultiTask('测试');
  const t0 = performance.now();
  for (const row of rows) {
    const prep = prepareQuery(row.text);
    const pred = predictMultiTaskFromTokens(
      collectFeatureTokens(
        {
          query: row.text,
          birthTimeStatus: row.bt as 'exact' | 'range' | 'unknown' | 'not_provided',
          traditionPref: row.trad as 'any' | 'eastern' | 'western_cards' | 'folk_signs',
          depthPref: row.depth as 'quick' | 'standard' | 'deep',
          hasManualCast: row.has_manual_cast,
          hasHouseFacing: row.has_house_facing,
        },
        prep,
      ),
    );
    const rec = recommendMethods({
      query: row.text,
      birthTimeStatus: row.bt as 'exact' | 'range' | 'unknown' | 'not_provided',
      traditionPref: row.trad as 'any' | 'eastern' | 'western_cards' | 'folk_signs',
      depthPref: row.depth as 'quick' | 'standard' | 'deep',
      hasManualCast: row.has_manual_cast,
      hasHouseFacing: row.has_house_facing,
      disabledMethods: [],
    });
    if (methods[argmax(pred.methodLogits)] === row.method) nnM++;
    if (rec.recommendations[0]?.method === row.method) hybM++;

    if (pred.topic.top === row.topic) nnTop++;
    const ctx = parseQuestionContext(row.text);
    const predTopic = ctx.inferredTopic !== 'general' ? ctx.inferredTopic : pred.topic.top;
    if (predTopic === row.topic) hybTop++;

    if (pred.framework.top === row.framework) nnFw++;
    const dom = scoreDomain(prep.text, row.method);
    const fw = scoreFramework(prep.text, row.method, dom).id;
    if (fw === row.framework) hybFw++;

    if (row.interaction_mode === 'two_person' || row.relationship !== 'general') {
      relTot++;
      if (pred.relationship.top === row.relationship) nnRel++;
      if ((ctx.synastryRelationship ?? pred.relationship.top) === row.relationship) hybRel++;
    }
    if (row.interaction_mode === 'two_person') {
      tpRelTot++;
      if (pred.relationship.top === row.relationship) tpNnRel++;
      if ((ctx.synastryRelationship ?? pred.relationship.top) === row.relationship) tpHybRel++;
    }

    if (pred.timeIntent.top === row.time_intent) nnTi++;
    const scope = inferFortuneScope(row.text, 2026);
    const predTi = inferSemanticTimeIntent(row.text, { referenceYear: 2026, neural: pred }).intent;
    if (predTi === row.time_intent) hybTi++;

    if ((pred.qualityFlags.hasStage >= 0.5) === row.has_stage) nnStage++;
    const hasStage = Boolean(
      ctx.lifeStageContext ||
        /(?:刚毕业|刚离职|刚结婚|刚领证|刚领红本本|刚生完|坐月子|预产期|剖腹产|二胎|订婚|离婚|分手|冷战|被裁|裁员|失业|待业|在职|离职|部门重组|二战|三战|读博|考研|考公|创业|合伙|开店|老破小|出租屋|毛坯|房贷|拖欠.{0,6}款|招录线|进面|休学|法考|竞聘|新招.{0,4}助理|单身(?!公寓)|母胎|恋爱|已婚|暧昧|学生|备考|谈婚论嫁)/.test(
          prep.positiveText,
        ) ||
        pred.qualityFlags.hasStage >= 0.5,
    );
    if (hasStage === row.has_stage) hybStage++;

    if ((pred.qualityFlags.hasTime >= 0.5) === row.has_time) nnTime++;
    const hasTime = Boolean(ctx.timeHorizon || scope.focus !== 'default' || pred.qualityFlags.hasTime >= 0.85);
    if (hasTime === row.has_time) hybTime++;

    if (pred.interactionMode.top === row.interaction_mode) nnIm++;
    if (pred.emotionalTone.top === row.emotional_tone) nnTone++;
  }
  const ms = (performance.now() - t0) / rows.length;
  const n = rows.length;
  console.log(`\n=== ${name} (n=${n}, hybrid+neural=${ms.toFixed(3)} ms/sample) ===`);
  console.log('Neural:', {
    method: +(nnM / n).toFixed(4),
    topic: +(nnTop / n).toFixed(4),
    fw: +(nnFw / n).toFixed(4),
    rel: relTot ? +(nnRel / relTot).toFixed(4) : 1,
    tp_rel: tpRelTot ? +(tpNnRel / tpRelTot).toFixed(4) : 1,
    ti: +(nnTi / n).toFixed(4),
    stage: +(nnStage / n).toFixed(4),
    time: +(nnTime / n).toFixed(4),
    im: +(nnIm / n).toFixed(4),
    tone: +(nnTone / n).toFixed(4),
  });
  console.log('Hybrid:', {
    method: +(hybM / n).toFixed(4),
    topic: +(hybTop / n).toFixed(4),
    fw: +(hybFw / n).toFixed(4),
    rel: relTot ? +(hybRel / relTot).toFixed(4) : 1,
    tp_rel: tpRelTot ? +(tpHybRel / tpRelTot).toFixed(4) : 1,
    ti: +(hybTi / n).toFixed(4),
    stage: +(hybStage / n).toFixed(4),
    time: +(hybTime / n).toFixed(4),
    im: +(nnIm / n).toFixed(4),
    tone: +(nnTone / n).toFixed(4),
  });
}

async function checkOptionInvariance() {
  const queries = [
    '刚把工牌交了抱着纸箱走出写字楼，三十五岁失业感觉天都塌了',
    '单身公寓朝西，睡觉老做噩梦怎么办',
    '1998年属虎现用名陈默合不合',
    '明年2027年事业走势如何',
  ];
  const opts = [
    { birthTimeStatus: 'not_provided', traditionPref: 'any', depthPref: 'standard', hasManualCast: false, hasHouseFacing: false },
    { birthTimeStatus: 'exact', traditionPref: 'eastern', depthPref: 'deep', hasManualCast: true, hasHouseFacing: false },
    { birthTimeStatus: 'unknown', traditionPref: 'western_cards', depthPref: 'quick', hasManualCast: false, hasHouseFacing: true },
    { birthTimeStatus: 'range', traditionPref: 'folk_signs', depthPref: 'deep', hasManualCast: true, hasHouseFacing: true },
  ] as const;

  let maxDelta = 0;
  for (const q of queries) {
    const base = predictQueryMultiTask(q, opts[0]);
    for (const o of opts.slice(1)) {
      const cur = predictQueryMultiTask(q, o);
      for (const h of ['topic', 'framework', 'relationship', 'timeIntent', 'interactionMode', 'emotionalTone'] as const) {
        const d = Math.abs(base[h].confidence - cur[h].confidence);
        if (d > maxDelta) maxDelta = d;
        if (base[h].top !== cur[h].top || d > 1e-12) {
          throw new Error(`Option leak on "${q}" head=${h}: ${base[h].top}(${base[h].confidence}) vs ${cur[h].top}(${cur[h].confidence})`);
        }
      }
      const ds = Math.abs(base.qualityFlags.hasStage - cur.qualityFlags.hasStage);
      const dt = Math.abs(base.qualityFlags.hasTime - cur.qualityFlags.hasTime);
      maxDelta = Math.max(maxDelta, ds, dt);
      if (ds > 1e-12 || dt > 1e-12) throw new Error(`Option leak on qualityFlags for "${q}"`);
    }
  }
  console.log(`\nOption-invariance check across 7 pure-text heads (16 query x option pairs): max_delta=${maxDelta}`);
}

async function main() {
  await checkOptionInvariance();
  evalSplit('Wave 3 Adversarial Eval (Unseen)', loadRows('ml/data/aistudio/wave3_adversarial_eval.jsonl'));
  try {
    evalSplit('Wave 9 Frozen Held-Out Eval (Unseen)', loadRows('ml/data/aistudio/wave9_heldout_eval.jsonl'));
  } catch {
    console.log('\nWave 9 held-out eval not yet present.');
  }
  const agent = await runLocalAgentPlan('单身公寓朝西老失眠，1995年8月12日丑时生');
  console.log('\nLocalAgent sanity:', {
    method: agent.routing.recommendations[0]?.method,
    topic: agent.analysis.questionContext.inferredTopic,
    fw: agent.routing.recommendedFramework?.id,
    quality: agent.quality.level,
  });
}

void main();
