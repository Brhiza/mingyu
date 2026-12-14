import { getVoidBranches } from '../calendar';
import { getSeasonState } from '../ganzhi-foundation';
import { evaluateSchoolRules, signals } from './shared';

type Palace = { name: string; verse?: string };
type PalaceDetail = { deity?: string; direction?: string; element?: string; yinYang?: string };
export function evaluateXiaoliurenSchoolAlgorithms(
  data: {
    ruleLabel: string;
    methodLabel?: string;
    numbers?: readonly number[];
    calculation?: { monthCount: number | string; dayCount: number | string; hourCount: number | string };
    sequence: Record<'month' | 'day' | 'hour', Palace>;
    primary: Palace;
    ganzhi: { month?: string; day?: string; hour: string };
    evidenceAnalysis: {
      palaceDetails?: Partial<Record<'month' | 'day' | 'hour', PalaceDetail>>;
      sanGongAnalysis: {
        monthToDay?: string;
        dayToHour?: string;
        hourBranchElement?: string;
        combinationSummary: string;
        tiYongRelation: string;
      };
    };
  },
  schools: readonly ('shunshu' | 'gongjue' | 'daoliu')[] | undefined,
) {
  const { sanGongAnalysis: sg, palaceDetails: pd } = data.evidenceAnalysis;
  const hourElem = pd?.hour?.element;
  const monthBranch = data.ganzhi.month?.slice(-1);
  const hourBranch = data.ganzhi.hour?.slice(-1);
  const dayVoids = data.ganzhi.day ? getVoidBranches(data.ganzhi.day) : [];
  const season = hourElem && monthBranch ? getSeasonState(hourElem, monthBranch) : '';
  const chainLine = signals(sg.monthToDay, sg.dayToHour).join('；');
  const hourDetailLine = pd?.hour?.deity
    ? `主占时宫神煞方位：${pd.hour.deity}·${pd.hour.direction ?? ''}${hourElem ? `(${pd.hour.yinYang ?? ''}${hourElem}${season ? `·月令${season}` : ''})` : ''}${dayVoids.length && hourBranch ? (dayVoids.includes(hourBranch) ? `；用支${hourBranch}落日空` : `；日空${dayVoids.join('、')}`) : ''}`
    : '';
  const facts = (extra: string[]) => () => ({ data, extra });
  const { month, day, hour } = data.sequence;
  const verse = (stage: string, palace: Palace) => palace.verse && `${stage}歌诀「${palace.verse}」`;
  return evaluateSchoolRules('xiaoliuren', schools, 'daoliu', {
    shunshu: facts(signals(
      data.methodLabel && data.calculation && `${data.methodLabel}${data.numbers ? '（' + data.numbers.join('、') + '）' : ''}，累计掌数${data.calculation.monthCount}→${data.calculation.dayCount}→${data.calculation.hourCount}`,
      chainLine,
    )),
    gongjue: facts(signals(hourDetailLine, verse('末宫', hour),
      month.name !== hour.name && verse('初宫' + month.name, month),
      day.name !== hour.name && day.name !== month.name && verse('中宫' + day.name, day))),
    daoliu: facts(signals(!sg.combinationSummary.includes(sg.monthToDay ?? '') && chainLine, hourDetailLine)),
  });
}
