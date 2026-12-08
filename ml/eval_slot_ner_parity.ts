import fs from 'node:fs';
import slotWeights from '../src/router-model/slot-weights.json' with { type: 'json' };
import { extractSlots, predictSlotTagIds } from '../src/router-model/slot-ner-engine';

interface NerRow {
  text: string;
  tags: number[];
  scenario?: string;
}

type SpanKey = string; // `${type}:${start}:${end}`

function toSpanSet(tagIds: readonly number[], bioTags: readonly string[]): Set<SpanKey> {
  const out = new Set<SpanKey>();
  let curType: string | null = null;
  let curStart = 0;
  for (let i = 0; i < tagIds.length; i++) {
    const tag = bioTags[tagIds[i]!]!;
    if (tag === 'O') {
      if (curType) out.add(`${curType}:${curStart}:${i}`);
      curType = null;
    } else if (tag.startsWith('B-')) {
      if (curType) out.add(`${curType}:${curStart}:${i}`);
      curType = tag.slice(2);
      curStart = i;
    } else if (tag.startsWith('I-')) {
      const et = tag.slice(2);
      if (curType !== et) {
        if (curType) out.add(`${curType}:${curStart}:${i}`);
        curType = et;
        curStart = i;
      }
    }
  }
  if (curType) out.add(`${curType}:${curStart}:${tagIds.length}`);
  return out;
}

function evalSplit(path: string, label: string) {
  const rows: NerRow[] = fs.readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const bioTags = slotWeights.bioTags;
  let tp = 0;
  let fp = 0;
  let fn = 0;
  const perType = new Map<string, { tp: number; fp: number; fn: number }>();
  const bump = (t: string, k: 'tp' | 'fp' | 'fn') => {
    const rec = perType.get(t) ?? { tp: 0, fp: 0, fn: 0 };
    rec[k]++;
    perType.set(t, rec);
  };

  const t0 = performance.now();
  for (const r of rows) {
    const predTags = predictSlotTagIds(r.text);
    const ps = toSpanSet(Array.from(predTags), bioTags);
    const gs = toSpanSet(r.tags, bioTags);
    for (const s of ps) {
      const et = s.split(':')[0]!;
      if (gs.has(s)) {
        tp++;
        bump(et, 'tp');
      } else {
        fp++;
        bump(et, 'fp');
      }
    }
    for (const s of gs) {
      if (!ps.has(s)) {
        fn++;
        bump(s.split(':')[0]!, 'fn');
      }
    }
  }
  const avgMs = (performance.now() - t0) / Math.max(1, rows.length);
  const microF1 = (2 * tp) / Math.max(1, 2 * tp + fp + fn);
  const macroF1 = Array.from(perType.values())
    .map(({ tp: a, fp: b, fn: c }) => (2 * a) / Math.max(1, 2 * a + b + c))
    .reduce((acc, v) => acc + v, 0) / Math.max(1, perType.size);

  console.log(`\n=== ${label} (n=${rows.length}, avg=${avgMs.toFixed(3)} ms/sample) ===`);
  console.log({ microF1: +microF1.toFixed(4), macroF1: +macroF1.toFixed(4) });
  for (const [et, c] of [...perType.entries()].sort()) {
    const f1 = (2 * c.tp) / Math.max(1, 2 * c.tp + c.fp + c.fn);
    console.log(`  ${et.padEnd(8)} F1=${f1.toFixed(4)} (tp=${c.tp}, fp=${c.fp}, fn=${c.fn})`);
  }
}

evalSplit('ml/data/slot_ner/val.jsonl', 'TS INT8 Slot NER: val.jsonl');
evalSplit('ml/data/slot_ner/eval_adversarial.jsonl', 'TS INT8 Slot NER: eval_adversarial.jsonl (unseen cities)');

const samples = [
  '我九五腊月初八半夜生在老家衡阳，对象比我小两岁阳历国庆那天在岳阳，想看明年买房顺不顺',
  '1995年3月8日老家衡阳，明年想去深圳发展合适吗',
  '明天去面试能不能过',
];
console.log('\nSample TS spans:');
for (const s of samples) {
  console.log('Q:', s);
  console.log(' ->', extractSlots(s));
}
