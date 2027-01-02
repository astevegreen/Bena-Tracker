// The short version of docs/phone-capture.md, which has the details.
import { useState, type ReactNode } from 'react';
import { useSessionValue } from '../../../data/session-context.tsx';
import { CAPTURE_PATHS } from '../../../shared/api/index.ts';
import { ChipButton, ChipRow } from '../../../ui/index.ts';
import { device } from '../../device.ts';
import { CopyField } from './copy-field.tsx';

const GUIDE = 'https://github.com/astevegreen/Bena-Tracker/blob/main/docs/phone-capture.md';

const Steps = ({ children }: { children: ReactNode }) => (
  <ol className="grid list-decimal gap-2 pl-5">{children}</ol>
);

function Android() {
  return (
    <>
      <p>
        The free app <b>MacroDroid</b> reads the notification that your wallet or bank shows when
        you pay. That notification has to name the shop and the amount.
      </p>
      <Steps>
        <li>
          On this page, make a token and copy it. In MacroDroid, add a macro and paste the token
          where step 4 needs it.
        </li>
        <li>
          <b>Trigger:</b> Notification Received, from your wallet or bank app. Allow the access it
          asks for.
        </li>
        <li>
          <b>Action:</b> Text Manipulation. Cut the amount, such as $12.50, out of the
          notification’s text and save it in a variable named <code>amount</code>.
        </li>
        <li>
          <b>Action:</b> HTTP Request, set to POST, with the address below. Add the header{' '}
          <code>Authorization</code> with the value <code>Bearer</code>, a space and your token. Set
          the content type to <code>application/json</code> and paste the content below.
        </li>
        <li>Pay for something small, then open the inbox here and confirm it.</li>
      </Steps>
      <CopyField
        label="Content to paste"
        hint="If the notification’s title isn’t the shop’s name, put the right text in its place. A name with a quotation mark in it isn’t taken: the full guide says how to clean it."
        value={'{"merchant":"{not_title}","amount":"{lv=amount}"}'}
      />
    </>
  );
}

function IPhone() {
  return (
    <>
      <p>
        The <b>Shortcuts</b> app can send a purchase when you tap to pay with Apple Pay in a shop.
        It doesn’t run for purchases in apps or on websites.
      </p>
      <Steps>
        <li>On this page, make a token and copy it.</li>
        <li>
          In Shortcuts, open <b>Automation</b>, add one and choose <b>Transaction</b> (or{' '}
          <b>Wallet</b>). Pick your cards and <b>Run Immediately</b>.
        </li>
        <li>
          Add <b>Get Contents of URL</b> with the address below. Under <b>Show More</b>, set the
          method to POST and add the header <code>Authorization</code> with the value{' '}
          <code>Bearer</code>, a space and your token.
        </li>
        <li>
          Set the request body to JSON with the text fields <code>merchant</code>,{' '}
          <code>amount</code> and <code>card</code>. Fill them from <b>Shortcut Input</b>: Merchant,
          Amount, and Card or Pass.
        </li>
        <li>Pay for something small, then open the inbox here and confirm it.</li>
      </Steps>
    </>
  );
}

export function CaptureHelp() {
  const demo = useSessionValue().session.kind === 'demo';
  const [phone, setPhone] = useState(() => (device() === 'iphone' ? 'iphone' : 'android'));
  return (
    <div className="grid gap-4">
      <p>
        You pay, your phone sends the shop and the amount, and the purchase waits in your inbox
        here. Nothing counts until you confirm it. You set this up once.
      </p>
      <ChipRow label="Your phone">
        <ChipButton pressed={phone === 'android'} onClick={() => setPhone('android')}>
          Android
        </ChipButton>
        <ChipButton pressed={phone === 'iphone'} onClick={() => setPhone('iphone')}>
          iPhone
        </ChipButton>
      </ChipRow>
      {phone === 'android' ? <Android /> : <IPhone />}
      {demo ? null : (
        <CopyField
          label="Address to send to"
          value={new URL(CAPTURE_PATHS.post, location.origin).href}
        />
      )}
      <p className="text-sm text-ink-muted">
        Treat the token like a password. It can only add to your inbox, and you can revoke it on
        this page. Menu names differ a little between versions.
      </p>
      <p>
        <a href={GUIDE} target="_blank" rel="noreferrer" className="text-accent-text underline">
          Full guide, with Tasker and fixes for problems
        </a>
      </p>
    </div>
  );
}
