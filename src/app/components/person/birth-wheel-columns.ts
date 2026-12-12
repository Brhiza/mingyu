import type { WheelPickerColumn } from '../shared/WheelPickerModal';

function numberColumn(key: string, label: string, flex: number, count: number, offset: number, padded = false): WheelPickerColumn {
  return { key, label, flex, options: Array.from({ length: count }, (_, index) => {
    const value = String(index + offset).padStart(padded ? 2 : 1, '0');
    return { value, label: value + label };
  }) };
}

export function buildBirthWheelColumns(
  person: { year?: string | number; month?: string | number },
  draft: string[],
  lunar: boolean,
): WheelPickerColumn[] {
  const year = Number(draft[0] ?? person.year) || 1995;
  const month = Number(draft[1] ?? person.month) || 1;
  const maxDay = lunar ? 30 : new Date(year, month, 0).getDate() || 31;
  return [
    numberColumn('year', '年', 1.2, 201, 1900),
    numberColumn('month', '月', 0.9, 12, 1),
    numberColumn('day', '日', 0.9, maxDay, 1),
  ];
}
