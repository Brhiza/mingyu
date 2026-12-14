import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLightweightOuterTransitSection } from '../../src/systems/astrolabe/compact-transit';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { timestampToJulianDay } from '../../src/systems/shared/julian-day';

test('命录西占同日复用停驻分段，成相按问窗左界精确到毫秒，跨过后只列最紧接触', () => {
  // 把上升置在已知瞬时的木星黄经，不借用过境求根器反推目标。
  const instant = Date.parse('2027-06-15T06:00:06Z');
  const longitude = embeddedEphemeris.longitude('jupiter', timestampToJulianDay(instant));
  const chart = {
    input: { birth: { year: 1980, month: 1, day: 1, timezone: 8 } },
    basis: { utcDateTime: '1980-01-01T00:00:00Z' },
    angles: [{ id: 'asc', name: '上升', longitude }], points: [],
  } as unknown as Parameters<typeof buildLightweightOuterTransitSection>[0];
  const ask = (ms: number) => buildLightweightOuterTransitSection(
    chart, '2027年6月15日事业如何？', new Date(instant + ms).toISOString(), 'auto',
  );
  assert.match(ask(0), /14:00:06行运木星合相本命上升\(过境成相\)/);
  assert.match(ask(1), /14:00:06行运木星合相本命上升\(最紧偏差<0.005°\)/);
  assert.match(ask(3600_000), /15:00:06行运木星合相本命上升\(最紧偏差0\.007°\)/);
  assert.match(ask(2), /14:00:06行运木星合相本命上升\(最紧偏差<0.005°\)/);
});
