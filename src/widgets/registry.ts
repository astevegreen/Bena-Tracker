import { collect } from '../registry/collect.ts';
import type { LayoutConfig } from '../shared/domain/index.ts';
import type { WidgetDefinition } from './types.ts';

export const widgets = collect(
  'widget',
  import.meta.glob<WidgetDefinition>('./*/index.tsx', { eager: true, import: 'default' }),
);

/** The widgets to show on a tab, in order. An id without a widget is skipped: that widget isn't built yet. */
export function widgetsOnTab(
  layout: LayoutConfig,
  tabId: string,
  available: readonly WidgetDefinition[] = widgets,
): WidgetDefinition[] {
  const placed = layout.tabs
    .filter((t) => t.id === tabId)
    .flatMap((t) => t.widgets)
    .filter((w) => !w.hidden)
    .flatMap((w) => available.find((a) => a.id === w.id) ?? []);
  const named = new Set(layout.tabs.flatMap((t) => t.widgets.map((w) => w.id)));
  const unnamed = available.filter((w) => w.defaultTab === tabId && !named.has(w.id));
  return [...placed, ...unnamed];
}
