import { SegmentedControl } from '../../components/ui/segmented-control';
import type { DisplayThemePreference } from '../workspace-catalog';

const modes = [
  { value: 'auto', label: '自动' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
] as const;

export function ThemeModePicker({ value, onChange }: {
  value: DisplayThemePreference;
  onChange: (next: DisplayThemePreference) => void;
}) {
  return <div role="group" aria-label="主题模式" title="自动模式跟随系统外观">
    <SegmentedControl size="sm" value={value} options={modes} onChange={onChange} />
  </div>;
}
