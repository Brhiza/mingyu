import assert from 'node:assert/strict';

import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { computeWorkbenchSnapshot } from '../../src/app/components/fengshui/fengshui-engine';
import {
  createDefaultHouseProfile,
  loadHouseProfilesStore,
  saveHouseProfilesStore,
} from '../../src/app/components/fengshui/fengshui-store';
import { calculate, reprompt } from '../../src/core';
import { createServer } from '../../src/mcp';
import { inputSchemas } from '../../src/schemas/index';
import { calculateRunesData } from '../../src/systems/runes';
import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';

const birthDate = { year: 1995, month: 3, day: 15, latitude: 31.23, longitude: 121.47, timezone: 8 };
const methods = ['vedic', 'human-design'] as const;

test('MCP Router 拒绝印占和人类图任一方缺少出生小时', async (t) => {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer(methods, undefined, { mode: 'router' });
  const client = new Client({ name: 'r2-birth-check', version: '1' });
  t.after(async () => { await Promise.all([client.close(), server.close()]); });
  await server.connect(serverTransport);
  await client.connect(clientTransport);

  for (const method of methods) {
    for (const [key, input] of [
      ['birth', { birth: birthDate }],
      ['birth2', { birth: { ...birthDate, hour: 9 }, birth2: '1995-03-15' }],
    ] as const) {
      const result = await client.callTool({ name: 'calculate', arguments: { method, input } });
      assert.equal(result.isError, true, `${method}.${key}`);
      assert.equal(result.structuredContent?.code, 'INPUT_VALIDATION_ERROR');
      assert.equal(result.structuredContent?.path, `${key}.hour`);
    }
  }
});

test('印占和人类图继续兼容显式小时与结构化时间', () => {
  for (const method of methods) {
    const input = normalizeAgentToolInput(method, {
      birth: { ...birthDate, hour: 0 },
      birth2: { ...birthDate, clock: { kind: 'exact', hour: '9', minute: '30', second: '24' } },
    });
    const { birth, birth2 } = inputSchemas[method].parse(input);
    assert.deepEqual([birth.hour, birth.minute, birth.second], [0, 0, 0]);
    assert.deepEqual([birth2?.hour, birth2?.minute, birth2?.second], [9, 30, 24]);
  }
});

test('风水房源保存读取时保留替卦和建成年份，旧房源默认下卦', (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  } } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  });

  const profile = createDefaultHouseProfile({ id: 'historical', xuankongMode: '替卦', constructionYear: 1870, moveInYear: 1890 });
  const legacy = createDefaultHouseProfile({ id: 'legacy' });
  saveHouseProfilesStore({ version: 1, activeId: profile.id, profiles: [profile, legacy] });
  // 旧版存档可能没有 xuankongMode 字段。
  for (const [key, value] of values) {
    const stored = JSON.parse(value);
    delete stored.profiles[1].xuankongMode;
    values.set(key, JSON.stringify(stored));
  }
  const { activeId, profiles } = loadHouseProfilesStore();
  assert.equal(activeId, profile.id);
  assert.equal(profiles[0].xuankongMode, '替卦');
  assert.equal(profiles[0].constructionYear, 1870);
  assert.equal(profiles[0].moveInYear, 1890);
  assert.equal(profiles[1].xuankongMode, '下卦');
});

test('玄空和住宅接受 1864–2100 年的建成年份，工作台按真实年份排运', () => {
  const input = { question: '查看建造运盘', orientation: { kind: 'mountain', sitMountain: '子' } };
  for (const schema of [inputSchemas.xuankong, inputSchemas.residential]) {
    for (const year of [1864, 1870, 2100]) {
      assert.equal(schema.parse({ ...input, construction: { year } }).construction?.year, year);
    }
    for (const year of [1863, 2101]) {
      assert.equal(schema.safeParse({ ...input, construction: { year } }).success, false);
    }
  }
  assert.equal(inputSchemas.residential.safeParse({
    ...input, person: { kind: 'birth', year: 1899, gender: 'male' },
  }).success, false);
  const snapshot = computeWorkbenchSnapshot(createDefaultHouseProfile({ constructionYear: 1870, moveInYear: 1890 }));
  assert.equal(snapshot.periodRange, '1864–1883');
  assert.match(snapshot.moveInCycleNotice ?? '', /1870 年.*1890 年/);
});

test('风水向导年份字段显示范围并标记无效草稿', async () => {
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { HouseResidentsStep } = await import('../../src/app/views/HouseResidentsStep');
  const house = createDefaultHouseProfile({ constructionYear: 1870 });
  const html = renderToStaticMarkup(createElement(HouseResidentsStep, {
    activeProfile: house, yearDrafts: { constructionYear: '1863', moveInYear: '1890' },
    setYearDrafts() {}, updateActiveProfile: async () => false, commitHouseYears: async () => false,
    personalCases: [], showCasePick: false, showAddMember: false,
    primaryResident: house.residents[0], memberName: '', memberYear: '', memberGender: 'male',
    setShowCasePick() {}, setShowAddMember() {}, setMemberName() {}, setMemberYear() {}, setMemberGender() {},
    handleAddFamilyMember() {}, goToWizardStep: async () => {}, finishWizardToReport: async () => {},
  }));
  assert.match(html, /aria-invalid="true"[^>]*value="1863"/);
  assert.match(html, /aria-invalid="false"[^>]*value="1890"/);
  assert.match(html, /1864.*2100/);
});

test('卢恩随机模式沿用已抽顺序和正逆位，并在计算与追问提示词中标注', async () => {
  const manualRunes = [{ id: 'fehu', reversed: true }, { id: 'isa', reversed: false }, { id: 'thurisaz', reversed: true }];
  const input = inputSchemas.runes.parse({ question: '如何推进', runes: { selectionMode: 'random', manualRunes } });
  const snapshot = calculateRunesData(input.runes, '2026-04-01T00:00:00Z', () => assert.fail('已抽符文不得重抽'));
  assert.deepEqual(snapshot.drawn.map(({ rune, reversed }) => ({ id: rune.id, reversed })), manualRunes);
  assert.match(snapshot.drawMethod, /随机抽取/);

  const result = await calculate('runes', input);
  const follow = await reprompt({ method: 'runes', result, question: '接下来怎么办？' });
  for (const prompt of [result.prompt.text, follow.prompt.text]) {
    assert.match(prompt, /方式：随机抽取/);
    assert.doesNotMatch(prompt, /界面逐张亲手抽符/);
  }
  assert.deepEqual(result.data.drawn, snapshot.drawn);
});

test('卢恩仅指定随机模式时正常抽符，手工和交互模式仍要求提供符文', async () => {
  const question = '如何推进';
  const result = await calculate('runes', { question, runes: { spread: 'single', selectionMode: 'random' } });
  assert.equal(result.data.drawn.length, 1);
  assert.match(result.data.drawMethod, /Fisher-Yates/);
  for (const selectionMode of ['manual', 'interactive']) {
    assert.equal(inputSchemas.runes.safeParse({ question, runes: { selectionMode } }).success, false);
  }
});
