# FridgeWise – Epic 1: Account Access

A working React app for Epic 1 (F01–F05), built on the stack from the product backlog:

| Part | Choice | Why |
|---|---|---|
| Frontend | React 18 + Vite, React Router | Backlog says React.js on Vercel. Vite is the fastest React setup. |
| Auth | Firebase Authentication (email/password + Google) | Backlog says Firebase. Handles password hashing, sessions, reset emails and rate limiting for you. |
| Database | Cloud Firestore (`users/{uid}` profiles) | Backlog says Firestore. Works offline with the on-device cache. |
| Security | Firestore security rules (`firestore.rules`) | Users can only read and write their own profile. Nobody can make themselves admin. |
| Offline | Auth session in IndexedDB + Firestore local cache + PWA service worker | F02: stay signed in, including offline. |
| Hosting | Vercel (`vercel.json` included) | From the backlog. |
| Reset codes | Vercel serverless functions (`api/otp/`) + Firebase Admin SDK + any SMTP sender | Firebase has no email OTP. Vercel functions are free, unlike Cloud Functions. |

Everything runs on Firebase's **free Spark plan** and Vercel's free Hobby plan. No Cloud Functions are needed for Epic 1.

## What each feature does

- **F01 Sign up:** name, email and password, or Google. Password rules: 8+ characters, a letter and a number, with live checks. A profile is saved in `users/{uid}`.
- **Confirm email (sign-up code):** email-and-password accounts get a 6-digit code by email and must enter it on `/verify-email` before using the app. `api/otp/email.js` sends and checks it with the user's ID token, then marks the account verified in Firebase Auth. Google accounts are already verified and skip this. Both code emails (sign-up and reset) use the same design in `api/_lib/emailTemplate.js`; edit `TEAM` there to change the names in the footer. Previews: `email-previews/` in the repo root.
- **F02 Sign in and stay signed in:** email/password or Google. The session survives reloads, restarts and going offline (an offline bar shows). Wrong details get one message that never says which field was wrong, so it doesn't reveal whether an email has an account.
- **F03 Forgot password:** emails a **6-digit code**. Enter it on the "Check your email" screen, then **Set a new password**, then **Password updated**. How it's kept safe:
  - The screen and the server reply are the same whether or not the email has an account.
  - Only HMAC hashes of codes are stored (`passwordResetOtps`, server-only; rules block all clients).
  - A code lasts 10 minutes, works once, and allows 5 wrong tries. Each email can get one code a minute and 5 an hour.
  - A correct code is swapped for a one-time token valid for 10 minutes, which sets the password. Then all the account's other sessions are signed out.
- **F04 Change password:** you confirm your current password first (Firebase requires a recent sign-in). New and confirm must match, and the new one can't be the current one. Google-only accounts see the Google screen and can **add a password**.
- **F05 Onboarding:** after sign up, three steps. 1) Create a shared kitchen, create a home kitchen, or join one (the choice is saved; kitchens themselves are Epic 2). 2) Explains reminders **before** asking for notification permission, with iPhone home-screen guidance. 3) Optional vegetarian, halal and allergen preferences. These can be edited later in Settings › Preferences.

## Run it locally (no Firebase project needed)

Needs Node 18+. Java 11+ is needed only for the Firestore emulator.

```bash
npm install
npm run emulators        # terminal 1: Auth + Firestore emulators (UI at http://localhost:4000)
npm run dev:emu          # terminal 2: app at http://localhost:5173
```

No Java? Run the Auth emulator only. Firestore is then replaced by an in-browser stand-in:

```bash
npm run emulators:auth   # terminal 1
npm run dev:emu:nojava   # terminal 2
```

In emulator mode, reset codes aren't emailed. They're printed in the terminal running the app: `[otp] dev mode, not emailed. Code for ...`. To get real emails while testing locally, put the `SMTP_*` values from `.env.example` in `.env.local`.

