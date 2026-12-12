import * as React from 'react';
import { ChunkErrorBoundary } from '../WorkspaceSkeleton';
import type { ResultSession } from './useResultCalculation';

const AdvancedFields = React.lazy(() => import('./ResultAdvancedControls').then(({ AdvancedFields }) => ({ default: AdvancedFields })));

export function ResultAdvancedControls({ session, method, exact }: { session: ResultSession; method: string; exact: boolean }) {
  const { advancedOptions: opts } = session.state;
  const [open, setOpen] = React.useState(false);
  const hasBaziDaily = (method === 'bazi' || method === 'ziwei') && exact;
  const hasAstro = method === 'astrolabe' && exact;
  const hasQizheng = method === 'qizheng' && exact;
  const hasQimenLifetime = method === 'qimen-lifetime';
  if (!hasBaziDaily && !hasAstro && !hasQizheng && !hasQimenLifetime) return null;

  const activeCount = (hasBaziDaily && opts.dailyRangeMode !== 'none' ? 1 : 0)
    + (hasAstro ? [opts.astroIncludeAcg, opts.astroUseSolarReturnLocation, opts.astroUsePeriodScan].filter(Boolean).length : 0)
    + (hasQizheng && opts.qizhengPeriodEvents ? 1 : 0)
    + (hasQimenLifetime
      ? (opts.qimenTopics.length ? 1 : 0) + (opts.qimenUsePeriodRange ? 1 : 0) + (opts.qimenStageModel || opts.qimenAgeSystem || opts.qimenAnchorRule ? 1 : 0)
      : 0);

  return (
    <details className="w-full basis-full border-t border-border/60 pt-1.5 text-xs"
      onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-muted-foreground hover:text-foreground">
        <span>{hasQimenLifetime ? '终身局规则与动态扫描' : '高级推运与周期扫描'}</span>
        {activeCount > 0 && <span className="board-chip is-accent">已启用 {activeCount} 项</span>}
      </summary>
      {open && <ChunkErrorBoundary resetKey={method}>
        <React.Suspense fallback={<p role="status" className="mt-2">正在加载推运设置…</p>}>
          <AdvancedFields {...{ session, hasBaziDaily, hasAstro, hasQizheng, hasQimenLifetime }} />
        </React.Suspense>
      </ChunkErrorBoundary>}
    </details>
  );
}
