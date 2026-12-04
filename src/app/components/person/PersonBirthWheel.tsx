import { Input } from '../../../components/ui/index';
import * as React from 'react';
import { WheelPickerModal, type WheelPickerColumn } from '../shared/WheelPickerModal';

function parseQuickBirthYmd(raw: string, isLunar: boolean): [string, string, string] | null {
  const text = raw.trim();
  let yNum = 0;
  let mNum = 0;
  let dNum = 0;

  const compactMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  if (compactMatch) {
    yNum = Number(compactMatch[1]);
    mNum = Number(compactMatch[2]);
    dNum = Number(compactMatch[3]);
  } else {
    const sepMatch = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(text);
    if (!sepMatch) return null;
    yNum = Number(sepMatch[1]);
    mNum = Number(sepMatch[2]);
    dNum = Number(sepMatch[3]);
  }

  if (yNum < 1900 || yNum > 2100 || mNum < 1 || mNum > 12) return null;
  const maxD = isLunar ? 30 : new Date(yNum, mNum, 0).getDate() || 31;
  if (dNum < 1 || dNum > maxD) return null;
  return [String(yNum), String(mNum), String(dNum)];
}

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
  return (
    <WheelPickerModal
      open={wheelOpen}
      title={isLunar ? '选择农历出生日期与时间' : '选择公历出生日期与时间'}
      columns={wheelColumns}
      value={wheelDraft}
      headerExtra={
        !isLunar ? (
          <div className="ui-picker-quickbar flex flex-nowrap items-center gap-1.5 min-w-0">
            <Input
              type="text"
              value={wheelQuickText}
              aria-label="出生日期快捷输入"
              placeholder="快捷输入日期，如 19950812 或 1995-08-12"
              className="ui-picker-quick-input flex-auto min-w-0 h-8 py-0 px-2.5 rounded-[8px] border border-border bg-card text-foreground text-[12.5px] focus:[outline:none] focus:border-primary"
              onChange={(e) => {
                const text = e.target.value;
                setWheelQuickText(text);
                const parsed = parseQuickBirthYmd(text, isLunar);
                if (parsed) {
                  setWheelDraft((prev) => [...parsed, ...prev.slice(3)]);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const parsed = parseQuickBirthYmd(wheelQuickText, isLunar);
                  const nextPicked = parsed
                    ? [...parsed, ...wheelDraft.slice(3)]
                    : wheelDraft;
                  confirmWheelPicker(nextPicked);
                }
              }}
            />
          </div>
        ) : undefined
      }
      onChange={setWheelDraft}
      onCancel={() => setWheelOpen(false)}
      onConfirm={confirmWheelPicker}
    />
  );
}
