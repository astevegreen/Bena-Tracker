# Put it online

This takes you from nothing to your own running copy, once. You need two free accounts: a Google account for Firebase,
which holds the household's data and does the sign-in, and a Cloudflare account, which serves the app and runs the
Worker. Set aside an hour.

**It costs nothing.** Firebase's Spark plan and Cloudflare's Free plan are enough, and neither asks for a payment
card. If a page offers an upgrade, you don't need it. Without one, a limit stops a feature for the day instead of
costing money.

**Nothing you type here belongs in the repo.** The project's ID, the keys and the addresses of your household stay in
the two consoles. Don't paste a key into a chat, an issue or a commit.

Below, `<project>` stands for your Firebase project ID and `<app host>` for the address Cloudflare gives you, such as
`bena-tracker.something.workers.dev`, without `https://`. The commands run in this folder, after `pnpm install`. Menu
names are from December 2026, and both consoles move things now and then.

## 1. Firebase: the project

1. Open <https://console.firebase.google.com> and choose to create a project.
2. Give it any name. Under the name is the **project ID**. Edit it now if you want to, because it can never change.
   Write it down: it is `<project>`.
3. Google Analytics isn't needed: turn it off.
4. On the project's overview page, add an app and pick **Web** (`</>`). Give it any name. If there is a box for
   Firebase Hosting, tick it. Skip the code it shows: the app fetches that itself.

## 2. Firebase: sign-in with Google

1. Open **Security > Authentication** and choose **Get started**.
2. Under **Sign-in method**, pick **Google**, enable it, choose a support email and save.

Anyone with a Google account can now get as far as signing in, and sees nothing: the allowlist in step 4 decides who
gets in.

## 3. Firebase: the database and its rules

1. Open **Databases & Storage > Firestore** and choose **Create database**.
2. Take the **Standard** edition and leave the database ID at **(default)**. The app looks for that name, and the free
   amount counts for the first database only.
3. Pick the location closest to you. It can't change later.
4. Choose **Production mode**, which starts with everything closed.
5. Upload the rules from this repo. The first command opens the browser to sign in:

   ```powershell
   pnpm exec firebase login
   ```

   ```powershell
   pnpm exec firebase deploy --only firestore:rules --project <project>
   ```

   Run the second one again whenever `firestore.rules` changes. It replaces what is in the console, so never edit the
   rules there.

## 4. Firebase: who may sign in

The allowlist is a collection that only you can write, in the console. In **Firestore**, on the **Data** tab, start a
collection named `allowlist`. Add one document for each person:

- **Document ID:** their Google address, all in lower case, such as `ana@example.com`.
- **Field** `householdId`, type string: a short ID, the same one for everybody in the household, such as `home`.
- **Field** `memberId`, type string: an ID of their own, such as `ana`. For someone who is already on the **People**
  list in the app's settings, use the ID that the question mark there shows: another one would add them a second time.

Both IDs hold only letters, digits, `-` and `_`. Don't change them later: the data hangs on them.

To remove someone, delete their document. The Worker notices within a minute. Once the app is online, wait that
minute and then delete what their phone capture left in the database, with their two IDs in place of `home` and `ana`.
Their tokens go first, so that their phone can't send in between:

```powershell
pnpm exec wrangler d1 execute bena-tracker --remote --command "DELETE FROM capture_tokens WHERE household_id = 'home' AND member_id = 'ana'; DELETE FROM captures WHERE household_id = 'home' AND member_id = 'ana';"
```

**Never give a former member's ID to someone else.** Records are kept by that ID, so the new person would get whatever
the old one left.

## 5. Google Cloud: a key that can only read

The Worker reads the household once a day, for reminders, the calendar and history. It gets an account of its own that
can read and can't write.

1. Open <https://console.cloud.google.com/iam-admin/serviceaccounts> and pick your Firebase project at the top.
2. Choose **Create service account**, name it `worker-reader` and choose **Create and continue**.
3. Give it the role **Cloud Datastore Viewer** (`roles/datastore.viewer`) and **no other**. This role is the only
   thing that keeps the key from writing: Google has no read-only kind of access token for Firestore. Choose **Done**.
4. Check it: open <https://console.cloud.google.com/iam-admin/iam> and find the line that starts with `worker-reader@`.
   Its **Role** column must say Cloud Datastore Viewer and nothing else. If it shows more, such as Editor or Owner,
   choose the pencil on that line, delete the others and save.
5. Go back to the service accounts, open the new account, then **Keys > Add key > Create new key > JSON**. A file downloads, once. Leave it in your
   downloads folder, outside this repo: step 7 uses it and then deletes it.

If Google says that key creation is disabled, the project belongs to an organization that blocks it
(`iam.disableServiceAccountKeyCreation`). Its administrator can allow it for this project, or you can create the
Firebase project under a personal account.

