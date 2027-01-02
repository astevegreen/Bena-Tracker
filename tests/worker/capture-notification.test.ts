import { describe, expect, test } from 'vitest';
import { readCapture } from '../../worker/lib/capture-input.ts';

const NOW = new Date('2030-03-04T12:00:00Z');
const read = (body: string) =>
  readCapture(new Request('https://app.example.com/api/capture', { method: 'POST', body }), NOW);

describe('a notification as plain text', () => {
  test.each([
    // As wallets word it: the title is the shop.
    ['Corner Shop\n$12.50 with Visa •• 1234', 'Corner Shop', 1250, '•• 1234'],
    ['Corner Shop\r\n$1,234.56 with Amex ••12345', 'Corner Shop', 123456, '•• 12345'],
    ['Joe\'s "Best" \\ Diner\n$7', 'Joe\'s "Best" \\ Diner', 700, null],
    ['Cafe at the Park\n$12.50 with Visa •• 1234', 'Cafe at the Park', 1250, '•• 1234'],
    // As banks word it: a sentence.
    ['Purchase alert\nYou spent $12.50 at CORNER SHOP using your debit card.', 'CORNER SHOP', 1250],
    [
      'Bank\nYou made a $12.50 transaction with CORNER SHOP on Mar 4, 2030 at 1:20 PM.',
      'CORNER SHOP',
      1250,
    ],
    ['Bank\nCard ending in 1234: purchase at 7-Eleven for US$3.05', '7-Eleven', 305, '•• 1234'],
    ['Bank\nUSD 12.50 was charged at Corner Shop. Balance: $900.00', 'Corner Shop', 1250],
    ['Bank\nYour payment to Corner Shop - $12.50.', 'Corner Shop', 1250],
    ['$12.50 at Corner Shop\nTap to see more', 'Corner Shop', 1250],
    ['$12.50\nCorner Shop', 'Corner Shop', 1250],
    ['You spent $12.50 at Corner Shop', 'Corner Shop', 1250],
    ['\nYou spent $12.50\nat Corner Shop', 'Corner Shop', 1250],
    // No shop: the title says at least what it was.
    ['Card used\nA charge of $12.50 was made at 1:20 PM', 'Card used', 1250],
  ])('%j', async (body, merchant, amountCents, card: string | null = null) => {
    expect(await read(body)).toEqual({
      merchant,
      amountCents,
      card,
      capturedAt: NOW.toISOString(),
      sentAt: null,
    });
  });

  test.each([
    'Corner Shop\nThanks for your visit',
    'Corner Shop\n12.50',
    'Corner Shop\n-$12.50',
    'Corner Shop\n- $12.50',
    'Corner Shop\n€12.50',
    'Corner Shop\nCA$12.50',
    'Corner Shop\n$12.50 CAD',
    'Corner Shop\n$0.00',
    'Corner Shop\n$12.345',
    'Corner Shop\n$12.50 refunded to Visa •• 1234',
    'Purchase declined\n$12.50 at Corner Shop',
    '{not_title}\n{notification}',
  ])('%j is refused', async (body) => {
    await expect(read(body)).rejects.toMatchObject({ code: 'invalid' });
  });

  test('without a shop and very long is cut, not refused', async () => {
    const { merchant } = await read(`\n$5 ${'\u{1F6D2}'.repeat(300)}`);
    expect(merchant.length).toBeLessThanOrEqual(200);
    // Throws on half a character.
    expect(() => encodeURIComponent(merchant)).not.toThrow();
  });

  test('made to be slow is read quickly', async () => {
    for (const part of ['at ', '$', '$1', '1,', '••', 'at x', ' ', '- '])
      for (const end of ['', '\n$5']) {
        const body = `x\n${part.repeat(Math.floor(8000 / part.length))}${end}`;
        const start = performance.now();
        await read(body).catch(() => undefined);
        expect(performance.now() - start, part).toBeLessThan(200);
      }
  });

  test('no error repeats it', async () => {
    const error = await read('made-up-secret\nmade-up-secret').catch((e: unknown) => e as Error);
    expect(JSON.stringify(error, ['message', 'cause', 'stack'])).not.toContain('made-up-secret');
  });
});
