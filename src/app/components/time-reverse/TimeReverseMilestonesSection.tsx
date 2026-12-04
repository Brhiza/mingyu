import { IconLabelButton } from '../shared/IconLabelButton';
import milestoneCluesData from './milestone-clues.json';
import { Fragment } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Card } from '../../../components/ui/index';
import {
  type TimeReverseDraft,
  type TimeReverseMilestones,
} from '../../../web/workspace/time-reverse';
import { ClozeBlank } from './TimeReverseClozeParts';
import { readClueFields, TimeReverseClueCard } from './TimeReverseClueCard';

type MilestoneKey = Exclude<keyof TimeReverseMilestones, 'customMilestones'>;
const milestoneClues = milestoneCluesData.map(({ title, fields }) => ({
  title, fields: readClueFields<MilestoneKey>(fields),
}));

const customFields = [
  { key: 'when', prefix: '大约在', label: '时间', placeholder: '年份或年龄', width: 'min-w-27.5' },
  { key: 'event', prefix: '，发生了', label: '事件', placeholder: '具体事情', width: 'min-w-45' },
  { key: 'impact', prefix: '，对我的影响是', label: '影响', placeholder: '结果或感受（可选）', width: 'min-w-42.5' },
] as const;

export interface TimeReverseMilestonesSectionProps {
  draft: TimeReverseDraft;
  onUpdateMilestones: (patch: Partial<TimeReverseMilestones>) => void;
  onAddCustomMilestone: () => void;
  onUpdateCustomMilestone: (
    id: string,
    patch: { when?: string; event?: string; impact?: string },
  ) => void;
  onRemoveCustomMilestone: (id: string) => void;
}

export function TimeReverseMilestonesSection({
  draft,
  onUpdateMilestones,
  onAddCustomMilestone,
  onUpdateCustomMilestone,
  onRemoveCustomMilestone,
}: TimeReverseMilestonesSectionProps) {
  return (
    <Card className="grid gap-3.5 p-4 sm:p-5">
      <h2 className="m-0 text-[15px] font-bold text-[var(--text-strong)]">
        三、人生重大节点
      </h2>

      {milestoneClues.map(({ title, fields }) => (
        <TimeReverseClueCard key={title} title={title} fields={fields} values={draft.milestones}
          onChange={(field, value) => onUpdateMilestones({ [field]: value })} />
      ))}

      {/* 8. 自由追加大事记 */}
      {draft.milestones.customMilestones.map((item, idx) => (
        <div
          key={item.id}
          className="rounded-xl border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] p-3.5"
        >
          <div className="mb-1 flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--text-secondary)]">
              补充大事记 #{idx + 1}
            </span>
            <button
              type="button"
              onClick={() => onRemoveCustomMilestone(item.id)}
              className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-[var(--danger-text)] cursor-pointer bg-transparent border-0"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>删除</span>
            </button>
          </div>
          <div className="text-[14px] leading-[2.2] text-[var(--text-primary)]">
            {customFields.map(({ key, prefix, label, placeholder, width }) => <Fragment key={key}>
              <span>{prefix}</span>
              <ClozeBlank value={item[key]} placeholder={placeholder} widthClass={width}
                ariaLabel={`补充大事记${idx + 1}${label}`}
                onChange={(value) => onUpdateCustomMilestone(item.id, { [key]: value })} />
            </Fragment>)}
            <span>。</span>
          </div>
        </div>
      ))}

      <div>
        <IconLabelButton icon={Plus} decorative variant="outline" size="sm" onClick={onAddCustomMilestone}>
          添加大事记
        </IconLabelButton>
      </div>
    </Card>
  );
}
