import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

// Follow the existing Node EventTarget DOM fixture, with layout available only after attachment.
export class DomElement extends EventTarget {
  children: DomElement[] = [];
  parentElement: DomElement | null = null;
  className = '';
  hidden = false;
  disabled = false;
  scrollLeft = 0;
  connectedReads = 0;
  detachedReads = 0;
  readonly attributes = new Map<string, string>();
  readonly dataset: Record<string, string> = {};
  readonly style = { setProperty() {} };
  readonly classList = {
    contains: (name: string) => this.classes.includes(name),
    add: (...names: string[]) => { this.className = [...new Set([...this.classes, ...names])].join(' '); },
    remove: (...names: string[]) => { this.className = this.classes.filter((name) => !names.includes(name)).join(' '); },
    toggle: (name: string, enabled = !this.classes.includes(name)) => {
      if (enabled) this.classList.add(name);
      else this.classList.remove(name);
      return enabled;
    },
  };

  constructor(readonly tag: string, private text = '') { super(); }
  private get classes() { return this.className.split(/\s+/).filter(Boolean); }
  get textContent(): string { return this.text + this.children.map((child) => child.textContent).join(''); }
  set textContent(value: string) { this.replaceChildren(); this.text = value; }
  get childNodes() { return this.children; }
  get childElementCount() { return this.children.filter((child) => child.tag !== '#text').length; }
  get firstChild() { return this.children[0] ?? null; }
  get firstElementChild() { return this.firstChild; }
  get isConnected(): boolean { return this.tag === 'body' || Boolean(this.parentElement?.isConnected); }
  get offsetLeft() { return this.measure(160); }
  get offsetWidth() { return this.measure(40); }
  get clientWidth() { return this.measure(100); }
  getBoundingClientRect() {
    const left = this.tag === 'button' ? 260 - (this.parentElement?.scrollLeft ?? 0) : 100;
    return { left: this.measure(left) };
  }

  private measure(value: number) {
    if (!this.isConnected) {
      this.detachedReads += 1;
      return 0;
    }
    this.connectedReads += 1;
    return value;
  }

  getAttribute(name: string) { return name === 'class' ? this.className : this.attributes.get(name) ?? null; }
  setAttribute(name: string, value: string) {
    if (name === 'class') this.className = value;
    else this.attributes.set(name, value);
  }
  append(...nodes: (DomElement | string)[]) {
    for (const node of nodes) {
      const child = typeof node === 'string' ? new DomElement('#text', node) : node;
      if (child.tag === '#fragment') {
        this.append(...child.children);
        continue;
      }
      if (child.parentElement) {
        const siblings = child.parentElement.children;
        siblings.splice(siblings.indexOf(child), 1);
      }
      child.parentElement = this;
      this.children.push(child);
      if (child.tag === 'link') queueMicrotask(() => child.dispatchEvent(new Event('load')));
    }
  }
  appendChild(node: DomElement) { this.append(node); return node; }
  replaceChildren(...nodes: (DomElement | string)[]) {
    for (const child of this.children) child.parentElement = null;
    this.children = [];
    this.text = '';
    this.append(...nodes);
  }
  contains(node: DomElement): boolean {
    return this === node || this.children.some((child) => child.contains(node));
  }
  removeAttribute(name: string) { this.attributes.delete(name); }
  remove() {
    const parent = this.parentElement;
    if (!parent) return;
    parent.children.splice(parent.children.indexOf(this), 1);
    this.parentElement = null;
  }
  focus() {}
  click() {
    if (!this.disabled) this.dispatchEvent(new Event('click'));
  }
  matches(selector: string): boolean {
    return selector.split(',').some((part) => {
      const match = /^([^.[\s]*)([.\w-]*)(?:\[([\w-]+)="([^"]*)"\])?$/.exec(part.trim());
      if (!match) return false;
      const [, tag, classes, attr, value] = match;
      return (!tag || tag === this.tag)
        && (!classes || classes.slice(1).split('.').every((cls) => this.classList.contains(cls)))
        && (!attr || this.getAttribute(attr) === value);
    });
  }
  querySelectorAll(selector: string): DomElement[] {
    return this.children.flatMap((child) => [
      ...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
}

class DomButton extends DomElement {}

export function setGlobal(t: TestContext, key: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, key, previous);
    else Reflect.deleteProperty(globalThis, key);
  });
}

export function installDom(t: TestContext) {
  const body = new DomElement('body');
  const host = new DomElement('main');
  body.append(host);
  setGlobal(t, 'document', Object.assign(new EventTarget(), {
    body,
    head: new DomElement('head'),
    createElement: (tag: string) => tag === 'button' ? new DomButton(tag) : new DomElement(tag),
    createElementNS: (_namespace: string, tag: string) => new DomElement(tag),
    createTextNode: (text: string) => new DomElement('#text', text),
    createDocumentFragment: () => new DomElement('#fragment'),
    querySelector: (selector: string) => body.querySelector(selector),
  }));
  setGlobal(t, 'window', { matchMedia: () => ({ matches: false }), addEventListener() {} });
  setGlobal(t, 'HTMLElement', DomElement);
  setGlobal(t, 'HTMLButtonElement', DomButton);

  const frames = new Map<number, FrameRequestCallback>();
  const canceled: number[] = [];
  let frameId = 0;
  setGlobal(t, 'requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++frameId, callback);
    return frameId;
  });
  setGlobal(t, 'cancelAnimationFrame', (id: number) => {
    canceled.push(id);
    frames.delete(id);
  });
  const flushFrames = () => {
    for (const id of [...frames.keys()]) {
      const callback = frames.get(id);
      frames.delete(id);
      callback?.(0);
    }
  };
  return { host, element: host as unknown as HTMLElement, frames, canceled, flushFrames };
}

export function query(host: DomElement, selector: string) {
  const node = host.querySelector(selector);
  assert.ok(node, `Expected ${selector}`);
  return node;
}

