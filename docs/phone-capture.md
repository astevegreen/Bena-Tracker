# Send purchases from your phone

Your phone can send a purchase to the app as you pay. It waits in your inbox, and nothing is logged until you confirm
it. This needs your own copy of the app online ([deploy.md](deploy.md)); the demo takes nothing from a phone.

The steps below were checked against the makers' documentation in January 2027, and **none of them has been tried on a
phone**. Menu names move between versions. Where the documentation didn't settle something, it says so. If a step is
wrong, please fix it here.

## Before you start: a token

1. In the app, open **Settings > Quick capture** and find **Phone capture** on that page.
2. Give a name, such as the phone's, and choose **Make token**.
3. Copy the token into your automation at once. It is shown this once only.
4. Copy the **address to send to** from the same page.

A token can only add to your inbox: it can't read anything or log anything. Still, treat it as a password. If a phone
is lost, revoke its token on the same page.

## What the app expects

One `POST` to `https://<app host>/api/capture`:

| Header          | Value              |
| --------------- | ------------------ |
| `Authorization` | `Bearer <token>`   |
| `Content-Type`  | `application/json` |

```json
{
  "merchant": "Corner Shop",
  "amount": "$12.50",
  "card": "Blue card",
  "at": "2030-03-04T18:30:07-05:00"
}
```

- `merchant`: needed, up to 200 characters.
- `amount`: needed, in dollars and more than zero. `12.5`, `$12.50` and `1,234.56` are all read. Other currencies,
  refunds and any other words around the number are refused.
- `card`: optional. Use the card's label in the app, or the name of the product, and the app picks it for you.
- `at`: optional, the time of the purchase, with its offset from UTC (`-05:00`, or `Z`). With real seconds, a request
  that the phone sends twice is stored once. Without it, every request becomes an entry of its own.

| Answer | Meaning                                                                        |
| ------ | ------------------------------------------------------------------------------ |
| 204    | Taken. There is no body                                                        |
| 400    | Something in the body is wrong. Sending it again won't help                    |
| 401    | The token is missing, wrong or revoked                                         |
| 429    | 200 purchases from this token are waiting: confirm or dismiss some, then go on |
| 503    | Try again later                                                                |

### Or: a notification as plain text

The same address also takes a notification as it is, for Android. Send `Content-Type: text/plain`, the notification's
title on the first line and its text below:

```text
Corner Shop
$12.50 with Visa •• 1234
```

The app finds the amount, the shop and the card's last digits. It reads the two common kinds of wording: a title that
is the shop's name, and a sentence such as `You spent $12.50 at Corner Shop`. Any character is fine in it.

- It needs an amount in US dollars, with `$` or `USD`. Other currencies are refused (400), and so are refunds and
  declined payments, as far as their wording shows it.
- It is a best guess: with two amounts it takes the first, and with no clear shop it uses the title. Check both in the
  inbox before you confirm.
- To have the app pick the card, put the last digits in the card's label in the app, such as `Blue card 1234`.

To try your token from a computer, in PowerShell (then dismiss the test entry in the app):

```powershell
Invoke-RestMethod -Method Post -Uri https://<app host>/api/capture -Headers @{ Authorization = 'Bearer <token>' } -ContentType application/json -Body '{"merchant":"Test shop","amount":"1.00"}'
```

## iPhone: a Shortcuts automation

This runs when you tap your iPhone or Watch to pay with Apple Pay in a shop. It doesn't run for purchases in apps or
on websites.

1. In **Shortcuts**, open **Automation**, add a personal automation and choose **Transaction**. Some versions call it
   **Wallet**.
2. Pick the cards it should watch.
3. Set it to run without asking: **Run Immediately**, or on newer versions turn off the switch that asks to confirm
   first. Also allow it to run while the phone is locked, if your version has that setting (the shortcut's **Info >
   Privacy > Allow Running When Locked**).
4. Add **Format Date**. Format **Current Date** with a **Custom** format: `yyyy-MM-dd'T'HH:mm:ssxxx`.
5. Add **Get Contents of URL** with the address to send to, and choose **Show More**:
   - **Method:** POST
   - **Headers:** `Authorization` = `Bearer <token>`
   - **Request Body:** JSON, with four text fields:
     - `merchant`: **Shortcut Input**, its **Merchant**
     - `amount`: **Shortcut Input**, its **Amount**
     - `card`: **Shortcut Input**, its **Card or Pass**
     - `at`: the **Formatted Date** from step 4

   Use these fields, and don't write the JSON as text yourself: a quote or a line break in a shop's name would break
   it. Apple's documentation doesn't say how the fields treat such characters.

Apple's documentation doesn't list the values a transaction hands over; their names here come from people who use
them. Expect some rough edges, also reported by users: the automation can run for a declined payment (dismiss that
entry), and some cards pass no merchant or amount (then nothing is taken).

### Or: fill in the app yourself

A shortcut can also open the app with the fields filled in, ready to check and log. This address does that:

```text
https://<app host>/quick-log#merchant=Corner%20Shop&amount=12.50&card=Blue%20card
```

Put each value through **URL Encode** first, then use **Open URLs**. Everything after the `#` stays on the phone: a
browser never sends it to a server. On an iPhone the link opens in Safari, which is signed in apart from an app that
is installed on the Home Screen.

## Android: Tasker

Android has no trigger for a payment itself, so both apps below react to the **notification** that your wallet or bank
app shows. The wording differs from bank to bank, so look at a real notification first.

1. Make a profile: **Event > UI > Notification**, and choose the wallet or bank app as its owner application. Grant
   Tasker the notification access, or accessibility access, that it asks for.
2. In its task, first add a **Flash** of `%evtprm()` and make a purchase, to see which part holds what. Usually
   `%evtprm2` is the title and `%evtprm3` the text.
3. Add **HTTP Request**:
   - **Method:** POST
   - **URL:** the address to send to
   - **Headers**, one per line: `Authorization:Bearer <token>` and `Content-Type:text/plain`
   - **Body**, on two lines: `%evtprm2`, and below it `%evtprm3`

If the wording of your bank isn't read right, cut the parts out yourself and send the JSON above. Then clean the
shop's name first, since a line break, a `"` or a `\` in it breaks the JSON.

## Android: MacroDroid

1. Add the trigger **Notification** (Notification Received), choose the wallet or bank app, and grant the notification
   access. Android 15 and later may hide the text of some notifications from other apps.
2. Add the action **HTTP Request**:
   - **Settings:** POST, and the address to send to
   - **Header Params:** `Authorization` = `Bearer <token>`
   - **Content Body:** `text/plain`, and on two lines `{not_title}`, and below it `{notification}`
