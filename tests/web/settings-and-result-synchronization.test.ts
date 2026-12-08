import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import {
  DEFAULT_WORKSPACE_PREFERENCES, readWorkspacePreferences, saveWorkspacePreferences,
} from '../../src/app/workspace-catalog';

import {
  EXTERNAL_AI_JUMP_CHANGED_EVENT, EXTERNAL_AI_JUMP_STORAGE_KEY, loadExternalAiQuickJumpSettings,
} from '../../src/web/external-ai-share';

import { BACKUP_FORMAT_TAG, importLocalDataBackupAsync } from '../../src/web/workspace/data-backup';
import { COMPATIBILITY_RECORDS_STORAGE_KEY } from '../../src/web/workspace/case-codec';

import type { ActiveResultMeta } from '../../src/app/workspace-result-restore';
import {
  DEFAULT_GLOBAL_RULES, GLOBAL_RULES_CHANGED_EVENT, GLOBAL_RULES_STORAGE_KEY, loadGlobalRules, saveGlobalRules,
  withSettingsWriteLock, type GlobalRulesSettings,
} from '../../src/web/web-settings';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function mockImports(t: TestContext, replacements: Record<string, Record<string, object>>) {
  const name = `r11-settings-result-sync:${t.name}`;
  setGlobal(t, name, replacements);
  const hook = registerHooks({
    resolve(specifier, context, next) {
      const parent = context.parentURL?.split('/').at(-1) ?? '';
      const replacement = replacements[parent]?.[specifier];
      if (!replacement) return next(specifier, context);
      const source = Object.keys(replacement).map((key) =>
        `export const ${key} = globalThis[${JSON.stringify(name)}][${JSON.stringify(parent)}][${JSON.stringify(specifier)}].${key};`,
      ).join('\n');
      return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
    },
  });
  t.after(() => hook.deregister());
}

function hookHarness(t: TestContext) {
  let cursor = 0;
  const slots: unknown[] = [];
  const effects = new Map<number, { deps: readonly unknown[]; cleanup?: () => void }>();
  const queue: Array<() => void> = [];
  const useState = <T>(initial: T | (() => T)) => {
    const slot = cursor++;
    if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? (initial as () => T)() : initial;
    return [slots[slot] as T, (update: T | ((value: T) => T)) => {
      slots[slot] = typeof update === 'function' ? (update as (value: T) => T)(slots[slot] as T) : update;
    }] as const;
  };
  const useEffect = (run: () => void | (() => void), deps: readonly unknown[] = []) => {
    const slot = cursor++;
    const previous = effects.get(slot);
    if (previous?.deps.length === deps.length && deps.every((value, i) => Object.is(previous.deps[i], value))) return;
    queue.push(() => {
      previous?.cleanup?.();
      effects.set(slot, { deps, cleanup: run() || undefined });
    });
  };
  t.after(() => [...effects.values()].reverse().forEach(({ cleanup }) => cleanup?.()));
  return {
    hooks: {
      useState, useEffect, useLayoutEffect: useEffect,
      useRef: <T>(current: T) => useState({ current })[0],
      useCallback: <T>(callback: T) => callback,
      useMemo: <T>(factory: () => T) => factory(),
      useSyncExternalStore: <T>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
    },
    render<T>(render: () => T): T {
      cursor = 0;
      const result = render();
      queue.splice(0).forEach((run) => run());
      return result;
    },
  };
}

const prefsKey = 'mingyu_workspace_preferences_v5';
const initialPrefs = { ...DEFAULT_WORKSPACE_PREFERENCES, theme: 'jade' as const };
const initialRules = structuredClone(DEFAULT_GLOBAL_RULES);
initialRules.casting.preferManualMode = 'auto';
const restoredTime = {
  ...DEFAULT_GLOBAL_RULES.time,
  defaultTimeStandard: 'true-solar',
  defaultPlaceDisplayName: '新疆 乌鲁木齐市',
  defaultPlaceLongitude: 87.6168,
  defaultPlaceLatitude: 43.8256,
} as const;

