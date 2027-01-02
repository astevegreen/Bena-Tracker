import type { ComponentType } from 'react';
import type { RegistryItem } from '../registry/collect.ts';

export interface MountProps {
  /** The tab on screen; `null` on a route or the sign-in screen. */
  tabId: string | null;
}

/**
 * Something the shell always renders, in `src/mounts/<id>/index.tsx` as the default export. It decides by itself
 * when to show anything, and returns `null` otherwise.
 *
 * - `banner`: a slim strip above the header
 * - `content-top`: above the widgets of a tab, or the content of a route
 * - `overlay`: outside the page's flow, for a sheet, a toast, or an effect with nothing to see
 */
export interface MountDefinition extends RegistryItem {
  slot: 'banner' | 'content-top' | 'overlay';
  /** `session`: only when someone is signed in, so the session hooks work. `always`: on the sign-in screen too. */
  scope: 'session' | 'always';
  Component: ComponentType<MountProps>;
}

export const defineMount = (mount: MountDefinition): MountDefinition => mount;
