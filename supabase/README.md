# Supabase setup for Alterity

Guest mode works without Supabase. Account creation and cloud sync stay disabled until the two public values in `js/config.js` are replaced.

## 1. Create the project and tables

1. Create a Supabase project and wait for it to finish provisioning.
2. In the project Dashboard, open **SQL Editor**, create a query, paste all of `supabase/schema.sql`, and run it. The script creates the tables and enables owner-only RLS policies.
3. In **Project Settings → API**, copy the **Project URL** and the **anon/public key**. These are the only Supabase values intended for browser code.
4. In `js/config.js`, replace:
   - `https://YOUR_PROJECT_REF.supabase.co` with the Project URL.
   - `YOUR_SUPABASE_ANON_KEY` with the anon/public key.

Do not put the `service_role` key in `js/config.js`, any HTML/JavaScript file, or Git. Never disable RLS on these tables.

## 2. Configure authentication redirects

In **Authentication → URL Configuration**:

- Set **Site URL** to the deployed site base URL.
- Add redirect URLs for the sign-in/magic-link callback and password recovery page.
- For local development, allow `http://localhost:8000/**`.
- For a GitHub Pages project site, allow `https://YOUR_GITHUB_NAME.github.io/YOUR_REPOSITORY/**`. For a custom domain, allow that domain’s HTTPS URL.

In **Authentication → Providers**, enable Email. Email/password signup, email confirmation, and password reset are handled by Supabase Auth. Google sign-in is optional; if enabled, configure its OAuth client in Supabase and Google Cloud Console first.

## 3. Deploy account deletion

The account page calls the `delete-account` Edge Function. It validates the signed-in user, checks the request origin and typed `DELETE` confirmation, then deletes that user through the Supabase Admin API. Related rows cascade through their foreign keys.

1. Install and authenticate the Supabase CLI, then link this repository to the project.
2. In the Supabase Dashboard’s Edge Function secrets, set:
   - `SUPABASE_URL`: the Project URL from Project Settings → API.
   - `SUPABASE_SERVICE_ROLE_KEY`: the project’s service-role secret from Project Settings → API. Enter it directly into the Supabase secret manager; do not paste it into source, this document, or chat.
   - `ALLOWED_ORIGINS`: comma-separated origins only, such as `http://localhost:8000,https://YOUR_GITHUB_NAME.github.io`. Do not include paths or trailing slashes.
3. From the repository root, deploy with `supabase functions deploy delete-account`.

The service-role secret is used only by the deployed Edge Function. It must never be exposed to the browser.

## 4. Guest data and syncing

The first time a guest with local data signs in, Alterity shows a confirmation dialog before uploading this browser’s data. Declining keeps the guest data local. After confirmation, the app uploads and loads the account’s rows, then syncs later changes. Each user can access only their own rows through RLS. Passwords are never stored in Alterity tables or localStorage.

If the user chooses to delete their account, cloud deletion happens first. The browser clears its local Alterity data only after the Edge Function confirms success.

## 5. Push reminders (optional)

Without this, reminders only appear while Alterity is open (on any page). With it, signed-in people get calendar reminders (events with “Remind me” on, from the Calendar or Meridian) and the daily reminder as real notifications, even with the app closed. It works best when the site is installed to the home screen; on iPhone it works **only** when installed.

1. Re-run `supabase/schema.sql`: it adds the `push_subscriptions` table with owner-only RLS, and `reminder_sends` (server-only), which stops a calendar reminder from being sent twice.
2. Generate a VAPID key pair on your own machine: `npx web-push generate-vapid-keys`.
3. Put the **public** key in `js/config.js` as `VAPID_PUBLIC_KEY`. The private key never goes in the repo.
4. In Edge Function secrets, set:
   - `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`: the pair from step 2.
   - `VAPID_SUBJECT`: a contact push services can reach, such as `mailto:you@your-domain` or your site URL.
   - `SITE_URL`: the deployed site, such as `https://YOUR_GITHUB_NAME.github.io/YOUR_REPOSITORY`.
   - `REMINDER_CRON_SECRET`: a long random string (for example, `openssl rand -hex 32`).
   - `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, as in section 3.
5. Deploy without JWT verification, since the scheduler doesn't sign in. The cron secret protects it instead: `supabase functions deploy send-reminders --no-verify-jwt`.
6. Schedule it every 5 minutes (calendar reminders then arrive within 5 minutes of their time). In Dashboard → Database → Extensions, enable `pg_cron` and `pg_net`. Save the cron secret in Vault (Dashboard → Project Settings → Vault) under the name `reminder_cron_secret`, then run:

```sql
select cron.schedule('send-reminders', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'reminder_cron_secret')),
    body := '{}'::jsonb)
