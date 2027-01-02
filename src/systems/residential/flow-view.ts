import { allowsTwoNineFlowCombo, lookupBadFlowCombo } from '../xuankong/flow-alerts';
import { xuankongFlowScope } from '../xuankong/flow-scope';
import type { ResidentialLinkDirection, ResidentialLinksContext } from './types';

/** 住宅用途表和占事专轴共用与玄空一致的叠煞表及年月互叠条件，流时星只作小时级对照。 */
export function hasResidentialFlowSha(d: ResidentialLinkDirection, evaluationYun = d.yunStar) {
  for (const star of [d.yearStar, d.monthStar, d.dayStar]) {
    if (star === undefined) continue;
    if (star === 5 || star === 2) return true;
    const allowTwoNine = allowsTwoNineFlowCombo(star, evaluationYun);
    if (lookupBadFlowCombo(star, d.shanStar, allowTwoNine) || lookupBadFlowCombo(star, d.xiangStar, allowTwoNine)) {
      return true;
    }
  }
  return Boolean(d.yearStar !== undefined && d.monthStar !== undefined && lookupBadFlowCombo(d.monthStar, d.yearStar, true));
}

/** 在引用月、日星的所有住宅分析之前投影同一视图，不修改存档。 */
export function residentialFlowView<T extends ResidentialLinksContext>(data: T, question: string) {
  const xuan = data.xuankong;
  if (!xuan?.flow?.month) return data;
  const { showMonthFlow, showDayFlow } = xuankongFlowScope(xuan.flow, question);
  if (showDayFlow) return data;
  const filter = <P extends { monthStar?: number; dayStar?: number; hourStar?: number }>(palace: P) => {
    const filtered = { ...palace };
    if (!showMonthFlow) delete filtered.monthStar;
    delete filtered.dayStar;
    delete filtered.hourStar;
    return filtered;
  };
  return {
    ...data,
    links: data.links.map(link => ({ ...link, directions: link.directions.map(filter) })),
    xuankong: {
      ...xuan,
      charts: xuan.charts.map(chart => ({ ...chart, palaces: chart.palaces.map(filter) })),
    },
  };
}
