import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { App } from '../src/app.tsx';

test('the app renders its name as the page heading', () => {
  expect(renderToStaticMarkup(<App />)).toContain('<h1>Bena-Tracker</h1>');
});
