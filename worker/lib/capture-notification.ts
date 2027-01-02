// A purchase in the words of a phone's notification, sent as plain text: its title on the first line, its text below.
// Banks word these as they like, so this is a best guess, and a member confirms what it finds. When in doubt about
// the shop it still takes the purchase, since a wrong name is seen in the inbox and a dropped purchase isn't.

export interface NotificationParts {
  merchant: string;
  /** Still as written, such as `1,234.56`. */
  amount: string;
  card: string | null;
}

/** Money that didn't leave, in the words that banks often use. */
const NO_PURCHASE =
  /\b(?:refund(?:s|ed)?|declined|denied|reversed|reversal|failed|cancell?ed|credit of|payment (?:of \S{1,20} )?(?:was |has been )?received)\b/i;

/** A whole number with its separators. The limit keeps the check below it cheap. */
const NUMBER = /(?<![\d.,])\d[\d.,]{0,24}(?![\d.,])/g;
const OTHER = 'CAD|AUD|NZD|MXN|SGD|HKD|EUR|GBP|JPY|CHF|INR';
/** What stands before a number that is money: `$`, `US$`, `USD`, `CAD $`, `-$`. */
const BEFORE = new RegExp(
  `(?:(?<letters>\\p{L}+)|\\b(?<code>USD|${OTHER})\\s)?(?<sign>[$€£¥₹])\\s?(?<minus>[-−])?$|\\b(?<alone>USD|${OTHER})\\s?$`,
  'iu',
);
const AFTER = new RegExp(`^\\s?(?<code>USD|${OTHER}|[€£¥₹])(?<next>\\s?\\d)?(?!\\p{L})`, 'iu');
/** A minus that belongs to the amount. One with a space on both sides only parts it from the words before. */
const MINUS = /(?:[-−]|^[-−]\s)$/;

interface Money {
  amount: string;
  /** In US dollars, and not a refund. */
  spent: boolean;
}

/** The first money in a text, whatever its currency: what follows, such as a balance, must never stand in for it. */
function firstMoney(text: string): Money | null {
  for (const match of text.matchAll(NUMBER)) {
    const end = match.index + match[0].length;
    const amount = match[0].replace(/[.,]{1,25}$/, '');
    // A date, such as `USD 03/04`.
    if (text[end] === '/') continue;
    const lead = text.slice(Math.max(0, match.index - 12), match.index);
    const before = BEFORE.exec(lead);
    const after = AFTER.exec(text.slice(end, end + 6));
    // `1234 USD 12.50` is a card and then an amount, unless the first has cents.
    const trailing =
      after?.groups?.next && !/[.,]\d{2}$/.test(amount) ? undefined : after?.groups?.code;
    if (!before && !trailing) continue;
    const { letters, code, sign = '$', minus, alone } = before?.groups ?? {};
    const currencies = [
      letters === undefined || /^us$/i.test(letters) ? 'USD' : letters,
      code,
      alone,
    ];
    // After an amount that has its sign, a code still says whose dollar it is.
    currencies.push(trailing);
    return {
      amount,
      spent:
        sign === '$' &&
        currencies.every((c) => c === undefined || c.toUpperCase() === 'USD') &&
        !minus &&
        !MINUS.test(before ? lead.slice(0, before.index) : lead),
    };
  }
  return null;
}

/** The shop, up to the words or the punctuation that end it. A time of day (`at 1:20 PM`) is no shop. */
const SHOP =
  /\b(?:at|(?:transaction|purchase|charge|payment) (?:with|to))\s+(?!\d{1,2}:\d{2})(\S.{0,199}?)(?=\s+(?:on|using|with|was|were|has|is|from|via|ending)\b|\s+for\s+(?:USD|US\$|\$)|\s+[-–—(]|(?<!\b(?:St|Mt|Ft|Dr|Mr|Mrs|Ms))\.(?:\s|$)|[,:;!?](?:\s|$)|\s*(?:US)?\$|\s*$)/iu;

/** The last digits of the card, as `•• 1234` or `ending in 1234`. */
const CARD = /(?:(?<![•·∙*])[•·∙*]{2,20}|\bending(?: in| with)?)\s?(\d{4,5})(?!\d)/iu;

/** More than a notification shows, and little enough for the patterns above to stay fast. */
const MAX_TEXT = 1000;

/** One line, cut between two words, since half an amount would be another amount. */
function oneLine(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > MAX_TEXT
    ? line
        .slice(0, MAX_TEXT + 1)
        .replace(/\S*$/, '')
        .trim()
    : line;
}

/** What it says was bought, or `null` when it names no purchase in dollars. */
export function readNotification(body: string): NotificationParts | null {
  const end = body.search(/[\r\n]/);
  const title = oneLine(end < 0 ? '' : body.slice(0, end));
  const text = oneLine(end < 0 ? body : body.slice(end));
  if (NO_PURCHASE.test(title) || NO_PURCHASE.test(text)) return null;

  const inTitle = firstMoney(title);
  const shopInTitle = inTitle ? SHOP.exec(title)?.[1] : undefined;
  // A title that says it all comes first. Any other amount in it may be part of a shop's name (`$5 Pizza`).
  const money = shopInTitle ? inTitle : (firstMoney(text) ?? inTitle);
  if (!money?.spent) return null;

  const merchant =
    shopInTitle ??
    SHOP.exec(text)?.[1] ??
    // A wallet's title is the shop and nothing else.
    (money === inTitle ? text || title : title || text);
  const digits = CARD.exec(text)?.[1] ?? CARD.exec(title)?.[1];
  return { merchant, amount: money.amount, card: digits ? `•• ${digits}` : null };
}
