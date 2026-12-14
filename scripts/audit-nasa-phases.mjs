// node --import tsx scripts/audit-nasa-phases.mjs [local copy of phases2001.html]
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { calculateCivilMoonPhaseEvidence } from '../src/systems/astronomy/moon-phase-evidence.ts';

const url = 'https://eclipse.gsfc.nasa.gov/phase/phases2001.html';
const html = process.argv[2] ? await readFile(process.argv[2], 'utf8') : await (await fetch(url, { signal: AbortSignal.timeout(30000) })).text();
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const events = [];
let year = 2000;
for (const line of html.split(/\r?\n/)) {
  if (/^ \d{4} +Jan /.test(line)) assert.equal(Number(line.slice(1, 5)), ++year);
  if (!/^ (?:\d{4}|    ) +[A-Z][a-z]{2} +\d/.test(line)) continue;
  for (const match of line.matchAll(/([A-Z][a-z]{2})\s+(\d{1,2})\s+(\d{2}):(\d{2})/g)) {
    const [, name, day, hour, minute] = match;
    const month = months.indexOf(name), i = (match.index - 8) / 18;
    assert.ok(month >= 0 && [0, 1, 2, 3].includes(i), line);
    const expected = Date.UTC(year, month, +day, +hour, +minute);
    assert.ok(expected > (events.at(-1)?.expected ?? 0));
    assert.equal(i, (events.length + 1) % 4, 'Missing or reordered phase near ' + line);
    events.push({ year, expected, angle: i * 90 });
  }
}
assert.equal(year, 2100);
assert.equal(events.length, 4948);
assert.equal(events.at(-1).expected, Date.UTC(2100, 11, 30, 23, 56));
for (const event of events) {
  const phase = calculateCivilMoonPhaseEvidence(event.expected - 12 * 3600000).nextPrincipalPhase;
  assert.equal(phase.targetAngleDegrees, event.angle);
  event.seconds = (phase.utcTimestamp - event.expected) / 1000;
}
for (const [from, to] of [[2001, 2025], [2026, 2050], [2051, 2075], [2076, 2100], [2001, 2100]]) {
  const offsets = events.filter(e => e.year >= from && e.year <= to).map(e => Math.abs(e.seconds));
  console.log(from + '–' + to, { count: offsets.length, mean: Number((offsets.reduce((a,b) => a+b) / offsets.length).toFixed(2)),
    peak: Math.max(...offsets), over60: offsets.filter(d => d > 60).length });
}
assert.ok(events.every(e => Math.abs(e.seconds) <= 60), 'Check NASA table or phase model change');
