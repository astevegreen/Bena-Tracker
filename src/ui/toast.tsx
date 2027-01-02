import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Button, IconButton } from './button.tsx';
import { CloseIcon } from './icons/close.tsx';

export type ToastId = number;

export interface ToastOptions {
  /** A fact that can also be seen elsewhere: the toast goes away. */
  message: string;
  /** A shortcut for something the page also offers. */
  action?: { label: string; onAction: () => unknown };
  /** `Infinity` stays until dismissed. */
  durationMs?: number;
}

export interface ToastApi {
  show: (options: ToastOptions) => ToastId;
  dismiss: (id: ToastId) => void;
  /** Takes away every toast that would go by itself, as when the session it is about ends. */
  clear: () => void;
}

type Toast = ToastOptions & { id: ToastId };

const LIMIT = 3;
const DURATION_MS = 6000;
// Long enough for a sheet that closes along with `show` to be gone, so the message isn't lost with it.
const ANNOUNCE_MS = 100;

const ToastContext = createContext<ToastApi | null>(null);

/**
 * For a modal dialog: everything outside it is inert, top layer included, so the toasts move inside it while it is
 * open. Returns the way to leave.
 */
export const ToastHostContext = createContext<((host: HTMLElement) => () => void) | null>(null);

/** Where messages are read out, for browsers without `ariaNotify`. One per host, present before it is needed. */
export function ToastLiveRegion() {
  return <div aria-live="polite" className="sr-only" data-toast-live="" />;
}

export function useToast(): ToastApi {
  const api = use(ToastContext);
  if (!api) throw new Error('useToast needs a ToastProvider above it');
  return api;
}

const subscribeVisibility = (onChange: () => void) => {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
};

function showAsPopover(element: HTMLElement | null) {
  try {
    element?.showPopover?.();
  } catch {
    // Already showing.
  }
}

