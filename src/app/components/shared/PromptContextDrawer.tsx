import * as React from 'react';
import { warnDev } from '../../../lib/dev-log';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { joinPromptQuestion, splitPromptQuestion } from '../../../prompt-question';
import { DEFAULT_SUPPLEMENTARY_VALUES, type SupplementaryInfoValues } from '../../../v2-ui/supplementary-info';

export function countPromptContextFields(values: SupplementaryInfoValues): number {
  return [values.subjectRole, values.timeHorizon, values.currentSituation, values.knownFacts, values.desiredOutcome]
    .filter((value) => value.trim()).length;
}

export function appendPromptContext(prompt: string, context: string): string {
  if (!prompt || !context) return prompt;
  const { body, questionSection } = splitPromptQuestion(prompt);
  const contract = body.indexOf('【解读与交付契约】');
  const enriched = contract >= 0
    ? `${body.slice(0, contract).trimEnd()}\n\n${context}\n\n${body.slice(contract)}`
    : `${body.trimEnd()}\n\n${context}`;
  return joinPromptQuestion(enriched, questionSection);
}

export function PromptContextDrawer({
  values,
  onChange,
  open,
  onToggle,
  compactInAi = false,
  action,
}: {
  values: SupplementaryInfoValues;
  onChange: React.Dispatch<React.SetStateAction<SupplementaryInfoValues>>;
  open: boolean;
  onToggle: () => void;
  compactInAi?: boolean;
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
    <div className={cn('live-dock-guide-box', compactInAi && 'is-ai-compact')}>
      <div className="live-dock-guide-row">
        <button
          type="button"
          className={cn(
            'live-dock-guide-trigger',
            open && 'is-open',
            filledCount > 0 && 'has-filled',
          )}
          aria-expanded={open}
          onClick={onToggle}
        >
          <span className="live-dock-guide-trigger-main">
            <span className="live-dock-guide-trigger-label">补充背景</span>
            {filledCount > 0 ? (
              <span className="live-dock-guide-count">{`已补 ${filledCount} 项`}</span>
            ) : null}
          </span>
          <span className="live-dock-guide-trigger-action">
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
          <div className="live-dock-guide-pills-row">
            <span className="live-dock-guide-row-label">所问对象</span>
            <div className="live-dock-guide-pill-group">
              {(['自己', '伴侣对象', '家人长辈', '职场合作方'] as const).map((roleVal) => {
                const active = values.subjectRole === roleVal;
                return (
                  <button
                    key={roleVal}
                    type="button"
                    aria-pressed={active}
                    className={cn('live-dock-guide-pill', active && 'is-active')}
                    onClick={() =>
                      onChange((prev) => ({
                        ...prev,
                        subjectRole: prev.subjectRole === roleVal ? '' : roleVal,
                      }))
                    }
                  >
                    {roleVal}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="live-dock-guide-pills-row">
            <span className="live-dock-guide-row-label">关注时间</span>
            <div className="live-dock-guide-pill-group">
              {(['近期几天', '一三个月', '半年一年', '长期走向'] as const).map((hVal) => {
                const active = values.timeHorizon === hVal;
                return (
                  <button
                    key={hVal}
                    type="button"
                    aria-pressed={active}
                    className={cn('live-dock-guide-pill', active && 'is-active')}
                    onClick={() =>
                      onChange((prev) => ({
                        ...prev,
                        timeHorizon: prev.timeHorizon === hVal ? '' : hVal,
                      }))
                    }
                  >
                    {hVal}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="live-dock-guide-field">
            <span>事情起因</span>
            <input
              type="text"
              className="workspace-ui-control"
              placeholder="例如：刚提交转岗申请，目前还在等二面消息…"
              value={values.currentSituation}
              onChange={(e) =>
                onChange((prev) => ({ ...prev, currentSituation: e.target.value }))
              }
            />
          </label>

          <label className="live-dock-guide-field">
            <span>已知线索</span>
            <input
              type="text"
              className="workspace-ui-control"
              placeholder="例如：已有竞争者人选，或预算/期限较紧…"
              value={values.knownFacts}
              onChange={(e) =>
                onChange((prev) => ({ ...prev, knownFacts: e.target.value }))
              }
            />
          </label>

          <label className="live-dock-guide-field">
            <span>期望方向</span>
            <input
              type="text"
              className="workspace-ui-control"
              placeholder="例如：本周是否值得主动跟进，结果如何…"
              value={values.desiredOutcome}
              onChange={(e) =>
                onChange((prev) => ({ ...prev, desiredOutcome: e.target.value }))
              }
            />
          </label>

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
