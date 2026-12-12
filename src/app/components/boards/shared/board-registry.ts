import * as React from 'react';
import type { BoardComponentProps } from './types';
import { resolveBoardPayload } from './types';

export type LazyBoardComponent = React.LazyExoticComponent<React.ComponentType<BoardComponentProps>>;

export interface BoardRegistration {
  component: LazyBoardComponent;
  preload: () => Promise<unknown>;
  classics?: false;
}

type BoardImporter<T extends Record<string, unknown>> = () => Promise<T>;

function registerBoard<T extends Record<string, unknown>, K extends keyof T>(
  loader: BoardImporter<T>,
  exportName: K,
  options?: { classics?: false },
): BoardRegistration {
  const preload = () => loader();
  const component = React.lazy(async () => {
    const mod = await loader();
    return { default: mod[exportName] as React.ComponentType<BoardComponentProps> };
  });
  return options?.classics === false ? { component, preload, classics: false } : { component, preload };
}

const registrations: Array<[methods: string[], board: BoardRegistration]> = [
  [['bazi'], registerBoard(() => import('../natal-east/BaziBoard'), 'BaziBoard')],
  [['ziwei'], registerBoard(() => import('../natal-east/ZiweiBoard'), 'ZiweiBoard')],
  [['minglu'], registerBoard(() => import('../natal-east/MingluWikiBoard'), 'MingluWikiBoard', { classics: false })],
  [['bazi-ziwei'], registerBoard(() => import('../natal-east/SynastryBoards'), 'BaziZiweiBoard')],
  [['bazi-synastry'], registerBoard(() => import('../natal-east/SynastryBoards'), 'BaziSynastryBoard')],
  [['ziwei-synastry'], registerBoard(() => import('../natal-east/ZiweiSynastryBoard'), 'ZiweiSynastryBoard')],
  [['astrolabe-synastry'], registerBoard(() => import('../astro/AstrolabeSynastryBoard'), 'AstrolabeSynastryBoard')],
  [['instant'], registerBoard(() => import('../natal-east/SynastryBoards'), 'InstantBoard')],
  [['fortune'], registerBoard(() => import('../natal-east/FortuneBoard'), 'FortuneBoard')],
  [['astrolabe'], registerBoard(() => import('../astro/AstrolabeBoard'), 'AstrolabeBoard')],
  [['horary'], registerBoard(() => import('../astro/HoraryBoard'), 'HoraryBoard')],
  [['qizheng'], registerBoard(() => import('../astro/QizhengBoard'), 'QizhengBoard')],
  [['vedic'], registerBoard(() => import('../astro/VedicBoard'), 'VedicBoard')],
  [['suyao'], registerBoard(() => import('../astro/SuyaoBoard'), 'SuyaoBoard')],
  [['human-design'], registerBoard(() => import('../astro/HumanDesignBoard'), 'HumanDesignBoard')],
  [['maya'], registerBoard(() => import('../astro/MayaBoard'), 'MayaBoard')],
  [['qimen', 'qimen-lifetime'], registerBoard(() => import('../traditional/QimenBoard'), 'QimenBoard')],
  [['xuankong', 'residential'], registerBoard(() => import('../traditional/FlyingStarsBoard'), 'FlyingStarsBoard')],
  [['liuyao', 'meihua'], registerBoard(() => import('../traditional/HexagramBoard'), 'HexagramBoard')],
  [['liuren', 'jinkoujue'], registerBoard(() => import('../traditional/LiurenBoard'), 'LiurenBoard')],
  [['taiyi', 'huangji-jingshi'], registerBoard(() => import('../traditional/TaiyiBoard'), 'TaiyiBoard')],
  [['bazhai', 'almanac', 'chinese-name', 'chinese-naming', 'character-query', 'xiaoliuren', 'wuyun-liuqi', 'number-energy'], registerBoard(() => import('../traditional/TraditionBoards'), 'TraditionBoard')],
  [['tarot', 'lenormand', 'ssgw', 'sanshan-shengbei', 'zhuge'], registerBoard(() => import('../cards/CardsBoard'), 'CardsBoard')],
  [['runes'], registerBoard(() => import('../cards/RunesBoard'), 'RunesBoard')],
  [['ziwei-cards'], registerBoard(() => import('../cards/ZiweiCardsBoard'), 'ZiweiCardsBoard')],
  [['yapai'], registerBoard(() => import('../cards/YapaiBoard'), 'YapaiBoard')],
];

export const REACT_BOARD_REGISTRY: Record<string, BoardRegistration> = Object.fromEntries(
  registrations.flatMap(([methods, board]) => methods.map((method) => [method, board])),
);

function normalizeBoardMethod(method: string): string {
  return method === 'huangji' ? 'huangji-jingshi' : method;
}

export function hasReactBoard(method: string): boolean {
  return Object.hasOwn(REACT_BOARD_REGISTRY, normalizeBoardMethod(method));
}

export function getReactBoardRegistration(method: string): BoardRegistration | undefined {
  const key = normalizeBoardMethod(method);
  return Object.hasOwn(REACT_BOARD_REGISTRY, key) ? REACT_BOARD_REGISTRY[key] : undefined;
}

export function hasVisualBoardForResult(method: string, result: unknown): boolean {
  if (!result) return false;
  const { effectiveMethod } = resolveBoardPayload(method, result);
  return hasReactBoard(effectiveMethod);
}

let commonCssPreloaded = false;
export function preloadBoardCommonCss(): void {
  if (commonCssPreloaded || typeof window === 'undefined') return;
  commonCssPreloaded = true;
  void import('./boards-common.css').catch(() => {
    commonCssPreloaded = false;
  });
}

const preloadedMethods = new Set<string>();
export function preloadVisualBoardAssets(method: string): void {
  if (typeof window === 'undefined') return;
  preloadBoardCommonCss();
  const key = normalizeBoardMethod(method);
  if (preloadedMethods.has(key)) return;
  const reg = getReactBoardRegistration(key);
  if (!reg) {
    if (key === 'compat' || key === 'compatibility') {
      preloadedMethods.add(key);
      void import('../natal-east/CompatOverviewBoard').catch(() => {
        preloadedMethods.delete(key);
      });
    }
    return;
  }
  preloadedMethods.add(key);
  void reg.preload().catch(() => {
    preloadedMethods.delete(key);
  });
}
