import { fillTemplate } from '../shared/declarative';
import tables from './data/useful-baseline-tables.json';
import conditions from './data/useful-conditions.json';
import { JIN_SHEN_USEFUL_RULE } from './special-patterns';
import { KE_BY_MAP, KE_MAP, SHENG_BY_MAP, SHENG_MAP, type Wuxing } from '../ganzhi-foundation';
import type { BaziPillar, PillarName } from './pillars';
import type { buildDayMasterStrength } from './strength';
import type { summarizePattern } from './pattern';
import type { buildTransformation } from './transformation';

type Pillars = Record<PillarName, BaziPillar>;
const generates: Record<string, string> = SHENG_MAP;
const controls: Record<string, string> = KE_MAP;
const generatedBy: Record<string, string> = SHENG_BY_MAP;
const controlledBy: Record<string, string> = KE_BY_MAP;

/** 五合化气成化时的统一顺势取向基线（供 useful-baseline 与 useful-god 共用）。 */
export function buildTransformationUsefulSpec(
  transformation: NonNullable<ReturnType<typeof buildTransformation>>,
  monthBranch: string,
) {
  const element = transformation.element;
  const resource = generatedBy[element] ?? '';
  const output = generates[element];
  const wealth = controls[element];
  const controller = controlledBy[element] ?? '';
  const coldEarth = element === '土' && '亥子丑'.includes(monthBranch);
  const favorable = coldEarth ? [resource, element] : [element, resource];
  const unfavorable = [controller];
  return {
    rule: '化神顺势' as const,
    element,
    favorable,
    unfavorable,
    baselineBasis: `以化神${element}为取向主体${coldEarth ? '；冬月化土先取火温土' : ''}`,
    baselineConditional: [
      `化神偏旺时以所泄${output}疏通、所克${wealth}分势；化神偏弱则专取生扶`,
      `克化神的${controller}在顺势基线列忌，仅在化神过亢无泄时作权变制化参考`,
    ],
    decisionBasis:
      `按《子平真诠》从化口径，以化神${element}为取用主体，` +
      (coldEarth ? '化土生于冬月，先取火温土，再论土气承接。' : `以${element}同气与${resource}生化神为顺势基础。`) +
      '原日主旺衰保留作本命事实，十神称谓仍按原日干对应。',
    decisionConditions: [
      `日干与配干${transformation.adjacent ? '紧贴' : '隔位'}；月令本气${transformation.monthSupported ? '支持' : '不支持'}`,
      `${output}泄化神、${wealth}为化神所克，须核对化神能否承受泄耗及岁运配合，再定是否可用。`,
      `克化神的${controller}在顺势基线列忌；若化神过亢无泄，方按《滴天髓》权变取泄耗疏通，常规仍以护持化神纯粹为主。`,
    ],
  };
}

/** 中和命局遇冬夏急候时，避开将当季寒燥忌行（冬水、夏火）误作流通辅用。 */
export function resolveNeutralSeasonalAssist(
  monthBranch: string,
  elements: { resource: string; output: string },
  bias: number,
) {
  const season = tables.seasons.find(({ branches }) => branches.includes(monthBranch));
  const assist = bias < 0 ? elements.resource : elements.output;
  if (!season) return { season: undefined, aux: assist };
  const adjust: Record<string, string | undefined> = bias < 0 ? season.resourceAdjust : season.outputAdjust;
  return { season, aux: adjust[assist] ?? assist };
}

/** 扶抑及已判特殊格的基础取向，不作为调候制化后的最终用神。 */
export function buildUsefulBaseline(pillars: Pillars, strength: ReturnType<typeof buildDayMasterStrength>, pattern: ReturnType<typeof summarizePattern>, transformation: ReturnType<typeof buildTransformation>) {
  const day = pillars.day.stemElement as Wuxing;
  type Role = 'companion' | 'resource' | 'output' | 'wealth' | 'officer';
  const elements: Record<Role, string> = {
    companion: day, resource: SHENG_BY_MAP[day], output: SHENG_MAP[day],
    wealth: KE_MAP[day], officer: KE_BY_MAP[day],
  };
  type RuleSpec = { rule: string; favorable: string[]; unfavorable: string[]; basis: string; conditional?: string[] };
  const resolve = ({ rule, favorable, unfavorable, basis, conditional }: RuleSpec) => ({
    rule, favorable: favorable.map((role) => elements[role as Role]),
    unfavorable: unfavorable.map((role) => elements[role as Role]), basis, conditional: [...(conditional ?? [])],
  });
  let choice: ReturnType<typeof resolve>;
  if (pattern.source === '五合化气条件模型' && transformation?.status === '成化') {
    const spec = buildTransformationUsefulSpec(transformation, pillars.month.zhi);
    choice = {
      rule: spec.rule,
      favorable: spec.favorable,
      unfavorable: spec.unfavorable,
      basis: spec.baselineBasis,
      conditional: spec.baselineConditional,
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
    const { season, aux } = resolveNeutralSeasonalAssist(pillars.month.zhi, elements, bias);
    if (season) {
      const { officer, companion } = elements;
      const favorable = [...new Set([season.favorable, aux])];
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

export function formatUsefulBaseline(value: ReturnType<typeof buildUsefulBaseline>, includeLimitation = true) {
  const body = `${value.rule}：${value.basis}；基础有利方向${value.favorable.join('、') || '随运平衡'}，基础不利方向${value.unfavorable.join('、') || '随运避偏'}。${value.conditional.length ? `条件：${value.conditional.join('；')}。` : ''}`;
  return includeLimitation ? `${body}${value.limitation}` : body;
}
