/// <reference types="vite/client" />

import { asArray, asRecord, asString, type UnknownRecord } from '../lib/record-coerce';
import { createAsyncGeneration } from '../lib/async-generation';
import { warnDev } from '../lib/dev-log';
import { loadStylesheets } from '../lib/load-stylesheets';
import type { Method } from '../method-meta';
import { appendBoardTriggerButton, destroyBoardModal, el } from './dom';
import { createBoardDisposer } from './disposer';

type BoardDisposer = ReturnType<typeof createBoardDisposer>;
type BoardCssDomain = 'natal' | 'cards' | 'traditional';
type BoardPayload = ReturnType<typeof resolveBoardPayload>;
type BoardRenderer = (host: HTMLElement, payload: BoardPayload, disposer: BoardDisposer) => boolean;

interface BoardSpec {
  load: () => Promise<BoardRenderer>;
  domains?: readonly BoardCssDomain[] | ((data: UnknownRecord | undefined) => readonly BoardCssDomain[]);
  ariaLabel?: string;
  classics?: false;
}

const natal = ['natal'] as const;
const cards = ['cards'] as const;
const traditional = ['traditional'] as const;

function fromResult(render: (host: HTMLElement, value: unknown) => boolean): BoardRenderer {
  return (host, { result }) => render(host, result);
}

function fromResultWithDisposer(render: (host: HTMLElement, value: unknown, disposer: BoardDisposer) => boolean): BoardRenderer {
  return (host, { result }, disposer) => render(host, result, disposer);
}

function fromResultWithSignal(render: (host: HTMLElement, value: unknown, signal: AbortSignal) => boolean): BoardRenderer {
  return (host, { result }, disposer) => render(host, result, disposer.signal);
}

function fromMethod(render: (host: HTMLElement, method: string, value: unknown) => boolean): BoardRenderer {
  return (host, { effectiveMethod, data }) => render(host, effectiveMethod, data);
}

const qimen = { domains: traditional, load: async () => fromMethod((await import('./qimen-board')).renderQimenBoard) };
const hexagram = { domains: traditional, load: async () => fromMethod((await import('./hexagram-board')).renderHexagramBoard) };
const cardSpread = {
  domains: cards,
  ariaLabel: '牌阵与灵签卡片',
  load: async () => fromMethod((await import('./cards-board')).renderCardsBoard),
};
const liuren = { domains: traditional, load: async () => fromMethod((await import('./liuren-board')).renderLiurenBoard) };
const taiyi = { domains: traditional, load: async () => fromMethod((await import('./taiyi-board')).renderTaiyiBoard) };
const tradition = {
  domains: traditional,
  ariaLabel: '传统术数可视化盘面',
  load: async () => fromMethod((await import('./tradition-boards')).renderTraditionBoard),
};
const qizheng = {
  domains: natal,
  ariaLabel: '七政四余星盘',
  load: async (): Promise<BoardRenderer> => {
    const { renderQizhengBoard } = await import('./qizheng-board');
    return (host, { effectiveMethod, data }, disposer) => renderQizhengBoard(host, effectiveMethod, data, disposer.requestFrame);
  },
};

