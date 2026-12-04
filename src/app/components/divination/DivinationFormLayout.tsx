import type { FormEventHandler, ReactNode } from 'react';
import { Button } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import type { DivinationFormMethod } from '../../../web/workspace/chart-tabs';
import { CARD_TABLE_METHODS, OPEN_STUDIO_METHODS, RITUAL_SELF_SUBMIT_METHODS } from './divination-form-helpers';

const submitLabels = { almanac: '开始择日', 'random-divination': '开始占卜' };

export function DivinationFormLayout({ method, liveTime = false, formError, showSubmit, onSubmit, children }: {
  method: DivinationFormMethod; liveTime?: boolean; formError: string | null; showSubmit: boolean;
  onSubmit: FormEventHandler<HTMLFormElement>; children?: ReactNode;
}) {
  const almanac = method === 'almanac';
  const altar = method === 'ssgw' || method === 'sanshan-shengbei';
  const cards = CARD_TABLE_METHODS.has(method);
  const live = liveTime || OPEN_STUDIO_METHODS.has(method);
  const selfSubmitting = RITUAL_SELF_SUBMIT_METHODS.has(method);
  const plain = live || selfSubmitting;
  const pageClass = almanac ? 'is-almanac' : altar ? 'is-wide is-ssgw-page is-ssgw-altar-page'
    : cards ? 'is-wide is-card-table-page [--card-stage-width:860px]' : 'is-wide is-live-chart-page';
  const error = formError && <div className="workspace-ui-form-error">{formError}</div>;
  const actions = showSubmit && !selfSubmitting && <div className="workspace-ui-form-actions is-sticky-mobile flex justify-end border-t border-border pt-3.5 max-[680px]:justify-center">
    <Button type="submit" variant="primary" size="lg"
      className="workspace-ui-button is-primary is-large is-block min-w-46 max-[680px]:w-full">
      {almanac || method === 'random-divination' ? submitLabels[method] : '测算阳宅风水'}
    </Button>
  </div>;

  return <div className={cn('workspace-focused-page workspace-divination-page min-w-0', pageClass)}>
    <div className="divination-workspace-shell is-input-only divination-panel-shell grid min-w-0 gap-3">
      <form className="workspace-ui-surface is-plain divination-form-panel grid min-w-0 gap-3" onSubmit={onSubmit}>
        <section className={cn('workspace-ui-form-surface divination-form-card grid min-w-0 gap-3.5',
          plain ? 'rounded-none border-0 bg-transparent p-0 shadow-none' : 'rounded-2xl bg-popover p-4 sm:px-6 sm:py-5',
          live && 'is-live-chart-card is-live-chart-surface', selfSubmitting && !live && 'is-studio-surface')}>
          {live || almanac ? children : <div className={cn('divination-flow-workbench person-info-form workspace-ui-form-body mx-auto grid w-full min-w-0',
            selfSubmitting ? 'gap-0' : 'max-w-225 gap-4')}>
            {children}
            {error}
            {actions}
          </div>}
          {live && error}
        </section>
        {almanac && <>{error}{actions}</>}
      </form>
    </div>
  </div>;
}
