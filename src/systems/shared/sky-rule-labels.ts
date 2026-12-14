/** 展示均取本次排盘实际使用值。未留存规则的老记录避免用当前偏好补写。 */
export function lunarNodeLabel(model?: 'true' | 'mean') {
  return model === 'mean' ? '平均月交点' : model === 'true' ? '真月交点' : undefined;
}

export function suyaoCalendarRules(leap?: 'base_month' | 'split_15', day?: 'nv' | 'dou', year?: 'nv' | 'dou') {
  const ox = (value: 'nv' | 'dou') => value === 'nv' ? '女' : '斗';
  return [
    leap === 'split_15' ? '闰月十六日起按下月查表' : leap === 'base_month' ? '闰月沿本月查表' : '',
    day && year ? '牛宿值日归' + ox(day) + '、值年归' + ox(year) : '',
  ].filter(Boolean).join('，');
}
