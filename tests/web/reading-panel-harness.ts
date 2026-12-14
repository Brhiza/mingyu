import { createHookRunner, findProps } from './react-harness';
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { type ReactElement } from 'react';
import { ChartAiReadingPanel } from '../../src/app/components/shared/ChartAiReadingPanel';
import { SingleChartAiPanel } from '../../src/app/components/SingleChartAiPanel';

export function mountSingleReading(t: TestContext, prompt: string) {
  const parent = createHookRunner();
  const panel = createHookRunner();
  const dispose = () => { panel.dispose(); parent.dispose(); };
  t.after(dispose);
  if (typeof globalThis.requestAnimationFrame !== 'function') {
    const descriptors = Object.getOwnPropertyDescriptors(globalThis);
    globalThis.requestAnimationFrame = () => 1;
    globalThis.cancelAnimationFrame = () => {};
    t.after(() => {
      for (const key of ['requestAnimationFrame', 'cancelAnimationFrame']) {
        if (descriptors[key]) Object.defineProperty(globalThis, key, descriptors[key]);
        else Reflect.deleteProperty(globalThis, key);
      }
    });
  }
  const view = () => {
    const element = parent.render(() => SingleChartAiPanel({
      prompt, method: 'bazi', onConfigure() {},
    })) as ReactElement<Parameters<typeof ChartAiReadingPanel>[0]>;
    assert.equal(element.type, ChartAiReadingPanel);
    return panel.render(() => ChartAiReadingPanel(element.props));
  };
  const button = (id: string) => {
    const props = findProps(view(), (props) => props.id === id);
    assert.ok(props && typeof props.onClick === 'function', id);
    assert.ok(!props.disabled, id);
    props.onClick();
  };
  return {
    dispose, view,
    start: () => button('ai-start'),
    stop() {
      const composer = findProps(view(), (props) => props.stopId === 'ai-stop');
      assert.ok(composer && composer.streaming && typeof composer.onStop === 'function', 'ai-stop');
      composer.onStop();
    },
    ask(question: string) {
      const composer = () => findProps(view(), (props) => props.inputId === 'ai-question')!;
      composer().onChange(question);
      const ready = composer();
      assert.equal(ready.sendDisabled, false);
      ready.onSend();
    },
    export() {
      const action = findProps(view(), ({ children, onClick }) => children === '导出' && typeof onClick === 'function');
      assert.ok(action);
      action.onClick();
    },
    status: () => findProps(view(), ({ id }) => id === 'ai-status')?.children,
  };
}
