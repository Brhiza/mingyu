import catalog from './data/classical-rules-catalog.json';
import { matchRules, type DeclarativeRule } from '../shared/declarative';
import type { LiurenClassicalRule } from './types';

const rules: DeclarativeRule<string, LiurenClassicalRule>[] = catalog.map(({ match, ...rule }) => {
  const pattern = new RegExp(match);
  return { when: (name) => pattern.test(name), produce: () => ({ ...rule }) };
});

export function resolveLiurenClassicalRules(rule?: string) {
  return rule ? matchRules(rule, rules) : [];
}
