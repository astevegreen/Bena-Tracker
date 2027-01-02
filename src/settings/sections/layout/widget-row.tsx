import { Button, IconButton, Switch } from '../../../ui/index.ts';
import { ChevronDownIcon } from '../../../ui/icons/chevron-down.tsx';
import { ChevronUpIcon } from '../../../ui/icons/chevron-up.tsx';

export interface WidgetRowProps {
  id: string;
  title: string;
  hidden: boolean;
  /** Absent at the top or the bottom of a tab. */
  onUp: (() => void) | undefined;
  onDown: (() => void) | undefined;
  onSend: () => void;
  onShow: (show: boolean) => void;
}

// `data-control` is how the editor finds a button again after its row has moved.
export function WidgetRow({ id, title, hidden, onUp, onDown, onSend, onShow }: WidgetRowProps) {
  return (
    <li data-widget-row={id} className="grid gap-1 py-2 sm:flex sm:items-center sm:gap-3">
      <p className="min-w-0 flex-1 wrap-break-word">
        {title}
        {hidden ? <span className="text-sm text-ink-muted"> · Hidden</span> : null}
      </p>
      <div className="flex items-center justify-end gap-1">
        <IconButton label={`Move ${title} up`} data-control="up" disabled={!onUp} onClick={onUp}>
          <ChevronUpIcon />
        </IconButton>
        <IconButton
          label={`Move ${title} down`}
          data-control="down"
          disabled={!onDown}
          onClick={onDown}
        >
          <ChevronDownIcon />
        </IconButton>
        <Button
          size="sm"
          data-control="send"
          aria-label={`Move ${title} to another tab`}
          onClick={onSend}
        >
          Move
        </Button>
        <Switch aria-label={`Show ${title}`} checked={!hidden} onChange={onShow} />
      </div>
    </li>
  );
}
