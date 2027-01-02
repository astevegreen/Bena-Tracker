import { describe, expect, test } from 'vitest';
import { MAX_TOKEN_LABEL, readCapture, readLabel } from '../../worker/lib/capture-input.ts';

const NOW = new Date('2030-03-04T12:00:00Z');
const request = (body: unknown) =>
  new Request('https://app.example.com/api/capture', {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const read = (fields: object) =>
  readCapture(request({ merchant: 'Corner Shop', amount: 1, ...fields }), NOW);
const REFUSED = { code: 'invalid' };

describe('the amount', () => {
  test.each([
    [12.5, 1250],
    [12, 1200],
    [0.01, 1],
    // Times a hundred these are 109.99999999999999, 1998.9999999999998 and 113999.99999999999.
    [1.1, 110],
    [19.99, 1999],
    [1139.99, 113999],
    [8.2, 820],
    [1234567.89, 123456789],
    // As a phone that computes with less precision sends 12.3.
    [12.300000190734863, 1230],
    [10_000_000, 1_000_000_000],
    ['$12.50', 1250],
    ['12.5', 1250],
    ['12', 1200],
    ['.50', 50],
    ['$0.29', 29],
    ['1,234.56', 123456],
    ['$1,234', 123400],
    ['1,234,567.89', 123456789],
    ['US$12.50', 1250],
    ['USD 12.50', 1250],
    ['12.50 USD', 1250],
    ['  $ 12.50\n', 1250],
    // Written the way other regions write dollars, where only one reading is possible.
    ['12,50 $', 1250],
    ['12,50\u00a0$', 1250],
    ['1.234,56', 123456],
    ['1\u202f234,56 $', 123456],
  ])('%j is %i cents', async (amount, cents) => {
    expect((await read({ amount })).amountCents).toBe(cents);
  });

  test.each([
    ['nothing', undefined],
    ['null', null],
    ['an empty text', ''],
    ['only a currency', '$'],
    ['words', 'twelve'],
    ['true', true],
    ['a list', [12.5]],
    ['an object', { amount: 12.5 }],
    ['zero', 0],
    ['zero as text', '$0.00'],
    ['a refund', -12.5],
    ['a refund as text', '-$12.50'],
    ['a refund in brackets', '($12.50)'],
    ['a fraction of a cent', 12.345],
    ['a fraction of a cent as text', '12.345'],
    ['less than a cent', 0.001],
    ['a wrong group', '1,23,456.00'],
    ['a group after a zero', '0,500'],
    ['a group after a zero and a space', '0 500'],
    ['a group after a zero and a point', '0.500,00'],
    ['two decimal points', '1.2.3'],
    ['an exponent', '1e3'],
    ['hexadecimal', '0x10'],
    ['another currency', '€12.50'],
    ["another country's dollar", 'CA$12.50'],
    ['more than the ledger takes', 10_000_000.01],
    ['a very long number', '9'.repeat(400)],
    ['a very long gap', `1${' '.repeat(5000)}x`],
  ])('%s is refused', async (_what, amount) => {
    await expect(read({ amount })).rejects.toMatchObject(REFUSED);
  });

  test('a number too large for JavaScript is refused', async () => {
    const body = '{"merchant":"Corner Shop","amount":1e999}';
    await expect(readCapture(request(body), NOW)).rejects.toMatchObject(REFUSED);
  });
});

describe('merchant and card', () => {
  test('become one line of text', async () => {
    const text = ' Corner\n\tShop\u0000 \u00a0No. 1 ';
    expect(await read({ merchant: text, card: text })).toMatchObject({
      merchant: 'Corner Shop No. 1',
      card: 'Corner Shop No. 1',
    });
  });

  test('a card is optional, and an empty one is none', async () => {
    for (const card of [undefined, null, '', '  '])
      expect((await read({ card })).card, String(card)).toBeNull();
  });

  test('a merchant is not', async () => {
    for (const merchant of [undefined, null, '', ' \n ', 5, ['Shop'], {}])
      await expect(read({ merchant }), String(merchant)).rejects.toMatchObject(REFUSED);
  });

  test('have at most 200 characters, in any writing', async () => {
    const longest = '\u{1F6D2}'.repeat(100);
    expect(await read({ merchant: longest, card: longest })).toMatchObject({
      merchant: longest,
      card: longest,
    });
    await expect(read({ merchant: 'x'.repeat(201) })).rejects.toMatchObject(REFUSED);
    await expect(read({ card: 'x'.repeat(201) })).rejects.toMatchObject(REFUSED);
    await expect(read({ card: 5 })).rejects.toMatchObject(REFUSED);
  });
});

describe('the time', () => {
  test('is now when the phone gives none', async () => {
    for (const at of [undefined, null, ''])
      expect(await read({ at })).toMatchObject({ capturedAt: NOW.toISOString(), sentAt: null });
  });

  test.each([
    ['2030-03-04T09:30:15Z', '2030-03-04T09:30:15.000Z'],
    ['2030-03-04T09:30:15.123456-05:00', '2030-03-04T14:30:15.123Z', NOW.toISOString()],
    ['2030-03-04T09:30:15+05:30', '2030-03-04T04:00:15.000Z'],
    // Sent late, by a phone that had no network.
    ['2029-12-31T23:59:59Z', '2029-12-31T23:59:59.000Z'],
  ])('%s is exact to the second', async (at, sentAt, capturedAt = sentAt) => {
    expect(await read({ at })).toMatchObject({ sentAt, capturedAt });
  });

  test('without seconds, or with zeros for them, it is kept, but does not tell two purchases apart', async () => {
    for (const at of ['2030-03-04T09:30Z', '2030-03-04T09:30:00Z', '2030-03-04T15:00:00.000+05:30'])
      expect(await read({ at }), at).toMatchObject({
        capturedAt: '2030-03-04T09:30:00.000Z',
        sentAt: null,
      });
  });

  test.each([
    ['a day alone', '2030-03-04'],
    ['no offset', '2030-03-04T09:30:15'],
    ['a day that does not exist', '2030-02-30T09:30:15Z'],
    ['an hour that does not exist', '2030-03-04T25:30:15Z'],
    ['another way to write a date', 'Mon, 04 Mar 2030 09:30:15 GMT'],
    ['a number', 1_898_847_015],
    ['more than a day ahead', '2030-03-05T12:00:01Z'],
    ['more than a year ago', '2029-03-03T11:59:59Z'],
  ])('%s is refused', async (_what, at) => {
    await expect(read({ at })).rejects.toMatchObject(REFUSED);
  });
});

describe('the body', () => {
  test.each(['', 'merchant=Shop', '{"merchant":', 'null', '[]', '"text"', '5'])(
    '%j is refused',
    async (body) => {
      await expect(readCapture(request(body), NOW)).rejects.toMatchObject(REFUSED);
      await expect(readLabel(request(body))).rejects.toMatchObject(REFUSED);
    },
  );

  test('the longest valid one fits, with every character escaped', async () => {
    const name = '\\u00e9'.repeat(200);
    const body = `{"merchant":"${name}","card":"${name}","amount":"$1,234.56","at":"2030-03-04T09:30:15.123-05:00"}`;
    expect((await readCapture(request(body), NOW)).merchant).toBe('é'.repeat(200));
  });

  test('a larger one is not read to its end', async () => {
    let chunks = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunks += 1;
        controller.enqueue(new TextEncoder().encode(' '.repeat(1024)));
      },
    });
    const endless = new Request('https://app.example.com/api/capture', {
      method: 'POST',
      body,
      duplex: 'half',
    } as RequestInit);
    await expect(readCapture(endless, NOW)).rejects.toMatchObject(REFUSED);
    expect(chunks).toBeLessThan(20);
  });
});

test('a label is one line of text with a limit', async () => {
  expect(await readLabel(request({ label: ' My\nphone ' }))).toBe('My phone');
  const longest = 'x'.repeat(MAX_TOKEN_LABEL);
  expect(await readLabel(request({ label: longest }))).toBe(longest);
  for (const label of [undefined, '', ' ', 5, `${longest}x`])
    await expect(readLabel(request({ label })), String(label)).rejects.toMatchObject(REFUSED);
});

test('no error repeats what was sent', async () => {
  const secret = 'made-up-secret';
  const bodies = [
    secret,
    `{"merchant": ${secret}`,
    { merchant: secret.repeat(50), amount: 1 },
    { merchant: secret, amount: secret },
    { merchant: secret, amount: 1, at: secret },
    { merchant: secret, amount: 1, card: [secret] },
  ];
  for (const body of bodies) {
    const error = await readCapture(request(body), NOW).catch((e: unknown) => e as Error);
    expect(error).toMatchObject(REFUSED);
    expect(JSON.stringify(error, ['message', 'cause', 'stack'])).not.toContain(secret);
  }
});
