import { describe, expect, test } from 'vitest';
import { readCapture } from '../../worker/lib/capture-input.ts';
import { readNotification } from '../../worker/lib/capture-notification.ts';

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
    ['$5 Pizza\n$12.50 with Visa •• 1234', '$5 Pizza', 1250, '•• 1234'],
    // The currency after the number, and what follows it isn't read as money.
    ['Corner Shop\n12.50 USD', 'Corner Shop', 1250],
    ['Corner Shop\n12.50 USD 03/04/2030', 'Corner Shop', 1250],
    ['Bank\nCard 1234 USD 12.50 at Corner Shop', 'Corner Shop', 1250],
    // The first amount is the purchase.
    ['Corner Shop\n$12.50. Balance: $900.00', 'Corner Shop', 1250],
    ['$12.50 at Corner Shop\nAvailable credit: $900.00', 'Corner Shop', 1250],
    // Names with the words or the points that end one elsewhere.
    ['Bank\nYou spent $12.50 at St. Louis Bagels.', 'St. Louis Bagels', 1250],
    ['Bank\n$12.50 at Toys for Tots on Mar 4', 'Toys for Tots', 1250],
    ['Bank\nPurchase at Corner Shop for $12.50', 'Corner Shop', 1250],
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
    'Corner Shop\nCAD $12.50',
    'Corner Shop\nCAD 12.50',
    'Corner Shop\n12.50 EUR',
    'Corner Shop\n$-12.50',
    'Corner Shop\n-12.50 USD',
    // Nothing after an amount that doesn't count stands in for it.
    'Corner Shop\n-$12.50. Balance: $900.00',
    'Corner Shop\nCA$12.50. Balance: $900.00',
    'Corner Shop\n€12.50. Balance: $900.00',
    'Corner Shop\n12.50 CAD. Balance: $900.00',
    'Corner Shop\n$0.00',
    'Corner Shop\n$12.345',
    'Corner Shop\n$12.50 refunded to Visa •• 1234',
    'Bank\nPayment of $500.00 received',
    'Bank\nA credit of $12.50 from Corner Shop was posted',
    'Bank\nReversal: $12.50 at Corner Shop',
    'Bank\nThe charge of $12.50 at Corner Shop was reversed',
    'Bank\nDenied: $12.50 at Corner Shop',
    'Bank\nYour payment of $12.50 failed',
    'Bank\nCanceled: $12.50 at Corner Shop',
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

  test('is never cut through an amount', () => {
    const shop = `Corner Shop\n${'x'.repeat(995)} $12.50`;
    expect(readNotification(shop)).toBeNull();
    expect(readNotification(shop.replace('xxxxxx', ''))).toMatchObject({ amount: '12.50' });
  });

  // The Worker has 10 ms. A pattern that takes quadratic time needs far more than this at 8 KB.
  test('made to be slow is read quickly', () => {
    for (const part of [
      'at ',
      'at x',
      '$',
      '$1',
      '$1 ',
      '1,',
      ',',
      '•',
      '*',
      ' ',
      '- ',
      'St. ',
      'payment of ',
    ])
      for (const [start, end] of [
        ['x\n', ''],
        ['x\n$5 ', ''],
        ['x\n$1', '1'],
        ['', '\n$5'],
      ]) {
        const body = `${start}${part.repeat(Math.floor(8000 / part.length))}${end}`;
        // The best of a few, so that a busy machine doesn't decide.
        const times = [1, 2, 3, 4, 5].map(() => {
          const began = performance.now();
          readNotification(body);
          return performance.now() - began;
        });
        expect(Math.min(...times), JSON.stringify([start, part, end])).toBeLessThan(10);
      }
  });

  test('no error repeats it', async () => {
    const error = await read('made-up-secret\nmade-up-secret').catch((e: unknown) => e as Error);
    expect(JSON.stringify(error, ['message', 'cause', 'stack'])).not.toContain('made-up-secret');
  });
});
