// Every change the editor makes, as pure functions: none alters what it is given. A layout may name a widget that
// isn't installed here, and an installed widget may be named nowhere: both survive every change.
import type { LayoutConfig, LayoutWidget, WidgetId } from '../../../shared/domain/index.ts';

/** What the editor needs to know about a widget. */
export interface Installed {
  id: WidgetId;
  defaultTab?: string;
}

/** The longest tab name that can be saved (docs/firestore-layout.md). */
export const TAB_LABEL_MAX = 200;

const ids = (list: readonly Installed[]) => new Set(list.map(({ id }) => id));

const namedIn = (layout: LayoutConfig) =>
  new Set(layout.tabs.flatMap((tab) => tab.widgets.map(({ id }) => id)));

/**
 * The layout with every widget written where it shows: one the layout doesn't name joins the end of its own tab, as
 * `widgetsOnTab` draws it. A widget named twice keeps its first place.
 */
export function materialize(layout: LayoutConfig, installed: readonly Installed[]): LayoutConfig {
  const named = namedIn(layout);
  const unnamed = installed.filter(({ id }) => !named.has(id));
  const seen = new Set<WidgetId>();
  return {
    tabs: layout.tabs.map((tab) => ({
      ...tab,
      widgets: [
        ...tab.widgets,
        ...unnamed.filter((widget) => widget.defaultTab === tab.id).map(({ id }) => ({ id })),
      ].filter(({ id }) => {
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      }),
    })),
  };
}

/** The installed widgets that show on no tab: they can only be added to one. */
export function unplaced<T extends Installed>(layout: LayoutConfig, installed: readonly T[]): T[] {
  const named = namedIn(materialize(layout, installed));
  return installed.filter(({ id }) => !named.has(id));
}

/**
 * Swaps a widget with the installed one before (-1) or after (1) it on its tab, hidden ones included. The layout
 * itself comes back when there is nowhere to go.
 */
export function moveWidget(
  layout: LayoutConfig,
  installed: readonly Installed[],
  tabId: string,
  widgetId: WidgetId,
  by: -1 | 1,
): LayoutConfig {
  const full = materialize(layout, installed);
  const known = ids(installed);
  const tab = full.tabs.find(({ id }) => id === tabId);
  if (!tab) return layout;
  // Only the widgets on screen trade places: an unknown one keeps its own.
  const onScreen = tab.widgets.filter((widget) => known.has(widget.id));
  const from = onScreen.findIndex((widget) => widget.id === widgetId);
  const moving = onScreen[from];
  const passed = onScreen[from + by];
  if (!moving || !passed) return layout;
  const widgets = tab.widgets.map((widget) =>
    widget === moving ? passed : widget === passed ? moving : widget,
  );
  return { tabs: full.tabs.map((other) => (other === tab ? { ...tab, widgets } : other)) };
}

/** Puts a widget at the end of another tab, hidden or not as it was. */
export function sendWidget(
  layout: LayoutConfig,
  installed: readonly Installed[],
  widgetId: WidgetId,
  toTabId: string,
): LayoutConfig {
  const full = materialize(layout, installed);
  const to = full.tabs.find(({ id }) => id === toTabId);
  if (!to || to.widgets.some(({ id }) => id === widgetId)) return layout;
  const moved: LayoutWidget = full.tabs
    .flatMap((tab) => tab.widgets)
    .find(({ id }) => id === widgetId) ?? { id: widgetId };
  return {
    tabs: full.tabs.map((tab) => {
      const rest = tab.widgets.filter(({ id }) => id !== widgetId);
      return { ...tab, widgets: tab === to ? [...rest, moved] : rest };
    }),
  };
}

export function setHidden(
  layout: LayoutConfig,
  installed: readonly Installed[],
  widgetId: WidgetId,
  hidden: boolean,
): LayoutConfig {
  const full = materialize(layout, installed);
  const found = full.tabs.flatMap((tab) => tab.widgets).find(({ id }) => id === widgetId);
  if (!found || Boolean(found.hidden) === hidden) return layout;
  return {
    tabs: full.tabs.map((tab) => ({
      ...tab,
      widgets: tab.widgets.map((widget) =>
        widget.id !== widgetId ? widget : hidden ? { id: widget.id, hidden } : { id: widget.id },
      ),
    })),
  };
}

/** A new name for a tab. Its address stays. */
export function renameTab(
  layout: LayoutConfig,
  installed: readonly Installed[],
  tabId: string,
  label: string,
): LayoutConfig {
  const name = label.trim().slice(0, TAB_LABEL_MAX);
  const tab = layout.tabs.find(({ id }) => id === tabId);
  if (name === '' || !tab || tab.label === name) return layout;
  return {
    tabs: materialize(layout, installed).tabs.map((other) =>
      other.id === tabId ? { ...other, label: name } : other,
    ),
  };
}
