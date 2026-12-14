import { KE_BY_MAP, SHENG_BY_MAP, WUXING, type Wuxing } from '../ganzhi-tables';
import { getSixRelative } from '../ganzhi-wuxing';

/** 生用为原，克用为忌，生忌为仇。盘中五行与六亲释义共用此链。 */
export function godElements(target: string) {
  if (!Object.hasOwn(SHENG_BY_MAP, target)) return { source: '', taboo: '', enemy: '' };
  const taboo = KE_BY_MAP[target as Wuxing];
  return { source: SHENG_BY_MAP[target as Wuxing], taboo, enemy: SHENG_BY_MAP[taboo] };
}

// 六亲只描述相对生克关系。轮换本宫五行不改变原、忌六亲，取同一参照宫推导。
const palace = WUXING[0];
const roles = new Map<string, { source: string; taboo: string }>(WUXING.map(element => {
  const { source, taboo } = godElements(element);
  return [getSixRelative(palace, element), {
    source: getSixRelative(palace, source), taboo: getSixRelative(palace, taboo),
  }] as const;
}));

export function godRelatives(target: string) {
  return roles.get(target) ?? { source: '', taboo: '' };
}
