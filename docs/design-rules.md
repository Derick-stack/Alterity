# Design rules

What Apple, Google, Microsoft, GitHub, Duolingo and the research on interfaces say, and what Alterity does about it.
Looked up in December 2026; links are at the end. `tests/e2e/uxlaws.cjs` and `tests/e2e/opening.cjs` check these rules on
every page, on a phone, on a computer and for someone brand new, so a change that breaks one fails the tests.
`tests/e2e/chat.cjs` and `tests/e2e/cards.cjs` do the same for Meridian’s chat.

| Rule | Where it comes from | What Alterity does |
| --- | --- | --- |
| **One main button at a time** | Apple: one or two prominent buttons in a view. The Von Restorff effect: what looks different is what gets noticed. Google: in its tests people found the key button up to four times faster when it stood out. | Gold means “this one next”: one on the first screen, never more than two in any screenful. What you’ve chosen (tabs, options) is tinted, not gold. The button of a one-line box turns gold once there’s something to send. |
| **What matters most comes first** | Apple’s layout guide; the serial position effect. | Today starts with the next of your three. Workouts starts with today’s workout and a big Start. Habits and Goals show your list before the form for a new one. News waits below your habits. |
| **Fewer choices at once** | Hick’s law; Miller’s law; Apple’s “progressive disclosure”. | Sounds, height and weight, a goal’s number and date, the whole training week and the year’s smaller numbers each wait behind one line that says what’s inside. |
| **Easy to hit** | Fitts’s law; Apple: 44 × 44 points; WCAG 2.2 target size. | At least 44 px on a touch screen. Small links answer further out than they look, a whole settings row flips its switch, and a whole heading opens the part under it. |
| **Easy to read** | Apple: text no smaller than 11 points; WCAG: lines up to 80 letters. | Nothing under 12 px (tab names 11), boxes at 16 px so an iPhone doesn’t zoom in, and lines of about 75 letters on a wide screen. With the largest letters on the smallest phone, things move under each other instead of being cut off. Page titles on a computer are small enough to leave room for the page. |
| **Fast, and nothing jumps** | The Doherty threshold (0.4 s); Google’s layout shift limit (0.1); Microsoft’s guide to waiting. | The page you came from stays until the next one is finished. The tab you tap lights up at once, and a gold line shows when something takes longer than 0.3 s. |
| **Say what happened, for long enough** | Nielsen Norman Group: visible status, an easy way back. GitHub: be careful with messages that leave by themselves. Apple: don’t make people race a timer. | A message stays as long as it takes to read, ten seconds when it offers Undo, and waits while you’re on it. At most two at a time. Ctrl+Z (⌘Z) presses Undo. |
| **Try first, sign up later** | Duolingo: letting people try a lesson before signing up raised daily users by about a fifth. Apple: onboarding is short and optional. | Everything works without an account. “Sign in” is there but quiet, and Account says what an account is for instead of showing forms that do nothing. |
| **No dead ends** | Nielsen Norman Group: prevent mistakes, help people recover. Shopify and eBay: an empty screen explains itself and offers one action. | An empty page says what goes there, with one button. No empty charts. A button that would do nothing isn’t shown, like “Today” while you’re looking at today. |
| **Kind to a missed day** | Duolingo: streaks bring people back, and a spare day keeps them from quitting. | One missed day a month is covered by itself, and rest days don’t count against you. |
| **Familiar** | Jakob’s law; Apple’s “familiarity”; Google: people do better when well-known patterns stay. | Tabs at the bottom with words under the icons, a round +, search in the same place everywhere, and × to remove. The chat fits one phone screen like a messaging app: the talk, one row of suggestions, the message box. |
| **Say it the way they’ll do it** | Nielsen Norman Group: match the words people use; Jakob’s law. | The line over a card names its button (“tap “Add to calendar” or say “yes””), because people type whatever it tells them to. Any way of saying yes, no, wait or “wrong day” is understood, and a finished card only says what happened. |

## When you add something

1. Is it the one next step on this page? Then it may be gold. Otherwise use `ghost`, `quiet` or a link.
2. A form with more than one or two boxes: ask for what’s needed, and put the rest in a `<details>` whose summary says what’s inside.
3. A one-line form gets the class `lights-up`, so its button turns gold when there’s text.
4. New list? Write its empty state: what goes here, and one button (`emptyState` in `js/ui.js`).
5. Tell people what happened with `toast` or `saved`, with Undo when something was removed.
6. Data that arrives after the page: return the promise from the page’s `init…` function, so the page shows when it’s finished.
7. A new kind of card in Meridian’s chat: `summary` says what will happen, `confirm` is the button in two or three words, and `apply()` returns `{ text, undo }`. The rest (answers in words, Undo, still working after you leave the page) comes by itself. In the Workouts coach (`js/workout-coach.js`), a reply’s `card` does the same: its `button`, what `yes` does, and what to say to `no`. Pain and feeling unwell (`bodyTrouble` in `js/workout-plan.js`) are answered before any exercise.
8. After adding or removing an `import`, run `node scripts/preloads.mjs`. It lists every file a page needs at the top of that page.
9. Run `node tests/run.mjs uxlaws opening`, and `chat cards coach` when you touched a chat.

## Sources

- Apple, Human Interface Guidelines: [design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles), [layout](https://developer.apple.com/design/human-interface-guidelines/layout), [buttons](https://developer.apple.com/design/human-interface-guidelines/buttons), [accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility), [entering data](https://developer.apple.com/design/human-interface-guidelines/entering-data), [onboarding](https://developer.apple.com/design/human-interface-guidelines/onboarding), and its [design tips](https://developer.apple.com/design/tips)
- [Laws of UX](https://lawsofux.com/): Fitts, Hick, Jakob, Miller, Doherty, Von Restorff, serial position
- Nielsen Norman Group: [ten usability heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/)
- Google: [the research behind Material 3 Expressive](https://design.google/library/expressive-material-design-google-research)
- Microsoft: [Fluent 2 on waiting](https://fluent2.microsoft.design/wait-ux)
- GitHub: [Primer on messages that disappear](https://primer.style/accessibility/toasts/)
- W3C: [what’s new in WCAG 2.2](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/)
- Duolingo: [trying before signing up](https://review.firstround.com/the-tenets-of-a-b-testing-from-duolingos-master-growth-hacker/), [streaks](https://blog.duolingo.com/improving-the-streak), [the streak freeze](https://blog.duolingo.com/how-duolingo-streak-builds-habit)

## Movement

Movement shows what changed; it never decorates or makes anyone wait (`js/interactions.js`, end of `style-luxury.css`).

- A list whose rows are sorted, filtered, moved or removed goes in `MOVING`: rows glide and Undo opens the space again. A row of choices goes in `CHOICES`.
- Next comes from the right, back from the left: `slideIn(element, direction)`. It turns round in right-to-left languages.
- Under 0.3 s, never blocks a tap, and a second tap carries on from where things are. With reduced motion nothing moves.
- The leaning button and the glow are for a mouse only, one of each, on Today.
- Undo stays 6 seconds at least and puts the thing back in its own place. Dragging always has a button that does the same.
