// The shortest way from a new calendar address into a calendar, for the device at hand.
import { Button, ButtonLink, useToast } from '../../../ui/index.ts';
import { device } from '../../device.ts';
import { googleSubscribeLink, webcalLink } from './links.ts';

export function Subscribe({ url, copy }: { url: string; copy: (text: string) => Promise<void> }) {
  const toast = useToast();
  const here = device();
  const google = googleSubscribeLink(url);
  const isPhone = here === 'android' || here === 'iphone';

  const send = async () => {
    if (typeof navigator.share !== 'function') return copy(google);
    try {
      await navigator.share({ title: 'Add to Google Calendar', url: google });
    } catch (error) {
      // Closing the share sheet is no failure.
      if (error instanceof DOMException && error.name === 'AbortError') return;
      toast.show({ message: 'Sharing didn’t work. Copy the address instead.' });
    }
  };

  return (
    <div className="grid justify-items-start gap-2">
      {here === 'iphone' || here === 'mac' ? (
        <ButtonLink variant="primary" href={webcalLink(url)}>
          Add to Apple Calendar
        </ButtonLink>
      ) : null}
      {isPhone ? (
        <>
          <Button
            variant={here === 'android' ? 'primary' : 'secondary'}
            onClick={() => void send()}
          >
            Send Google Calendar link
          </Button>
          <p className="text-sm text-ink-muted">
            Google’s phone app can’t add a calendar from a link. Send the link to yourself and open
            it once on a computer. The calendar then shows on your phone too, and stays up to date.
          </p>
        </>
      ) : (
        <ButtonLink
          variant={here === 'mac' ? 'secondary' : 'primary'}
          href={google}
          target="_blank"
          rel="noreferrer"
        >
          Add to Google Calendar
        </ButtonLink>
      )}
    </div>
  );
}
