import { defineTheme } from '../theming/tokens.ts';

// The dark theme: near-black stone, with each step up a little lighter.
export default defineTheme({
  id: 'obsidian',
  name: 'Obsidian',
  order: 20,
  colorScheme: 'dark',
  tokens: {
    canvas: '#101216',
    surface: '#191c22',
    raised: '#22262e',
    sunken: '#0b0d10',
    line: '#2d323c',
    'line-strong': '#767f8f',
    ink: '#e8eaef',
    'ink-muted': '#a8afbc',
    accent: '#7ccbc0',
    'on-accent': '#08211e',
    'accent-soft': '#17312f',
    'accent-text': '#8fd6cc',
    positive: '#8bd5a4',
    'positive-soft': '#15301f',
    notice: '#eec170',
    'notice-soft': '#352813',
    danger: '#ff9d91',
    'danger-soft': '#3a1b18',
    focus: '#8ab4ff',
    scrim: 'rgb(0 0 0 / 0.65)',
  },
});
