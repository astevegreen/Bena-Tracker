import { defineSettingsSection } from '../../types.ts';
import { LayoutEditor } from './editor.tsx';

export default defineSettingsSection({
  id: 'layout',
  // After the theme.
  order: 20,
  page: 'appearance',
  title: 'Tabs and widgets',
  Component: LayoutEditor,
});
