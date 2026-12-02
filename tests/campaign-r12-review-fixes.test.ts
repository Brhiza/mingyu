import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { calculate, reprompt } from '../src/core';
import { getHistoricalBeijingDateTimeParts } from '../src/systems/calendar';
import { renderBaziBoard } from '../src/web-boards/bazi-board';

class MiniElement extends EventTarget {
  className = '';
  text = '';
  hidden = false;
  id = '';
  href = '';
  src = '';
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
  append(...nodes: Array<MiniElement | string>) {
    for (const node of nodes) {
      const child = typeof node === 'string'
        ? Object.assign(new MiniElement('#text'), { text: node })
        : node;
      child.parentElement = this;
      this.children.push(child);
    }
  }
  replaceChildren(...nodes: Array<MiniElement | string>) {
    this.children = [];
    this.append(...nodes);
  }
  get textContent(): string {
    return this.tag === '#text'
      ? this.text
      : (this.text || this.children.map((c) => c.textContent).join(''));
  }
  set textContent(value: string) {
    this.text = value;
    this.children = [];
  }
  matches(selector: string): boolean {
    if (selector.startsWith('.')) return selector.slice(1).split('.').every((part) => this.classList.contains(part));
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
}

function installMiniDom(t: TestContext) {
  const beforeDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const beforeBtn = Object.getOwnPropertyDescriptor(globalThis, 'HTMLButtonElement');
  const beforeRaf = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame');
  class MiniButton extends MiniElement {}
  const createElement = (tag: string) => (tag === 'button' ? new MiniButton(tag) : new MiniElement(tag));
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement,
      createElementNS: (_ns: string, tag: string) => createElement(tag),
      createTextNode: (text: string) => Object.assign(createElement('#text'), { text }),
      querySelector: () => null,
      head: { append: () => {} },
    },
  });
  Object.defineProperty(globalThis, 'HTMLButtonElement', { configurable: true, value: MiniButton });
  Object.defineProperty(globalThis, 'requestAnimationFrame', {
    configurable: true,
    value: (cb: () => void) => { cb(); return 1; },
  });
  t.after(() => {
    if (beforeDoc) Object.defineProperty(globalThis, 'document', beforeDoc);
    else Reflect.deleteProperty(globalThis, 'document');
    if (beforeBtn) Object.defineProperty(globalThis, 'HTMLButtonElement', beforeBtn);
    else Reflect.deleteProperty(globalThis, 'HTMLButtonElement');
    if (beforeRaf) Object.defineProperty(globalThis, 'requestAnimationFrame', beforeRaf);
    else Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
  });
}

test('R12-1: 八字看板对东八区早子/晚子参考时刻按北京时间选流时列（而非 UTC 小时）', async (t) => {
  installMiniDom(t);
  const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };

  // 1. 23:30 UTC+8 = 15:30 UTC（晚子时 戊子，旧代码误取 15 时即 申时）
  const lateZi = await calculate('bazi', {
    question: '晚子时流时核对',
    birth,
    gender: 'male',
    referenceTime: '2026-06-15T15:30:00Z',
  });
  assert.equal((lateZi.data as { located: { hour: { ganZhi: string } } }).located.hour.ganZhi, '戊子');

  const lateHost = new MiniElement('div');
  renderBaziBoard(lateHost as unknown as HTMLElement, { data: lateZi.data });
  const lateAllText = lateHost.textContent;
  assert.match(lateAllText, /流时晚子时/);
  assert.doesNotMatch(lateAllText, /流时申时/);

  // 2. 00:30 UTC+8 = 16:30 UTC（6月16日早子时 戊子，旧代码误取 16 时即 申时）
  const earlyZi = await calculate('bazi', {
    question: '早子时流时核对',
    birth,
    gender: 'male',
    referenceTime: '2026-06-15T16:30:00Z',
  });
  assert.equal((earlyZi.data as { located: { hour: { ganZhi: string } } }).located.hour.ganZhi, '戊子');

  const earlyHost = new MiniElement('div');
  renderBaziBoard(earlyHost as unknown as HTMLElement, { data: earlyZi.data });
  const earlyAllText = earlyHost.textContent;
  assert.match(earlyAllText, /流时早子时/);
  assert.doesNotMatch(earlyAllText, /流时申时/);
});

test('R12-2: 四柱反推保留 1500 年儒略历闰日（1500-02-29）标签，不再经公历 Date 进位为 3 月 1 日', async () => {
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