Don't use the account named `firebase-adminsdk` that is already there: its key can write and delete everything.

## 6. Cloudflare: the first deployment

1. Make an account at <https://dash.cloudflare.com/sign-up>, on the Free plan, and confirm the email address.
2. Sign in on this computer, which opens the browser:

   ```powershell
   pnpm exec wrangler login
   ```

3. Build the app, then upload it. The upload creates the Worker, its database and its daily run. If it asks you to
   register a `workers.dev` subdomain, say yes and pick a name: it becomes part of the app's public address, so don't
   use your own name.

   ```powershell
   pnpm build
   ```

   ```powershell
   pnpm exec wrangler deploy
   ```

4. It prints the app's address. Write down the part after `https://`: it is `<app host>`.
5. If it offered to save the database's ID in `wrangler.jsonc`, or did, take that back. Later uploads find the database
   by its name, and the ID is yours alone:

   ```powershell
   git restore wrangler.jsonc
   ```

6. Create the tables. It asks before it changes anything. "No migrations to apply" is fine too:

   ```powershell
   pnpm exec wrangler d1 migrations apply bena-tracker --remote
   ```

The app opens at its address now. Everything that needs a key still says that it is not set up.

## 7. Cloudflare: the secrets

Each command stores one secret and puts it in use at once. Nobody can read a secret back, you included.

1. The project ID. Type it when asked:

   ```powershell
   pnpm exec wrangler secret put FIREBASE_PROJECT_ID
   ```

2. The key from step 5. Put the file's real path in:

   ```powershell
   Get-Content -Raw "$HOME\Downloads\<the key file>.json" | pnpm exec wrangler secret put GOOGLE_SERVICE_ACCOUNT
   ```

   On macOS or Linux: `pnpm exec wrangler secret put GOOGLE_SERVICE_ACCOUNT < ~/Downloads/<the key file>.json`

   Then delete the file, and empty the recycle bin. If you ever need it again, make a new key and delete the old one
   on the same page.

3. The pair of keys for push notifications. This makes them and stores both, without showing them:

   ```powershell
   node -e "const k=crypto.generateKeyPairSync('ec',{namedCurve:'P-256'}).privateKey.export({format:'jwk'}),b=(s)=>Buffer.from(s,'base64url');console.log(JSON.stringify({VAPID_PUBLIC_KEY:Buffer.concat([Buffer.of(4),b(k.x),b(k.y)]).toString('base64url'),VAPID_PRIVATE_KEY:k.d}))" | pnpm exec wrangler secret bulk
   ```

   Do it once. A new pair silences every device until it turns notifications on again.

4. A way for the push services to reach you if something goes wrong: `mailto:` and an address, or the `https://` address
   of a page. Google, Apple, Mozilla or Microsoft see it, and nobody else does:

   ```powershell
   pnpm exec wrangler secret put VAPID_SUBJECT
   ```

