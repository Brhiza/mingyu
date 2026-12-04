export const ritualPrimaryButton = 'workspace-ui-button is-primary ritual-primary-btn min-w-44 min-h-10 rounded-[10px] px-6';
export const ritualSingleFieldClass = `ritual-single-field flex flex-col items-center gap-[6px] w-[min(100%,_240px)] text-center`;

export const ritualMiniBtnClass = `ritual-mini-btn inline-flex min-h-7 cursor-pointer items-center justify-center gap-1 rounded-lg border border-border bg-popover px-2 text-xs font-semibold text-content-secondary hover:border-primary hover:text-primary-strong disabled:opacity-40`;

export const ssgwCupCushionClass = `ssgw-cup-cushion relative grid h-27 w-46 cursor-pointer place-items-center rounded-full border border-dashed border-primary/40 bg-muted transition hover:-translate-y-0.5 disabled:cursor-default sm:h-32 sm:w-51`;

export const cardTableSurfaceClass = `card-table-surface relative mx-auto grid w-full max-w-215 min-w-0 justify-items-center gap-3 rounded-xl border border-border bg-popover p-3 sm:gap-4 sm:p-5`;

export const studioSplitLayout = 'grid grid-cols-[minmax(0,1fr)] items-start gap-3 w-full min-w-0';
export const cardTableSplitClass = `card-table-split ${studioSplitLayout}`;

export const ritualNumSlotClass = `ritual-num-slot flex flex-col items-center gap-[6px] text-center`;

export const tarotArtCardClass = `tarot-art-card w-full aspect-[2_/_3] rounded-[12px] p-0 border-0 bg-transparent
  [transition:transform_200ms_ease,_filter_200ms_ease] hover:[transform:translateY(-3px)]
  hover:[filter:drop-shadow(0_14px_24px_rgba(35,_22,_18,_0.22))]`;

// The shared assistant renders in a display:contents scope, so these selectors
// match the assistant at any depth inside the split.
export const hideBoardForMobileAssistant = `has-mobile-assistant`;

export const studioStepButton = 'inline-grid size-7 shrink-0 cursor-pointer place-items-center rounded-full border border-border bg-popover text-foreground hover:border-primary disabled:cursor-default disabled:opacity-40';
