import { civilShichenHours } from './shared/civil-time';
import { EARTHLY_BRANCHES, HEAVENLY_STEMS } from './calendar';
import { getHourTwelveStar } from './almanac/rules';
import { getHourSixtyCycle, getNayinWuxing, getStemWuxing, getStemYinYang, isKe, isSheng, stepSixtyCycle } from './ganzhi-foundation';

export const SHICHEN_BRANCHES = [...EARTHLY_BRANCHES, '子'] as const;

export function dailyShichenFacts(dayGanZhi: string) {
  return SHICHEN_BRANCHES.map((_, index) => {
    const { startHour, endHour } = civilShichenHours(index);
    const range = `${String(startHour).padStart(2, '0')}:00-${String(endHour).padStart(2, '0')}:00`;
    const facts = shichenFacts(dayGanZhi, startHour);
    const name = index === 0 ? '早子时' : index === 12 ? '晚子时' : `${facts.branch}时`;
    return { ...facts, range, name };
  });
}

const HUANGDAO_STARS = new Set(['青龙', '明堂', '金匮', '天德', '玉堂', '司命']);
export const isHuangdaoStar = (star: string) => HUANGDAO_STARS.has(star);

export function shichenCautions(hourGanZhi: string, effectiveDayGanZhi?: string) {
  const dayBranch = EARTHLY_BRANCHES.indexOf(effectiveDayGanZhi?.[1] ?? '');
  const dayBreak = dayBranch >= 0 && EARTHLY_BRANCHES.indexOf(hourGanZhi[1]) === (dayBranch + 6) % 12;
  const dayStem = effectiveDayGanZhi?.[0], hourStem = hourGanZhi[0];
  const wuBuYu = !!dayStem && HEAVENLY_STEMS.includes(dayStem) && HEAVENLY_STEMS.includes(hourStem)
    && getStemYinYang(hourStem) === getStemYinYang(dayStem) && isKe(getStemWuxing(hourStem), getStemWuxing(dayStem));
  return { dayBreak, wuBuYu };
}

/** 晚子时先换日柱，再按该日柱起时柱及查时辰历注。 */
export function shichenFacts(dayGanZhi: string, hour: number) {
  const effectiveDayGanZhi = hour === 23 ? stepSixtyCycle(dayGanZhi, 1) : dayGanZhi;
  const ganzhi = getHourSixtyCycle(effectiveDayGanZhi, hour);
  const branch = ganzhi[1];
  const twelveStar = getHourTwelveStar(effectiveDayGanZhi[1], branch);
  const dayElement = getNayinWuxing(effectiveDayGanZhi), hourElement = getNayinWuxing(ganzhi);
  const relation = hourElement === dayElement ? '同' : isSheng(hourElement, dayElement) ? '时生日'
    : isSheng(dayElement, hourElement) ? '日生时' : isKe(hourElement, dayElement) ? '时克日' : '日克时';
  const nayin = { dayElement, hourElement, relation };
  return { nayin, effectiveDayGanZhi, ganzhi, branch, twelveStar, huangdao: isHuangdaoStar(twelveStar), ...shichenCautions(ganzhi, effectiveDayGanZhi) };
}
