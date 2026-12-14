import type { ZiweiEngineRules } from './types';
import { usesGenderedShangShi } from './birth-offsets';
import copy from './data/prompt-copy.json';

// 运势与即时盘只需格式化已选口径，不应因此加载紫微命盘、边界计算或古籍选择器。
export const mutagenLabels: Record<ZiweiEngineRules['mutagenSchool'], string> = copy.mutagenLabels;

export const algorithmLabels: Record<ZiweiEngineRules['algorithm'], string> = copy.algorithmLabels;
const plateLabels: Record<ZiweiEngineRules['plateType'], string> = copy.plateLabels;
const leapLabels: Record<ZiweiEngineRules['leapMonthMode'], string> = copy.leapLabels;
export const yearDivideLabels: Record<ZiweiEngineRules['yearDivide'], string> = copy.yearDivideLabels;
const dayDivideLabels: Record<ZiweiEngineRules['dayDivide'], string> = copy.dayDivideLabels;

/** 单盘和合盘共用短句，切换时段的跳时/回拨警告须原意保留。 */
export function formatZiweiDstWarning(warning: string) {
  return warning.replace(/，请核对后在出生地选择中国城市.*$|。$/u, '')
    .replace(/可能影响时柱、起运或命宫/u, '可能影响出生时辰与命身宫排布');
}

export function formatZiweiRulesSummary(rules: ZiweiEngineRules, scope: 'full' | 'instant' = 'full'): string {
  const brightnessLabels: Record<ZiweiEngineRules['brightnessSchool'], string> = {
    default: '标准庙旺',
    quanshu: '《全书》庙旺口径',
    zhongzhou: '中州星表庙旺口径',
  };
  return [
    `${algorithmLabels[rules.algorithm]}安星`,
    ...(rules.mutagenSchool !== 'default' || rules.algorithm !== 'default' ? [mutagenLabels[rules.mutagenSchool]] : []),
    ...(rules.brightnessSchool !== 'default' ? [brightnessLabels[rules.brightnessSchool]] : []),
    ...(rules.kuiYueMode === 'quanshu' ? ['《全书》辛年魁寅钺午'] : []),
    ...(scope === 'instant'
      ? [usesGenderedShangShi(rules.algorithm, rules.shangShiMode) ? '伤使随阴阳男女换位，无性别不列' : '伤使固定仆疾']
      : rules.shangShiMode === 'fixed' ? ['伤使固定仆疾'] : usesGenderedShangShi(rules.algorithm, rules.shangShiMode) ? ['伤使阴男阳女互换'] : []),
    ...(rules.plateType !== 'heaven' ? [plateLabels[rules.plateType]] : []),
    ...(rules.tianmaMode !== 'year' ? ['月马'] : []),
    leapLabels[rules.leapMonthMode],
    ...(scope === 'instant' || rules.yearDivide === 'exact' || rules.horoscopeDivide === 'exact'
      ? [`月柱=${rules.horoscopeDivide === 'exact' ? '交节换月，安命身仍依农历生月' : '农历月'}`] : []),
    `年分界=${yearDivideLabels[rules.yearDivide] ?? rules.yearDivide}${scope === 'instant' ? '' : `，运限分界=${yearDivideLabels[rules.horoscopeDivide] ?? rules.horoscopeDivide}`}，晚子日界=${dayDivideLabels[rules.dayDivide] ?? rules.dayDivide}${scope !== 'instant' && rules.ageDivide === 'birthday' ? '，年龄分界=按生辰' : ''}`,
  ].join('；');
}
