import { defineSettingsSection } from '../../types.ts';
import { Address } from './address.tsx';
import { Contents } from './contents.tsx';
import { Dates } from './dates.tsx';
import { CalendarHelp } from './help.tsx';

function CalendarSection() {
  return (
    <div className="grid gap-5">
      <Address />
      <Dates />
      <Contents />
    </div>
  );
}

export default defineSettingsSection({
  id: 'calendar',
  order: 20,
  page: 'notifications',
  title: 'Calendar',
  Component: CalendarSection,
  Help: CalendarHelp,
});