class TabElement extends EventTarget {
  textContent = '';
  children: TabElement[] = [];
  attributes = new Map<string, string>();
  classList = { add() {}, remove() {}, toggle() {} };
  append(...children: TabElement[]) { this.children.push(...children); }
  appendChild(child: TabElement) { this.append(child); }
  replaceChildren(...children: TabElement[]) { this.children = children; }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  removeAttribute(name: string) { this.attributes.delete(name); }
}

function browserFixture(t: TestContext) {
  const entries = new Map<string, string>();
  let failedKey: string | undefined;
  const storage = {
    get length() { return entries.size; },
    key: (index: number) => [...entries.keys()][index] ?? null,
    getItem: (key: string) => entries.get(key) ?? null,
    setItem(key: string, value: string) {
      if (key === failedKey) throw new DOMException('storage is full', 'QuotaExceededError');
      entries.set(key, value);
    },
    removeItem: (key: string) => { entries.delete(key); },
    clear: () => entries.clear(),
  } satisfies Storage;
  const attributes = new Map<string, string>();
  const location = { pathname: '/home', search: '' };
  const window = Object.assign(new EventTarget(), {
    localStorage: storage,
    sessionStorage: storage,
    location,
    history: {
      state: { mingyuResultEntryId: 'r11' } as { mingyuResultEntryId: string } | null,
      replaceState(state: { mingyuResultEntryId: string } | null, _title: string, href?: string) {
        this.state = state;
        if (href === undefined) return;
        const url = new URL(href, 'https://mingyu.test');
        Object.assign(location, { pathname: url.pathname, search: url.search });
      },
    },
    requestAnimationFrame: () => 1,
  });
  setGlobal(t, 'window', window);
  setGlobal(t, 'localStorage', storage);
  setGlobal(t, 'document', {
    createElement: () => new TabElement(),
    createElementNS: () => new TabElement(),
    documentElement: {
      getAttribute: (key: string) => attributes.get(key) ?? null,
      setAttribute: (key: string, value: string) => attributes.set(key, value),
      removeAttribute: (key: string) => attributes.delete(key),
    },
  });
  storage.setItem(GLOBAL_RULES_STORAGE_KEY, JSON.stringify(initialRules));
  saveWorkspacePreferences(initialPrefs);
  return {
    storage, window, attributes,
    failWritesTo: (key?: string) => { failedKey = key; },
  };
}

function rulesBackup(time: GlobalRulesSettings['time'], bazi = initialRules.bazi) {
  return JSON.stringify({
    format: BACKUP_FORMAT_TAG, schemaVersion: 1,
    items: { [GLOBAL_RULES_STORAGE_KEY]: JSON.stringify({ ...initialRules, time, bazi }) },
  });
}

function restoreRules(time: GlobalRulesSettings['time'], bazi = initialRules.bazi) {
  return importLocalDataBackupAsync(rulesBackup(time, bazi));
}

type Props = Record<string, unknown>;
function findProps(node: unknown, match: (props: Props) => boolean): Props | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findProps(child, match);
      if (found) return found;
    }
  } else if (node && typeof node === 'object' && 'props' in node) {
    const props = node.props as Props;
    return match(props) ? props : findProps(props.children, match);
  }
}

test('compatibility result publication checks same-timestamp record edits', async (t) => {
  const { storage } = browserFixture(t);
  const { compatibilityRecordRevision, getCompatibilityRecordById, upsertCompatibilityRecord } =
    await import('../../src/web/workspace/cases-store');
  const { buildCompatibilityRestoreContext } = await import('../../src/app/workspace-result-restore');
  const { isCompatibilityResultStale } = await import('../../src/app/hooks/useWorkspaceResultActions');
  const { id } = upsertCompatibilityRecord({ name: '甲', year: '1997' }, { name: '乙' }, { question: '原问题' });
  const opened = getCompatibilityRecordById(id)!;
  const context = {
    ...buildCompatibilityRestoreContext(opened),
    compatibilityRecordRevision: compatibilityRecordRevision(opened),
  };
  const meta: ActiveResultMeta = { mode: 'compatibility', recordId: id, featureId: 'compatibility', domainHint: 'personal-chart' };
  assert.equal(isCompatibilityResultStale(meta, context), false);

  const person1 = { ...opened.person1, year: '1998' };
  for (const changes of [{ person1 }, { relationship: 'marriage' }, { question: '新问题' }]) {
    storage.setItem(COMPATIBILITY_RECORDS_STORAGE_KEY, JSON.stringify([{ ...opened, ...changes }]));
    assert.equal(getCompatibilityRecordById(id)?.updatedAt, opened.updatedAt);
    assert.equal(isCompatibilityResultStale(meta, context), true);
  }
});

