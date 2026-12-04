import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import worker from '../../src/worker';
import {
  calculateRunesData,
  ELDER_FUTHARK_RUNES,
  NON_REVERSIBLE_RUNE_IDS,
} from '../../src/systems/runes';

test('卢恩符文：24 符完整且 9 枚对称符文任何随机条件下均严禁逆位', () => {
  assert.equal(ELDER_FUTHARK_RUNES.length, 24);
  assert.equal(NON_REVERSIBLE_RUNE_IDS.size, 9);

  // 强制样本全部倾向逆位 (< 0.5)，验证 9 枚不可逆符文仍全部为 reversed: false
  const forceLowRng = () => 0.1;
  const fullSet = calculateRunesData(
    {
      spread: 'nine',
      allowReversed: true,
      manualRunes: ELDER_FUTHARK_RUNES.slice(0, 9).map((r) => ({ id: r.id, reversed: r.reversible })),
    },
    '2026-06-15T04:00:00Z',
  );
  assert.equal(fullSet.drawn.length, 9);

  // 测试随机抽取多次，确认对称符文永不逆位
  for (let offset = 0; offset < 24; offset++) {
    let step = 0;
    const draw = calculateRunesData(
      { spread: 'nine', allowReversed: true },
      '2026-06-15T04:00:00Z',
      () => {
        step += 1;
        return step <= 24 ? forceLowRng() : ((step + offset) % 24) / 24;
      },
    );
    for (const d of draw.drawn) {
      if (NON_REVERSIBLE_RUNE_IDS.has(d.rune.id)) {
        assert.equal(d.reversed, false, `${d.rune.id} 为对称符文，禁止逆位`);
        assert.equal(d.orientationLabel, '正向（对称无逆位）');
      } else {
        assert.equal(d.reversed, true);
      }
    }
  }
});

test('卢恩符文：手工校验、reprompt 防篡改（严禁伪造不可逆符逆位）与 Worker HTTP/MCP', async () => {
  // 对称符文禁止手工设为 reversed: true
  await assert.rejects(
    () =>
      calculate('runes', {
        question: '项目进展如何？',
        runes: { spread: 'single', manualRunes: [{ id: 'isa', reversed: true }] },
      }),
    /无逆位/,
  );

  // 重复录入同一符文拒绝
  await assert.rejects(
    () =>
      calculate('runes', {
        question: '项目进展如何？',
        runes: {
          spread: 'three',
          manualRunes: [
            { id: 'fehu', reversed: false },
            { id: 'fehu', reversed: true },
            { id: 'ansuz', reversed: false },
          ],
        },
      }),
    /重复/,
  );

  const input = {
    question: '当前推进卡点与破局动作是什么？',
    runes: {
      spread: 'three' as const,
      threeMode: 'situation' as const,
      manualRunes: [
        { id: 'fehu', reversed: false },
        { id: 'isa', reversed: false },
        { id: 'thurisaz', reversed: true },
      ],
    },
    prompt: { schools: ['elder-futhark' as const] },
  };
  const res = await calculate('runes', input);
  assert.equal(res.data.drawn.length, 3);
  assert.match(res.prompt.text, /【古弗萨克卢恩符文（Elder Futhark 24符）】/);

  const saved = JSON.parse(JSON.stringify(res));
  const next = await reprompt({
    method: 'runes',
    result: saved,
    question: '从三埃特角度补充分析',
    prompt: { schools: ['aettir'] },
  });
  assert.match(next.prompt.text, /三埃特与元素流变派/);
  assert.notEqual(next.prompt.text, res.prompt.text);

  // 篡改对称符 isa 为 reversed: true，必须在 reprompt 阶段拦截
  const forged = JSON.parse(JSON.stringify(res));
  forged.data.drawn[1].reversed = true;
  await assert.rejects(
    () => reprompt({ method: 'runes', result: forged, question: '追问' }),
    /禁止伪造/,
  );

  // 篡改非法 ID 拦截
  const badId = JSON.parse(JSON.stringify(res));
  badId.data.drawn[0].rune.id = 'nonexistent';
  await assert.rejects(
    () => reprompt({ method: 'runes', result: badId, question: '追问' }),
    /非法卢恩符文/,
  );

  const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'runes' };
  const send = (path: string, body: unknown) =>
    worker.fetch(
      new Request(`https://local${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify(body),
      }),
      env,
    );
  const http = await send('/api/calculate', { method: 'runes', input });
  assert.equal(http.status, 200);
  const mcp = await send('/mcp', {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'runes', arguments: input },
  });
  assert.equal(mcp.status, 200);

  // selectionMode: 'interactive' 正确透传抽符方式，且禁止不传 manualRunes 时单独携带 selectionMode
  const interactiveRes = await calculate('runes', {
    question: '逐张抽符测试',
    runes: {
      spread: 'single',
      selectionMode: 'interactive',
      manualRunes: [{ id: 'fehu', reversed: false }],
    },
  });
  assert.equal(interactiveRes.data.drawMethod, '界面逐张亲手抽符');

  await assert.rejects(
    () =>
      calculate('runes', {
        question: '非法只传 selectionMode',
        runes: { spread: 'single', selectionMode: 'interactive' },
      }),
    /必须提供符文/,
  );
});

test('保存的卢恩快照校验设置、资料完整性与正逆位约束', async () => {
  const result = await calculate('runes', { question: '如何推进', currentTime: '2026-04-01T00:00:00Z', runes: {
    spread: 'three', threeMode: 'situation', allowReversed: false,
    manualRunes: [{ id: 'fehu' }, { id: 'uruz' }, { id: 'thurisaz' }],
  } });
  for (const change of [
    (data) => { data.drawn[0].reversed = true; },
    (data) => { data.spread = 'unknown'; },
    (data) => { data.allowReversed = 'false'; },
    (data) => { data.drawn.pop(); },
    (data) => { data.drawn[1] = data.drawn[0]; },
    (data) => { data.drawn[0].rune.keywords.push('伪造'); },
    (data) => { data.drawn[0].positionIndex = 4; },
    (data) => { data.threeMode = 'unknown'; },
    (data) => { data.limitations = null; },
    (data) => { data.drawMethod = '伪造'; },
    (data) => { data.timestamp += 1; },
  ]) {
    const forged = JSON.parse(JSON.stringify(result));
    change(forged.data);
    await assert.rejects(() => reprompt({ method: 'runes', result: forged, question: '追问' }), /结构与资料一致性校验失败/);
  }
});