export const BOARD_REGISTRY: Partial<Record<Method, BoardSpec>> = {
  bazi: {
    domains: natal,
    load: async () => {
      const { renderBaziBoard } = await import('./bazi-board');
      return (host, { result }, disposer) => renderBaziBoard(host, result, disposer.requestFrame);
    },
  },
  ziwei: { domains: natal, load: async () => fromResult((await import('./ziwei-board')).renderZiweiBoard) },
  'bazi-ziwei': {
    domains: (data) => data?.kind === 'multi-hecan' &&
      (asArray(data.computedSystems).includes('qimen-lifetime') || Boolean(asRecord(data.charts)?.['qimen-lifetime']))
      ? ['natal', 'traditional']
      : natal,
    load: async () => {
      const [{ renderBaziZiweiBoard }, { renderBaziBoard }, { renderZiweiBoard }] = await Promise.all([
        import('./synastry-boards'), import('./bazi-board'), import('./ziwei-board'),
      ]);
      return (host, { data, result }, disposer) =>
        renderBaziZiweiBoard(host, asRecord(data), result, renderBaziBoard, renderZiweiBoard, disposer.requestFrame);
    },
  },
  minglu: {
    domains: natal,
    classics: false,
    load: async () => {
      const { renderMingluWikiBoard, disposeMingluWikiBoard } = await import('./minglu-wiki-board');
      return (host, { result }, disposer) => {
        disposer.add(() => disposeMingluWikiBoard(host));
        return renderMingluWikiBoard(host, result);
      };
    },
  },
  'bazi-synastry': {
    domains: natal,
    load: async () => {
      const [{ renderBaziSynastryBoard }, { renderBaziBoard }] = await Promise.all([
        import('./synastry-boards'), import('./bazi-board'),
      ]);
      return (host, { data, result }, disposer) =>
        renderBaziSynastryBoard(host, asRecord(data), result, renderBaziBoard, disposer.requestFrame);
    },
  },
  'ziwei-synastry': {
    domains: natal,
    load: async () => {
      const [{ renderZiweiSynastryBoard }, { renderZiweiBoard }] = await Promise.all([
        import('./synastry-boards'), import('./ziwei-board'),
      ]);
      return (host, { data, result }) => renderZiweiSynastryBoard(host, asRecord(data), result, renderZiweiBoard);
    },
  },
  'astrolabe-synastry': {
    domains: natal,
    load: async () => {
      const [{ renderAstrolabeSynastryBoard }, { renderAstrolabeBoard }] = await Promise.all([
        import('./synastry-boards'), import('./astrolabe-board'),
      ]);
      return (host, { data, result }, disposer) => renderAstrolabeSynastryBoard(
        host, asRecord(data), result, (target, chart) => renderAstrolabeBoard(target, chart, disposer.signal),
      );
    },
  },
  astrolabe: { domains: natal, load: async () => fromResultWithSignal((await import('./astrolabe-board')).renderAstrolabeBoard) },
  qimen: { ...qimen, ariaLabel: '奇门遁甲九宫盘' },
  'qimen-lifetime': { ...qimen, ariaLabel: '奇门终身局九宫与运限盘' },
  xuankong: { ...qimen, ariaLabel: '玄空飞星盘' },
  residential: { ...qimen, ariaLabel: '阳宅风水八宅玄空合参九宫盘' },
  liuyao: { ...hexagram, ariaLabel: '六爻卦象' },
  meihua: { ...hexagram, ariaLabel: '梅花易数卦象' },
  tarot: cardSpread,
  lenormand: cardSpread,
  ssgw: cardSpread,
  'sanshan-shengbei': cardSpread,
  zhuge: cardSpread,
  liuren: { ...liuren, ariaLabel: '大六壬课式' },
  jinkoujue: { ...liuren, ariaLabel: '金口诀四位盘' },
  taiyi: { ...taiyi, ariaLabel: '太乙神数九宫盘' },
  'huangji-jingshi': { ...taiyi, ariaLabel: '皇极经世运势盘' },
  qizheng,
  vedic: { domains: natal, load: async () => fromResultWithDisposer((await import('./vedic-board')).renderVedicBoard) },
  suyao: { domains: natal, load: async () => fromResultWithDisposer((await import('./suyao-board')).renderSuyaoBoard) },
  'human-design': { domains: natal, load: async () => fromResult((await import('./human-design-board')).renderHumanDesignBoard) },
  maya: { domains: natal, load: async () => fromResultWithDisposer((await import('./maya-board')).renderMayaBoard) },
  runes: { domains: cards, load: async () => fromResult((await import('./runes-board')).renderRunesBoard) },
  'ziwei-cards': { domains: cards, load: async () => fromResult((await import('./ziwei-cards-board')).renderZiweiCardsBoard) },
  yapai: { domains: cards, load: async () => fromResult((await import('./yapai-board')).renderYapaiBoard) },
  horary: { domains: natal, load: async () => fromResultWithSignal((await import('./horary-board')).renderHoraryBoard) },
  fortune: {
    ariaLabel: '流运运势盘面',
    load: async () => {
      const { renderFortuneBoard } = await import('./fortune-board');
      return (host, { data }) => renderFortuneBoard(host, data);
    },
  },
  instant: {
    domains: natal,
    load: async () => {
      const [{ renderInstantBoard, normalizeBaziPayload }, bazi, ziwei, astrolabe, renderQizheng] = await Promise.all([
        import('./synastry-boards'), import('./bazi-board'), import('./ziwei-board'), import('./astrolabe-board'), qizheng.load(),
      ]);
      return (host, { data }, disposer) => renderInstantBoard(host, asRecord(data), {
        bazi: (target, chart) => bazi.renderBaziBoard(target, normalizeBaziPayload(chart), disposer.requestFrame),
        ziwei: ziwei.renderZiweiBoard,
        astrolabe: (target, chart) => astrolabe.renderAstrolabeBoard(target, chart, disposer.signal),
        qizheng: (target, chart) =>
          renderQizheng(target, { effectiveMethod: 'qizheng', data: chart, result: chart }, disposer),
      }, qizheng.ariaLabel);
    },
  },
  bazhai: tradition,
  almanac: tradition,
  'chinese-name': tradition,
  'chinese-naming': tradition,
  'character-query': tradition,
  xiaoliuren: tradition,
  'wuyun-liuqi': tradition,
  'number-energy': tradition,
};

