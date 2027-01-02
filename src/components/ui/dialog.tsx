import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button } from './button';
import { protectDialogLayer } from './select-utils';

export function Dialog({
  modal = false,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root modal={modal} {...props} />;
}

let mountedDialogContents = 0;

function mergeDialogRefs<T>(
  outer: React.ForwardedRef<T>,
  inner: React.RefObject<T | null>,
): React.RefCallback<T> {
  return (node: T | null) => {
    inner.current = node;
    if (typeof outer === 'function') outer(node);
    else if (outer) outer.current = node;
  };
}

function isElementVisible(el: HTMLElement): boolean {
  if (el.getAttribute('aria-hidden') === 'true' || el.closest('[aria-hidden="true"], [inert]')) return false;
  if (el.getClientRects().length === 0) return false;
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const visibility = window.getComputedStyle(el).visibility;
    if (visibility === 'hidden' || visibility === 'collapse') return false;
  }
  return true;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',');
  return [...container.querySelectorAll<HTMLElement>(selector)].filter(isElementVisible);
}

const DIALOG_LAYER_RANK: Readonly<Record<string, number>> = {
  drawer: 1,
  base: 2,
  nested: 3,
};

function getDialogLayerRank(dialog: HTMLElement): number {
  if (dialog.closest('[data-ui-select-menu="true"]')) return 4;
  const layer = dialog.getAttribute('data-dialog-layer')
    ?? dialog.closest('[data-dialog-layer]')?.getAttribute('data-dialog-layer')
    ?? '';
  return Object.hasOwn(DIALOG_LAYER_RANK, layer) ? DIALOG_LAYER_RANK[layer]! : 0;
}

