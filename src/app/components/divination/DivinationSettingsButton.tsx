import type * as React from 'react';
import { cn } from '../../../lib/utils';
import type { Method } from '../../../method-meta';
import type { ExtraSchoolField } from '../../../web/method-school-rules';
import { MethodSettingsModalButton } from '../shared/PageSchoolSettingsButton';

export function DivinationSettingsButton({
  method,
  extraFields,
  className,
  children,
}: {
  method: Method;
  extraFields?: readonly ExtraSchoolField[];
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <MethodSettingsModalButton
      method={method}
      extraFields={extraFields}
      extraSectionTitle="占卜选项"
      buttonLabel="占卜设置"
      dialogTitle={(pageTitle) => `${pageTitle} · 占卜设置`}
      size="sm"
      iconClassName="size-3.5"
      className={cn('divination-settings-btn h-8 min-h-8 px-2.5', className)}
    >
      {children}
    </MethodSettingsModalButton>
  );
}
