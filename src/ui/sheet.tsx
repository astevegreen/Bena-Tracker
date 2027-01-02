import { use, useId, useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { IconButton } from './button.tsx';
import { CloseIcon } from './icons/close.tsx';
import { ToastHostContext, ToastLiveRegion } from './toast.tsx';

export interface SheetProps {
  open: boolean;
  /** Asked for by Escape, the back gesture, a tap on the backdrop and the close button. */
  onClose: () => void;
  title: ReactNode;
  /** To focus something other than the close button on opening, mark it `data-autofocus`. */
  children: ReactNode;
  /** Stays in view under the scrolling content. */
  footer?: ReactNode;
}

/** A bottom sheet on a phone, a centred dialog from `sm` up. */
export function Sheet({ open, ...props }: SheetProps) {
  return open ? <SheetDialog {...props} /> : null;
}

function isOnBackdrop(event: MouseEvent<HTMLDialogElement>): boolean {
  // The dialog is also the target for its own padding, so the position decides.
  if (event.target !== event.currentTarget) return false;
  const box = event.currentTarget.getBoundingClientRect();
  const { clientX: x, clientY: y } = event;
  return x < box.left || x > box.right || y < box.top || y > box.bottom;
}

function SheetDialog({ onClose, title, children, footer }: Omit<SheetProps, 'open'>) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedOnBackdrop = useRef(false);
  const titleId = useId();
  const addToastHost = use(ToastHostContext);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    // React's `autoFocus` runs before the dialog is shown, so it can't work here.
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    const removeHost = addToastHost?.(dialog);
    return () => {
      removeHost?.();
      // Closed while still in the page, so the browser puts focus back where it was.
      if (typeof dialog.close === 'function') dialog.close();
    };
  }, [addToastHost]);

  return (
    <dialog
      ref={ref}
      closedby="any"
      aria-labelledby={titleId}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        // The parent owns `open`.
        event.preventDefault();
        onClose();
      }}
      onClose={(event) => {
        const dialog = event.currentTarget;
        // A late event from a dialog that has been reopened is not a close.
        if (event.target !== dialog || dialog.open) return;
        onClose();
        // A browser may close despite `preventDefault`; if the parent stays open, show it again.
        queueMicrotask(() => {
          if (dialog.isConnected && !dialog.open) dialog.showModal?.();
        });
      }}
      onPointerDown={(event) => {
        pressedOnBackdrop.current = isOnBackdrop(event);
      }}
      onClick={(event) => {
        // Safari has no `closedby` yet. Press and release must both be outside, so a drag doesn't close.
        if ('closedBy' in HTMLDialogElement.prototype) return;
        if (pressedOnBackdrop.current && isOnBackdrop(event)) onClose();
      }}
      className="top-auto bottom-0 mx-0 mt-auto mb-0 max-h-[85dvh] w-full max-w-none flex-col overflow-hidden overscroll-contain rounded-t-2xl border border-line bg-raised p-0 text-ink transition-[opacity,translate] duration-200 backdrop:overflow-hidden backdrop:overscroll-contain backdrop:bg-scrim open:flex motion-reduce:transition-none sm:top-0 sm:m-auto sm:h-fit sm:max-w-lg sm:rounded-2xl starting:open:translate-y-4 starting:open:opacity-0"
    >
      <header className="flex items-center justify-between gap-3 py-2 pr-2 pl-4">
        <h1 id={titleId} className="text-lg font-semibold">
          {title}
        </h1>
        <IconButton label="Close" onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </header>
      <div
        className={
          footer
            ? 'min-h-0 overflow-y-auto overscroll-contain px-4 pb-4'
            : 'min-h-0 overflow-y-auto overscroll-contain px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-4'
        }
      >
        {children}
      </div>
      {footer ? (
        <footer className="border-t border-line px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-3">
          {footer}
        </footer>
      ) : null}
      <ToastLiveRegion />
    </dialog>
  );
}