## Connect a real Firebase project

1. Create a project at console.firebase.google.com (Spark plan is fine).
2. **Authentication › Sign-in method:** enable **Email/Password** and **Google**.
3. **Authentication › Settings:** keep **Email enumeration protection** on (it's the default).
4. **Authentication › Settings › Authorized domains:** add your Vercel domain.
5. **Firestore Database:** create it, then deploy the rules: `npx firebase deploy --only firestore:rules --project <your-project-id>`
6. Add a Web app in Project settings, copy `.env.example` to `.env.local` and fill in the four `VITE_` values.
7. **Reset codes (server):**
   - **Project settings › Service accounts › Generate new private key.** Paste the JSON on one line as `FIREBASE_SERVICE_ACCOUNT`. Treat it like a password: never commit it.
   - Set `OTP_SECRET` to a long random string.
   - Set the `SMTP_*` values. With no domain, use **Gmail**: turn on 2-Step Verification, create an app password at myaccount.google.com/apppasswords, and use it as `SMTP_PASS`. **Brevo** (300 emails a day) also works without a domain. Switch to **Resend** once you have a domain; it's only an env change.
   - Optional: in Firestore, add a **TTL policy** on `passwordResetOtps` field `expireAt` so old records clean themselves up.
8. `npm run dev` locally, or deploy to Vercel with all the env vars above. Vercel turns `api/` into serverless functions automatically.

## Epic 2: Kitchens and sharing (backend)

The server side of F06–F13 is done; the screens are not built yet.

- **Server:** `POST /api/kitchens` with `{ action, ... }` and the user's Firebase ID token as `Authorization: Bearer <token>` (`api/kitchens.js`, logic in `api/_lib/kitchens.js`). One function handles every action, because Vercel's free plan allows 12 functions per project.
- **Browser:** use `src/lib/kitchens.js`. It wraps every action and has live listeners: `watchMyKitchens`, `watchKitchen`, `watchMembers`, `watchActivity`. Error codes have friendly messages in `src/auth/errors.js`.
- **Rules:** clients can only read kitchens they're a member of, and never write kitchens or members directly. Invite codes are server-only.

| Action | Who | What it does |
|---|---|---|
| `create` | anyone signed in | F06. Shared or private kitchen, Fridge/Pantry/Cupboard by default (custom spots allowed), creator is owner and it becomes the active kitchen |
| `update` | owner | Rename, change storage spots, set who can invite (`anyone` / `owner`) |
| `invite` | members (or owner only) | F08. Current 6-character code, or a new one with `renew: true` (old one stops working). 7-day expiry, 5 new codes an hour. Shared kitchens only |
| `revokeInvite` | same | Turns the current code off |
| `preview` / `join` | anyone signed in | F09. "Is this the right kitchen?" then join. 5 wrong codes in a row = 10-minute wait |
| `leave` | any member | F11. Their personal items are deleted, shared items stay. Owner must hand over first if others remain. Last member out deletes the kitchen |
| `removeMember` | owner | F11. Same item handling as leaving |
| `transfer` | owner | New owner; `andLeave: true` for "Make Ali owner and leave" |

Membership events (created, joined, left, removed, owner changed) are written to the activity feed (F13) by the server. Item events are written by members from Epic 3 on. Items live in `kitchens/{id}/items` with `ownerId` and `shared` (true/false), which leaving relies on.

Test it end to end (app running with `npm run dev`, latest `firestore.rules` published): `npm run test:kitchens`. It creates throwaway users and deletes everything afterwards.

Kitchens need Firestore, so they don't work in `dev:emu:nojava` mode. Use the real project, or the Firestore emulator (Java 11+).

## Epic 3: Inventory and quick entry

Screens built from the `epic3-inventory-quick-entry` mockups: Home inventory (`/kitchen`), Add item with search (`/kitchen/add`), Quick-add (`/kitchen/add/quick`), Item form (`/kitchen/item/new`, `/kitchen/item/:id/edit`), Item detail (`/kitchen/items/:key`) and Recently removed (`/kitchen/removed`). Opening the app goes straight to the kitchen (FR3.17).

- **Data:** `src/lib/items.js`. Each purchase is its own batch in `kitchens/{id}/items` (F19); the item page totals batches with the same name, spot and owner. Amounts are stored in g, ml or pieces, so 1 kg = 1000 g (F21, `src/lib/units.js`). Loose items can be tracked by level instead (F22).
- **Catalogue:** `src/lib/catalog.js` has about 90 regional staples with Urdu names for search, default spot, amount and shelf life (F17). **The shelf lives need the Product Owner's sign-off** (SRS FR4.2).
- **Taking out** (F24) removes from the batch that expires first. Every removal goes into `kitchens/{id}/removed` for 30 days so it can be restored (F25); wasted ones are the waste log for Epic 9.
- **"You often add"** (F15) and custom items (F16) are kept per person in `users/{uid}/myItems`.
- Writes are batched (not transactions), so they also queue up offline.
- `firestore.rules` validates every item field and checks the owner is a member (F27). `npm run test:kitchens` covers the item rules too.

Not in Epic 3 (later epics): low-stock thresholds and staples (done in Epic 6), and clearing removals older than 30 days from the database (they're hidden after 30 days).

## Epic 4: Expiry tracking

F30–F33 (SRS FR4.1–FR4.4). The states are worked out on the device from the local date, so they also work offline (`src/lib/expiry.js`).

- **States:** each batch is *expired*, *use soon* (inside its reminder window), *fresh* or *no date*. Items with no date are tracked as normal and never reminded about (F30).
- **Reminder windows** (SRS FR5.1): 1 day for Dairy & eggs, Meat & fish and the new Leftovers category; 7 days for long-life food (grains, lentils, flour, spices, oils, sauces, tea, snacks, frozen); 3 days for everything else. `leadDaysFor(category, overrides)` takes per-person overrides, which the Epic 5 reminder settings save under `users/{uid}.notifications.leadDays`.
- **Expired section** (F32): on the kitchen screen and the Expiry tracker. Expired batches are left out of the normal stock view, never deleted automatically, and can be marked wasted one by one or all at once (with Undo). Fresh batches of the same item stay in stock.
- **Use these soon** (F33): on Home and the kitchen screen, soonest first, following each category's window.
- **Expiry tracker** (`/kitchen/expiry`, sidebar): Expired, Use these soon, Later and No date, plus the window for each category.
- **Wording** (US16): saving a past date shows a warning and the item goes straight into Expired. A passed use-by date gets safety wording; a passed best-before gets quality wording.
- **Filter by state** on the kitchen screen: Any date, Use soon, Fresh, No date.

Unit tests: `npm run test:unit` (no emulator needed).

## Epic 5: Expiry notifications

F34–F40 (SRS FR5.1–FR5.3). Web push with standard VAPID keys (works in Chrome, Edge, Firefox and Safari; on iPhone only from the Home Screen app, iOS 16.4+). It's free and needs no extra Firebase service. The rules are in `src/lib/notifications.js`, shared by the browser and the server.

- **Permission and iPhone guidance** (F34): onboarding explains first, then asks, and subscribes the device. **Settings › Reminders** (`/settings/reminders`) turns push on or off per device, explains *Share › Add to Home Screen* on iPhone and what to do if it's blocked, and has **Send a test reminder now**.
- **In-app fallback** (F34): *Today's reminders* at the top of Home and the Expiry tracker, with the same items the push would have. Works with push off, blocked or unsupported.
- **Daily summary** (F35): one a day, e.g. "3 items to use soon", at 9am by default, or evening (7pm) or a custom hour, in the person's time zone. Tapping it opens the Expiry tracker. Lead times can be changed per category (Q26), which also changes the Expiry tracker.
- **Urgent same-day alert** (F36): one alert for everything that expires today.
- **Shared items** (F37): reminders go to the person who added the item, plus members who turned on shared-item reminders for that kitchen. Not to everyone.
- **Settings** (F38): on/off for summary, urgent and low-stock, time, lead times per category, and shared reminders per kitchen. Saved under `users/{uid}.notifications` (no rules change needed).
- **Snooze, dismiss, back-off** (F39): Snooze 1 day, up to 3 times (Q30); Dismiss hides it until the date changes. Both work from the notification buttons and in the app. After 3 weeks of summaries with no app visit it switches to weekly (Q31); opening the app switches it back.
- **Low-stock alerts** (F40): only for items marked **Always keep in stock** or given a **Running low at** level on the item page (FR5.3, set up in Epic 6). They go to whoever set it, plus members who opted in to shared reminders for that kitchen.

**Server:** `api/notifications.js` (subscribe, unsubscribe, test, and the Snooze/Dismiss buttons via a signed token), `api/cron/reminders.js` (the hourly run), `api/_lib/push.js` and `api/_lib/reminders.js`. Device subscriptions are stored in `pushSubs/{id}`, which only the server can read.

**Turning it on in production:**

1. Make keys: `npx web-push generate-vapid-keys`.
2. In Vercel › Environment Variables add `VITE_VAPID_PUBLIC_KEY` and `VAPID_PUBLIC_KEY` (both the public key), `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`mailto:` plus a team email) and `CRON_SECRET` (any long random string). Redeploy.
3. In GitHub › Settings › Secrets and variables › Actions add `APP_URL` (e.g. `https://www.fridgewise.me`) and the same `CRON_SECRET`. The workflow `.github/workflows/reminders.yml` calls `/api/cron/reminders` every hour. Vercel's own cron isn't used because the free plan only allows one run a day, which would ignore people's chosen times.

Without VAPID keys nothing breaks: in-app reminders still work, and the server prints `[push] dev mode, not sent` instead of sending. For local testing, put the keys in `.env.local`.

## Epic 6: Grocery list

F41–F47 (SRS FR3.18, FR3.19, FR6.1). Screen: **Shopping List** in the sidebar (`/shopping`). The rules are in `src/lib/grocery.js` (no Firebase, unit-tested); reads and writes are in `src/lib/groceryStore.js`.

- **Shared and personal lists** (F41): one list per kitchen that every member sees (`kitchens/{id}/grocery`), and a private list per person (`users/{uid}/grocery`) that works with any kitchen or none. Entries have an optional amount, a note and a priority mark.
- **In-stock warning** (F42): adding something you already have shows the amount on hand and its date, e.g. "You already have 12 Eggs (best before 12 Dec)", with *Add anyway*. Expired batches don't count.
- **Running low** (F43, FR3.18): set per item on the item page (**Running low at**). With no level set, the default is below one piece, or below 20% of a usual pack (Q18). Shown as a *Running low* badge on the item page and counted on Home.
- **Always keep in stock** (F44, FR3.19): a staple goes on the kitchen list by itself when it runs low or is finished, once. If someone deletes it from the list, it stays off until the item is restocked. Settings are per kitchen in `kitchens/{id}/stock`.
- **Suggestions** (F45): running low, finished (used up in the last 14 days, or a finished staple) and expired items, each with the reason. One tap adds it.
- **Check off and add to the kitchen** (F46): tick things off while shopping. This works offline: the writes queue and sync later. *Add N to kitchen* puts the whole basket into the kitchen in one tap with the usual defaults (spot, unit, shelf life), then clears it from the list.
- **Cost estimate** (F47): a rough PKR range from `src/lib/prices.js` (one usual pack of each catalogue item; team estimates for the PO to review), labelled as an estimate. Items without a price are counted, not guessed.
- **Home** shows a Shopping list card with what's to buy and how much is running low.

**Rules:** `firestore.rules` adds `grocery` and `stock` under each kitchen (members only) and `users/{uid}/grocery` (owner only), with every field validated. Tests: `npx vitest run tests/rules/grocery.test.js` with the Firestore emulator running. **Publish the updated rules** to the real project before deploying (Firebase console › Firestore › Rules, or `firebase deploy --only firestore:rules`), or the lists will be refused.

## Epic 7: Offline use and sync

F48–F51 (SRS FR8.1–FR8.4). Firestore's persistent cache (`src/firebase.js`) does the heavy lifting: everything you've opened is stored on the device, and every change is applied there at once. Changes are queued in IndexedDB, survive reloads and restarts, never expire, and are retried with back-off until the server accepts or refuses them. Writes use fixed document ids, so a retry never makes a duplicate. `src/lib/sync.js` adds what the person sees:

- **Offline access** (F48): inventory, Expiry tracker, reminders and both grocery lists open and can be changed with no connection. The installed app (PWA service worker, production build) also opens offline.
- **Sync status** (F49): the kitchen bar shows *All changes synced*, *Syncing N changes…*, or *Offline · N changes saved on this device*. The offline banner shows the same count. The count survives a reload and clears once Firestore confirms the queue reached the server.
- **No hanging screens:** every write goes through `queued()`. Offline, the screen moves on as soon as the change is saved on the device. Online, it waits for the server (so errors still show in place), but for at most 4 seconds on a slow connection.
- **Expiry state offline** (F50): worked out on the device (Epic 4).
- **Conflicts** (F51): edits follow *last write wins* (SRS). Taking some out uses increments, so two people using the same item never overwrite each other. If someone saves an item while you're editing it, the form says so and offers *Load their version*. If someone removes it while you're editing, the form says your changes weren't saved. If a change you made offline is refused once you're back online (e.g. you took out an item a housemate had already removed), a *Not saved: …* notice explains why.

Unit tests: `tests/unit/sync.test.js`.

## Epic 8: Recipes

F52–F57 (SRS FR7.1–FR7.8). Screens: **Discover Recipes** (`/recipes`) and a recipe page (`/recipes/:id`). Recipes come from **TheMealDB** (free, no API key, so nothing to set up). The rules are in `src/lib/recipes.js` (no network, unit-tested); fetching and caching are in `src/lib/recipeApi.js`.

- **Suggestions** (F52, FR7.1, FR7.3): the kitchen's non-expired items are searched soonest-expiring first, and the recipes that use the most of them are checked. Five are shown at a time, with *Show 5 more ideas*. Ranking: nearest expiry first, then balanced meals, then fewest missing ingredients.
- **Diet and allergies** (F53, FR7.4): from the profile's food preferences. Allergens are a hard exclusion: a recipe with one is never shown, and its page warns if opened from favourites. Vegetarian and halal hide mismatches; ticking *Also show recipes that don't match my diet* shows them with a warning. Halal checks pork and alcohol (wine/cider vinegar are fine).
- **Sensible-nutrition rules** (F54, FR7.5): desserts are never suggested as a meal. Recipes with protein, a carbohydrate and fruit or vegetables get a *Balanced meal* badge and rank higher; others get a tip such as "Serve with rice or roti". No calorie counting. The word lists are the team's draft, for the PO to approve.
- **Missing more than half** (Q71): such recipes are hidden. Spices, oils and seasonings are listed as missing but don't count towards the half, otherwise almost every recipe would be hidden.
- **Recipe page** (F55, FR7.7): ingredients marked *have* (and which kitchen item), *missing* or *pantry basic*, the method as numbered steps, and *Add N missing ingredients* to the kitchen list or your own, with the amount and recipe in the note.
- **Caching** (F56, FR7.8): searches are cached for a day and recipes for 30 days on the device, so recipes open offline and the free API isn't asked twice. In the installed app, recipe photos are cached too.
- **Favourites** (F57, FR7.6): heart on any recipe; *Favourites* tab. Stored in `users/{uid}/favourites` (owner only, new rule; publish `firestore.rules`).

Matching recipe words to kitchen items is automatic and approximate (e.g. "Greek Yogurt" → Yoghurt), so the screens say to check ingredients for allergies.

## Check your setup

After filling in `.env.local`, run `npm run check:firebase`. It checks the browser keys, the service-account key, the OTP secret, that Authentication and Firestore are reachable, and that the email login works. It prints only OK/FIX lines, never the secrets.

## Deploy on Vercel

This app lives in the `app/` folder of the repo, so when importing the repo in Vercel set **Root Directory** to `app`. Framework preset: Vite. Add every variable from `.env.local` under Project Settings > Environment Variables, then add the Vercel domain to Firebase > Authentication > Settings > Authorized domains.

## Not getting the reset code?

Run the checker. It reads the same env files as the dev server and tells you which step is broken:

```bash
npm run check:email -- you@example.com                       # real project (.env.local)
npm run check:email -- you@example.com --mode emulator-nojava  # emulator mode
```

The screen says "code sent" even when nothing was sent, so it doesn't reveal which emails have accounts. The dev server terminal always says why:

- `[otp] dev mode, not emailed. Code for ...`: you're in emulator mode with no `SMTP_*` set. The code is right there in the terminal.
- `[otp] no account for ...`: that email has no account in the backend the server uses. Emulator accounts and real-project accounts are separate, so sign up again in the mode you're running.
- `[otp] emailed a code to ...`: it left the server. Check spam and promotions.
- `[otp] email failed: ...`: SMTP problem. For Gmail, `SMTP_PASS` must be an app password, not your normal password.

## Tests

```bash
npm run test:rules   # 11 security-rule tests against the Firestore emulator
npm run test:e2e     # end-to-end checks of every Epic 1 flow in a real browser (Playwright)
```

The end-to-end test runs against the real Firebase **Auth** emulator. It covers sign up, onboarding, staying signed in, the offline banner, sign-in errors, change password, the full reset-code flow (wrong code, unknown email, used code) and the Google account variants. It saves screenshots to `tests/e2e/screenshots/`. It needs Playwright: `npm i -D playwright && npx playwright install chromium`.

Two notes on the test setup:

- It uses a small in-memory stand-in for Firestore (`tests/e2e/fake-firestore.js`), so it can run where the Firestore emulator can't be downloaded. The security rules are tested separately against the real Firestore emulator with `npm run test:rules`.
- The real Google pop-up needs Google's servers, so the test signs a Google account in through the emulator instead (an emulator-only hook in `authService.js`). Click-test the real Google button once you've connected a real project.

## Project layout

```
api/otp/                 Vercel functions: request, verify, reset (+ emulator-only dev-outbox)
api/_lib/                OTP logic, code store, SMTP mailer, Admin SDK
src/
  firebase.js            Firebase setup, persistence, emulator switch
  auth/authService.js    Every auth action (F01–F04)
  auth/AuthProvider.jsx  Signed-in user + live profile for the whole app
  auth/errors.js         Firebase error codes -> friendly messages
  lib/profile.js         users/{uid} profile reads and writes
  lib/passwordRules.js   Password and email checks
  components/            Layouts, brand panel, sidebar, form pieces
  pages/                 Sign in/up, reset flow, change password, onboarding, settings
firestore.rules          Security rules
tests/rules/             Rules tests
tests/e2e/               End-to-end test
```

## Changes from the original UI

- **Reset uses a 6-digit code, as in the original UI.** Backlog F03 says "reset link"; the code replaces it. Firebase has no email OTP, so `api/otp/` handles it.
- The password reset screen is reachable whether or not you're signed in, so "Forgot it?" on Change password works too.
- Sidebar items for later epics are marked "Soon".