5. Only for the features that use Gemini: a key from <https://aistudio.google.com/apikey>, made in a project without
   billing so that it can't cost anything. It lets the app understand a purchase typed in your own words, and find the
   card protections that a situation is about. On the free tier, Google may use what is sent to improve its products,
   and people may read it. Google's terms don't allow the free tier for an app offered to people in the European
   Economic Area, Switzerland or the United Kingdom, so leave this key out there.

   ```powershell
   pnpm exec wrangler secret put GEMINI_API_KEY
   ```

   **Optional, and can cost money:** restaurant ideas from Google Search need a second key, because Google only offers
   that to projects with billing. Without it, everything else works. Make it in a project of its own, never in the one
   of the key above, or the free features start to cost money too.

   - Prices on 1 January 2027 (<https://aistudio.google.com/docs/pricing>): 5,000 searches a month are free, then $14
     for 1,000. The model costs $0.30 for a million tokens in and $2.50 for a million out.
   - The app allows 4 questions a day for each member and 8 for everyone together. If all are used all month, that
     comes to about $1.35, as long as Google makes no more than 20 searches for a question. Google sets no limit to
     those, so the next two are worth doing.
   - Set a monthly spend cap for the project at <https://aistudio.google.com/spend>, and a budget alert at
     <https://console.cloud.google.com/billing/budgets>. An alert only tells you; a cap can take ten minutes to work.
   - Lower the project's own quota too, to about 20 requests a day for the model `gemini-3.5-flash-lite`:
     <https://console.cloud.google.com/apis/api/generativelanguage.googleapis.com/quotas>.

   ```powershell
   pnpm exec wrangler secret put GEMINI_SEARCH_API_KEY
   ```

## 8. Connect the two

The sign-in pages are served from the app's own address, because browsers block them when they come from another one.
Google has to know that address.

1. In Firebase, open **Authentication > Settings > Authorized domains** and add `<app host>`.
2. Open <https://console.cloud.google.com/auth/clients>, pick the project, and open the client of type **Web
   application** that Firebase made. Under **Authorized redirect URIs**, add this and save:

   ```text
   https://<app host>/__/auth/handler
   ```

   Google says that it can take from five minutes to a few hours to work.

3. Open `https://<project>.firebaseapp.com/__/firebase/init.json` in the browser. Usually it shows a few lines with
   your project ID. Nothing in them is secret.

   If it says "Not Found", Firebase hasn't published its settings yet, and one upload of an empty page makes it do so.
   Use an empty folder somewhere else, not this repo. Create `public\index.html` in it with the word `Empty`, and
   `firebase.json` with `{ "hosting": { "public": "public" } }`. Then run this in this repo's folder, with the other
   folder's path:

   ```powershell
   pnpm exec firebase deploy --only hosting --project <project> --config "<the other folder>\firebase.json"
   ```

If the app ever moves to another address, such as your own domain, do 1 and 2 again for it.

## 9. Check that it works

1. `https://<app host>/__/firebase/init.json` shows the same lines as in step 8.
2. `https://<app host>/__/auth/handler` opens a page from Firebase and not the app. It may complain that something is
   missing, which is right, since no sign-in is going on.
3. Open the app and sign in with an address on the allowlist. The first person in also creates the household, with the
   time zone of their device. Then sign out and try an address that isn't on the list: it must be turned away.
   Sign in once on a phone too, from its Home Screen if you install the app there: a computer opens Google in a window,
   a phone in the page itself, so one can work while the other doesn't.
4. `pnpm exec wrangler secret list` names every secret from step 7 that you wanted.
5. The next day, open the Worker in Cloudflare's dashboard. **Settings > Trigger events > View events** should list
   the daily run at 09:00 UTC, without an error. That shows only that the schedule works: a job whose secret is missing or
   malformed is skipped, which counts as a success. In the Worker's logs, "GOOGLE_SERVICE_ACCOUNT is not a usable
   service account key" means that the key from step 5 was cut off on its way: do step 7.2 again.

## After the first daily runs: is the Free plan enough?

The daily run is the one part that comes close to a limit of the Free plan, which gives it 10 ms of computing. Look
after the first run, again after a Monday and a Thursday, when a weekly job joins it, and once more when there is a
year of data:

1. In Cloudflare's dashboard, open the Worker and then **Metrics**. Set the time range to the hour after 09:00 UTC, so
   that little else is in it. The **CPU time** panel shows the computing in milliseconds: its P99 line is close to the
   longest run.
2. A run that was cut off counts as **Exceeded CPU limit** in the **Errors by outcome** panel on the same page. The
   jobs that were still to come are lost for that day, and the next run does them again. A weekly one waits for its
   next week.

Once in a while is nothing to worry about. If it happens most days, don't pay for a bigger plan yet: the first remedy
is to have the Worker read fewer events of the ledger, which takes most of the time. Please report it, with the CPU
time you see.

## When something is off

| What you see                                          | What it means                                                                                                 |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| "… is not set up on this deployment"                  | The secret for it is missing or malformed. `pnpm exec wrangler secret list` shows the names                   |
| `redirect_uri_mismatch` from Google                   | Step 8.2: the address has a typo, or the change hasn't reached all of Google yet                              |
| `auth/unauthorized-domain`                            | Step 8.1                                                                                                      |
| "… isn’t invited", though you added the address       | Step 4: the document's ID isn't the address in lower case, or a field has another name or type                |
| The Worker's log says `Firestore answered 403`        | Steps 5.3 and 5.4: the role is missing. A change to roles takes some minutes                                  |
| The Worker's log says `Firestore answered 404`        | Step 3: there is no database named `(default)`, or the project ID is another project's                        |
| The Worker's log says `Firestore answered 429`        | The free reads of the day are used up. They come back at midnight Pacific time                                |
| "Exceeded CPU limit" in the Worker's metrics          | A run took more computing than the Free plan gives: see the section above                                     |
| "Signing in isn’t set up on this copy of the app yet" | Step 7.1: `FIREBASE_PROJECT_ID` is missing. On `localhost` it is always so: only the Worker knows the project |

Live logs, in this folder:

```powershell
pnpm exec wrangler tail
```

## Later updates

After you pull a new version:

```powershell
pnpm install
```

```powershell
pnpm build
```

```powershell
pnpm exec wrangler d1 migrations apply bena-tracker --remote
```

```powershell
pnpm exec wrangler deploy
```

```powershell
pnpm exec firebase deploy --only firestore:rules --project <project>
```

Secrets and data stay as they are.
