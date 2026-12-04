import { BIRTH_TIME_OPTIONS, type PersonalCase } from '../../../web/workspace/cases-store';
import type { WheelPickerColumn } from '../shared/WheelPickerModal';

function numberColumn(key: string, label: string, flex: number, count: number, offset: number, padded = false): WheelPickerColumn {
  return { key, label, flex, options: Array.from({ length: count }, (_, index) => {
    const value = String(index + offset).padStart(padded ? 2 : 1, '0');
    return { value, label: value + label };
  }) };
}

export function buildBirthWheelColumns(person: PersonalCase, draft: string[], lunar: boolean, precise: boolean, allowUnknown: boolean): WheelPickerColumn[] {
  const year = Number(draft[0] ?? person.year) || 1995;
  const month = Number(draft[1] ?? person.month) || 1;
  const maxDay = lunar ? 30 : new Date(year, month, 0).getDate() || 31;
  const date = [
    numberColumn('year', '年', 1.2, 201, 1900),
    numberColumn('month', '月', 0.9, 12, 1),
    numberColumn('day', '日', 0.9, maxDay, 1),
  ];
  if (precise) return [...date, numberColumn('hour', '时', 0.85, 24, 0, true), numberColumn('minute', '分', 0.85, 60, 0, true)];
  return [...date, { key: 'shichen', label: '时辰', flex: 1.5, options: [
    ...BIRTH_TIME_OPTIONS.map(({ index, label, range }) => ({ value: String(index), label: `${label} ${range.slice(0, 5)}` })),
    ...(allowUnknown ? [{ value: 'unknown', label: '未知时辰' }] : []),
  ] }];
}