function getBoardSpec(method: string): BoardSpec | undefined {
  const key = method === 'huangji' ? 'huangji-jingshi' : method;
  return Object.hasOwn(BOARD_REGISTRY, key) ? BOARD_REGISTRY[key as Method] : undefined;
}

function boardShell(ariaLabel: string): HTMLElement {
  return el('section', { className: 'wb-shell', ariaLabel });
}

const boardDisposers = new WeakMap<HTMLElement, BoardDisposer>();
const renderGenerations = new WeakMap<HTMLElement, ReturnType<typeof createAsyncGeneration>>();

function disposeBoardContents(container: HTMLElement): void {
  const disposer = boardDisposers.get(container);
  boardDisposers.delete(container);
  if (disposer) disposer.dispose();
  else destroyBoardModal(container);
}

const stylesheets = {
  common: () => import('./boards-common.css?url').then(loadBoardStylesheet),
  natal: () => import('./boards-natal.css?url').then(loadBoardStylesheet),
  cards: () => import('./card-art-core').then(({ loadCardArtworkCss }) => loadCardArtworkCss()),
  traditional: () => import('./boards-traditional.css?url').then(loadBoardStylesheet),
};
const stylesheetCache = new Map<keyof typeof stylesheets, Promise<void>>();

function loadBoardStylesheet({ default: href }: { default: string }): Promise<void> {
  return loadStylesheets([href]);
}

function loadBoardCss(domain: keyof typeof stylesheets): Promise<void> {
  let pending = stylesheetCache.get(domain);
  if (!pending) {
    pending = stylesheets[domain]().catch((error) => {
      stylesheetCache.delete(domain);
      throw error;
    });
    stylesheetCache.set(domain, pending);
  }
  return pending;
}

function loadBoardAssets(spec?: BoardSpec, data?: UnknownRecord) {
  const domains = typeof spec?.domains === 'function' ? spec.domains(data) : spec?.domains ?? [];
  return Promise.all([
    typeof document === 'undefined'
      ? undefined
      : Promise.all([loadBoardCss('common'), ...domains.map(loadBoardCss)]),
    spec?.load(),
    spec && spec.classics !== false ? import('./classics-card') : undefined,
  ]);
}

export function preloadBoardCommonCss(): void {
  if (typeof document === 'undefined') return;
  void loadBoardCss('common').catch((err) => {
    warnDev('web-boards', '预加载盘面公共样式失败', err);
  });
}

