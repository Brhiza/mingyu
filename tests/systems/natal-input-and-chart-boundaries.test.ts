import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/core';

import {
  buildDivinationPayload,
  type DivinationFormStateSnapshot,
} from '../../src/app/components/divination/divination-form-helpers';

test('浏览器端古典卜卦对海外地点输出 UTC 时刻，按当地经度太阳日计行星日主而非北京时间', async () => {
  // 2026-01-16 05:00 (+08:00) = 2026-01-15T21:00:00.000Z：北京已是周五（金星），火奴鲁鲁仍是周四（木星）
  const form = {
    method: 'horary',
    question: '海外签约时机如何？',
    timeMode: 'custom',
    customDate: '2026-01-16',
    customTime: '05:00',
    liveNowDate: new Date('2026-01-15T21:00:00.000Z'),
    placeLatitude: 21.3069,
    placeLongitude: -157.8583,
    horaryQuesitedHouse: 7,
    horaryHouseSystem: 'regiomontanus',
  } as DivinationFormStateSnapshot;

  const payload = buildDivinationPayload(form);
  assert.equal(payload.divinationTime, '2026-01-15T21:00:00.000Z');

  const fromUi = await calculate('horary', payload as Parameters<typeof calculate>[1]);
  const directUtc = await calculate('horary', {
    question: '海外签约时机如何？',
    divinationTime: '2026-01-15T21:00:00Z',
    horary: {
      latitude: 21.3069,
      longitude: -157.8583,
      quesitedHouse: 7,
      houseSystem: 'regiomontanus',
    },
  });
  const sameInstantBeijingOffset = await calculate('horary', {
    question: '海外签约时机如何？',
    divinationTime: '2026-01-16T05:00:00+08:00',
    horary: {
      latitude: 21.3069,
      longitude: -157.8583,
      quesitedHouse: 7,
      houseSystem: 'regiomontanus',
    },
  });

  const uiData = fromUi.data as { planetaryHour: { dayRuler: string; hourRuler: string }; radicality: { isRadical: boolean } };
  const utcData = directUtc.data as typeof uiData;
  const offsetData = sameInstantBeijingOffset.data as typeof uiData;

  assert.equal(uiData.planetaryHour.dayRuler, 'jupiter');
  assert.equal(utcData.planetaryHour.dayRuler, 'jupiter');
  assert.equal(offsetData.planetaryHour.dayRuler, 'jupiter');
  assert.equal(uiData.planetaryHour.hourRuler, utcData.planetaryHour.hourRuler);
  assert.equal(offsetData.planetaryHour.hourRuler, utcData.planetaryHour.hourRuler);
  assert.equal(uiData.radicality.isRadical, utcData.radicality.isRadical);
  assert.equal(offsetData.radicality.isRadical, utcData.radicality.isRadical);
});
