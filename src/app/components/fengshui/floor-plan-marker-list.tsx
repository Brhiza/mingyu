import * as React from 'react';
import { Trash2 } from 'lucide-react';
import { Badge, Button, Card, Input } from '../../../components/ui/index';
import type { FloorMarkerDiagnosis } from './fengshui-report';

/**
 * 渲染户型图已标出房间的建议列表（普通渲染函数，保持外层浅渲染树一致）。
 */
export function renderFloorPlanMarkerList({
  markerReports,
  onPatchLabel,
  onDeleteMarker,
}: {
  markerReports: readonly FloorMarkerDiagnosis[];
  onPatchLabel: (markerId: string, label: string) => void;
  onDeleteMarker: (markerId: string) => void;
}): React.ReactNode {
  if (!markerReports.length) return null;

  return (
    <Card className="grid gap-2 p-3.5 text-xs">
      <strong className="text-foreground">已标出房间的建议</strong>
      {markerReports.map(({ marker, status, direction, mountain, summary }) => (
        <div key={marker.id} className="flex justify-between gap-2 rounded-lg border border-border bg-muted p-2.5">
          <div className="grid gap-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Input
                className="h-7 w-28 text-xs font-bold"
                value={marker.label}
                onChange={(event) => onPatchLabel(marker.id, event.target.value.slice(0, 20))}
              />
              <Badge variant={status === '宜' ? 'good' : status === '慎' ? 'warn' : 'default'}>
                {status === '慎' ? '需注意' : status}
              </Badge>
              <span className="font-semibold text-foreground">
                {direction === '待定' ? '待选上方朝向' : mountain === '中' ? '房子中心' : `${direction}方`}
              </span>
            </div>
            <p className="text-content-secondary">{summary}</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={`删除标点 ${marker.label}`}
            onClick={() => onDeleteMarker(marker.id)}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      ))}
    </Card>
  );
}
