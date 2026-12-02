import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { DEG, gast } from 'caelus';
import { calculate } from '../src/core';
import { embeddedEphemeris } from '../src/systems/astrology/ephemeris';
import { solarDayNightArc } from '../src/systems/astrology/planetary-hour';
import { ASHTAKAVARGA_PLANETS, type AshtakavargaPlanet } from '../src/systems/vedic/ashtakavarga';
import { calculateShadbala, type ShadbalaInput } from '../src/systems/vedic/shadbala';
import { renderBaziBoard } from '../src/web-boards/bazi-board';

class MiniElement extends EventTarget {
  className = '';
  text = '';
  hidden = false;
  id = '';
  href = '';
  src = '';
  title = '';
  type = '';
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

function readPillarsTableColumns(host: MiniElement) {
  const table = host.querySelector('.bazi-pillars-table');
  assert.ok(table, 'expected .bazi-pillars-table');
  const headCells = table.querySelectorAll('.bazi-pillars-cell.is-head').filter((c) => !c.classList.contains('is-label'));
  const pillarCells = table.querySelectorAll('.bazi-pillars-cell.is-pillar');
  assert.equal(headCells.length, pillarCells.length);
  return headCells.map((head, index) => ({
    label: head.querySelector('.bazi-head-title')?.textContent ?? '',
    caption: head.querySelector('.bazi-head-sub')?.textContent ?? '',
    ganZhi: pillarCells[index].querySelectorAll('.bazi-ganzhi-symbol').map((n) => n.textContent).join(''),
  }));
}

function makeShadbalaInput(overrides: Partial<ShadbalaInput> = {}): ShadbalaInput {
  return {
    planets: {
      sun: { lon: 10, speed: 1, dec: 4 },
      moon: { lon: 10, speed: 13.2, dec: 4 },
      mars: { lon: 40, speed: 0.524, dec: 12 },
      mercury: { lon: 20, speed: 1.1, dec: 8 },
      jupiter: { lon: 70, speed: 0.0831, dec: 18 },
      venus: { lon: 350, speed: 1.2, dec: -4 },
      saturn: { lon: 300, speed: 0.0335, dec: -15 },
    },
    navamshaSigns: { sun: 3, moon: 3, mars: 1, mercury: 4, jupiter: 9, venus: 8, saturn: 10 },
    ascendant: 0,
    midheaven: 270,
    julianDay: 2460409.2625,
    longitude: 0,
    apparentSolarHour: 18,
    nodes: { rahu: 10, ketu: 190 },
    moonLatitude: 0,
    solarArc: null,
    eclipseAtBirth: null,
    ...overrides,
  };
}

const drikOf = (result: ReturnType<typeof calculateShadbala>, planet: AshtakavargaPlanet) =>
  result.ranking.find((entry) => entry.key === planet)!.components.drik;

test('R27-1a: 八字看板初始定位 23:30 晚子时时，流日柱随晚子切换为次日干支（辛酉配戊子）', async (t) => {
  installMiniDom(t);
  const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
  const lateZi = await calculate('bazi', {
    question: '晚子时流日流时同步核对',
    birth,
    gender: 'male',
    referenceTime: '2026-06-15T15:30:00Z',
  });
  const data = lateZi.data as { located: { day: { ganZhi: string }; hour: { ganZhi: string } } };
  assert.equal(data.located.day.ganZhi, '辛酉');
  assert.equal(data.located.hour.ganZhi, '戊子');

  const host = new MiniElement('div');
  renderBaziBoard(host as unknown as HTMLElement, { data: lateZi.data });
  const cols = readPillarsTableColumns(host);
  const liuri = cols.find((c) => c.label === '流日');
  const liushi = cols.find((c) => c.label === '流时');
  assert.equal(liuri?.caption, '6/15');
  assert.equal(liuri?.ganZhi, '辛酉');
  assert.equal(liushi?.caption, '晚子时');
  assert.equal(liushi?.ganZhi, '戊子');
});

test('R27-1b: 八字看板流时切到晚子时与切回早子时时，流日柱同步在次日与当日干支间切换', async (t) => {
  installMiniDom(t);
  const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
  const noon = await calculate('bazi', {
    question: '交互切换晚子早子核对',
    birth,
    gender: 'male',
    referenceTime: '2026-06-15T04:00:00Z',
  });
  const host = new MiniElement('div');
  renderBaziBoard(host as unknown as HTMLElement, { data: noon.data });

  const initialCols = readPillarsTableColumns(host);
  assert.equal(initialCols.find((c) => c.label === '流日')?.ganZhi, '庚申');
  assert.equal(initialCols.find((c) => c.label === '流时')?.ganZhi, '壬午');

  const hourButtons = host.querySelectorAll('.bazi-fortune-item');
  const lateZiBtn = hourButtons.find((btn) => btn.querySelector('.bazi-fortune-top')?.textContent === '晚子时');
  assert.ok(lateZiBtn, 'expected 晚子时 selector button');
  lateZiBtn.dispatchEvent(new Event('click'));

  const lateCols = readPillarsTableColumns(host);
  assert.equal(lateCols.find((c) => c.label === '流日')?.ganZhi, '辛酉');
  assert.equal(lateCols.find((c) => c.label === '流时')?.caption, '晚子时');
  assert.equal(lateCols.find((c) => c.label === '流时')?.ganZhi, '戊子');

  const earlyZiBtn = host.querySelectorAll('.bazi-fortune-item')
    .find((btn) => btn.querySelector('.bazi-fortune-top')?.textContent === '早子时');
  assert.ok(earlyZiBtn, 'expected 早子时 selector button');
  earlyZiBtn.dispatchEvent(new Event('click'));

  const earlyCols = readPillarsTableColumns(host);
  assert.equal(earlyCols.find((c) => c.label === '流日')?.ganZhi, '庚申');
  assert.equal(earlyCols.find((c) => c.label === '流时')?.caption, '早子时');
  assert.equal(earlyCols.find((c) => c.label === '流时')?.ganZhi, '丙子');
});

test('R27-2a/b: Shadbala 食相扣分只作用在受食曜（日食仅扣太阳，月食仅扣月亮）', () => {
  const solarBaseInput = makeShadbalaInput({ eclipseAtBirth: null });
  const solarBase = calculateShadbala(solarBaseInput);
  const solarEclipse = calculateShadbala({ ...solarBaseInput, eclipseAtBirth: 'solar' });
  assert.equal(drikOf(solarEclipse, 'sun'), drikOf(solarBase, 'sun') - 15);
  assert.ok(Math.abs(drikOf(solarEclipse, 'moon') - drikOf(solarBase, 'moon')) <= 1e-12);

  const lunarBaseInput = makeShadbalaInput({
    planets: {
      ...makeShadbalaInput().planets,
      moon: { lon: 190, speed: 13.2, dec: -4 },
    },
    navamshaSigns: { sun: 3, moon: 9, mars: 1, mercury: 4, jupiter: 9, venus: 8, saturn: 10 },
    apparentSolarHour: 0,
    eclipseAtBirth: null,
  });
  const lunarBase = calculateShadbala(lunarBaseInput);
  const lunarEclipse = calculateShadbala({ ...lunarBaseInput, eclipseAtBirth: 'lunar' });
  assert.equal(drikOf(lunarEclipse, 'moon'), drikOf(lunarBase, 'moon') - 15);
  assert.ok(Math.abs(drikOf(lunarEclipse, 'sun') - drikOf(lunarBase, 'sun')) <= 1e-12);
});

test('R27-2c: 2024-04-08 日全食真实印占盘中月亮相位力不再被误扣 15 Virupas', async () => {
  const iso = '2024-04-08T18:18:00Z';
  const res = await calculate('vedic', {
    birth: { year: 2024, month: 4, day: 8, hour: 18, minute: 18, second: 0, latitude: 0, longitude: 0, timezone: 0 },
    question: '日全食印占六力核对',
    referenceTime: '2026-06-15T12:00:00Z',
  });
  assert.equal(res.data.shadbala.phase.eclipse?.kind, 'solar');

  const jdUt = Date.parse(iso) / 86_400_000 + 2_440_587.5;
  const chart = embeddedEphemeris.chartAt(jdUt, 0, 0, {
    houseSystem: 'whole_sign',
    zodiac: 'sidereal:lahiri',
    aspects: {},
  });
  const navamshaSigns = Object.fromEntries(
    ASHTAKAVARGA_PLANETS.map((k) => [k, res.data.grahas[k].d9SignIndex]),
  ) as Record<AshtakavargaPlanet, number>;
  const apparentSolarHour = ((((gast(embeddedEphemeris.data, jdUt) / DEG - chart.bodies.sun.ra + 180) % 360) + 360) % 360) / 15;
  const withoutEclipse = calculateShadbala({
    planets: chart.bodies,
    navamshaSigns,
    ascendant: chart.angles.asc,
    midheaven: chart.angles.mc,
    julianDay: jdUt,
    longitude: 0,
    apparentSolarHour,
    nodes: { rahu: res.data.grahas.rahu.lon, ketu: res.data.grahas.ketu.lon },
    moonLatitude: chart.bodies.moon.lat,
    solarArc: solarDayNightArc(embeddedEphemeris, jdUt, 0, 0),
    eclipseAtBirth: null,
  });

  assert.ok(Math.abs(drikOf(res.data.shadbala, 'moon') - drikOf(withoutEclipse, 'moon')) <= 1e-12);
  assert.ok(Math.abs(drikOf(res.data.shadbala, 'sun') - (drikOf(withoutEclipse, 'sun') - 15)) <= 1e-12);
});
