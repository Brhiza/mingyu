export function listenForPopoverDismiss(
  surface: Document | Window,
  contains: (target: EventTarget | null) => boolean,
  dismiss: () => void,
  restoreFocus?: () => void,
) {
  function outside(event: Event) {
    if (!contains(event.target)) dismiss();
  }
  function escape(event: Event) {
    if ((event as KeyboardEvent).key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    dismiss();
    restoreFocus?.();
  }
  surface.addEventListener('pointerdown', outside);
  surface.addEventListener('keydown', escape);
  return () => {
    surface.removeEventListener('pointerdown', outside);
    surface.removeEventListener('keydown', escape);
  };
}
