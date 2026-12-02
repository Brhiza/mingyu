import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { calculate, reprompt } from '../src/core';
import { packRepromptToken } from '../src/compact';
import { astrolabeRange, calculateAstrolabeRangeData } from '../src/systems/astrolabe-range';
import { scanLegacyAstrolabePeriod } from '../src/systems/astrolabe-period';
import { calculateVedicData } from '../src/systems/vedic';
import { renderZiweiCardsBoard } from '../src/web-boards/ziwei-cards-board';

class MiniElement extends EventTarget {
  className = '';
  text = '';
  id = '';
  href = '';
  src = '';
  hidden = false;
  children: MiniElement[] = [];
  parentElement?: MiniElement;
  readonly attributes = new Map<string, string>();
  readonly style = { setProperty() {} };
  readonly dataset: Record<string, string> = {};
  readonly classList = {
    contains: (name: string) => this.className.split(/\s+/).includes(name),
    add: (name: string) => this.classList.toggle(name, true),
    remove: (name: string) => this.classList.toggle(name, false),
    toggle: (name: string, present: boolean) => {
      const names = new Set(this.className.split(/\s+/).filter(Boolean));
      if (present) names.add(name);
      else names.delete(name);
      this.className = [...names].join(' ');
    },
  };
  constructor(readonly tag: string) { super(); }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  appendChild(child: MiniElement) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  append(...nodes: Array<MiniElement | string>) {
    for (const node of nodes) {
      this.appendChild(typeof node === 'string' ? Object.assign(new MiniElement('#text'), { text: node }) : node);
    }
  }
  replaceChildren(...nodes: Array<MiniElement | string>) {
    this.children = [];
    this.append(...nodes);
  }
  get textContent(): string {
    return this.tag === '#text' ? this.text : (this.text + this.children.map((c) => c.textContent).join(''));
  }
  set textContent(value: string) { this.children = []; this.text = value; }
  matches(selector: string): boolean {
    if (selector.startsWith('.')) return selector.slice(1).split('.').every((p) => this.classList.contains(p));
    if (selector.startsWith('[')) return this.attributes.has(selector.slice(1, -1));
    return this.tag === selector;
  }
  querySelectorAll(selector: string): MiniElement[] {
    return this.children.flatMap((child) => [
      ...(selector.split(',').some((part) => child.matches(part.trim())) ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
  click() { this.dispatchEvent(new Event('click')); }
}

function setGlobal(t: TestContext, name: string, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, name, before);
    else Reflect.deleteProperty(globalThis, name);
  });
}

test('R17-1: calendar solar-illumination 兼容无 window.intervals 的旧快照，仍拒绝篡改', async () => {
  const input = {
    question: '极夜昼夜边界测试',
    calendar: {
      kind: 'solar-illumination' as const,
      time: { year: 2024, month: 6, day: 21, hour: 12, minute: 0, timezone: 0 },
      latitude: 40,
      longitude: 0,
    },
  };
  const current = await calculate('calendar', input);
  const legacySaved = JSON.parse(JSON.stringify(current));
  assert.ok(Array.isArray(legacySaved.data.result.window.intervals));
  delete legacySaved.data.result.window.intervals;

  const followed = await reprompt({ method: 'calendar', result: legacySaved, question: '追问日出日落' });
  assert.match(followed.prompt.text, /追问日出日落/);

  const tamperedLegacy = JSON.parse(JSON.stringify(legacySaved));
  tamperedLegacy.data.result.window.startUtcMs += 60_000;
  await assert.rejects(
    () => reprompt({ method: 'calendar', result: tamperedLegacy, question: '篡改窗口' }),
    (err: unknown) => err instanceof Error && 'code' in err && err.code === 'REPROMPT_SNAPSHOT_TAMPERED',
  );

  const tamperedCurrent = JSON.parse(JSON.stringify(current));
  tamperedCurrent.data.result.window.intervals[0].startUtcMs += 60_000;
  await assert.rejects(
    () => reprompt({ method: 'calendar', result: tamperedCurrent, question: '篡改区间' }),
    (err: unknown) => err instanceof Error && 'code' in err && err.code === 'REPROMPT_SNAPSHOT_TAMPERED',
  );
});

test('R17-2: astrolabe 与 astrolabe-range 在旧版扫描快照校验通过后按已校验旧盘事实渲染追问提示词', async () => {
  const birth = { year: 1995, month: 3, day: 15, hour: 12, minute: 0, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const period = {
    start: '2024-04-01T00:00:00.000Z',
    end: '2024-04-03T00:00:00.000Z',
    bodies: ['mercury' as const],
    kinds: ['station' as const],
  };

  // 1. Standalone astrolabe (legacy Mercury station 22:14:58Z -> 06:14:58 Beijing)
  const astroInput = { question: '水星停滞', birth, flow: { reference: { kind: 'instant' as const, at: '2024-04-01T00:00:00Z' }, period } };
  const astroCurrent = await calculate('astrolabe', astroInput);
  const astroLegacyData = JSON.parse(JSON.stringify(astroCurrent.data));
  delete astroLegacyData.classicalDignities;
  astroLegacyData.flow.period = scanLegacyAstrolabePeriod(period, birth, astroLegacyData);
  assert.equal(astroLegacyData.flow.period.events[0]?.utcDateTime, '2024-04-01T22:14:58.000Z');

  const astroToken = await packRepromptToken({ ...astroCurrent, data: astroLegacyData });
  const astroReprompt = await reprompt({ method: 'astrolabe', repromptToken: astroToken, question: '追问水星停滞时刻' });
  assert.match(astroReprompt.prompt.text, /06:14:58/);
  assert.doesNotMatch(astroReprompt.prompt.text, /06:14:28/);

  // 2. astrolabe-range (legacy Mercury station 22:14:58Z)
  const rangeInput = {
    question: '水星停滞范围',
    birth,
    range: { start: '1995-03-15T04:00:00Z', end: '1995-03-15T04:00:01Z', pageSize: 1 },
    flow: { reference: { kind: 'instant' as const, at: '2024-04-01T00:00:00Z' }, period: { ...period, pageDays: 1 } },
  };
  const rangeCurrent = await astrolabeRange(rangeInput);
  const rangeLegacyData = await calculateAstrolabeRangeData(rangeInput, undefined, true);
  assert.equal(rangeLegacyData.branches[0]?.first.flow?.period?.events[0]?.utcDateTime, '2024-04-01T22:14:58.000Z');

  const rangeReprompt = await reprompt({
    method: 'astrolabe-range',
    result: {
      method: 'astrolabe-range',
      version: '2.0.0',
      currentTime: new Date().toISOString(),
      source: 'caller-supplied-result',
      summary: rangeCurrent.summary,
      prompt: rangeCurrent.prompt,
      data: rangeLegacyData,
    },
    question: '追问范围水星停滞时刻',
  });
  assert.match(rangeReprompt.prompt.text, /22:14:58\.000Z|06:14:58/);
  assert.doesNotMatch(rangeReprompt.prompt.text, /22:14:28|06:14:28/);
});

test('R17-3: vedic 新排盘仍限制参考时刻在 UTC 1900–2100，但已保存的超界参考时刻旧快照仍可追问并拒绝篡改', async () => {
  const birth = { year: 1990, month: 5, day: 15, hour: 12, minute: 0, second: 0, timezone: 8, latitude: 39.9042, longitude: 116.4074 };
  await assert.rejects(
    () => calculate('vedic', { birth, referenceTime: '2101-01-01T00:00:00Z', question: '超界测试' }),
    /1900 至 2100/,
  );

  const source = { birth, referenceTime: '2101-01-01T00:00:00Z' };
  const legacyData = await calculateVedicData(source, undefined, false, true);
  const currentSample = await calculate('vedic', { birth, referenceTime: '2026-06-15T12:00:00Z', question: '模板' });
  const savedResult = {
    ...JSON.parse(JSON.stringify(currentSample)),
    data: JSON.parse(JSON.stringify(legacyData)),
  };

  const followed = await reprompt({ method: 'vedic', result: savedResult, question: '追问 2101 旧快照' });
  assert.match(followed.prompt.text, /2101-01-01T00:00:00\.000Z/);
  assert.match(followed.prompt.text, /追问 2101 旧快照/);

  savedResult.data.lagna.lon = (savedResult.data.lagna.lon + 5) % 360;
  await assert.rejects(
    () => reprompt({ method: 'vedic', result: savedResult, question: '篡改旧快照' }),
    (err: unknown) => err instanceof Error && 'code' in err && err.code === 'REPROMPT_SNAPSHOT_TAMPERED',
  );
});

test('R17-4: 紫微牌内置牌组缺少四化缩略图且无星曜组合时仍显示四化详情入口与说明', async (t) => {
  class TestButton extends MiniElement {}
  const createElement = (tag: string) => tag === 'button' ? new TestButton(tag) : new MiniElement(tag);
  setGlobal(t, 'document', {
    createElement,
    createElementNS: (_ns: string, tag: string) => createElement(tag),
    createTextNode: (text: string) => Object.assign(createElement('#text'), { text }),
    querySelector: () => null,
  });
  setGlobal(t, 'HTMLButtonElement', TestButton);

  const drawnResult = await calculate('ziwei-cards', {
    question: '无图四化详情测试',
    ziweiCards: { spread: 'single', siHuaStem: '甲', manualCardIds: ['lianzhen'] },
  });
  assert.equal(drawnResult.data.drawn[0]?.siHua, '化禄');

  const host = new MiniElement('div');
  assert.equal(renderZiweiCardsBoard(host as unknown as HTMLElement, drawnResult), true);
  const trigger = host.querySelectorAll('button').find((btn) => /当日四化牌象/.test(btn.textContent));
  assert.ok(trigger, '应渲染「当日四化牌象」详情按钮');
  assert.match(trigger.textContent, /1项/);
});
