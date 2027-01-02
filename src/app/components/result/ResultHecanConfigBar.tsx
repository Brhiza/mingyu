import * as React from 'react';
import { useWorkspaceDetailDismiss } from '../../contexts/WorkspaceModalContext';
import { Check } from 'lucide-react';
import { formatPersonalBoardTitle } from '../boards/shared/types';
import { Button } from '../../../components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogBody } from '../../../components/ui/dialog';
import { cn } from '../../../lib/utils';
import { loadGlobalRules } from '../../../web/web-settings';
import type { PersonalCase } from '../../../web/workspace/cases-store';
import {
  DEFAULT_HECAN_SYSTEMS, HECAN_SYSTEMS, getHecanSystemAvailability, toggleHecanSystem,
  type HecanSystemId, type MultiHecanData,
} from '../../../web/workspace/multi-hecan-meta';

export function ResultHecanConfigBar({ person, selected, onChange, data, loading }: {
  person: PersonalCase;
  selected: HecanSystemId[];
  onChange: (ids: HecanSystemId[]) => void;
  data?: MultiHecanData;
  loading: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  useWorkspaceDetailDismiss(open, setOpen);
  const policy = { missingLocationPolicy: loadGlobalRules().hecan.missingLocationPolicy };
  const systems = HECAN_SYSTEMS.map((system) => ({
    ...system, ...getHecanSystemAvailability(person, system.id, policy),
  }));
  const available = systems.filter(({ available }) => available).map(({ id }) => id);
  const selectedCount = available.filter((id) => selected.includes(id)).length;
  const omitted = new Map(data?.omitted.map(({ id, reason }) => [id, reason]));
  const { corroboration, crossResonance } = data ?? {};
  const resonance = crossResonance?.resonances ?? [];
  const divergences = crossResonance?.divergences ?? [];
  const balance = corroboration?.crossSystemBalance;
  const details = [
    ...resonance.map((text) => ({ label: '八字×紫微同向条件', text, positive: true })),
    ...divergences.map((text) => ({ label: '八字×紫微张力条件', text, positive: false })),
    ...(balance?.resonances ?? []).map((item) => ({ label: `同向 · ${item.topic}`, text: `八字：${item.baziSignal} ｜ 紫微：${item.ziweiSignal}`, positive: true })),
    ...(balance?.tensions ?? []).map((item) => ({ label: `张力 · ${item.topic}`, text: `八字：${item.baziSignal} ｜ 紫微：${item.ziweiSignal}`, positive: false })),
  ];

  return (
    <section className="@container py-3.5 px-4 rounded-[16px] border border-border bg-popover shadow-[var(--shadow-card)] workspace-ui-surface hecan-config-panel grid gap-3" aria-label="合参术数选择">
      <div className="hecan-config-head flex items-center justify-between gap-2">
        <div className="hecan-config-title-group inline-flex items-center gap-2 min-w-0">
          <h3 className="m-0 text-[14.5px] font-extrabold text-foreground">
            {formatPersonalBoardTitle('合参术数', !person.generatedName ? person.name : undefined, '合参术数')}
          </h3>
          <span className="hecan-count-pill py-0.5 px-2 rounded-full bg-[var(--accent-soft)] text-primary-deep text-[11px] font-bold whitespace-nowrap">{loading ? '计算中…' : `已选 ${selectedCount}/${available.length}`}</span>
        </div>
        <div className="hecan-config-actions inline-flex items-center gap-1.5 shrink-0">
          {selectedCount < available.length ? (
            <Button type="button" variant="secondary" size="sm" onClick={() => onChange(available)}>全选</Button>
          ) : available.length > 2 ? (
            <Button type="button" variant="secondary" size="sm" onClick={() => onChange([...DEFAULT_HECAN_SYSTEMS])}>恢复默认</Button>
          ) : null}
        </div>
      </div>
      <div className="hecan-system-grid grid grid-cols-1 gap-1.5 @[290px]:grid-cols-2 @[290px]:gap-2 max-[679.01px]:grid-cols-2 max-[679.01px]:gap-1.5" role="group" aria-label="选择参与合参的术数">
        {systems.map(({ id, label, available: enabled, reason, shortReason }) => {
          const checked = enabled && selected.includes(id);
          return (
            <button key={id} type="button" role="checkbox" aria-checked={checked} disabled={!enabled} title={reason}
              className={cn(`hecan-system-chip inline-flex items-center gap-1.75 min-w-0 max-w-full overflow-hidden min-h-9 py-1.5 px-2.5 rounded-[10px] border border-border bg-card text-content-secondary text-[12.5px] font-[650] cursor-pointer text-left [transition:border-color_140ms_ease,_color_140ms_ease,_background-color_140ms_ease] enabled:hover:border-border-contrast enabled:hover:text-foreground min-[680px]:max-lg:gap-1.25 min-[680px]:max-lg:py-1.5 min-[680px]:max-lg:px-2 min-[680px]:max-lg:text-[12px] max-[679.01px]:py-1.5 max-[679.01px]:px-2.25 max-[679.01px]:text-[12px]`, checked && 'is-selected border-primary-strong bg-accent text-accent-foreground font-bold', !enabled && 'is-disabled cursor-not-allowed bg-muted opacity-55')}
              onClick={() => {
                const next = toggleHecanSystem(selected, id);
                if (next.length !== selected.length || next.some((value, index) => value !== selected[index])) onChange(next);
              }}>
              <span className={cn("hecan-system-check size-4 [flex:0_0_16px] inline-grid place-items-center rounded-[5px] border border-border-contrast bg-popover text-[10.5px] font-extrabold leading-none", checked && "border-primary-strong bg-primary-strong text-primary-foreground")} aria-hidden="true">{checked && <Check size={11} />}</span>
              <span className="hecan-system-label flex-initial min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{label}</span>
              {!enabled && reason ? <span className="hecan-system-unavail-tag flex-initial min-w-0 overflow-hidden text-ellipsis whitespace-nowrap ml-auto text-[10px] font-semibold leading-[1.2] text-muted-foreground">{shortReason ?? reason}</span> : null}
            </button>
          );
        })}
      </div>
      <div className="hecan-anchors-list grid pt-2.5 [border-top:1px_solid_var(--border-soft)] gap-1.5">
        {systems.filter(({ id }) => selected.includes(id)).map(({ id, shortLabel }) => (
          <div key={id} className={cn('hecan-anchor-row grid grid-cols-[60px_minmax(0,_1fr)] items-baseline gap-2 text-[12px] leading-[1.45]', omitted.has(id) && 'is-omitted')}>
            <span className="hecan-anchor-label font-[750] text-foreground whitespace-nowrap">{shortLabel}</span>
            <span className={cn('hecan-anchor-text wrap-anywhere', omitted.has(id) ? 'text-muted-foreground' : 'text-content-secondary')}>{omitted.get(id) ?? data?.anchors?.[id] ?? (loading ? '排盘计算中…' : data ? '已就绪' : '')}</span>
          </div>
        ))}
      </div>
      {corroboration || details.length > 0 ? (
        <>
          <div className="hecan-resonance-bar flex pt-2 [border-top:1px_solid_var(--border-soft)] flex-wrap gap-1.5">
            {[
              { label: '煞刃相济', show: corroboration?.shaYao.isHarmonized },
              { label: '贵星并见', show: corroboration?.guiRen.isDoubleBlessed },
              { label: `八字×紫微同向 ${resonance.length} 项`, show: resonance.length > 0 },
              { label: `八字×紫微张力 ${divergences.length} 项`, show: divergences.length > 0, warning: true },
            ].filter((item) => item.show).map(({ label, warning }) => (
              <span key={label} className={cn('hecan-resonance-chip rounded-full px-2.25 py-0.5 text-[11px] font-bold',
                warning ? 'is-warn bg-accent text-primary-deep' : 'is-good hecan-resonance-positive')}>{label}</span>
            ))}
          </div>
          <div className="wb-detail-actions-bar">
            <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)}>互证详析</Button>
          </div>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent aria-describedby={undefined} className="max-w-[800px]">
              <DialogHeader><DialogTitle>八字×紫微结构化互证详析</DialogTitle></DialogHeader>
              <DialogBody>
                {corroboration ? <p className="wb-note-box">煞曜互证：{corroboration.shaYao.judgment}；贵人互证：{corroboration.guiRen.judgment}</p> : null}
                <div className="wb-computed-list">
                  {details.map(({ label, text, positive }, index) => (
                    <div key={index} className={cn('wb-computed-item', positive ? 'is-good' : 'is-bad')}>
                      <strong className="wb-computed-title">{label}</strong><p className="wb-computed-desc">{text}</p>
                    </div>
                  ))}
                </div>
              </DialogBody>
            </DialogContent>
          </Dialog>
        </>
      ) : null}
    </section>
  );
}
