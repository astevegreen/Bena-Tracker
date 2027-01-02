import { defineTheme } from '../theming/tokens.ts';

// The warm light theme: browns on cream.
export default defineTheme({
  id: 'spiced-ochre',
  name: 'Spiced Ochre',
  order: 30,
  colorScheme: 'light',
  tokens: {
    canvas: '#f7f3ea',
    surface: '#fffcf5',
    raised: '#fffcf5',
    sunken: '#f1ebdd',
    line: '#e5d5b0',
    'line-strong': '#857a66',
    ink: '#2a261f',
    'ink-muted': '#5e574a',
    accent: '#9a6324',
    'on-accent': '#ffffff',
    'accent-soft': '#f5e9d2',
    'accent-text': '#8a6212',
    positive: '#3f6128',
    'positive-soft': '#e9eed8',
    notice: '#80470b',
    'notice-soft': '#fae6cb',
    danger: '#9c2f1f',
    'danger-soft': '#f8e4db',
    focus: '#1f5a8a',
    scrim: 'rgb(42 38 31 / 0.5)',
  },
});