/** Before a toast goes: focus inside it moves to the next one, or back where it came from. */
function releaseFocus(id: ToastId, returnTo: HTMLElement | null) {
  const item = document.querySelector(`[data-toast-id="${id}"]`);
  if (!item?.contains(document.activeElement)) return;
  const other = item.nextElementSibling ?? item.previousElementSibling;
  const target = other?.querySelector('button') ?? returnTo;
  if (target?.isConnected) target.focus();
  // A removed element sends no blur, which would leave the timers paused.
  if (item.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [hosts, setHosts] = useState<HTMLElement[]>([]);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const hidden = useSyncExternalStore(
    subscribeVisibility,
    () => document.hidden,
    () => false,
  );
  const paused = hovered || focused || hidden;

  const list = useRef<Toast[]>([]);
  const hostList = useRef<HTMLElement[]>([]);
  const remaining = useRef(new Map<ToastId, number>());
  const lastId = useRef(0);
  const returnTo = useRef<HTMLElement | null>(null);
  const base = useRef<HTMLDivElement>(null);
  const announcing = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const timers = announcing.current;
    return () => {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const dismiss = useCallback((id: ToastId) => {
    if (!list.current.some((toast) => toast.id === id)) return;
    releaseFocus(id, returnTo.current);
    remaining.current.delete(id);
    list.current = list.current.filter((toast) => toast.id !== id);
    setToasts(list.current);
    if (list.current.length === 0) {
      setHovered(false);
      setFocused(false);
    }
  }, []);

  const clear = useCallback(() => {
    for (const { id, durationMs } of list.current) if (durationMs !== Infinity) dismiss(id);
  }, [dismiss]);

  const announce = useCallback((text: string) => {
    // Gone with the page, as when a write fails after that.
    if (!base.current) return;
    const timer = setTimeout(() => {
      announcing.current.delete(timer);
      const host = hostList.current.at(-1);
      const target: HTMLElement & { ariaNotify?: (message: string) => void } =
        host ?? document.body;
      if (target.ariaNotify) {
        target.ariaNotify(text);
        return;
      }
      const live = host ? host.querySelector(':scope > [data-toast-live]') : base.current;
      const line = document.createElement('div');
      line.textContent = text;
      live?.append(line);
      while (live && live.childElementCount > LIMIT) live.firstElementChild?.remove();
    }, ANNOUNCE_MS);
    announcing.current.add(timer);
  }, []);

  const show = useCallback(
    (options: ToastOptions) => {
      const id = ++lastId.current;
      // Room for the new one: the oldest that would have gone by themselves make way.
      const over = Math.max(0, list.current.length - (LIMIT - 1));
      const passing = list.current.filter((toast) => toast.durationMs !== Infinity);
      for (const old of passing.slice(0, over)) dismiss(old.id);
      remaining.current.set(id, options.durationMs ?? DURATION_MS);
      list.current = [...list.current, { ...options, id }];
      setToasts(list.current);
      // The controls' names are left out of what is read.
      announce(options.action ? `${options.message}. Actions available` : options.message);
      return id;
    },
    [announce, dismiss],
  );

  const api = useMemo<ToastApi>(() => ({ show, dismiss, clear }), [show, dismiss, clear]);

  const addHost = useCallback((host: HTMLElement) => {
    const change = (next: HTMLElement[]) => {
      hostList.current = next;
      setHosts(next);
      // The toasts are drawn again in their new place, and the old ones send no leave or blur.
      setHovered(false);
      setFocused(false);
    };
    change([...hostList.current, host]);
    return () => change(hostList.current.filter((other) => other !== host));
  }, []);

  useEffect(() => {
    if (paused) return;
    const started = Date.now();
    const times = remaining.current;
    const running = toasts.flatMap(({ id }) => {
      const left = times.get(id);
      if (left === undefined || !Number.isFinite(left)) return [];
      return [{ id, left, timer: setTimeout(() => dismiss(id), left) }];
    });
    return () => {
      for (const { id, left, timer } of running) {
        clearTimeout(timer);
        if (times.has(id)) times.set(id, left - (Date.now() - started));
      }
    };
  }, [toasts, paused, dismiss]);

  const act = (toast: Toast) => {
    // Gone already: a second tap before the redraw.
    if (!toast.action || !list.current.includes(toast)) return;
    const { label, onAction } = toast.action;
    dismiss(toast.id);
    void new Promise((resolve) => resolve(onAction())).catch(() => {
      show({ message: `${label} didn’t work.` });
    });
  };

  const region =
    toasts.length === 0 ? null : (
      <div
        ref={showAsPopover}
        // Without the API the attribute would only hide it; it is then a plain fixed box.
        popover={'showPopover' in HTMLElement.prototype ? 'manual' : undefined}
        role="region"
        aria-label="Notifications"
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onFocus={(event) => {
          const from = event.relatedTarget;
          if (from instanceof HTMLElement && !event.currentTarget.contains(from)) {
            returnTo.current = from;
          }
          setFocused(true);
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
        }}
        // `--bottom-bar` is the height of the app's tab bar, which toasts must not cover.
        className="fixed inset-x-0 top-auto bottom-[calc(var(--bottom-bar,0px)+env(safe-area-inset-bottom)+0.75rem)] z-50 mx-auto my-0 max-h-[60dvh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto border-0 bg-transparent p-0 text-ink"
      >
        <ul className="flex flex-col gap-2">
          {toasts.map((toast) => (
            <li
              key={toast.id}
              data-toast-id={toast.id}
              className="flex items-center gap-2 rounded-2xl border border-line-strong bg-raised py-1 pr-1 pl-4 transition-opacity motion-reduce:transition-none starting:opacity-0"
            >
              <p className="min-w-0 flex-1 py-2 wrap-break-word">{toast.message}</p>
              {toast.action ? (
                <Button variant="quiet" size="sm" onClick={() => act(toast)}>
                  {toast.action.label}
                </Button>
              ) : null}
              <IconButton label="Dismiss" onClick={() => dismiss(toast.id)}>
                <CloseIcon />
              </IconButton>
            </li>
          ))}
        </ul>
      </div>
    );

  const host = hosts.at(-1);

  return (
    <ToastContext value={api}>
      <ToastHostContext value={addHost}>
        {children}
        <div ref={base} aria-live="polite" className="sr-only" />
        {host ? createPortal(region, host) : region}
      </ToastHostContext>
    </ToastContext>
  );
}