test('Settings saves only edited fields and waits for the entire storage batch', async (t) => {
  const harness = hookHarness(t);
  const secondTabHarness = hookHarness(t);
  const browser = browserFixture(t);
  // Separate module instances model the separate in-process queues of browser tabs.
  const secondTabRules = await import(new URL('../../src/web/web-settings.ts?r11-tab-b', import.meta.url).href);
  mockImports(t, {
    'SettingsModal.tsx': { react: harness.hooks, './settings/SettingsAiTab': { SettingsAiTab() {} } },
    'SettingsModal.tsx?r11-tab-b': {
      react: secondTabHarness.hooks, '../../web/web-settings': secondTabRules,
    },
  });
  const { SettingsModal } = await import('../../src/app/components/SettingsModal');
  const notifications: string[] = [];
  for (const event of [GLOBAL_RULES_CHANGED_EVENT, 'mingyu:theme-changed', EXTERNAL_AI_JUMP_CHANGED_EVENT]) {
    browser.window.addEventListener(event, () => notifications.push(event));
  }
  let open = true;
  let saves = 0;
  let tab: Parameters<typeof SettingsModal>[0]['initialTab'] = 'time-casting';
  const render = () => harness.render(() => SettingsModal({
    open, initialTab: tab, preferences: initialPrefs, birthPlaceModal: {} as never, onOpenAiConnect() {},
    onOpenChange(next) { open = next; },
    onSaveAll(prefs, rules) {
      saves++;
      assert.deepEqual(readWorkspacePreferences(), prefs);
      assert.deepEqual(loadGlobalRules(), rules);
      // This is the same save/publish order as the WorkspaceApp callback.
      saveWorkspacePreferences(prefs);
      saveGlobalRules(rules);
    },
  }));
  const done = () => (findProps(render(), ({ children }) => children === '完成')!.onClick as () => void)();
  const timeCasting = () => findProps(render(), (props) => 'onUpdateCastingRule' in props)!;
  const openAt = (page: typeof tab) => {
    open = false;
    render();
    tab = page;
    open = true;
    render();
  };
  const goTo = (label: string) => {
    const page = findProps(render(), (props) => props.type === 'button' &&
      Boolean(findProps(props.children, (child) => child.children === label)));
    (page!.onClick as () => void)();
  };
  const errorText = () => findProps(render(), ({ role }) => role === 'alert')?.children;

  await t.test('quota failure rolls back prior writes, leaves modal open and publishes nothing until retry', () => {
    render();
    const originalPrefs = browser.storage.getItem(prefsKey);
    const originalRules = browser.storage.getItem(GLOBAL_RULES_STORAGE_KEY);

    browser.failWritesTo(GLOBAL_RULES_STORAGE_KEY);
    (timeCasting().onUpdateTimeRule as (key: string, value: string) => void)('defaultTimeStandard', 'true-solar');
    assert.equal(open, true);
    assert.match(String(errorText()), /保存设置失败.*存储空间不足.*重试/);
    assert.equal(saves, 0);
    assert.deepEqual(notifications, []);
    assert.equal(browser.storage.getItem(GLOBAL_RULES_STORAGE_KEY), originalRules);
    assert.equal(loadGlobalRules().time.defaultTimeStandard, 'beijing');
    assert.equal((timeCasting().rulesDraft as GlobalRulesSettings).time.defaultTimeStandard, 'true-solar');

    browser.failWritesTo();
    goTo('外观与常用');
    const general = findProps(render(), (props) => 'colorScheme' in props)!;
    (general.setDraft as (prefs: ReturnType<typeof readWorkspacePreferences>) => void)({ ...initialPrefs, theme: 'indigo' });
    assert.equal(saves, 1);
    assert.equal(readWorkspacePreferences().theme, 'indigo');
    assert.equal(loadGlobalRules().time.defaultTimeStandard, 'true-solar');
    assert.deepEqual(notifications, ['mingyu:theme-changed', GLOBAL_RULES_CHANGED_EVENT]);

    browser.failWritesTo(EXTERNAL_AI_JUMP_STORAGE_KEY);
    goTo('AI 模型');
    const ai = findProps(render(), (props) => 'quickJumpDraft' in props)!;
    (ai.setQuickJumpDraft as (next: unknown) => void)({ ...loadExternalAiQuickJumpSettings(), enabled: false });
    assert.equal(open, true);
    assert.match(String(errorText()), /保存设置失败.*存储空间不足.*重试/);
    assert.equal(browser.storage.getItem(EXTERNAL_AI_JUMP_STORAGE_KEY), null);
    assert.equal(browser.storage.getItem(prefsKey) !== originalPrefs, true);

    browser.failWritesTo();
    (findProps(render(), (props) => 'quickJumpDraft' in props)!.setQuickJumpDraft as (next: unknown) => void)({
      ...loadExternalAiQuickJumpSettings(), enabled: false,
    });
    assert.equal(errorText(), undefined);
    assert.equal(loadExternalAiQuickJumpSettings().enabled, false);
    assert.deepEqual(notifications, ['mingyu:theme-changed', GLOBAL_RULES_CHANGED_EVENT, EXTERNAL_AI_JUMP_CHANGED_EVENT]);
    done();
    assert.equal(open, false);
  });

  await t.test('a pending casting edit preserves a backup restored in another tab on retry', async () => {
    saveGlobalRules(initialRules);
    openAt('time-casting');
    browser.failWritesTo(GLOBAL_RULES_STORAGE_KEY);
    (timeCasting().onUpdateCastingRule as (key: string, value: string) => void)('preferManualMode', 'manual');
    assert.match(String(errorText()), /保存设置失败/);
    browser.failWritesTo();

    // Tab B shares storage with Tab A, and its custom backup events stay in Tab B.
    const tabB = Object.assign(new EventTarget(), { localStorage: browser.storage });
    (globalThis as { window: unknown }).window = tabB;
    try {
      assert.equal((await restoreRules(restoredTime)).settingsRestored, 1);
    } finally {
      (globalThis as { window: unknown }).window = browser.window;
    }
    assert.equal((timeCasting().rulesDraft as GlobalRulesSettings).time.defaultTimeStandard, 'beijing');
    (timeCasting().onUpdateCastingRule as (key: string, value: string) => void)('preferManualMode', 'manual');
    assert.equal(errorText(), undefined);
    assert.equal(saves, 2);
    assert.deepEqual(loadGlobalRules().time, restoredTime);
    assert.equal(loadGlobalRules().casting.preferManualMode, 'manual');
  });

  await t.test('a conflicting edit keeps the restored value and shows a Chinese conflict message', async () => {
    saveGlobalRules(initialRules);
    openAt('time-casting');
    browser.failWritesTo(GLOBAL_RULES_STORAGE_KEY);
    (timeCasting().onUpdateDefaultPlace as (place: object) => void)({
      displayName: '上海市', longitude: 121.4737, latitude: 31.2304,
    });
    browser.failWritesTo();
    assert.equal((await restoreRules(restoredTime)).settingsRestored, 1);
    (timeCasting().onUpdateDefaultPlace as (place: object) => void)({
      displayName: '上海市', longitude: 121.4737, latitude: 31.2304,
    });
    assert.equal(open, true);
    assert.equal(saves, 2);
    assert.match(String(errorText()), /其他页面修改.*冲突/);
    assert.deepEqual(loadGlobalRules().time, restoredTime);
    assert.equal((timeCasting().rulesDraft as GlobalRulesSettings).time.defaultPlaceDisplayName, '上海市');
  });

  await t.test('simultaneous auto-saves in two tabs preserve casting and time edits under the same Web Lock', async () => {
    const { SettingsModal: SecondTabModal } = await import(
      new URL('../../src/app/components/SettingsModal.tsx?r11-tab-b', import.meta.url).href
    ) as typeof import('../../src/app/components/SettingsModal');
    saveGlobalRules(initialRules);
    openAt('time-casting');
    let secondOpen = true;
    const secondPublications: GlobalRulesSettings[] = [];
    const renderSecond = () => secondTabHarness.render(() => SecondTabModal({
      open: secondOpen, initialTab: 'time-casting', preferences: initialPrefs, birthPlaceModal: {} as never,
      onOpenChange(next) { secondOpen = next; },
      onOpenAiConnect() {},
      onSaveAll(_prefs, rules) {
        assert.deepEqual(loadGlobalRules(), rules);
        secondPublications.push(rules);
      },
    }));
    renderSecond();
    const secondTime = findProps(renderSecond(), ({ onUpdateTimeRule }) => Boolean(onUpdateTimeRule))!;

    const requests: string[] = [];
    const pendingLocks: Promise<unknown>[] = [];
    const gate = Promise.withResolvers<void>();
    let tail = gate.promise;
    let held = false;
    Object.assign(browser.window, { navigator: { locks: {
      request<T>(name: string, write: () => T | Promise<T>) {
        requests.push(name);
        const pending = tail.then(async () => {
          assert.equal(held, false);
          held = true;
          try { return await write(); } finally { held = false; }
        });
        pendingLocks.push(pending);
        tail = pending.then(() => {}, () => {});
        return pending;
      },
    } } });
    const checkedWrites: Array<[boolean, string]> = [];
    const rawSetItem = browser.storage.setItem;
    browser.storage.setItem = (key, value) => {
      if (key === GLOBAL_RULES_STORAGE_KEY) checkedWrites.push([held, value]);
      rawSetItem(key, value);
    };

    try {
      (timeCasting().onUpdateCastingRule as (key: string, value: string) => void)('preferManualMode', 'manual');
      (secondTime.onUpdateTimeRule as (key: string, value: string) => void)('defaultTimeStandard', 'true-solar');
      assert.deepEqual(requests, ['mingyu_settings_write', 'mingyu_settings_write']);
      assert.deepEqual(checkedWrites, []);
      assert.equal(saves, 2);
      gate.resolve();
      await Promise.all(pendingLocks);
      assert.equal(open, true);
      assert.equal(secondOpen, true);
      assert.equal(saves, 3);
      assert.equal(secondPublications.length, 1);
      assert.equal(loadGlobalRules().casting.preferManualMode, 'manual');
      assert.equal(loadGlobalRules().time.defaultTimeStandard, 'true-solar');
      assert.deepEqual(checkedWrites.map(([underLock, raw]) => {
        const rules: GlobalRulesSettings = JSON.parse(raw);
        return [underLock, rules.casting.preferManualMode, rules.time.defaultTimeStandard];
      }), [[true, 'manual', 'beijing'], [true, 'manual', 'true-solar']]);

      const restore = importLocalDataBackupAsync(rulesBackup(restoredTime));
      assert.equal(requests.at(-1), 'mingyu_settings_write');
      assert.equal(checkedWrites.length, 2);
      assert.equal((await restore).settingsRestored, 1);
      assert.equal(checkedWrites.at(-1)?.[0], true);
      assert.deepEqual(loadGlobalRules().time, restoredTime);
    } finally {
      gate.resolve();
      await Promise.allSettled(pendingLocks);
      browser.storage.setItem = rawSetItem;
      Reflect.deleteProperty(browser.window, 'navigator');
    }
  });
});

test('settings writes queue locally without Web Locks and a rejected write releases the queue', async (t) => {
  browserFixture(t);
  const gate = Promise.withResolvers<void>();
  const order: string[] = [];
  const first = withSettingsWriteLock(async () => {
    order.push('first start');
    await gate.promise;
    order.push('first end');
    throw new Error('write failed');
  });
  const firstFailed = assert.rejects(first, /write failed/);
  const second = withSettingsWriteLock(() => order.push('second'));
  assert.deepEqual(order, ['first start']);
  gate.resolve();
  await firstFailed;
  await second;
  assert.deepEqual(order, ['first start', 'first end', 'second']);
  assert.equal(withSettingsWriteLock(() => 'immediate'), 'immediate');
});
