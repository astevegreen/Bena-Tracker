export function CalendarHelp() {
  return (
    <div className="grid gap-4">
      <p>See the days when credits reset and vouchers expire in the calendar you already use.</p>
      <section className="grid gap-2">
        <h2 className="font-semibold">All dates, always up to date</h2>
        <ol className="grid list-decimal gap-2 pl-5">
          <li>
            Tap “Create calendar address”. If you made one before, tap “Replace address”: the
            buttons below come with a new address.
          </li>
          <li>
            <b>iPhone or Mac:</b> tap “Add to Apple Calendar” and confirm.
          </li>
          <li>
            <b>Google Calendar on a computer:</b> choose “Add to Google Calendar” and confirm.
          </li>
          <li>
            <b>Google Calendar on a phone:</b> tap “Send Google Calendar link”, send it to yourself
            and open it once on a computer. Google’s phone app can’t do this step.
          </li>
        </ol>
        <p className="text-sm text-ink-muted">
          The first dates can take a day to appear. If Google Calendar on your phone doesn’t show
          them, open its menu and tick the calendar.
        </p>
      </section>
      <section className="grid gap-2">
        <h2 className="font-semibold">Just a few dates</h2>
        <p>
          Tap “Pick dates to add”, then “Add” beside a date, and save it in Google Calendar. This
          works on a phone alone, but these dates don’t update.
        </p>
      </section>
      <p className="text-sm text-ink-muted">
        Whoever has the address can read the calendar. Revoke it on this page if it gets out.
      </p>
    </div>
  );
}
