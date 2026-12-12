import * as React from 'react';
import { warnDev } from '../../../lib/dev-log';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { parsePromptBlocks } from '../../../prompt/prompt-blocks';
import { insertSectionBefore, parsePromptDocument, renderPromptDocument } from '../../../prompt/prompt-document';
import { DEFAULT_SUPPLEMENTARY_VALUES, type SupplementaryInfoValues } from '../../../web/workspace/supplementary-info';

export function countPromptContextFields(values: SupplementaryInfoValues): number {
  return [values.subjectRole, values.timeHorizon, values.currentSituation, values.knownFacts, values.desiredOutcome]
    .filter((value) => value.trim()).length;
}

export function appendPromptContext(prompt: string, context: string): string {
  if (!prompt || !context.trim()) return prompt;
  const additions = parsePromptBlocks(context.trim()).map(({ header, body }) => ({ header, body }));
  return renderPromptDocument(insertSectionBefore(parsePromptDocument(prompt), '【解读与交付契约】', additions));
}

export function PromptContextDrawer({
  values,
  onChange,
  open,
  onToggle,
  action,
}: {
  values: SupplementaryInfoValues;
  onChange: React.Dispatch<React.SetStateAction<SupplementaryInfoValues>>;
  open: boolean;
  onToggle: () => void;
  action?: React.ReactNode;
}) {
  React.useEffect(() => {
    if (typeof document === 'undefined') return;
    void import('../../../styles/divination-studio.css').catch((error) => {
      warnDev('prompt-context', '加载补充背景样式失败', error);
    });
  }, []);
  const filledCount = countPromptContextFields(values);
  return (
    <div className="live-dock-guide-box">
      <div className="live-dock-guide-row">
        <button
          type="button"
          className={cn(
            'live-dock-guide-trigger inline-flex items-center gap-2 whitespace-nowrap',
            open && 'is-open',
            filledCount > 0 && 'has-filled',
          )}
          aria-expanded={open}
          onClick={onToggle}
        >
          <span className="live-dock-guide-trigger-main inline-flex items-center gap-1.5">
            <span className="live-dock-guide-trigger-label">补充背景</span>
            {filledCount > 0 ? (
              <span className="live-dock-guide-count">{`已补 ${filledCount} 项`}</span>
            ) : null}
          </span>
          <span className="live-dock-guide-trigger-action inline-flex items-center gap-0.5">
            <span>{open ? '收起' : '展开'}</span>
            {open ? (
              <ChevronUp size={14} aria-hidden="true" />
            ) : (
              <ChevronDown size={14} aria-hidden="true" />
            )}
          </span>
        </button>

        {action}
      </div>

      {open ? (
        <div className="live-dock-guide-drawer">
          {([
            ['subjectRole', '所问对象', ['自己', '伴侣对象', '家人长辈', '职场合作方']],
            ['timeHorizon', '关注时间', ['近期几天', '一三个月', '半年一年', '长期走向']],
          ] as const).map(([field, label, options]) => (
            <div key={field} className="live-dock-guide-pills-row">
              <span className="live-dock-guide-row-label">{label}</span>
              <div className="live-dock-guide-pill-group">
                {options.map((value) => (
                  <button key={value} type="button" aria-pressed={values[field] === value}
                    className={cn('live-dock-guide-pill', values[field] === value && 'is-active')}
                    onClick={() => onChange((prev) => ({ ...prev, [field]: prev[field] === value ? '' : value }))}>
                    {value}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {([
            ['currentSituation', '事情起因', '例如：刚提交转岗申请，目前还在等二面消息…'],
            ['knownFacts', '已知线索', '例如：已有竞争者人选，或预算/期限较紧…'],
            ['desiredOutcome', '期望方向', '例如：本周是否值得主动跟进，结果如何…'],
          ] as const).map(([field, label, placeholder]) => (
            <label key={field} className="live-dock-guide-field">
              <span>{label}</span>
              <textarea
                rows={2}
                className="workspace-ui-control min-h-[60px] resize-y py-2 leading-relaxed"
                placeholder={placeholder}
                value={values[field]}
                onChange={(event) => onChange((prev) => ({ ...prev, [field]: event.target.value }))}
              />
            </label>
          ))}

          {filledCount > 0 ? (
            <div className="live-dock-guide-footer">
              <button
                type="button"
                className="live-dock-bg-clear"
                onClick={() => onChange({ ...DEFAULT_SUPPLEMENTARY_VALUES })}
              >
                清空补充
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
