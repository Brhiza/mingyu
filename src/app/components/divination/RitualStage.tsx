import { StudioButton } from './StudioButton';
import { useState, type ReactNode } from 'react';
import { SegmentedControl } from '../../../components/ui/segmented-control';
import { cn } from '../../../lib/utils';
import { CastingStepBar } from './CastingStepBar';
import { studioSplitLayout, hideBoardForMobileAssistant } from './studio-classes';
import type { ShengbeiFace } from './ritual-rng';

const SHRINE_IMAGE = '/divination-assets/ritual/ssgw.webp';

export function FallbackCupSvg({ face }: { face: 'yang' | 'yin' }) {
  return <svg className={`ssgw-fallback-cup w-18.5 h-11.5 text-primary-strong is-${face}`} viewBox="0 0 88 52" fill="none"
    aria-label={face === 'yang' ? '圣杯阳面（平）' : '圣杯阴面（凸）'}>
    <path d="M10 35C18 11 46 6 78 21C67 34 45 43 10 35Z"
      className="ssgw-fallback-cup-shape [fill:color-mix(in_srgb,_var(--accent)_78%,_#6d2116)] [stroke:color-mix(in_srgb,_var(--secondary)_70%,_#4b150c)]"
      strokeWidth="2" />
    {face === 'yang' ? <path d="M18 32C34 26 52 24 69 22" stroke="currentColor" strokeWidth="1.2" strokeDasharray="3 3" opacity="0.55" /> : <path d="M22 25C38 14 55 15 69 21" stroke="currentColor" strokeWidth="1.4" opacity="0.55" />}
  </svg>;
}

export function ShengbeiPair({ pair = ['yang', 'yin'] }: { pair?: readonly [ShengbeiFace, ShengbeiFace] }) {
  const [failed, setFailed] = useState<Partial<Record<ShengbeiFace, boolean>>>({});
  return <div className="ssgw-cup-pair flex w-full items-center justify-center gap-4">
    {pair.map((face, index) => <figure key={index}
      className={`ssgw-bei-cup grid h-21 w-17 shrink-0 place-items-center is-${face} is-${index ? 'right' : 'left'}`}>
      {failed[face] ? <FallbackCupSvg face={face} /> : <img src={`/divination-assets/ritual/shengbei-${face}.webp`}
        alt={`第${index + 1}枚圣杯：${face === 'yang' ? '阳面（平）' : '阴面（凸）'}`} loading="lazy"
        onError={() => setFailed((previous) => ({ ...previous, [face]: true }))} />}
    </figure>)}
  </div>;
}

export type AltarMode = 'interactive' | 'random' | 'manual';

export function RitualStage({ className, ready, mode, onChangeMode, interactiveLabel, manualLabel, progress, actions, resultBadge, resultHeader, resultBoard, dock, children,
}: {
  className?: string; ready: boolean; mode: AltarMode;
  onChangeMode: (mode: AltarMode) => void;
  interactiveLabel: string; manualLabel: string;
  progress: { label: string; labels: readonly [string, string, string]; current: number };
  actions?: ReactNode;
  resultBadge?: { title: string; text: string; action: string; onClick: () => void; disabled?: boolean };
  resultHeader?: ReactNode; resultBoard: ReactNode; dock: ReactNode; children: ReactNode;
}) {
  const [shrineFailed, setShrineFailed] = useState(false);
  const markShrineFailed = () => setShrineFailed(true);
  return <div className={cn('ssgw-altar-app ssgw-sanctuary grid w-full min-w-0 gap-3', className, ready && 'is-revealed is-confirmed')}>
    <div className={cn('ssgw-altar-toolbar mx-auto flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-popover p-2', ready ? 'max-w-none' : 'max-w-[860px]')}>
      <div className="ssgw-mode-switch min-w-0">
        <SegmentedControl size="sm" value={mode}
          options={[
            { value: 'interactive', label: interactiveLabel },
            { value: 'random', label: '随机' },
            { value: 'manual', label: manualLabel },
          ]} onChange={onChangeMode} />
      </div>
      {mode === 'interactive' && <CastingStepBar layout="altar" label={progress.label} steps={progress.labels.map((label, index) => ({
        label,
        current: progress.current === index + 1,
        done: progress.current > index + 1 || (index === 2 && progress.current === 3),
      }))} />}
    </div>
    {ready ? <div className={`ssgw-altar-split ${hideBoardForMobileAssistant} ${studioSplitLayout} is-complete`}>
      <div className="ssgw-altar-result-col grid gap-2.5 min-w-0 max-w-full">
        {resultBadge ? <div className="ssgw-altar-result-head flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-popover p-2">
          <div className="ssgw-altar-result-badge inline-flex min-w-0 items-center gap-2 text-sm">
            {!shrineFailed && <img className="ssgw-altar-mini-shrine w-8.5 h-8.5 rounded-[8px] object-cover border border-border" src={SHRINE_IMAGE} alt=""
              draggable={false} onError={markShrineFailed} />}
            <strong>{resultBadge.title}</strong>
            <span className="text-xs text-primary-strong">{resultBadge.text}</span>
          </div>
          <StudioButton className="workspace-ui-button is-secondary" disabled={resultBadge.disabled} onClick={resultBadge.onClick}>
            {resultBadge.action}
          </StudioButton>
        </div> : resultHeader}
        {resultBoard}
      </div>
      {dock}
    </div> : <div className="ssgw-altar-stage mx-auto grid w-full max-w-[860px] justify-items-center gap-3 rounded-xl border border-border bg-popover p-4 sm:p-5 min-[680px]:max-lg:gap-2.5 min-[680px]:max-lg:p-3.5">
      {!shrineFailed && <div className="ssgw-shrine-banner w-full max-w-120 overflow-hidden rounded-xl border border-border">
        <img className="ssgw-shrine-img block w-full h-auto max-h-[205px] object-cover [object-position:center_20%] max-[680px]:w-full max-[680px]:h-auto max-[680px]:object-contain min-[680px]:max-lg:max-h-[156px]" src={SHRINE_IMAGE} alt="三山国王神龛圣像"
          loading="eager" decoding="async" draggable={false} onError={markShrineFailed} />
      </div>}
      <div className="ssgw-altar-body grid w-full justify-items-center">{children}</div>
      {actions && <div className="ssgw-altar-actions mt-0.5 flex flex-wrap items-center justify-center gap-y-2 gap-x-2.5 w-full">{actions}</div>}
    </div>}
  </div>;
}
