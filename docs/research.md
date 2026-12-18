# What people want from apps like Lassitude

Research notes from December 2026, comparing Lassitude with similar apps:
habit trackers (Streaks, Habitica and others), Bible and prayer apps (YouVersion,
Hallow, Glorify), focus apps (Forest) and workout apps.

Much of what is published about these apps comes from the companies themselves
or from vendor blogs. Treat the exact percentages below as rough, unverified
claims; the repeated themes are more reliable than any single number.

## What makes people stay

| Pattern | Seen in | Evidence |
| --- | --- | --- |
| Short, finishable plans | YouVersion | YouVersion says shorter plans (4–5 days) get higher completion rates. |
| Small celebrations at milestones | YouVersion | Its Streaks feature shows consecutive days and "mini-celebrations" at milestones. |
| Reminders | YouVersion, workout apps | Users credit reminders for keeping them on a plan; RevenueCat says reminders improve engagement. |
| Doing it with others | YouVersion | "Plans with Friends" grew 50% in 2021; the CEO says community support makes people more consistent. |
| A visible record that grows | Forest | Each focus session grows a tree, and the forest builds up over weeks. |
| Fitting into a daily routine | Workout apps | Iterable says features that become part of a daily routine increase retention. |

## What makes people quit or complain

| Complaint | Seen in | Evidence |
| --- | --- | --- |
| One missed day resets the streak to zero | Habit trackers | The most repeated complaint. Users describe it as guilt, quit after a reset, or log habits they didn't do to protect a streak. |
| "Streak anxiety" | Habit trackers | Stress and avoidance after a single missed day; streaks drive short-term use but are a common reason for quitting for good. |
| Too many steps at the start | Workout apps | Iterable lists long onboarding as a churn factor. |
| Manual effort and repetitive routines | Workout apps | Cited as top reasons for leaving fitness apps. |
| Confusing billing and surprise charges | Hallow | The main complaint in Hallow reviews; Trustpilot score 2.5/5. |
| Bugs, missing daily content | Glorify | unitQ reports complaints about bugs and missed daily content. |
| Shallow badges | Workout apps | RevenueCat says badges and streaks alone often don't improve retention. |

## What Lassitude changed in response

| Finding | Change |
| --- | --- |
| Streak resets feel punishing | Each habit shows its best chain and total days done next to the current chain. A missed day reads "Fresh start · best 12 · 30 done" instead of "0". Home adds a "Days active" number that never goes down. |
| Missed-day guilt | Marking "No" now says your done days still count and suggests not missing twice in a row. Home shows a gentle "Yesterday got away from you?" line with a link to log yesterday. |
| Milestones keep people going | Celebrations at 3, 7, 14, 21, 30, 50, 75, 100, 150, 200 and 365 days, plus a note on a habit's first check-off. |
| Short plans get finished | A 5-day reading plan is now the default. |
| Billing distrust in paid faith apps | The welcome and Start here pages say Lassitude is free to use, has no ads, and needs no account. |
| Long onboarding | Already addressed: setup is 3 short steps with smart defaults and a "Just look around" option. |
| Forgiveness | Already in place: Skip keeps the chain, the weekly freeze, and catching up on yesterday. |
| Manual effort | Already in place: one-tap check-offs, quick-add habits, and workouts that check off the Workout habit. |

## Ideas not built yet

- **Doing it with friends.** Shared reading plans or accountability partners were the strongest stay-factor for YouVersion, but they need accounts, sharing and moderation on the server.
- **Home-screen widget or installable app.** YouVersion added a streak widget; a web app could offer "Add to Home Screen" with a manifest and service worker.
- **Reminders that work when the site is closed.** Browser reminders only work while the page is open; push notifications would need a service worker and a server.

## Sources

- [Why your habit tracker resets you to zero (DEV Community)](https://dev.to/skaraz/why-your-habit-tracker-resets-you-to-zero-and-why-thats-psychologically-damaging-5cho)
- [Why most productivity apps slowly become anxiety machines (DEV Community)](https://dev.to/vaicurious/why-most-productivity-apps-slowly-become-anxiety-machines-57c1)
- [Streak apps taught me one missed day undoes six weeks (DEV Community)](https://dev.to/22gstudios/streak-apps-taught-me-one-missed-day-undoes-six-weeks-the-science-says-it-doesnt-so-i-rebuilt-my-53ol)
- [Streak anxiety: habit trackers that forgive (HabitDoom)](https://habitdoom.com/blog/streak-anxiety-habit-trackers)
- [Why most habit trackers stop working after week 3 (HabitDoom)](https://habitdoom.com/blog/why-habit-trackers-stop-working)
- [Do streaks build habits or just delay churn? (Product Hunt)](https://www.producthunt.com/p/general/do-streaks-build-habits-or-just-delay-churn)
- [Emotional strain of fitness and calorie counting apps (UCL)](https://www.ucl.ac.uk/news/2025/oct/emotional-strain-fitness-and-calorie-counting-apps-revealed)
- [3 best features in the Bible App (Life.Church)](https://openblog.life.church/3-best-features-in-the-bible-app-for-pastors-to-know-about/)
- [YouVersion Bible App breaks its download record (ChurchLeaders)](https://churchleaders.com/news/503794-youversion-bible-app-breaks-download-record.html)
- [What a Bible app can teach you about user engagement (Next Big Idea Club)](https://nextbigideaclub.com/magazine/nir-eyal-bible-app-can-teach-user-engagement/1928/bible-1000x600/)
- [Hallow reviews (Trustpilot)](https://nz.trustpilot.com/review/hallow.com)
- [Hallow quality score (unitQ)](https://unitq.com/unitq-scorecards/hallow)
- [Glorify quality score (unitQ)](https://unitq.com/unitq-scorecards/glorify)
- [Hallow on the App Store](https://apps.apple.com/us/app/-/id1405323394)
- [Forest reviews (Product Hunt)](https://www.producthunt.com/products/forest/reviews)
- [Forest on the App Store](https://apps.apple.com/us/app/id866450515)
- [Survival analysis for predicting fitness app user churn (mHealth)](https://mhealth.amegroups.org/article/view/144969/html)
- [Not-enough-usage churn (RevenueCat)](https://www.revenuecat.com/blog/growth/not-enough-usage-churn)
- [How consumer and lifestyle apps can predict silent churn (Iterable)](https://iterable.com/blog/consumer-lifestyle-apps-predict-silent-churn/)
- [Health app churn and retention (Sahha)](https://sahha.ai/blog/health-app-churn-retention/)
