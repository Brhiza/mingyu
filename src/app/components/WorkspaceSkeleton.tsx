import { IconLabelButton } from './shared/IconLabelButton';
import * as React from 'react';
import { RefreshCw } from 'lucide-react';
import { createPortal } from 'react-dom';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { cn } from '../../lib/utils';
import { readSessionStorage } from '../../web/browser-storage';

export type WorkspaceSkeletonVariant = 'page' | 'form' | 'almanac' | 'calendar' | 'studio' | 'chat';

function Bars({ widths, repeat = 1 }: { widths: string[]; repeat?: number }) {
  return Array.from({ length: repeat }, (_, row) => widths.map((width, index) => (
    <div key={`${row}-${index}`} aria-hidden="true" className={cn('ws-skeleton-block', width)} />
  )));
}

const surface = 'rounded-2xl border border-border bg-card';
const header = 'flex items-center justify-between gap-2';
const skeletons = {
  page: { label: '正在载入页面', layout: 'mx-auto grid w-full max-w-[var(--ws-canvas,1120px)] gap-4', header: ['h-7 w-32', 'h-8 w-44 rounded-full'] },
  form: { label: '正在载入表单', layout: `workspace-ui-form-surface ${surface} grid gap-3.5 p-4 sm:p-5`, header: ['h-6 w-36', 'h-7 w-24 rounded-full'] },
  calendar: { label: '正在载入历法', layout: `${surface} grid gap-3 p-4 sm:p-5`, header: ['h-7 w-40', 'h-7 w-28 rounded-full'] },
  almanac: { label: '正在推演黄历与运势', layout: 'grid gap-2.5 sm:gap-3.5' },
  studio: { label: '正在载入工作台', layout: 'mx-auto grid w-full max-w-[860px] gap-3' },
  chat: { label: '正在载入对话', layout: 'grid gap-2.5 py-2' },
};

function AlmanacSkeleton() {
  return <>
    <div className="almanac-folio workspace-skeleton-seal overflow-hidden rounded-2xl border-[1.5px] border-border-contrast bg-card p-2.5 sm:p-5">
      <div className={cn(header, 'border-b border-border pb-2 sm:pb-3')}>
        <div className="flex items-center gap-1.5"><Bars widths={['size-7 rounded-lg', 'h-7 w-28 rounded-lg sm:w-36', 'size-7 rounded-lg']} /></div>
        <div className="flex items-center gap-1.5"><Bars widths={['h-7 w-16 rounded-lg sm:w-22', 'size-7 rounded-lg']} /></div>
      </div>
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 py-3 min-[680px]:hidden">
        <Bars widths={['h-13.5 w-12 rounded-xl']} />
        <div className="grid gap-1.5"><Bars widths={['h-3 w-28', 'h-4 w-40']} /></div>
        <Bars widths={['size-13.5 rounded-xl']} />
      </div>
      <div className="hidden grid-cols-3 items-center gap-5 py-6 min-[680px]:grid">
        <div className="grid gap-2.5"><Bars widths={['h-6 w-28', 'h-4 w-40', 'h-4 w-36', 'h-4 w-32']} /></div>
        <div className="flex flex-col items-center gap-3"><Bars widths={['h-4 w-32', 'h-24 w-28 rounded-xl', 'h-5 w-48']} /></div>
        <div className="grid gap-2.5"><Bars widths={['h-4 w-36', 'h-4 w-40', 'h-4 w-32', 'h-4 w-38']} /></div>
      </div>
      <div className="grid grid-cols-1 gap-2 border-t border-border pt-2.5 sm:grid-cols-2 sm:gap-3 sm:pt-4">
        <Bars widths={['h-14 w-full rounded-xl sm:h-20']} repeat={2} />
      </div>
    </div>
    <Card className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-4 sm:p-4 lg:grid-cols-6">
      <Bars widths={['h-14 w-full rounded-xl sm:h-16']} repeat={6} />
    </Card>
  </>;
}

