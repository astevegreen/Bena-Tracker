import { expect, test } from 'vitest';
import { matchRoute } from '../../src/routes/registry.ts';
import type { RouteDefinition } from '../../src/routes/types.ts';
import { DEFAULT_LAYOUT } from '../../src/shared/domain/index.ts';
import { widgetsOnTab } from '../../src/widgets/registry.ts';
import type { WidgetDefinition } from '../../src/widgets/types.ts';

const widget = (id: string, over: Partial<WidgetDefinition> = {}): WidgetDefinition => ({
  id,
  order: 10,
  title: id,
  Component: () => null,
  ...over,
});
const ids = (found: WidgetDefinition[]) => found.map((w) => w.id);

test('the default layout has five tabs and names all eleven widgets once', () => {
  expect(DEFAULT_LAYOUT.tabs.map((t) => t.label)).toEqual([
    'Today',
    'Credits',
    'Offers',
    'Dining',
    'Perks',
  ]);
  const named = DEFAULT_LAYOUT.tabs.flatMap((t) => t.widgets.map((w) => w.id));
  expect(named).toHaveLength(11);
  expect(new Set(named).size).toBe(11);
});

test('a tab shows its widgets in the layout’s order, without those not built yet or hidden', () => {
  const layout = {
    tabs: [
      {
        id: 'one',
        label: 'One',
        widgets: [{ id: 'b' }, { id: 'later' }, { id: 'c', hidden: true }, { id: 'a' }],
      },
    ],
  };
  const available = [widget('a'), widget('b'), widget('c', { defaultTab: 'one' })];
  expect(ids(widgetsOnTab(layout, 'one', available))).toEqual(['b', 'a']);
  expect(ids(widgetsOnTab(layout, 'no-such-tab', available))).toEqual([]);
});

test('a widget the layout doesn’t name joins its own tab, at the end', () => {
  const layout = {
    tabs: [
      { id: 'one', label: 'One', widgets: [{ id: 'a' }] },
      { id: 'two', label: 'Two', widgets: [{ id: 'moved' }] },
    ],
  };
  const available = [
    widget('fresh', { defaultTab: 'one' }),
    widget('a'),
    widget('moved', { defaultTab: 'one' }),
    widget('homeless'),
  ];
  expect(ids(widgetsOnTab(layout, 'one', available))).toEqual(['a', 'fresh']);
  expect(ids(widgetsOnTab(layout, 'two', available))).toEqual(['moved']);
});

test('an address opens the route with the longest path it is below', () => {
  const route = (id: string, path: string): RouteDefinition => ({
    id,
    order: 10,
    path,
    title: id,
    Component: () => null,
  });
  const available = [route('cards', '/cards'), route('new', '/cards/new')];
  expect(matchRoute('/cards', available)).toMatchObject({ route: { id: 'cards' }, rest: '' });
  expect(matchRoute('/cards/c1/edit', available)).toMatchObject({
    route: { id: 'cards' },
    rest: 'c1/edit',
  });
  expect(matchRoute('/cards/new', available)).toMatchObject({ route: { id: 'new' }, rest: '' });
  expect(matchRoute('/cardsharp', available)).toBeNull();
});
