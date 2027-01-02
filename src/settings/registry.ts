import { collect } from '../registry/collect.ts';
import type { SettingsSection } from './types.ts';

export const settingsSections = collect(
  'settings section',
  import.meta.glob<SettingsSection>('./sections/*/index.tsx', { eager: true, import: 'default' }),
);
