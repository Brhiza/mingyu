import { cn } from '../../../lib/utils';
import type { HouseProfile } from './fengshui-store';
import { profileChip } from './fengshui-styles';

export function HouseProfileChips({ profiles, activeId, onSelect }: {
  profiles: readonly HouseProfile[]; activeId: string;
  onSelect: (id: string) => void;
}) {
  if (profiles.length <= 1) return null;
  return <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="住宅方案">
    {profiles.map(({ id, name }) => <button key={id} type="button" className={cn(profileChip, id === activeId && 'is-active')}
      aria-pressed={id === activeId} onClick={() => onSelect(id)}>
      {name || '未命名房源'}
    </button>)}
  </div>;
}
