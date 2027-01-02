import { Input } from '../../../components/ui/index';
import { parseQuickDateYmd } from '../../../components/ui/date-picker-utils';
import { cn } from '../../../lib/utils';
import * as React from 'react';
import { WheelPickerModal, type WheelPickerColumn } from '../shared/WheelPickerModal';

export function PersonBirthWheel({
  wheelOpen, isLunar, wheelColumns, wheelDraft, wheelQuickText, setWheelQuickText, setWheelDraft, confirmWheelPicker, setWheelOpen,
}: {
  wheelOpen: boolean;
  isLunar: boolean;
  wheelColumns: WheelPickerColumn[];
  wheelDraft: string[];
  wheelQuickText: string;
  setWheelQuickText: React.Dispatch<React.SetStateAction<string>>;
  setWheelDraft: React.Dispatch<React.SetStateAction<string[]>>;
  confirmWheelPicker: (picked: string[]) => void;
  setWheelOpen: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  const trimmed = wheelQuickText.trim();
  const parsedQuick = trimmed ? parseQuickDateYmd(trimmed, { isLunar, padded: false }) : null;
  const quickError = trimmed && !parsedQuick
    ? `请输入 1900–2100 年有效${isLunar ? '农历' : '公历'}日期（如 19950812 或 1995-08-12）`
    : null;

  return (
    <WheelPickerModal
      open={wheelOpen}
      title={isLunar ? '选择农历出生日期' : '选择公历出生日期'}
      columns={wheelColumns}
      value={wheelDraft}
      headerExtra={
        <>
          <div className="ui-picker-quickbar flex flex-nowrap items-center gap-1.5 min-w-0">
            <Input
              type="text"
              value={wheelQuickText}
              aria-label="出生日期快捷输入"
              aria-invalid={Boolean(quickError)}
              placeholder={isLunar ? '快捷输入农历日期，如 19950812 或 1995-08-12' : '快捷输入日期，如 19950812 或 1995-08-12'}
              className={cn(
                'ui-picker-quick-input flex-auto min-w-0 h-8 py-0 px-2.5 rounded-[8px] border border-border bg-card text-foreground text-[12.5px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-strong focus:border-primary',
                quickError && 'border-destructive focus:border-destructive',
              )}
              onChange={(e) => {
                const text = e.target.value;
                setWheelQuickText(text);
                const parsed = parseQuickDateYmd(text, { isLunar, padded: false });
                if (parsed) {
                  setWheelDraft(parsed);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (quickError) return;
                  const parsed = parseQuickDateYmd(wheelQuickText, { isLunar, padded: false });
                  confirmWheelPicker(parsed ?? wheelDraft);
                }
              }}
            />
          </div>
          {quickError ? (
            <p role="status" className="mt-1 mb-0 text-[11px] font-medium text-destructive">{quickError}</p>
          ) : null}
        </>
      }
      onChange={setWheelDraft}
      onCancel={() => setWheelOpen(false)}
      onConfirm={confirmWheelPicker}
    />
  );
}