export function WorkspaceSkeleton({ variant = 'page', className }: {
  variant?: WorkspaceSkeletonVariant; className?: string;
}) {
  const config = skeletons[variant];
  return <div role="status" aria-busy="true" aria-label={config.label} className={cn(config.layout, className)}>
    {'header' in config && <div className={header}><Bars widths={config.header} /></div>}
    {variant === 'almanac' && <AlmanacSkeleton />}
    {variant === 'calendar' && <div className="grid grid-cols-7 gap-2 pt-1">
      <Bars widths={['h-14 w-full rounded-lg']} repeat={14} />
    </div>}
    {variant === 'form' && <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><Bars widths={['h-10 w-full rounded-xl']} repeat={4} /></div>
      <Bars widths={['mt-1 h-11 w-full rounded-xl sm:mx-auto sm:max-w-80']} />
    </>}
    {variant === 'studio' && <>
      <div className="rounded-xl border border-border bg-popover p-2"><Bars widths={['h-9 w-full rounded-lg']} /></div>
      <div className="grid justify-items-center gap-3 rounded-xl border border-border bg-popover p-4 sm:p-5">
        <Bars widths={['h-44 w-full rounded-xl', 'h-10 w-44 rounded-[10px]']} />
      </div>
    </>}
    {variant === 'chat' && <div className="grid gap-2.5">
      <Bars widths={['h-4 w-32', 'h-14 w-full rounded-xl', 'h-10 w-4/5 rounded-xl']} />
    </div>}
    {variant === 'page' && <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
      {[
        { span: 'md:col-span-7', bars: ['h-5 w-28', 'h-24 w-full rounded-xl', 'h-16 w-full rounded-xl'] },
        { span: 'md:col-span-5', bars: ['h-5 w-24', 'h-20 w-full rounded-xl', 'h-20 w-full rounded-xl'] },
      ].map(({ span, bars }) => <div key={span} className={cn(surface, 'grid gap-3 p-4', span)}><Bars widths={bars} /></div>)}
    </div>}
  </div>;
}

const CHUNK_RELOAD_STORAGE_KEY = 'mingyu.chunk.reloadAt';
const CHUNK_RELOAD_COUNT_KEY = 'mingyu.chunk.reloadCount';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;
const CHUNK_RELOAD_WINDOW_MS = 10 * 60_000;
const CHUNK_RELOAD_MAX_COUNT = 2;

export function isChunkLoadError(error: unknown): boolean {
  const msg = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk|ChunkLoadError|dynamically imported module/i.test(
    msg,
  );
}

export function triggerSafeChunkReload(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  const storage = readSessionStorage();
  if (!storage) return false;
  try {
    const now = Date.now();
    const last = Number(storage.getItem(CHUNK_RELOAD_STORAGE_KEY) || '0');
    if (last > 0 && now - last < CHUNK_RELOAD_COOLDOWN_MS) return false;
    const prevCount = last > 0 && now - last < CHUNK_RELOAD_WINDOW_MS
      ? Number(storage.getItem(CHUNK_RELOAD_COUNT_KEY) || '0')
      : 0;
    if (prevCount >= CHUNK_RELOAD_MAX_COUNT) return false;
    storage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
    storage.setItem(CHUNK_RELOAD_COUNT_KEY, String(prevCount + 1));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

interface ChunkErrorBoundaryProps {
  resetKey: string;
  children: React.ReactNode;
  onError?: (error: unknown) => void;
  onReset?: () => void;
  modal?: boolean;
}

interface ChunkErrorBoundaryState {
  failure: 'chunk' | 'runtime' | null;
}

export class ChunkErrorBoundary extends React.Component<
  ChunkErrorBoundaryProps,
  ChunkErrorBoundaryState
> {
  state: ChunkErrorBoundaryState = { failure: null };

  static getDerivedStateFromError(error: unknown): ChunkErrorBoundaryState {
    return { failure: isChunkLoadError(error) ? 'chunk' : 'runtime' };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    this.props.onError?.(error);
    if (isChunkLoadError(error)) {
      triggerSafeChunkReload();
    } else {
      console.error('[Mingyu ChunkErrorBoundary]', error, info.componentStack);
    }
  }

  componentDidUpdate(prevProps: ChunkErrorBoundaryProps) {
    if (this.state.failure && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ failure: null });
    }
  }

  private reset = () => {
    this.props.onReset?.();
    this.setState({ failure: null });
  };

  render() {
    const { failure } = this.state;
    if (!failure) return this.props.children;

    const { modal, onReset } = this.props;
    const fallback = (
      <Card role="alert" className="mx-auto my-6 flex w-full max-w-[520px] flex-col items-center gap-3 rounded-2xl border border-[var(--border-soft)] bg-[var(--surface-base)] px-6 py-8 text-center">
        <strong className="text-[15px] font-extrabold text-[var(--text-strong)]">
          {failure === 'chunk' ? '页面模块未能顺利载入' : modal ? '弹窗运行出错' : '页面运行出错'}
        </strong>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          {failure === 'runtime' || onReset ? (
            <Button variant="secondary" size="sm" onClick={this.reset}>
              <span>{modal ? '关闭弹窗' : '重试'}</span>
            </Button>
          ) : null}
          {failure === 'chunk' ? (
            <IconLabelButton icon={RefreshCw} decorative variant="primary" size="sm"
              onClick={() => window.location.reload()}>刷新页面重试</IconLabelButton>
          ) : null}
        </div>
      </Card>
    );
    return modal && typeof document !== 'undefined' && document.body
      ? createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="弹窗加载或运行出错"
            onPointerDown={(event) => event.stopPropagation()}
            className="pointer-events-auto fixed inset-0 z-[1800] grid place-items-center bg-[var(--backdrop-scrim)] p-4"
          >
            {fallback}
          </div>,
          document.body,
        )
      : fallback;
  }
}
