import { defineSettingsSection } from '../../types.ts';
import { ThemePicker } from './picker.tsx';

export default defineSettingsSection({
  id: 'theme',
  // First on its page: what arranges the tabs and widgets follows it.
  order: 10,
  page: 'appearance',
  title: 'Theme',
  Component: ThemePicker,
});
