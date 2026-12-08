import { AlertTriangle, CheckCircle2, Crosshair } from 'lucide-react';
import { Badge, Button, Card } from '../../../components/ui/index';
import type { FloorPlanGeometryReport } from './floor-plan-geometry';

export interface FloorPlanGeometryPanelProps {
  report: FloorPlanGeometryReport;
  onAlignTaiji: () => void;
  onSelectRoom?: (id: string) => void;
}

export function FloorPlanGeometryPanel({
  report,
  onAlignTaiji,
  onSelectRoom,
}: FloorPlanGeometryPanelProps) {
  return (
    <Card className="grid gap-2.5 p-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="text-foreground">形峦几何体检</strong>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={report.completenessPct >= 88 ? 'good' : 'warn'}>
            {`方正度 ${report.completenessPct.toFixed(0)}%`}
          </Badge>
          <Badge variant={report.taijiAligned ? 'good' : 'default'}>
            {report.taijiAligned
              ? '太极点已对齐'
              : `太极偏移 ${report.taijiOffsetPct.toFixed(1)}%`}
          </Badge>
          {!report.taijiAligned && (
            <Button type="button" variant="secondary" size="xs" onClick={onAlignTaiji}>
              <Crosshair className="size-3" />
              <span>吸附太极点</span>
            </Button>
          )}
        </div>
      </div>

      {report.severeOrMildMissing.length === 0 && report.hazards.length === 0 ? (
        <div className="flex items-center gap-2 rounded-lg border border-border bg-muted px-2.5 py-2 text-content-secondary">
          <CheckCircle2 className="size-4 shrink-0 text-[var(--success-text)]" />
          <span>户型轮廓方正，未检出明显缺角、穿堂直通或门冲。</span>
        </div>
      ) : (
        <div className="grid gap-1.5">
          {report.severeOrMildMissing.map((item) => (
            <div
              key={`miss_${item.gridCol}_${item.gridRow}`}
              className="grid gap-0.5 rounded-lg border border-border bg-muted px-2.5 py-2"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <AlertTriangle className="size-3.5 text-destructive" />
                <strong className="text-foreground">
                  {`${item.direction}（${item.trigram}宫）${item.severity === 'severe' ? '明显缺角' : '轻微凹缺'} ${item.missingPct.toFixed(0)}%`}
                </strong>
                <Badge variant={item.severity === 'severe' ? 'warn' : 'default'}>
                  {item.severity === 'severe' ? '需留意' : '轻凹'}
                </Badge>
              </div>
              <span className="text-content-secondary">{`${item.impact} · ${item.remedy}`}</span>
            </div>
          ))}
          {report.hazards.map((hz) => (
            <div
              key={hz.id}
              className="grid gap-0.5 rounded-lg border border-border bg-muted px-2.5 py-2"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <AlertTriangle className="size-3.5 text-destructive" />
                <strong className="text-foreground">{hz.title}</strong>
                <Badge variant="warn">{hz.severity === 'warn' ? '需化解' : '微调'}</Badge>
              </div>
              <span className="text-content-secondary">{hz.advice}</span>
            </div>
          ))}
        </div>
      )}

      {report.roomDiagnoses.length > 0 && (
        <div className="grid gap-1.5 border-t border-border pt-2">
          <strong className="text-foreground">空间落宫与面积分布</strong>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {report.roomDiagnoses.map((r) => (
              <button
                key={r.room.id}
                type="button"
                onClick={() => onSelectRoom?.(r.room.id)}
                className="grid gap-0.5 rounded-lg border border-border bg-popover p-2 text-left transition hover:border-primary"
              >
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <strong className="text-foreground">{`${r.room.label} · ${r.direction}`}</strong>
                  <div className="flex items-center gap-1">
                    <span className="text-[11px] text-muted-foreground">{`${r.areaPct.toFixed(0)}%`}</span>
                    <Badge variant={r.status === '宜' ? 'good' : r.status === '慎' ? 'warn' : 'default'}>
                      {r.status === '慎' ? '注意' : r.status}
                    </Badge>
                  </div>
                </div>
                <span className="text-[11px] leading-snug text-pretty text-content-secondary">{r.summary}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}
