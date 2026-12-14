import { civilShichenHours } from '../shared/shichen';

type BirthDate = { month: number; day: number };

export const isLeapDay = ({ month, day }: BirthDate) => month === 2 && day === 29;

/** 只接收当地钟表时辰，不能把真太阳时支或反推段中点当作钟表时辰。 */
export function mayaShichen(date: BirthDate, clock?: { kind: string; index?: number }) {
  return isLeapDay(date) && clock?.kind === 'shichen' && clock.index !== undefined
    ? { shichenIndex: clock.index } : {};
}

export function leapBirthHalf(person: { hour?: number; shichenIndex?: number }) {
  if (person.hour !== undefined) return person.hour < 12 ? 'before-noon' : 'from-noon';
  const { startHour, endHour } = civilShichenHours(person.shichenIndex);
  return endHour <= 12 ? 'before-noon' : startHour >= 12 ? 'from-noon' : undefined;
}

export function mayaShichenText(index: number) {
  const { startHour, endHour } = civilShichenHours(index);
  return `当地钟表时辰 ${startHour}:00 至 ${endHour}:00（不含止时）`;
}