function getTopModalDialog(exclude?: HTMLElement | null): HTMLElement | undefined {
  if (typeof document === 'undefined') return undefined;
  const allDialogs = [...document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')];
  let topDialog: HTMLElement | undefined;
  let topRank = -1;
  for (const dialog of allDialogs) {
    if (dialog === exclude || !isElementVisible(dialog)) continue;
    const rank = getDialogLayerRank(dialog);
    if (rank >= topRank) {
      topRank = rank;
      topDialog = dialog;
    }
  }
  return topDialog;
}

export function isTopModalDialog(container: HTMLElement): boolean {
  return getTopModalDialog() === container;
}

export function useDialogFocusTrap(
  containerRef: React.RefObject<HTMLElement | null>,
  active = true,
) {
  React.useEffect(() => {
    if (!active || typeof document === 'undefined') return;
    const container = containerRef.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (container && isTopModalDialog(container)) {
      const currentActive = document.activeElement;
      if (!currentActive || !container.contains(currentActive)) {
        const focusables = getFocusableElements(container);
        (focusables[0] ?? container).focus({ preventScroll: true });
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const el = containerRef.current;
      if (!el || !isTopModalDialog(el)) return;
      const activeEl = document.activeElement;
      if (activeEl instanceof Element && !el.contains(activeEl) && activeEl.closest('[data-ui-select-menu="true"], [role="listbox"]')) return;
      const focusables = getFocusableElements(el);
      if (focusables.length === 0) {
        event.preventDefault();
        el.focus();
        return;
      }
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      if (event.shiftKey) {
        if (!activeEl || !el.contains(activeEl) || activeEl === first || activeEl === el) {
          event.preventDefault();
          last.focus();
        }
      } else if (!activeEl || !el.contains(activeEl) || activeEl === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      const currentActive = document.activeElement;
      const focusMovedElsewhere = currentActive instanceof Element && currentActive !== document.body && !container?.contains(currentActive);
      const topOther = getTopModalDialog(container);
      const previousAllowed = !topOther || (previous ? topOther.contains(previous) : false);
      if (!focusMovedElsewhere && previousAllowed && previous && previous.isConnected && typeof previous.focus === 'function') {
        previous.focus();
      }
    };
  }, [containerRef, active]);
}

export function lockDialogBody(): () => void {
  const body = typeof document === 'undefined' ? null : document.body;
  if (!body) return () => {};
  if (++mountedDialogContents === 1) body.classList.add('has-workspace-dialog');
  let released = false;
  return () => {
    if (released) return;
    released = true;
    mountedDialogContents = Math.max(0, mountedDialogContents - 1);
    if (mountedDialogContents === 0) body.classList.remove('has-workspace-dialog');
  };
}

export function DialogBodyLock() {
  React.useLayoutEffect(() => lockDialogBody(), []);
  return null;
}

export const DialogContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    showClose?: boolean;
    layer?: 'base' | 'nested';
  }
>(
  (
    {
      className,
      children,
      showClose = true,
      layer = 'base',
      onEscapeKeyDown,
      onInteractOutside,
      onPointerDownOutside,
      onFocusOutside,
      ...props
    },
    ref,
  ) => {
    const contentRef = React.useRef<HTMLDivElement | null>(null);
    useDialogFocusTrap(contentRef);
    return (
    <DialogPrimitive.Portal>
      <div
        aria-hidden="true"
        data-dialog-layer={layer}
        className={cn(
          'ws-fade-in fixed inset-0 bg-scrim backdrop-blur-[3px]',
          layer === 'nested' ? 'z-[1720]' : 'z-[1600]',
        )}
      />
      <div
        data-dialog-layer={layer}
        className={cn(
          'fixed inset-0 flex items-center justify-center p-3 sm:p-5 max-[679px]:items-end max-[679px]:p-0',
          layer === 'nested' ? 'z-[1730]' : 'z-[1610]',
        )}
      >
        <DialogPrimitive.Content
          ref={mergeDialogRefs(ref, contentRef)}
          aria-modal="true"
          data-dialog-layer={layer}
          onEscapeKeyDown={protectDialogLayer(onEscapeKeyDown, layer, true)}
          onPointerDownOutside={protectDialogLayer(onPointerDownOutside, layer)}
          onFocusOutside={protectDialogLayer(onFocusOutside, layer)}
          onInteractOutside={protectDialogLayer(onInteractOutside, layer)}
          className={cn(
            'ws-dialog-in relative flex max-h-[90dvh] w-full max-w-[740px] flex-col overflow-hidden rounded-[20px] border border-border bg-card text-card-foreground [box-shadow:var(--surface-highlight-inset),var(--shadow-lg)] focus-visible:outline-hidden max-[679px]:max-w-none max-[679px]:rounded-t-[24px] max-[679px]:rounded-b-none max-[679px]:border-x-0 max-[679px]:border-b-0 max-[679px]:max-h-[88dvh] max-[679px]:pb-[env(safe-area-inset-bottom,0px)] max-[679px]:animate-[ws-sheet-up_220ms_var(--ease-enter)_backwards]',
            className,
          )}
          {...props}
        >
          <DialogBodyLock />
          {showClose && (
            <div
              aria-hidden="true"
              className="mx-auto mt-2 mb-0.5 h-1 w-9 shrink-0 rounded-full bg-border-strong min-[680px]:hidden"
            />
          )}
          {children}
          {showClose && (
            <DialogPrimitive.Close asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="关闭窗口"
                className="absolute top-3.5 right-3.5 border-0 bg-muted text-muted-foreground max-[679px]:top-5.5"
              >
                <X className="size-4" aria-hidden="true" />
              </Button>
            </DialogPrimitive.Close>
          )}
        </DialogPrimitive.Content>
      </div>
    </DialogPrimitive.Portal>
    );
  },
);
DialogContent.displayName = DialogPrimitive.Content.displayName;

export function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex shrink-0 flex-col gap-1 border-b border-border px-5 py-4 pr-12 max-[679px]:pl-4 max-[679px]:pr-12', className)} {...props} />;
}

export const DialogTitle = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn('m-0 font-sans text-base font-semibold tracking-[-0.015em] text-foreground', className)}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

export const DialogDescription = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn('m-0 text-xs text-muted-foreground', className)}
    {...props}
  />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-3.5 max-[679px]:px-4', className)} {...props} />;
}

export function DialogBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('ws-scroll-fade-y ws-scroll-fade-sm min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 max-[679px]:px-4', className)} {...props} />;
}
