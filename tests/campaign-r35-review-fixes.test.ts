import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';

test('R35-1: 运势追问兼容旧版 actionGuide.caution 子集并重算当前避坑指引，仍拦截非法列表与篡改', async () => {
  const current = await calculate('fortune', {
    scope: 'daily',
    target: { year: 2024, month: 2, day: 29 },
    question: '2024年闰日运势',
  });
  const expectedGuide = (current.data as {
    overview: { actionGuide: { suitable: string[]; caution: string[] } };
  }).overview.actionGuide;

  const legacySnapshot = structuredClone(current) as typeof current & {
    data: {
      overview: {
        overallScore: number;
        actionGuide: { suitable: string[]; caution: string[]; luckyElements: { numbers: number[] } };
      };
    };
  };
  legacySnapshot.data.overview.actionGuide.caution = ['没细看就签死长约', '熬夜刷手机透支休息'];
  legacySnapshot.data.overview.actionGuide.suitable = ['整理桌面与待办单', '早睡半小时恢复精力'];

  const resumed = await reprompt({
    method: 'fortune',
    result: legacySnapshot,
    question: '再确认今日避坑事项',
  });
  assert.match(resumed.prompt.text, /再确认今日避坑事项/);
  for (const item of [...expectedGuide.suitable, ...expectedGuide.caution]) {
    assert.ok(resumed.prompt.text.includes(item), `追问应输出当前指引项：${item}`);
  }

  for (const badCaution of [[], Array.from({ length: 7 }, (_, i) => `事项${i + 1}`), ['   ']]) {
    const invalidList = structuredClone(legacySnapshot);
    invalidList.data.overview.actionGuide.caution = badCaution;
    await assert.rejects(
      () => reprompt({ method: 'fortune', result: invalidList, question: '非法避坑列表应拒绝' }),
      /不一致|REPROMPT_SNAPSHOT_TAMPERED/,
    );
  }

  const tamperedLucky = structuredClone(legacySnapshot);
  tamperedLucky.data.overview.actionGuide.luckyElements.numbers = [99];
  await assert.rejects(
    () => reprompt({ method: 'fortune', result: tamperedLucky, question: '篡改开运数字应拒绝' }),
    /不一致|REPROMPT_SNAPSHOT_TAMPERED/,
  );
});
