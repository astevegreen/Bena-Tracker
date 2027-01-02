import type { ComponentType } from 'react';
import type { RegistryItem } from '../registry/collect.ts';

/**
 * One self-contained block on a tab, in `src/widgets/<id>/index.tsx` as the default export. It takes no props: it
 * reads the household through the hooks in `src/data/hooks.ts`. Make a heavy one `lazy(() => import('./view.tsx'))`;
 * the shell shows a placeholder, and contains its errors.
 */
export interface WidgetDefinition extends RegistryItem {
  /** What the layout editor calls it. */
  title: string;
  /** The tab it joins when the layout in use doesn't name it. Not needed for a widget in `DEFAULT_LAYOUT`. */
  defaultTab?: string;
  /** Takes the whole row where a wide screen shows two widgets side by side. */
  wide?: boolean;
  Component: ComponentType;
}

export const defineWidget = (widget: WidgetDefinition): WidgetDefinition => widget;
