// "Your week, from Meridian": a short end-of-week note built from the person's real last seven days.
// Everyone gets a note written on this device. Signed-in people get a more personal one from the coach
// AI (the same Edge Function as chat), sent only counts like "prayed 5 of 7 days", never journal text.
import { mayHaveSession, supabaseConfigured } from './config.js';
import { aiLocked, getDayKey, getState, update } from './store.js';
import { aiChoice } from './ai-consent.js';
import { AREA_INFO, isDone, threeStreak } from './daily-three.js';
import { $, h } from './ui.js';

const DISMISS_KEY = 'alterity-weekly-note-hidden';
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The week a note belongs to, named by the Sunday it ends on (Mondays still look back at it). */
export function weekKey(now = new Date()) {
  const date = new Date(now);
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - date.getDay());
  return getDayKey(date);
}

/** Counts for the seven days ending on the given Sunday. Only numbers and weekday names: no private text. */
export function weekSummary(state = getState(), end = weekKey()) {
  const [year, month, day] = end.split('-').map(Number);
  const days = Array.from({ length: 7 }, (_, index) => { const date = new Date(year, month - 1, day - 6 + index, 12); return { date, key: getDayKey(date) }; });
  const areas = Object.fromEntries(state.dailyPicks.map(area => [area, days.filter(({ key }) => isDone(area, state, key)).length]));
  const full = days.filter(({ key }) => state.dailyPicks.every(area => isDone(area, state, key))).length;
  const empty = days.filter(({ date, key }) => state.dailyPicks.every(area => !isDone(area, state, key)) && state.restDay !== date.getDay());
  const bible = Object.values(state.biblePlan.done || {}).filter(date => days.some(({ key }) => key === date)).length;
  const strongest = Object.entries(areas).sort((a, b) => b[1] - a[1])[0];
  const weakest = Object.entries(areas).sort((a, b) => a[1] - b[1])[0];
  return {
    end, full, areas, strongest, weakest, bible,
    emptyDays: empty.map(({ date }) => WEEKDAYS[date.getDay()]),
    streak: threeStreak(state, days[6].date),
    workouts: state.workoutLogs.filter(log => days.some(({ key }) => key === log.date)).length + state.workoutSessions.filter(session => days.some(({ key }) => key === session.date)).length,
    focusMinutes: state.focusSessions.filter(session => session.type === 'focus' && days.some(({ key }) => key === session.date)).reduce((sum, session) => sum + (Number(session.focusMinutes) || 0), 0)
  };
}

export function describeWeek(summary) {
  const lines = [
    `Daily Three: all three done on ${summary.full} of 7 days. Full-day streak now: ${summary.streak}.`,
    `Per area (days out of 7): ${Object.entries(summary.areas).map(([area, count]) => `${AREA_INFO[area].label} ${count}`).join(', ')}.`,
    summary.emptyDays.length ? `Days with nothing done: ${summary.emptyDays.join(', ')}.` : 'No empty days.',
    `Workouts logged: ${summary.workouts}. Focus minutes: ${summary.focusMinutes}.`
  ];
  if (summary.bible) lines.push(`Bible plan days read: ${summary.bible}.`);
  return lines.join('\n');
}

