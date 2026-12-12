import { Fragment } from 'react';
import { cn } from '../../../../lib/utils';
import { BadgeList } from '../shared/BoardLayout';
import { TermTrigger } from '../shared/BoardPrimitives';
import { asString } from '../shared/types';
import { trigramName, TRIGRAM_LINES, YaoBars } from './HexagramSvg';

interface HexagramSummary {
  name?: string;
  upper?: string;
  lower?: string;
}

interface HexagramTrigramSummary {
  name?: string;
  element?: string;
}

const positions = ['初爻', '二爻', '三爻', '四爻', '五爻', '上爻'];
export const positionName = (pos: number) => positions[pos - 1] ?? `第${pos}爻`;
export const getTrigrams = (lines: boolean[]) => ({ lower: trigramName(lines, 0), upper: trigramName(lines, 3) });
export function YaoLine({ yang, moving, className }: { yang: boolean; moving?: boolean; className?: string }) {
  return <svg className={cn('hx-yao-svg block w-[104px] max-w-full shrink-0', moving && 'hx-moving-yao', className)}
    viewBox="0 0 120 14" width={120} height={14} role="img" aria-label={yang ? '阳爻' : '阴爻'}>
    <YaoBars yang={yang} y={2} variant="hexagram" className={moving ? 'fill-primary' : 'fill-current'} />
  </svg>;
}

export function HexagramCard({ label, hex, ti, yong, moving, movingPositions, worldPos, responsePos, lowerRole, upperRole, relation }: {
  label: string; hex?: HexagramSummary | null; ti?: HexagramTrigramSummary | null; yong?: HexagramTrigramSummary | null;
  moving?: number; movingPositions?: readonly number[]; worldPos?: number; responsePos?: number;
  lowerRole?: string; upperRole?: string; relation?: string;
}) {
  const name = asString(hex?.name);
  if (!name) return null;
  const upper = asString(hex?.upper);
  const lower = asString(hex?.lower);
  const fallback = TRIGRAM_LINES.get('乾')!;
  const lines = [...(TRIGRAM_LINES.get(lower ?? '') ?? fallback), ...(TRIGRAM_LINES.get(upper ?? '') ?? fallback)].reverse();
  const tiName = asString(ti?.name);
  const yongName = asString(yong?.name);
  return <article className="hx-mh-card flex h-full flex-col gap-1.5 rounded-lg border border-border bg-muted p-2 text-xs @max-[500px]:gap-1 @max-[500px]:p-1.5 @max-[500px]:text-[11px]">
    <div className="grid content-start gap-1 @max-[500px]:gap-0.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-1 gap-y-0 leading-tight"><strong className="@max-[500px]:text-[10px] @max-[500px]:font-medium @max-[500px]:text-muted-foreground">{label}</strong>
        <TermTrigger label={name} query={name} className="@max-[500px]:px-0.5 @max-[500px]:py-0 @max-[500px]:text-[11.5px] @max-[500px]:font-semibold" fallback={{ preferHexagram: true }} /></div>
      <small className="leading-tight text-muted-foreground @max-[500px]:text-[10px]">{(upper || lower) && `上${upper ?? ''}下${lower ?? ''}`}{relation && ` · ${relation}`}</small>
    </div>
    <div className="mt-auto grid gap-1.5 @max-[500px]:gap-1">
      {tiName && yongName && <BadgeList className="@max-[500px]:gap-0.5" tagClassName="@max-[500px]:px-1 @max-[500px]:py-0 @max-[500px]:text-[10px]/[1.35]" tags={[
        { text: `体:${tiName}${asString(ti?.element) ?? ''}`, className: 'wb-badge-good' },
        { text: `用:${yongName}${asString(yong?.element) ?? ''}`, className: 'wb-badge-accent' },
      ]} />}
      <div className="mx-auto grid w-full max-w-40 gap-1 @max-[500px]:max-w-none @max-[500px]:gap-0.5">{lines.map((yang, index) => {
        const pos = 6 - index;
        const isMoving = pos === moving || Boolean(movingPositions?.includes(pos));
        const role = pos === 2 && lowerRole ? lowerRole
          : pos === 5 && upperRole ? upperRole
          : pos === worldPos ? '世'
          : pos === responsePos ? '应'
          : undefined;
        return <Fragment key={pos}>
          {pos === 3 && <div className="my-0.5 border-t border-border @max-[500px]:my-px" aria-hidden="true" />}
          <div className="grid h-4 grid-cols-[1em_minmax(0,1fr)_2.15em] items-center gap-1 @max-[500px]:h-3.5 @max-[500px]:grid-cols-[0.95em_minmax(0,1fr)_1.9em] @max-[500px]:gap-0.5">
            <small className="text-center leading-none @max-[500px]:text-[10px]">{positionName(pos)[0]}</small>
            <YaoLine yang={yang} moving={isMoving} className="w-full @max-[500px]:h-[9px]" />
            <small className="inline-flex items-center whitespace-nowrap leading-none text-primary-strong @max-[500px]:text-[10px]">{role}{isMoving && <span aria-label="动爻">{yang ? '○' : '×'}</span>}</small>
          </div>
        </Fragment>;
      })}</div>
    </div>
  </article>;
}

