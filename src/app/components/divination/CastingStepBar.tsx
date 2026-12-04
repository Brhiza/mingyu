import type { ReactNode } from 'react';
import { cn } from '../../../lib/utils';

const ritualStepPillClass = `ritual-step-pill`;

interface CastingStep {
  label: string; current?: boolean; done?: boolean;
}

const ORDINALS = ['壹', '贰', '叁'] as const;

export function CastingStepBar({ label, steps, layout, children }: {
  label: string; steps: readonly CastingStep[]; layout: 'altar' | 'cards' | 'lines';
  children?: ReactNode;
}) {
  const stateClass = ({ current, done }: CastingStep) => cn(current && 'is-current', done && 'is-done');
  if (layout === 'altar') {
    return <ol className={`ssgw-ritual-steps grid list-none grid-cols-3 gap-2`} aria-label={label}>
      {steps.map((step, index) => <li key={step.label} className={stateClass(step)}>
        <i>{ORDINALS[index]}</i>
        <span>{step.label}</span>
      </li>)}
    </ol>;
  }

  return <div className={cn('ritual-step-bar relative z-[1] flex flex-wrap items-center justify-center gap-[5px] w-full', layout === 'cards' && 'card-studio-step-bar justify-center')} aria-label={label}>
    {steps.map((step, index) => <span key={step.label} className={cn(ritualStepPillClass, stateClass(step))}>
      {layout === 'cards' ? `${ORDINALS[index]} ${step.label}` : step.label}
    </span>)}
    {children}
  </div>;
}

export function CardCastingSteps({ shuffling, shuffled, progress, nextPosition }: {
  shuffling: boolean; shuffled: boolean; progress: string; nextPosition: string;
}) {
  return <CastingStepBar label="抽牌进度" layout="cards" steps={[
    { label: '洗牌', current: shuffling, done: shuffled },
    { label: `抽牌 (${progress})`, current: !shuffling },
    { label: '启牌' },
  ]}>
    <span className="card-studio-step-label text-[12.5px] font-bold text-foreground">{shuffling ? '洗牌中…' : `待抽：${nextPosition}`}</span>
  </CastingStepBar>;
}