/** The note written on this device, for guests and whenever the AI is unavailable. `grace`: no counting (Settings › Appearance). */
export function localNote(summary, grace = false) {
  if (grace) {
    const kept = Object.entries(summary.areas).filter(([, count]) => count).map(([area]) => AREA_INFO[area].label.toLowerCase());
    return [kept.length ? `You showed up for ${kept.length > 1 ? `${kept.slice(0, -1).join(', ')} and ${kept.at(-1)}` : kept[0]} this week.` : 'A quiet week. That happens, and a new one starts now.',
      'Next step: one small thing on Monday. That’s enough.', '“His compassions fail not. They are new every morning” (Lamentations 3:22–23).'].join(' ');
  }
  const [best, bestCount] = summary.strongest;
  const [weak, weakCount] = summary.weakest;
  const opener = summary.full >= 6 ? `A strong week: all three on ${summary.full} of 7 days.`
    : summary.full >= 3 ? `A solid week: all three on ${summary.full} of 7 days.`
      : bestCount ? `This week you showed up for ${AREA_INFO[best].label} on ${bestCount} of 7 days. That counts.`
        : 'A quiet week. That happens, and a new one starts now.';
  const empties = summary.emptyDays.length;
  const gap = empties === 1 ? `${summary.emptyDays[0]} was your gap day; plan one small thing for it next week.`
    : empties >= 2 && empties <= 3 ? `${summary.emptyDays.join(' and ').replace(/ and (?=.* and )/g, ', ')} slipped by; pick the easiest action for those days.` : '';
  const next = !bestCount ? 'Next step: choose one area and do two minutes of it on Monday. Small counts.'
    : weakCount < 7 && weak !== best ? `Next step: ${AREA_INFO[weak].one} on Monday, even two minutes.` : 'Next step: keep the same rhythm and rest well.';
  const verse = summary.full >= 3 ? '“Let us not be weary in well doing” (Galatians 6:9).' : '“His compassions fail not. They are new every morning” (Lamentations 3:22–23).';
  return [opener, gap, next, verse].filter(Boolean).join(' ');
}

async function aiNote(summary) {
  if (!supabaseConfigured || !mayHaveSession() || aiLocked()) return '';
  try {
    const { supabase } = await import('./auth.js');
    const { data: { session } } = await supabase.auth.getSession();
    // This card shows up by itself, so it never asks: AI writes it only if they already said yes.
    if (!session || aiChoice(session.user.id) !== true) return '';
    const { data, error } = await supabase.functions.invoke('nadir-coach', { body: { task: 'weekly', summary: describeWeek(summary) } });
    return !error && typeof data?.reply === 'string' ? data.reply.trim().slice(0, 1200) : '';
  } catch {
    return '';
  }
}

/** Shown on Today from Sunday evening through Monday, until hidden for the week. */
export function mountWeeklyNote(now = new Date()) {
  const card = $('#weekly-note');
  if (!card) return;
  const week = weekKey(now);
  const due = (now.getDay() === 0 && now.getHours() >= 17) || now.getDay() === 1;
  if (!due || localStorage.getItem(DISMISS_KEY) === week) { card.hidden = true; return; }
  const render = () => {
    const note = getState().weeklyNote;
    const hide = h('button', { type: 'button', class: 'link-btn' }, 'Hide until next week');
    hide.addEventListener('click', () => { localStorage.setItem(DISMISS_KEY, week); card.hidden = true; });
    card.replaceChildren(
      h('div', { class: 'section-heading' }, h('div', {}, h('p', { class: 'eyebrow' }, 'Your week'), h('h2', { id: 'weekly-note-title' }, 'A note from Meridian'))),
      h('p', { 'data-weekly-text': '' }, note.text),
      h('small', { class: 'field-note' }, note.source === 'ai' ? 'Written by the coach AI from your weekly counts only.' : 'Written on this device from your week.'), ' ', hide);
    card.hidden = false;
  };
  const current = getState().weeklyNote;
  const { grace } = getState().appPrefs;
  if (grace) {
    // Grace mode: nothing counted, and no counts sent to the AI.
    if (current.week !== week || current.source !== 'grace') update(draft => { draft.weeklyNote = { week, text: localNote(weekSummary(getState(), week), true), source: 'grace' }; });
  } else if (current.week !== week || !current.text || current.source === 'grace') {
    const summary = weekSummary(getState(), week);
    update(draft => { draft.weeklyNote = { week, text: localNote(summary), source: 'local' }; });
    void aiNote(summary).then(text => {
      if (text && getState().weeklyNote.week === week) { update(draft => { draft.weeklyNote = { week, text, source: 'ai' }; }); render(); }
    });
  } else if (current.source === 'local') {
    void aiNote(weekSummary(getState(), week)).then(text => {
      if (text && getState().weeklyNote.week === week) { update(draft => { draft.weeklyNote = { week, text, source: 'ai' }; }); render(); }
    });
  }
  render();
}
