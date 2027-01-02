import type { ComponentType } from 'react';
import type { RegistryItem } from '../registry/collect.ts';

/** The pages of Settings, in order. A page without a section isn't listed. */
export const SETTINGS_PAGES = [
  { id: 'household', title: 'Household and mode' },
  { id: 'appearance', title: 'Appearance and layout' },
  { id: 'notifications', title: 'Notifications and calendar' },
  { id: 'capture', title: 'Quick capture' },
  { id: 'data', title: 'Backup and data' },
] as const;

export type SettingsPageId = (typeof SETTINGS_PAGES)[number]['id'];

/**
 * One block on a Settings page, in `src/settings/sections/<id>/index.tsx` as the default export. Several features
 * can each add a section to the same page.
 */
export interface SettingsSection extends RegistryItem {
  page: SettingsPageId;
  title: string;
  Component: ComponentType;
  /** Short instructions, behind a question mark beside the title. */
  Help?: ComponentType;
}

export const defineSettingsSection = (section: SettingsSection): SettingsSection => section;
