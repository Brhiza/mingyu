import { IconLabelButton } from '../shared/IconLabelButton';
import * as React from 'react';
import { Trash2 } from 'lucide-react';
import { Badge } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import { FLOOR_MARKER_META, type FloorMarkerKind } from './fengshui-store';
import { profileChip, fsMiniTagClass } from './fengshui-styles';

const fsRoomCellClass = `fs-room-cell flex min-h-17 cursor-pointer flex-col items-start justify-between gap-1.5 rounded-xl border border-border bg-muted p-2 text-left transition hover:border-primary sm:min-h-20 sm:p-2.5`;

const ROOM_GRID_CELLS = [
  ['西北', '西北'], ['北', '正北'], ['东北', '东北'], ['西', '正西'], ['中', '房子中心'],
  ['东', '正东'], ['西南', '西南'], ['南', '正南'], ['东南', '东南'],
] as const;

export interface RoomDirectionPickerProps {
  roomPlacements: Partial<Record<FloorMarkerKind, string>>; facingSideDir: string;
  directionLabel: string;
  onChange: (next: Partial<Record<FloorMarkerKind, string>>) => void;
}

export function RoomDirectionPicker({ roomPlacements, facingSideDir, directionLabel, onChange }: RoomDirectionPickerProps) {
  const [activeKind, setActiveKind] = React.useState<FloorMarkerKind>('door');
  const placedCount = Object.values(roomPlacements).filter(Boolean).length;

  const handleCellClick = (dir: string) => {
    const next = { ...roomPlacements, [activeKind]: dir };
    if (roomPlacements[activeKind] === dir) delete next[activeKind];
    onChange(next);
  };

  return <div className="grid gap-3 text-xs">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="选择要标记的房间">
        {FLOOR_MARKER_META.map((item) => {
          const active = activeKind === item.kind;
          const placedDir = roomPlacements[item.kind];
          return <button key={item.kind} type="button" aria-pressed={active} onClick={() => setActiveKind(item.kind)}
            className={cn(profileChip, active && 'is-active')}>
            <span>{item.label}</span>
            {placedDir ? <span className="rounded-full bg-primary-strong px-1.5 py-0 text-[10px] text-primary-foreground">
              {placedDir === '中' ? '中心' : placedDir}
            </span> : null}
          </button>;
        })}
      </div>
      {placedCount > 0 ? <IconLabelButton icon={Trash2} variant="ghost" size="xs" onClick={() => onChange({})}>清空</IconLabelButton> : null}
    </div>
    <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
      <span>{directionLabel}</span>
      <span>上北下南</span>
    </div>
    <div className="fs-room-grid grid grid-cols-3 gap-2" role="grid" aria-label="房间方位点选网格">
      {ROOM_GRID_CELLS.map(([dir, label]) => {
        const placedHere = FLOOR_MARKER_META.filter((m) => roomPlacements[m.kind] === dir);
        const isFacingSide = dir === facingSideDir;
        const isActiveTarget = roomPlacements[activeKind] === dir;

        return <button key={dir} type="button" onClick={() => handleCellClick(dir)}
          className={cn(fsRoomCellClass, dir === '中' && 'is-center', isActiveTarget && 'is-selected')}>
          <div className="flex w-full items-center justify-between gap-1">
            <strong className="text-[12.5px] font-extrabold text-foreground">{label}</strong>
            {isFacingSide ? <Badge variant="accent">朝向面</Badge> : null}
          </div>
          <div className="flex flex-wrap gap-1">
            {placedHere.length > 0 ? (
              placedHere.map((m) => <span key={m.kind} className={`${fsMiniTagClass} is-good`}>{m.label}</span>)
            ) : <span className="text-[10.5px] text-subtle-foreground">点击放置</span>}
          </div>
        </button>;
      })}
    </div>
  </div>;
}
