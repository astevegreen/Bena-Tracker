import { expect, test } from 'vitest';
import {
  materialize,
  moveWidget,
  renameTab,
  sendWidget,
  setHidden,
  TAB_LABEL_MAX,
  unplaced,
  type Installed,
} from '../../../../src/settings/sections/layout/operations.ts';
import { DEFAULT_LAYOUT, type LayoutConfig } from '../../../../src/shared/domain/index.ts';
import { widgetsOnTab } from '../../../../src/widgets/registry.ts';

// `gone` is named by the layout and installed nowhere; `extra` is installed and named nowhere.
const installed: Installed[] = [
  { id: 'a' },
  { id: 'b' },
  { id: 'c' },
  { id: 'd' },
  { id: 'extra', defaultTab: 'one' },
];

const layout = (): LayoutConfig => ({
  tabs: [
    {
      id: 'one',
      label: 'One',
      widgets: [{ id: 'a' }, { id: 'gone' }, { id: 'b', hidden: true }, { id: 'c' }],
    },
    { id: 'two', label: 'Two', widgets: [{ id: 'd' }] },
  ],
});

const idsOn = (of: LayoutConfig, tab: string) =>
  of.tabs.find(({ id }) => id === tab)?.widgets.map(({ id }) => id);

/** Every change, made to a frozen layout: one that altered it would throw. */
function frozen(): LayoutConfig {
  const made = layout();
  for (const tab of made.tabs) {
    for (const widget of tab.widgets) Object.freeze(widget);
    Object.freeze(tab.widgets);
    Object.freeze(tab);
  }
  Object.freeze(made.tabs);
  return Object.freeze(made);
}

test('an unnamed widget is written at the end of its own tab, as the screen draws it', () => {
  expect(idsOn(materialize(frozen(), installed), 'one')).toEqual(['a', 'gone', 'b', 'c', 'extra']);
});

test('writing them out changes nothing on screen', () => {
  const available = installed.map(({ id, defaultTab }, order) => ({
    id,
    order,
    title: id,
    Component: () => null,
    ...(defaultTab ? { defaultTab } : {}),
  }));
  for (const tab of ['one', 'two']) {
    expect(widgetsOnTab(materialize(layout(), installed), tab, available)).toEqual(
      widgetsOnTab(layout(), tab, available),
    );
  }
});

test('a widget named twice keeps its first place', () => {
  const twice = layout();
  twice.tabs[1]?.widgets.push({ id: 'a' });
  expect(idsOn(materialize(twice, installed), 'two')).toEqual(['d']);
});

test('a widget with no tab to go to is unplaced, and one that has one is not', () => {
  const homeless = [...installed, { id: 'f' }, { id: 'g', defaultTab: 'nowhere' }];
  expect(unplaced(layout(), homeless).map(({ id }) => id)).toEqual(['f', 'g']);
});

test('a move swaps with the next installed widget, hidden or not, and leaves unknown ones in place', () => {
  const down = moveWidget(frozen(), installed, 'one', 'a', 1);
  expect(idsOn(down, 'one')).toEqual(['b', 'gone', 'a', 'c', 'extra']);
  expect(down.tabs[0]?.widgets[0]).toEqual({ id: 'b', hidden: true });
  expect(idsOn(moveWidget(frozen(), installed, 'one', 'c', -1), 'one')).toEqual([
    'a',
    'gone',
    'c',
    'b',
    'extra',
  ]);
});

test('an unnamed widget can be moved', () => {
  expect(idsOn(moveWidget(frozen(), installed, 'one', 'extra', -1), 'one')).toEqual([
    'a',
    'gone',
    'b',
    'extra',
    'c',
  ]);
});

test('a move past either end, or of what isn’t there, gives the layout back', () => {
  const before = layout();
  expect(moveWidget(before, installed, 'one', 'a', -1)).toBe(before);
  expect(moveWidget(before, installed, 'one', 'extra', 1)).toBe(before);
  expect(moveWidget(before, installed, 'one', 'd', 1)).toBe(before);
  expect(moveWidget(before, installed, 'one', 'gone', 1)).toBe(before);
  expect(moveWidget(before, installed, 'nowhere', 'a', 1)).toBe(before);
});

test('a widget sent to another tab joins its end and stays hidden or shown', () => {
  const sent = sendWidget(frozen(), installed, 'b', 'two');
  expect(idsOn(sent, 'one')).toEqual(['a', 'gone', 'c', 'extra']);
  expect(sent.tabs[1]?.widgets).toEqual([{ id: 'd' }, { id: 'b', hidden: true }]);
});

test('an unplaced widget can be added to a tab', () => {
  const homeless = [...installed, { id: 'f' }];
  expect(idsOn(sendWidget(frozen(), homeless, 'f', 'two'), 'two')).toEqual(['d', 'f']);
});

test('sending to the tab it is on, or to none, gives the layout back', () => {
  const before = layout();
  expect(sendWidget(before, installed, 'a', 'one')).toBe(before);
  expect(sendWidget(before, installed, 'extra', 'one')).toBe(before);
  expect(sendWidget(before, installed, 'a', 'nowhere')).toBe(before);
});

test('hiding and showing', () => {
  const hidden = setHidden(frozen(), installed, 'extra', true);
  expect(hidden.tabs[0]?.widgets.at(-1)).toEqual({ id: 'extra', hidden: true });
  expect(idsOn(hidden, 'one')).toContain('gone');
  const back = setHidden(hidden, installed, 'b', false);
  expect(back.tabs[0]?.widgets[2]).toEqual({ id: 'b' });
  expect(setHidden(back, installed, 'b', false)).toBe(back);
});

test('a new name leaves the tab’s address and every widget', () => {
  const renamed = renameTab(frozen(), installed, 'two', '  Second  ');
  expect(renamed.tabs[1]).toEqual({ id: 'two', label: 'Second', widgets: [{ id: 'd' }] });
  expect(idsOn(renamed, 'one')).toEqual(['a', 'gone', 'b', 'c', 'extra']);
});

test('an empty or unchanged name gives the layout back, and a long one is cut', () => {
  const before = layout();
  expect(renameTab(before, installed, 'one', '   ')).toBe(before);
  expect(renameTab(before, installed, 'one', 'One')).toBe(before);
  expect(renameTab(before, installed, 'nowhere', 'x')).toBe(before);
  const long = renameTab(before, installed, 'one', 'x'.repeat(TAB_LABEL_MAX + 5));
  expect(long.tabs[0]?.label).toHaveLength(TAB_LABEL_MAX);
});

test('the default layout is never altered', () => {
  const before = structuredClone(DEFAULT_LAYOUT);
  moveWidget(
    DEFAULT_LAYOUT,
    [{ id: 'summary_strip' }, { id: 'which_card' }],
    'today',
    'which_card',
    -1,
  );
  expect(DEFAULT_LAYOUT).toEqual(before);
});
