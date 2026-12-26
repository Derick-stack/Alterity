// Which of your three comes first right now. Small on purpose: every page's greeting and reminders use it.

// Morning and evening: Today leads with what fits the time of day.
// Before noon, prayer and movement; from 5 pm, focus or study, and a short evening wrap-up.
export const partOfDay = (hour = new Date().getHours()) => (hour >= 4 && hour < 12 ? 'morning' : hour >= 17 || hour < 4 ? 'evening' : 'day');
const LEAD_ORDER = { morning: ['faith', 'fitness', 'habits', 'focus', 'study'], day: ['focus', 'study', 'habits', 'fitness', 'faith'], evening: ['study', 'focus', 'habits', 'faith', 'fitness'] };
/** Your picks, the one to start with first. */
export const leadFirst = (picks, hour = new Date().getHours()) => LEAD_ORDER[partOfDay(hour)].filter(area => picks.includes(area));
