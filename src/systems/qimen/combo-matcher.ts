import comboRules from './data/combo-rules.json';
import directionRules from './data/combo-directions.json';
import { fillText } from './rule-text';
import type { DeclarativeRule } from '../shared/declarative';
import type { QimenPatternCombo } from './pattern-combos';

type ComboRule = { key: string; name: string; summary: string; tone?: QimenPatternCombo['tone']; sources?: string[] };
type ComboOptions = Pick<QimenPatternCombo, 'palace'> & { tone?: QimenPatternCombo['tone'] };
type ComboValues = readonly (string | number | undefined)[];

export type ComboRuleName = keyof typeof comboRules;

export function emit(id: ComboRuleName, values: ComboValues = [], sources?: string[], options?: ComboOptions): QimenPatternCombo {
  const rule = comboRules[id] as ComboRule;
  const render = (template: string) => fillText(template, values);
  const palace = options && Object.hasOwn(options, 'palace') ? { palace: options.palace } : {};
  return { key: `combo:${render(rule.key)}`, name: render(rule.name), tone: options?.tone ?? rule.tone ?? 'mixed',
    summary: render(rule.summary), ...palace, sources: sources ?? rule.sources!.map(render) };
}

type Field = string | { field: string; join: string };
type Condition = string | { field: string; equals?: number; sameAs?: string };
type DirectionRule = { requires: Condition[]; fields: Field[]; palace?: string };
type DirectionId = keyof typeof directionRules;
type DirectionFacts = Record<string, unknown>;

function fieldReader(path: string) {
  const parts = path.split('.');
  return (facts: DirectionFacts): unknown => {
    let value: unknown = facts;
    for (const part of parts) value = (value as DirectionFacts | undefined)?.[part];
    return value;
  };
}

function compileDirectionRule(id: DirectionId, rule: DirectionRule): DeclarativeRule<DirectionFacts, QimenPatternCombo> {
  const tests = rule.requires.map((test) => {
    const read = fieldReader(typeof test === 'string' ? test : test.field);
    if (typeof test === 'string') return (facts: DirectionFacts) => Boolean(read(facts));
    if (test.sameAs) {
      const other = fieldReader(test.sameAs);
      return (facts: DirectionFacts) => read(facts) === other(facts);
    }
    return (facts: DirectionFacts) => read(facts) === test.equals;
  });
  const values = rule.fields.map((field) => {
    const read = fieldReader(typeof field === 'string' ? field : field.field);
    return typeof field === 'string'
      ? (facts: DirectionFacts) => read(facts) as ComboValues[number]
      : (facts: DirectionFacts) => (read(facts) as string[]).join(field.join);
  });
  const palace = rule.palace && fieldReader(rule.palace);
  return {
    when: (facts: DirectionFacts) => tests.every((test) => test(facts)),
    produce: (facts: DirectionFacts) =>
      emit(id, values.map((value) => value(facts)), undefined, palace ? { palace: palace(facts) as number } : undefined),
  };
}

const compiledDirections = Object.fromEntries(
  (Object.keys(directionRules) as DirectionId[]).map((id) => [id, compileDirectionRule(id, directionRules[id])]),
) as Record<DirectionId, ReturnType<typeof compileDirectionRule>>;

export function runDirectionRules(out: QimenPatternCombo[], ids: DirectionId[], facts: DirectionFacts) {
  for (const id of ids) {
    const rule = compiledDirections[id];
    const produce = rule.produce;
    if (rule.when(facts)) out.push(typeof produce === 'function' ? produce(facts) : produce);
  }
}
