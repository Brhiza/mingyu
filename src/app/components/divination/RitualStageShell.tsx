import { ritualPrimaryButton } from './studio-classes';
import { StudioButton } from './StudioButton';
import * as React from 'react';

export function RitualStageHeading({ title, subtitle, children }: {
  title?: string; subtitle?: string; children?: React.ReactNode;
}) {
  if (!title && !children) return null;
  return <div className={`ritual-sanctuary-head flex flex-wrap items-center justify-between gap-y-2 gap-x-3.5 px-3 py-[9px] rounded-[13px] border border-border bg-card min-w-0 max-w-full max-[680px]:flex-col max-[680px]:items-stretch${!title ? ' is-right-only' : ''}`}>
    {title ? <div className="ritual-brand-text">
      <strong>{title}</strong>
      {subtitle ? <span>{subtitle}</span> : null}
    </div> : null}
    {children ? <div className="ritual-head-right min-w-0">{children}</div> : null}
  </div>;
}

export interface RitualStageShellProps {
  title?: string; subtitle?: string; headerRight?: React.ReactNode; subHeader?: React.ReactNode;
  stepBar?: React.ReactNode; actions?: React.ReactNode; submitLabel?: string; showSubmitButton?: boolean;
  submitDisabled?: boolean; isComplete?: boolean; className?: string; children: React.ReactNode;
}

export function RitualStageShell({ title, subtitle, headerRight, subHeader, stepBar, actions,
  submitLabel = '开始占卜', showSubmitButton = false, submitDisabled = false, isComplete = false,
  className = '', children,
}: RitualStageShellProps) {
  const hasActions = Boolean(actions) || showSubmitButton;

  return <div className={`ritual-sanctuary grid grid-cols-[minmax(0,_1fr)] gap-2 w-full min-w-0 max-w-full max-[680px]:gap-1.5${className ? ` ${className}` : ''}`}>
    <RitualStageHeading title={title?.trim() ? title : undefined} subtitle={subtitle}>{headerRight}</RitualStageHeading>
    {subHeader}
    <div className={`ritual-stage-frame relative mx-auto flex flex-col items-center gap-4 w-[min(100%,_960px)] px-6.5 py-5.5 rounded-[16px] border border-border bg-popover overflow-hidden transition-colors max-[680px]:p-2.5 max-[680px]:rounded-[14px] max-[680px]:gap-2${isComplete ? ' is-complete' : ''}`}>
      {stepBar}
      <div className="ritual-stage-body relative z-[1] w-full flex flex-col items-center gap-4 max-[680px]:gap-2">{children}</div>
      {hasActions ? <div className="ritual-stage-actions is-mobile-action-dock relative z-[1] flex flex-wrap items-center justify-center gap-2.5 w-full pt-3 border-t border-border">
        {actions ?? <StudioButton type="submit" disabled={submitDisabled} className={ritualPrimaryButton}>{submitLabel}</StudioButton>}
      </div> : null}
    </div>
  </div>;
}
