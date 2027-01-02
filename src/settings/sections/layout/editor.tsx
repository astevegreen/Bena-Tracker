import { useLayoutEffect, useRef, useState } from 'react';
import { Button, Sheet, Skeleton } from '../../../ui/index.ts';
import { widgets } from '../../../widgets/registry.ts';
import {
  materialize,
  moveWidget,
  renameTab,
  sendWidget,
  setHidden,
  unplaced,
} from './operations.ts';
import { TabName } from './tab-name.tsx';
import { useLayoutEditing, type Change } from './use-layout.ts';
import { WidgetRow } from './widget-row.tsx';

type Control = 'up' | 'down' | 'send';

/** The sheet that is open: where a widget can go, or the question before a reset. */
type Open = { send: string } | 'reset' | null;

const titleOf = (id: string) => widgets.find((widget) => widget.id === id)?.title ?? id;

export function LayoutEditor() {
  const { status, layout, edit, reset } = useLayoutEditing();
  const [open, setOpen] = useState<Open>(null);
  const [said, setSaid] = useState('');
  const [resets, setResets] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  /** The button to focus once the layout is drawn: its row moves, or is drawn anew on another tab. */
  const wanted = useRef<{ widget: string; control: Control } | null>(null);

  useLayoutEffect(() => {
    const target = wanted.current;
    if (!target) return;
    wanted.current = null;
    const row = [...(root.current?.querySelectorAll('[data-widget-row]') ?? [])].find(
      (element) => element.getAttribute('data-widget-row') === target.widget,
    );
    const other: Control = target.control === 'up' ? 'down' : 'up';
    const button = (control: Control) =>
      row?.querySelector<HTMLButtonElement>(`button[data-control="${control}"]:not(:disabled)`);
    (button(target.control) ?? button(other))?.focus();
  }, [layout]);

  if (status === 'loading') return <Skeleton />;
  if (status === 'error') return <p>Your layout can’t be read right now.</p>;

  const full = materialize(layout, widgets);
  const spare = unplaced(layout, widgets);

  const apply = (change: Change, widget: string, control: Control, message: string) => {
    wanted.current = { widget, control };
    // A refused save moves the row back, and the focus goes with it. The answer can come much later: someone who
    // has gone on to type a tab's name is left there.
    const refused = () => {
      const at = document.activeElement;
      if (at === document.body || at?.closest('[data-widget-row]')) {
        wanted.current = { widget, control };
      }
    };
    if (edit(change, refused)) setSaid(message);
  };

  const send = (widget: string, tabId: string, label: string) => {
    setOpen(null);
    apply(
      (now) => sendWidget(now, widgets, widget, tabId),
      widget,
      'send',
      `${titleOf(widget)} moved to ${label}.`,
    );
  };

  const sending = open && open !== 'reset' ? open.send : null;

  return (
    <div ref={root} className="grid gap-5">
      <p className="text-ink-muted">Only for you: others in the household keep their own.</p>
      {full.tabs.map((tab, index) => {
        const shown = tab.widgets.filter((placed) => widgets.some(({ id }) => id === placed.id));
        return (
          <section
            key={tab.id}
            aria-label={`${tab.label} tab`}
            className="grid gap-1 border-t border-line pt-4"
          >
            <h3 className="sr-only">{tab.label}</h3>
            <TabName
              // A reset drops what was typed and not saved, too.
              key={resets}
              place={index + 1}
              label={tab.label}
              onRename={(label) => {
                edit((now) => renameTab(now, widgets, tab.id, label));
                setSaid(`Tab renamed to ${label}.`);
              }}
            />
            {shown.length === 0 ? (
              <p className="py-2 text-ink-muted">No widgets on this tab.</p>
            ) : (
              <ul className="divide-y divide-line">
                {shown.map(({ id, hidden }, at) => {
                  const title = titleOf(id);
                  const move = (by: -1 | 1) =>
                    apply(
                      (now) => moveWidget(now, widgets, tab.id, id, by),
                      id,
                      by < 0 ? 'up' : 'down',
                      `${title} moved ${by < 0 ? 'up' : 'down'}, now ${at + by + 1} of ${shown.length}.`,
                    );
                  return (
                    <WidgetRow
                      key={id}
                      id={id}
                      title={title}
                      hidden={Boolean(hidden)}
                      onUp={at > 0 ? () => move(-1) : undefined}
                      onDown={at < shown.length - 1 ? () => move(1) : undefined}
                      onSend={() => setOpen({ send: id })}
                      onShow={(show) => {
                        edit((now) => setHidden(now, widgets, id, !show));
                        setSaid(`${title} is ${show ? 'shown' : 'hidden'}.`);
                      }}
                    />
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
      {spare.length > 0 ? (
        <section aria-label="Not on any tab" className="grid gap-1 border-t border-line pt-4">
          <h3 className="font-semibold">Not on any tab</h3>
          <ul className="divide-y divide-line">
            {spare.map(({ id, title }) => (
              <li key={id} data-widget-row={id} className="flex items-center gap-3 py-2">
                <p className="min-w-0 flex-1 wrap-break-word">{title}</p>
                <Button
                  size="sm"
                  data-control="send"
                  aria-label={`Add ${title} to a tab`}
                  onClick={() => setOpen({ send: id })}
                >
                  Add to a tab
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <Button className="justify-self-start" onClick={() => setOpen('reset')}>
        Reset to default
      </Button>
      <p role="status" className="sr-only">
        {said}
      </p>
      {sending !== null ? (
        <Sheet open onClose={() => setOpen(null)} title={`Move ${titleOf(sending)}`}>
          <ul className="grid gap-2">
            {full.tabs
              .filter((tab) => !tab.widgets.some(({ id }) => id === sending))
              .map((tab) => (
                <li key={tab.id}>
                  <Button full onClick={() => send(sending, tab.id, tab.label)}>
                    <span className="min-w-0 truncate">{tab.label}</span>
                  </Button>
                </li>
              ))}
          </ul>
        </Sheet>
      ) : null}
      {open === 'reset' ? (
        <Sheet
          open
          onClose={() => setOpen(null)}
          title="Reset tabs and widgets?"
          footer={
            <div className="flex justify-end gap-2">
              <Button onClick={() => setOpen(null)} data-autofocus="">
                Keep mine
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  setOpen(null);
                  reset();
                  setResets(resets + 1);
                  setSaid('Tabs and widgets are back to the default.');
                }}
              >
                Reset
              </Button>
            </div>
          }
        >
          <p>
            Your tab names, the order of your widgets and what you have hidden go back to the
            default. Nobody else’s layout changes.
          </p>
        </Sheet>
      ) : null}
    </div>
  );
}