export function preloadVisualBoardAssets(method: string): void {
  if (typeof document === 'undefined') return;
  void loadBoardAssets(getBoardSpec(method)).catch((err) => {
    warnDev('web-boards', `预加载盘面资源失败（${method}）`, err);
  });
}

/** 取消尚未挂载的渲染，并释放当前盘面和抽屉。 */
export function clearVisualBoard(container: HTMLElement): void {
  renderGenerations.get(container)?.invalidate();
  disposeBoardContents(container);
  container.replaceChildren();
  container.hidden = true;
}

export function resolveBoardPayload(method: string, value: unknown): { effectiveMethod: string; data: unknown; result: unknown } {
  const rec = asRecord(value);
  const rawData = rec && 'data' in rec ? rec.data : value;
  const dataRec = asRecord(rawData);
  const selected = method === 'random-divination' ? asString(dataRec?.selectedMethod) : undefined;
  if (selected && dataRec) {
    const result = dataRec.result ?? value;
    const child = asRecord(result);
    return { effectiveMethod: selected, data: child && 'data' in child ? child.data : result, result };
  }
  return { effectiveMethod: method, data: rawData, result: value };
}

/** 新盘面就绪前保留当前盘面。所有者信号可取消本次异步挂载。 */
export async function renderVisualBoard(
  container: HTMLElement,
  method: string,
  value: unknown,
  isOwnerCurrent: () => boolean = () => true,
  ownerSignal?: AbortSignal,
): Promise<boolean> {
  if (ownerSignal?.aborted || !isOwnerCurrent()) return false;
  let generation = renderGenerations.get(container);
  if (!generation) {
    generation = createAsyncGeneration();
    renderGenerations.set(container, generation);
  }
  const controller = new AbortController();
  const token = generation.begin(controller);
  const disposer = createBoardDisposer();
  const isCurrent = () => generation.isCurrent(token) && !disposer.signal.aborted && isOwnerCurrent();
  controller.signal.addEventListener('abort', disposer.dispose, { once: true });
  ownerSignal?.addEventListener('abort', disposer.dispose, { once: true });

  try {
    return await renderVisualBoardForToken(container, method, value, isCurrent, disposer);
  } catch (error) {
    if (isCurrent()) {
      clearVisualBoard(container);
      warnDev('web-boards', `加载盘面失败（${method}）`, error);
    }
    return false;
  } finally {
    controller.signal.removeEventListener('abort', disposer.dispose);
    ownerSignal?.removeEventListener('abort', disposer.dispose);
    if (boardDisposers.get(container) !== disposer) disposer.dispose();
  }
}

async function renderVisualBoardForToken(
  container: HTMLElement,
  method: string,
  value: unknown,
  isCurrent: () => boolean,
  disposer: BoardDisposer,
): Promise<boolean> {
  const payload = resolveBoardPayload(method, value);
  const { effectiveMethod, data } = payload;
  const spec = getBoardSpec(effectiveMethod);
  if (!data || !spec) {
    clearVisualBoard(container);
    return false;
  }

  const [, render, classicsModule] = await loadBoardAssets(spec, asRecord(data));
  if (!isCurrent() || !render) return false;
  const tempHost = el('div');
  disposer.add(() => destroyBoardModal(tempHost));
  const target = spec.ariaLabel ? boardShell(spec.ariaLabel) : tempHost;
  const rendered = render(target, payload, disposer);
  if (!isCurrent()) return false;
  if (!rendered) {
    clearVisualBoard(container);
    return false;
  }
  if (target !== tempHost) tempHost.append(target);

  if (classicsModule) {
    const trigger = await classicsModule.buildBoardClassicsTrigger(effectiveMethod, data);
    if (!isCurrent()) return false;
    appendBoardTriggerButton(tempHost, trigger);
  }

  if (!isCurrent()) return false;
  disposeBoardContents(container);
  if (!isCurrent()) return false;
  container.replaceChildren(...Array.from(tempHost.childNodes));
  disposer.add(() => destroyBoardModal(container));
  boardDisposers.set(container, disposer);
  container.hidden = false;
  disposer.didMount();
  return true;
}
