// A purchase in the words of a phone's notification, sent as plain text: its title on the first line, its text below.
// Banks word these as they like, so this is a best guess, and a member confirms what it finds. When in doubt about
// the shop it still takes the purchase, since a wrong name is seen in the inbox and a dropped purchase isn't.

export interface NotificationParts {
  merchant: string;
  /** Still as written, such as `1,234.56`. */
  amount: string;
  card: string | null;
}

/** Money that didn't leave: no purchase, though it names a shop and an amount. */
const NO_PURCHASE = /\b(?:refund(?:ed)?|declined|denied|reversed)\b/i;

/** An amount in US dollars. A letter before the sign is another country's dollar, and a minus is a refund,
 * unless it only parts the amount from the words before it. */
const AMOUNT =
  /(?<![\p{L}\p{N}.,$−-]|^[−-]\s)(?:(?:US)?\$|USD)\s?(\d[\d.,]*)(?![\d.,]|\s?(?:CAD|AUD|NZD|MXN|SGD|HKD)\b)/iu;

/** The shop, up to the words or the punctuation that end it. A time of day (`at 1:20 PM`) is no shop. */
const SHOP =
  /\b(?:at|(?:transaction|purchase|charge|payment) (?:with|to))\s+(?!\d{1,2}:\d{2})(\S.{0,199}?)(?=\s+(?:on|using|with|was|were|has|is|from|for|via|ending)\b|\s+[-–—(]|[.,:;!?](?:\s|$)|\s*(?:US)?\$|\s*$)/iu;

/** The last digits of the card, as `•• 1234` or `ending in 1234`. */
const CARD = /(?:[•·∙*]{2,}|\bending(?: in| with)?)\s*(\d{4,5})(?!\d)/iu;

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** What it says was bought, or `null` when it names no purchase in dollars. */
export function readNotification(body: string): NotificationParts | null {
  const end = body.search(/[\r\n]/);
  const title = oneLine(end < 0 ? '' : body.slice(0, end));
  const text = oneLine(end < 0 ? body : body.slice(end));
  if (NO_PURCHASE.test(title) || NO_PURCHASE.test(text)) return null;

  const inText = AMOUNT.exec(text);
  const inTitle = AMOUNT.exec(title);
  const amount = (inText ?? inTitle)?.[1]?.replace(/[.,]+$/, '');
  if (!amount) return null;

  const merchant =
    SHOP.exec(text)?.[1] ??
    // A wallet's title is the shop and nothing else. A title with the amount in it is a sentence.
    (inTitle ? (SHOP.exec(title)?.[1] ?? text) : title || text);
  const digits = CARD.exec(text)?.[1] ?? CARD.exec(title)?.[1];
  return { merchant, amount, card: digits ? `•• ${digits}` : null };
}