$$);
```

At scale, re-run `supabase/schema.sql` too: it adds `due_event_reminders` and `due_daily_nudges`, so each run asks the database only for what's due right now instead of reading every subscription. Without them the function still works, scanning every subscription a page at a time, which gets slow past a few thousand people.

Each device gets at most one reminder per local day, in the first run at or after its chosen time (a run more than 45 minutes late is skipped). The function deletes subscriptions that a browser has dropped.

## 6. Accountability partners

Partners need only the tables and functions at the end of `schema.sql` (run the whole file again in the SQL Editor; it is safe to re-run). Nothing to deploy. What each person can reach:

- `partnerships`: only rows they are in; either partner can delete (end) it.
- `daily_status`: their own rows, plus read-only access to a partner's rows while they are partners. A row holds only the day, a 0–3 count and which areas were done.
- `cheers`: send only to a partner, one of each kind per day; read only ones they sent or received.
- `partner_invites`: not readable at all. Invites are created, checked and accepted through `create_partner_invite`, `peek_partner_invite` and `accept_partner_invite`. Codes are random, single-use and expire after 7 days. Each person can have at most 3 partners.

`node tests/rls.mjs` checks all of this against the schema.

### Cheer notifications (optional)

When push reminders are set up (section 5), partners can also get a notification the moment someone sends them 🙏 💪 or 🎉. It uses the same secrets as `send-reminders` plus `ALLOWED_ORIGINS` (section 3). Deploy it with:

```bash
supabase functions deploy notify-cheer
```

The function only sends for a cheer the signed-in sender saved in the last 5 minutes, at most once per cheer, and only to their partner's own devices. Until it is deployed, cheers still show on the Partners card.

### Groups and shared prayer requests

Also in `schema.sql`; re-run it, nothing to deploy. A group has up to 40 members and each person can be in 3. Join codes are 12 characters, and each account can try 20 codes an hour. Reports from the “Report” buttons go to `content_reports`; read them in the Table Editor (the app itself cannot read them).

- `groups`, `group_members`: readable only by members. People join only through `peek_group` and `join_group` with an 8-character code; leaders can rename, reset the code with `new_group_code`, remove members or end the group.
- `group_today`: a count of members who finished their Daily Three on a day. Members never read each other's `daily_status` rows.
- `shared_prayers`: the owner plus their partners (`group_id` null) or that group's members. At most 10 open requests per person; the text can't be edited after sharing.
- `prayer_support`: "Praying" taps, only on requests you can see and not your own.

## 7. Free AI: Groq

Meridian's AI replies and "Improve with AI" flashcards run in the `nadir-coach` function, along with every other AI tool. It picks a service by which secrets are set (Edge Functions → Secrets):

| Secret | Used for | Notes |
|---|---|---|
| `GROQ_API_KEY` | Chat, study tools, plans and photos | Free at console.groq.com (the account holder must be 18 or older). Turn on **Zero Data Retention** under Data Controls; the privacy page says it is on. |
| `ANTHROPIC_API_KEY` | Optional paid fallback, and the only reader of PDFs | Used when Groq is missing or fails. Without it, the app asks for a photo instead of a PDF. |
| `GROQ_MODEL` | Optional | Defaults to `openai/gpt-oss-120b`. If replies fail with a model error, set it to a current model from Groq's models page. |
| `GROQ_VISION_MODEL` | Optional | The Groq model that reads photos sent in the coach chat. If photos fail, set it to a model that Groq’s vision docs (console.groq.com/docs/vision) list as taking images. Without a working one, photos go to Claude if `ANTHROPIC_API_KEY` is set. |

**Don't use Gemini.** Older versions of this function sent study text to it. Its API terms rule out apps that people under 18 are likely to use. The key was deleted and the current function deployed on December 28, 2026. In Supabase the function is one line that imports `index.ts` from this repository at a fixed commit: after changing `index.ts`, put the new commit's code in that line and deploy.

After setting secrets, redeploy: `npx --yes supabase functions deploy nadir-coach`. When a daily free limit runs out, chat falls back to the built-in coach and flashcards to automatic cards, so nothing breaks.

## 8. Calendar link for Google and Apple Calendar (optional)

The Calendar page’s **⋯ → Show in Google or Apple Calendar** gives each signed-in person a private link that those
apps subscribe to. It is one way: events made in Alterity show up there; changes made there don’t come back.

1. Run `supabase/schema.sql` again (it adds the `calendar_feeds` table and two functions; running it twice is safe).
2. Deploy the function without JWT verification, because calendar apps can’t sign in (the long random code in the link
   is what protects it): `supabase functions deploy calendar-feed --no-verify-jwt`.
   In the dashboard instead: **Edge Functions → Deploy a new function → Via editor**, name it `calendar-feed`, paste
   `supabase/functions/calendar-feed/index.ts`, deploy, then open its **Details** and turn **Verify JWT** off.
   It needs no secrets: `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are already there for every function.
3. Check it: open `https://YOUR_PROJECT_REF.supabase.co/functions/v1/calendar-feed?t=test`. It should say
   “This calendar link isn’t right”. That means it is running.
