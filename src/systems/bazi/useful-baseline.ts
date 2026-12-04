import { fillTemplate } from '../shared/declarative';
import tables from './data/useful-baseline-tables.json';
import conditions from './data/useful-conditions.json';
import { JIN_SHEN_USEFUL_RULE } from './special-patterns';
import { KE_MAP, SHENG_MAP } from '../ganzhi-foundation';
import type { BaziPillar, PillarName } from './pillars';
import type { buildDayMasterStrength } from './strength';
import type { summarizePattern } from './pattern';
import type { buildTransformation } from './transformation';

type Pillars = Record<PillarName, BaziPillar>;
const generates: Record<string, string> = SHENG_MAP;
const controls: Record<string, string> = KE_MAP;
const previous = (map: Record<string, string>, element: string) => Object.keys(map).find((item) => map[item] === element)!;

/** 扶抑及已判特殊格的基础取向，不作为调候制化后的最终用神。 */
export function buildUsefulBaseline(pillars: Pillars, strength: ReturnType<typeof buildDayMasterStrength>, pattern: ReturnType<typeof summarizePattern>, transformation: ReturnType<typeof buildTransformation>) {
  const day = pillars.day.stemElement;
  const elements = {
    companion: day, resource: previous(generates, day), output: generates[day],
    wealth: controls[day], officer: previous(controls, day),
  };
  type Role = keyof typeof elements;
  type RuleSpec = { rule: string; favorable: string[]; unfavorable: string[]; basis: string; conditional?: string[] };
  const resolve = ({ rule, favorable, unfavorable, basis, conditional }: RuleSpec) => ({
    rule, favorable: favorable.map((role) => elements[role as Role]),
    unfavorable: unfavorable.map((role) => elements[role as Role]), basis, conditional: [...(conditional ?? [])],
  });
  let choice: ReturnType<typeof resolve>;
  if (pattern.source === '五合化气条件模型' && transformation?.status === '成化') {
    const element = transformation.element, resourceOfTransform = previous(generates, element);
    const coldEarth = element === '土' && '亥子丑'.includes(pillars.month.zhi);
    choice = {
      rule: '化神顺势', favorable: coldEarth ? [resourceOfTransform, element] : [element, resourceOfTransform],
      unfavorable: [previous(controls, element)],
      basis: `以化神${element}为取向主体${coldEarth ? '；冬月化土先取火温土' : ''}`,
      conditional: [`化神偏旺时以所泄${generates[element]}疏通、所克${controls[element]}分势；化神偏弱则专取生扶`,
        `克化神的${previous(controls, element)}在顺势基线列忌，仅在化神过亢无泄时作权变制化参考`],
    };
  } else if (pattern.source === '外格优先条件模型' && pattern.pattern === '金神格') {
    const { reason: rule, favorable, unfavorable, basis } = JIN_SHEN_USEFUL_RULE;
    choice = { rule, favorable: [...favorable], unfavorable: [...unfavorable], basis, conditional: [] };
  } else if (pattern.source !== '普通月令取格候选' && pattern.source !== '外格优先条件模型') {
    if (!Object.hasOwn(tables.special, pattern.pattern)) throw new Error(`未知特殊格局：${pattern.pattern}`);
    choice = resolve(tables.special[pattern.pattern as keyof typeof tables.special]);
  } else if (conditions.strongStatuses.includes(strength.status) || conditions.weakStatuses.includes(strength.status)) {
    choice = resolve(tables.strength[conditions.strongStatuses.includes(strength.status) ? 'strong' : 'weak']);
  } else {
    const bias = strength.support.filter(({ actionable }) => actionable).length
      + strength.roots.filter(({ actionable }) => actionable).length - strength.constraint.filter(({ actionable }) => actionable).length;
    const season = tables.seasons.find(({ branches }) => branches.includes(pillars.month.zhi));
    if (season) {
      const { resource, output, officer, companion } = elements;
      const adjust: Record<string, string | undefined> = bias < 0 ? season.resourceAdjust : season.outputAdjust;
      const assist = bias < 0 ? resource : output;
      const favorable = [...new Set([season.favorable, adjust[assist] ?? assist])];
      const unfavorable = [...new Set([season.unfavorable, bias < 0 ? officer : companion]
        .filter((element) => !favorable.includes(element)))];
      choice = { rule: '中和调候流通', favorable, unfavorable,
        basis: fillTemplate(season.basis, { bias: bias > 0 ? '偏生扶' : bias < 0 ? '偏克泄' : '均衡' }), conditional: [] };
    } else {
      choice = resolve(tables.neutral[bias > 0 ? 'positive' : bias < 0 ? 'negative' : 'even']);
    }
    choice.conditional.push(tables.neutralConditional);
  }
  const { rule, favorable, unfavorable, basis, conditional } = choice;
  return {
    rule, basedOn: { dayElement: day, strength: strength.status, pattern: pattern.pattern, patternSource: pattern.source },
    favorable, unfavorable, basis, conditional, limitation: tables.limitation,
  };
}

export function formatUsefulBaseline(value: ReturnType<typeof buildUsefulBaseline>) {
  return `${value.rule}：${value.basis}；基础有利方向${value.favorable.join('、') || '随运平衡'}，基础不利方向${value.unfavorable.join('、') || '随运避偏'}。${value.conditional.length ? `条件：${value.conditional.join('；')}。` : ''}${value.limitation}`;
}
