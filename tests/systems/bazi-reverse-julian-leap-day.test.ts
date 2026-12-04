import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { getHistoricalBeijingDateTimeParts } from '../../src/systems/calendar';

test('四柱反推保留 1500 年儒略历闰日（1500-02-29）标签，不再经公历 Date 进位为 3 月 1 日', async () => {
  const input = {
    question: '反推 1500 年闰日四柱',
    pillars: { year: '庚申', month: '己卯', day: '乙酉', hour: '壬午' },
    startYear: 1500,
    endYear: 1500,
  };
  const result = await calculate('bazi-reverse', input);
  const data = result.data as {
    candidates: Array<{
      start: string;
      end: string;
      startTimestamp: number;
      endTimestamp: number;
      calendarLabels?: { start: string; end: string };
      transferLimitation?: string;
      birthRange?: { start: string; end: string };
    }>;
  };
  assert.equal(data.candidates.length, 1);
  const candidate = data.candidates[0]!;
  assert.equal(candidate.start, '1500-02-29T11:00:00+08:00');
  assert.equal(candidate.end, '1500-02-29T13:00:00+08:00');
  assert.equal(candidate.birthRange, undefined);
  assert.deepEqual(candidate.calendarLabels, { start: 'julian', end: 'julian' });
  assert.match(candidate.transferLimitation ?? '', /不可直接转排/);

  assert.deepEqual(getHistoricalBeijingDateTimeParts(candidate.startTimestamp), {
    year: 1500,
    month: 2,
    day: 29,
    hour: 11,
    minute: 0,
    second: 0,
  });

  const followed = await reprompt({ method: 'bazi-reverse', result, question: '追问闰日详情' });
  assert.match(followed.prompt.text, /1500-02-29T11:00:00\+08:00 至 1500-02-29T13:00:00\+08:00/);

  const tampered = JSON.parse(JSON.stringify(result)) as { data: typeof data };
  tampered.data.candidates[0]!.start = '1500-03-01T11:00:00+08:00';
  await assert.rejects(() => reprompt({ method: 'bazi-reverse', result: tampered, question: '追问' }), /不一致/);
});
