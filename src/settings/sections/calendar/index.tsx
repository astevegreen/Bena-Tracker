import { defineSettingsSection } from '../../types.ts';
import { Address } from './address.tsx';
import { Contents } from './contents.tsx';

function CalendarSection() {
  return (
    <div className="grid gap-5">
      <Address />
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
});
