export interface SelectOptionItem {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
}

export interface DropdownPositionResult {
  top?: number;
  bottom?: number;
  left: number;
  minWidth: number;
  maxWidth: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

export function isSelectMenuTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest('[data-ui-select-menu="true"]'));
}

export function isExpandedSelectTarget(target: EventTarget | null): boolean {
  return target instanceof Element && (
    Boolean(target.closest('.ui-custom-select-trigger[aria-expanded="true"]')) ||
    isSelectMenuTarget(target)
  );
}

export function computeDropdownPosition(
  triggerRect: { top: number; bottom: number; left: number; width: number },
  viewport: { width: number; height: number },
  estimatedHeight = 260,
): DropdownPositionResult {
  const margin = 8;
  const gap = 6;
  const spaceBelow = Math.max(0, viewport.height - triggerRect.bottom - margin - gap);
  const spaceAbove = Math.max(0, triggerRect.top - margin - gap);

  const flipToTop = spaceBelow < Math.min(estimatedHeight, 180) && spaceAbove > spaceBelow;
  const placement: 'bottom' | 'top' = flipToTop ? 'top' : 'bottom';
  const availableVertical = placement === 'top' ? spaceAbove : spaceBelow;
  const maxHeight = Math.max(120, Math.min(320, Math.floor(availableVertical)));

  const maxWidth = Math.max(120, viewport.width - margin * 2);
  const minWidth = Math.min(Math.max(120, Math.round(triggerRect.width)), maxWidth);

  const maxLeft = Math.max(margin, viewport.width - margin - minWidth);
  const left = Math.round(Math.min(Math.max(margin, triggerRect.left), maxLeft));

  const vertical = placement === 'top'
    ? { bottom: Math.round(viewport.height - triggerRect.top + gap) }
    : { top: Math.round(triggerRect.bottom + gap) };
  return { ...vertical, left, minWidth, maxWidth, maxHeight, placement };
}

export function isNestedDialogInteraction(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest('[data-dialog-layer="nested"]'));
}

export function hasOpenNestedDialog(): boolean {
  return typeof document !== 'undefined' && Boolean(document.querySelector('[data-dialog-layer="nested"]'));
}

export function isBaseOrNestedDialogInteraction(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest('[data-dialog-layer="base"], [data-dialog-layer="nested"]'));
}

export function hasOpenBaseOrNestedDialog(): boolean {
  return typeof document !== 'undefined' && Boolean(document.querySelector('[data-dialog-layer="base"], [data-dialog-layer="nested"]'));
}

export function protectSelect<E extends Event>(handler: ((event: E) => void) | undefined, escape = false) {
  return (event: E) => {
    const isSelect = escape ? isExpandedSelectTarget : isSelectMenuTarget;
    if (isSelect(event.target)) event.preventDefault();
    else handler?.(event);
  };
}

export function protectDialogLayer<E extends Event>(
  handler: ((event: E) => void) | undefined,
  layer: 'base' | 'drawer' | 'nested',
  escape = false,
) {
  return (event: E) => {
    const isSelect = escape ? isExpandedSelectTarget : isSelectMenuTarget;
    if (isSelect(event.target)) {
      event.preventDefault();
      return;
    }
    if (layer === 'base' && (hasOpenNestedDialog() || (!escape && isNestedDialogInteraction(event.target)))) {
      event.preventDefault();
      return;
    }
    if (layer === 'drawer' && (hasOpenBaseOrNestedDialog() || (!escape && isBaseOrNestedDialogInteraction(event.target)))) {
      event.preventDefault();
      return;
    }
    handler?.(event);
  };
}
