# Honest review: 8 roles

December 2026. Measured on a 390×844 phone viewport with Playwright, not guessed. "Fixed" means fixed in this change; everything else is still true.

## 1. First-time visitor (arrived from a shared link)

- **Won't use it:** the link preview was blank: no image, no favicon, nothing in the tab but a generic globe. A blank preview looks like spam, and most people never click. **Fixed:** an icon, a share image, and Open Graph and Twitter tags on every page.
- **Was a problem:** the old name, "Lassitude", means tiredness and lack of energy. **Fixed:** renamed to Alterity, December 2026.
- **Would use it:** no sign-up wall, free, and Home shows four things to check off right away.

## 2. Busy everyday user (parent, student, works full time)

- **Won't use it:** it's a website, not an app. There was no way to put it on the home screen, and with no connection it simply failed. Habit apps live on the home screen; a bookmark gets forgotten. **Fixed:** it's installable (Settings → Data has an Install button; iPhone gets Add to Home Screen instructions), and pages you've visited open offline.
- **Won't use it:** reminders only fire while a tab is open. Every competitor sends real push notifications. The settings copy is honest about this, but it's still a real reason people drift away. **Fixed (December 2026):** signed-in people who allow notifications get web push (`supabase/functions/send-reminders`, which has to be deployed with its keys), and any reminder can go into the phone’s own calendar.
- **Would use it:** check-offs take one tap, you can log yesterday, and missing a day doesn't shame you.

## 3. Fitness enthusiast

- **Won't use it:** the Workouts page was **49.8 phone screens long, with 4,402 words and 211 buttons**. The exercise library rendered all 163 exercises at once, 35,000 pixels of them. Nobody scrolls that. **Fixed:** the library shows 12 at a time with "Show more", filters reset that count, and a "Jump to" bar links the six sections. The page is now 11.9 screens.
- **Won't use it:** no charts of lifts over time and no plate calculator. Strong and Hevy users will notice. Not fixed.
- **Would use it:** the coach understands a pasted plan with sections (fixed last round), and offers guided sets, rest timers and personal records.

## 4. Product manager

- **The biggest reason people won't stay:** it tries to be six apps at once: a habit tracker, Bible reading plans, a workout logger, a Pomodoro timer, a calendar, and notes with flashcards. Each one is a lighter version of an app people already use. "Faith + fitness + focus in one place" is a real niche, but the pages don't sell that combination; they read as separate tools. Pick the hero: the daily check-in that spans all three. Market that, and treat the rest as supporting features.
- No analytics at all. That's good for privacy, but you can't tell which features anyone uses, so you're deciding blind. If you add any, use something privacy-respecting and say so on the privacy page.
- Not fixed in code; this is a strategy call.

## 5. UX/UI designer

- Visual quality is good: one consistent dark-and-gold look, readable type, themes, and zero axe accessibility violations.
- **Problem:** pages are long, stacked lists of cards. Even Home is 4.2 screens with 31–33 buttons. Everything has equal weight, so nothing stands out. The Workouts jump bar helps there; other pages still need ruthless cutting.
- **Problem:** the hero box on every page repeats a disclaimer before the content starts. On phones, that pushes the useful part below the fold. Not fixed.

## 6. Front-end performance engineer

- **Good:** no framework, no build step, under 1 s to network idle locally, and fonts are self-hosted.
- **Problem:** 38 requests per page, because ES modules aren't bundled. HTTP/2 hides this on fast connections; on a slow 3G connection it adds up.
- **Problem:** one 100 KB CSS file loads on every page whether it's needed or not.
- **Fixed:** the service worker is network-first. Online, it always loads fresh code, so deploys never get stuck in a cache. Offline, it falls back to the copy cached on your last visit.

## 7. Security and privacy reviewer

- **Good:** strict CSP, Supabase JS bundled into the site instead of loaded from a CDN, row-level security in the schema, no trackers, an account deletion flow, and honest privacy copy.
- **Risk:** for guests, data lives only in localStorage. Clear the browser, switch phones, or let Safari evict storage for a site you haven't opened in about 7 days, and every streak is gone. Nothing warned people about this. **Fixed:** after 3 days of logging, Home shows a "Back up or sync" reminder. It's hidden for signed-in accounts, quiet for 30 days after an export, and snoozes for 14 days on "Not now".
- **Still open:** there is no contact email; privacy requests are self-serve (export, edit, delete) or go through the anonymous Report a problem form. The legal pages need a lawyer’s review before you collect real users’ data.
- The Supabase anon key in `js/config.js` is meant to be public. That's fine *only* while row-level security stays on for every table.

## 8. SEO / growth marketer

- **Problem:** there was no robots.txt and no share metadata, and the login and account pages were indexable. **Fixed:** robots.txt is added, and the 404, login and account pages are now `noindex`.
- **Problem:** there are no landing pages and no content that ranks. People search "Christian habit tracker" or "Bible reading plan app"; nothing here targets those searches, and the home page is the app itself rather than a pitch.
- **Problem:** nothing to share. There's no referral and no "invite a friend to keep you accountable", and accountability partners are the most requested feature in faith and fitness apps (see research.md).
- **To do:** og:image and the sitemap need the live domain. Make `og:image` an absolute URL (`https://your-domain/icons/og-image.jpg`) once the domain is known; some services (Facebook, Discord) ignore relative paths.

## Bottom line

People would use Alterity because it's free, private, needs no account, and is the only one combining faith, fitness and focus. People won't stay because:

1. It does too many things at a shallow depth.
2. Without real push reminders, nothing brings them back.
3. Guest data can vanish.

This change fixes what code alone can fix: installability, offline use, data-loss warnings, the 50-screen Workouts page, and blank share previews. The rest is product decisions: focus, the name, accountability partners, and real push notifications.
