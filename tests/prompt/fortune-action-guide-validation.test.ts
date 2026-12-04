import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';

test('运势追问保留原盘指引并拒绝替换宜忌或开运数字', async () => {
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

  await assert.rejects(reprompt({ method: 'fortune', result: legacySnapshot, question: '验证指引' }),
    { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
  const resumed = await reprompt({
    method: 'fortune',
    result: current,
    question: '再确认今日避坑事项',
  });
  assert.match(resumed.prompt.text, /再确认今日避坑事项/);
  for (const item of [...expectedGuide.suitable, ...expectedGuide.caution]) {
    assert.ok(resumed.prompt.text.includes(item), `追问应输出当前指引项：${item}`);
  }

  for (const badCaution of [[], Array.from({ length: 7 }, (_, i) => `事项${i + 1}`), ['   ']]) {
    const invalidList = structuredClone(current);
    invalidList.data.overview.actionGuide.caution = badCaution;
    await assert.rejects(
      () => reprompt({ method: 'fortune', result: invalidList, question: '非法避坑列表应拒绝' }),
      /不一致|REPROMPT_SNAPSHOT_TAMPERED/,
    );
  }

  const tamperedLucky = structuredClone(current);
  tamperedLucky.data.overview.actionGuide.luckyElements.numbers = [99];
  await assert.rejects(
    () => reprompt({ method: 'fortune', result: tamperedLucky, question: '篡改开运数字应拒绝' }),
    /不一致|REPROMPT_SNAPSHOT_TAMPERED/,
  );
});
