import assert from 'node:assert/strict';
import test from 'node:test';
import { schoolGroups, schoolMethods } from '../../src/prompt/schools';
import { normalizeSchoolPreferences, selectedSchoolOptions } from '../../src/prompt/schools/preferences';
import { SYNASTRY_RELATIONSHIP_OPTIONS } from '../../src/systems/focus-presets';
import { isSynastryRelationship, SYNASTRY_RELATIONSHIP_VALUES } from '../../src/systems/synastry-relationships';

test('首页轻量校验与所有解读目录顺序、别名、合参分栏一致', () => {
  for (const method of schoolMethods) {
    const expected = Object.fromEntries(schoolGroups(method).map(({ field, options }) =>
      [field, options.map(({ id }) => id).reverse()]));
    const dirty = Object.fromEntries(Object.entries(expected).map(([field, ids]) =>
      [field, ['__proto__', ...ids, 'constructor', ...ids, null]]));
    assert.deepEqual(selectedSchoolOptions(method, dirty), expected, method);
    assert.deepEqual(normalizeSchoolPreferences({ [method]: dirty }), { [method]: expected }, method);
  }
});

test('合盘历史只按可用关系枚举恢复，与完整文案一一对应', () => {
  assert.deepEqual(SYNASTRY_RELATIONSHIP_VALUES, SYNASTRY_RELATIONSHIP_OPTIONS.map(({ value }) => value));
  for (const { value } of SYNASTRY_RELATIONSHIP_OPTIONS) assert.ok(isSynastryRelationship(value));
  for (const invalid of ['__proto__', 'unknown', '']) assert.equal(isSynastryRelationship(invalid), false);
});
