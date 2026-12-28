// Home's "Today" card: the Daily Three, the full-day streak and the day-complete celebration.
import { getDayKey, getState, markDayComplete, subscribe, toggleDailyCheck, update } from './store.js';
import { AREA_INFO, doneCount, isDone, autoDone, isRestDay, streakInfo, suggestion, threeStreak } from './daily-three.js';
import { leadFirst, partOfDay } from './lead.js';
import { $, h, icon, toast } from './ui.js';
import { hoursText, sleepQuestion } from './sleep.js';
import { dayPercent } from './day-percent.js';
import { celebrate, tick } from './haptics.js';

const CIRCUMFERENCE = 2 * Math.PI * 15.9;

const shortDay = key => { const [year, month, day] = key.split('-').map(Number); return new Date(year, month - 1, day).toLocaleDateString(undefined, { weekday: 'long' }); };

export function mountToday() {
  const card = $('#today');
  if (!card) return;
  const list = $('[data-today-list]', card);
  let lastCount = null;
  // What comes next is on top. The order is set when the page opens, so nothing swaps places under your finger.
  let order = [];
  const inOrder = (state, day) => {
    const picks = state.dailyPicks;
    if (order.length !== picks.length || picks.some(area => !order.includes(area))) {
      const lead = leadFirst(picks).find(area => !isDone(area, state, day));
      order = lead ? [lead, ...picks.filter(area => area !== lead)] : [...picks];
    }
    return order;
  };

  // Links to "#devotional" or "#workout" point inside "More for today": open it before scrolling there.
  card.addEventListener('click', event => {
    const link = event.target.closest('a[href^="#"]');
    if (!link) return;
    const target = document.querySelector(link.getAttribute('href'));
    if (!target) return;
    event.preventDefault();
    const fold = target.closest('details');
    if (fold) fold.open = true;
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    target.querySelector('button, input, a')?.focus({ preventScroll: true });
  });

  const render = () => {
    const state = getState();
    const day = getDayKey();
    const firstOpen = leadFirst(state.dailyPicks).find(area => !isDone(area, state, day));
    list.replaceChildren(...inOrder(state, day).map(area => {
      const info = AREA_INFO[area];
      const done = isDone(area, state, day);
      const auto = autoDone(area, state, day);
      const tip = suggestion(area, state);
      const check = h('button', {
        type: 'button', class: 'today-check', 'data-haptic': '', 'aria-pressed': String(done),
        'aria-label': done ? `${info.label} done${auto ? '' : '. Undo'}` : `Mark ${info.label} done`,
        ...(auto ? { disabled: '', title: 'Done: logged automatically' } : {})
      }, done ? '✓' : '');
      check.addEventListener('click', () => { if (!done) tick(); toggleDailyCheck(area, !done); });
      return h('li', { class: `today-item${done ? ' is-done' : ''}`, 'data-area': area },
        check,
        h('div', { class: 'today-text' },
          h('span', { class: 'today-area' }, icon(info.icon), info.label),
          h('strong', {}, done ? `${info.label} done for today` : tip.title),
          h('small', {}, done ? (auto ? 'Logged automatically.' : 'Checked off by you.') : tip.detail)),
        done ? null : h('a', { class: `btn small today-go${area === firstOpen ? '' : ' quiet'}`, href: tip.href }, tip.action));
    }));
    const line = $('[data-three-line]');
    if (line) { const [a, b, c] = state.dailyPicks.map(area => AREA_INFO[area].label.toLowerCase()); line.textContent = `One daily routine for ${a}, ${b} and ${c}.`; }
    const count = doneCount(state, day);
    // Grace mode (Settings › Appearance): just today, no counting.
    const { streak, saved } = state.appPrefs.grace ? { streak: 0, saved: [] } : streakInfo(state);
    const recentSave = saved.find(key => key >= getDayKey(new Date(Date.now() - 6 * 864e5)));
    const grace = state.appPrefs.grace ? '' : isRestDay(state) && count < 3
      ? ' Rest day: your streak is safe today, and anything you do still counts.'
      : recentSave ? ` Your monthly streak saver covered ${shortDay(recentSave)}.` : '';
    $('[data-today-count]', card).textContent = `${count}/3`;
    $('[data-three-ring]', card).setAttribute('aria-label', `${count} of 3 done today`);
    const arc = $('[data-today-arc]', card);
    arc.style.strokeDasharray = `${CIRCUMFERENCE * count / 3} ${CIRCUMFERENCE}`;
    arc.style.opacity = count ? '1' : '0';
    card.classList.toggle('is-complete', count === 3);
    const day100 = dayPercent(state);
    const meter = $('[data-day-percent]', card);
    if (meter) {
      meter.hidden = !day100.habits;
      meter.setAttribute('aria-valuenow', String(day100.percent));
      meter.setAttribute('aria-valuetext', `${day100.percent}% of today done: ${day100.three} of 3, and ${day100.habitsDone} of ${day100.habits} habits`);
      $('[data-day-percent-bar]', meter).style.width = `${day100.percent}%`;
      $('[data-day-percent-text]', meter).textContent = `${day100.percent}% of today · ${day100.habitsDone} of ${day100.habits} ${day100.habits === 1 ? 'habit' : 'habits'}`;
    }
    $('[data-today-foot]', card).textContent = count === 3
      ? `Day complete. ${streak > 1 ? `${streak} full days in a row.` : state.appPrefs.grace ? 'See you tomorrow.' : 'Day 1 of a new run. See you tomorrow.'}`
      : `${3 - count} to go.${streak ? ` Full-day streak: ${streak}.` : ' Small counts: any one action checks it off.'}${grace}`;
    // Celebrate once, when the third one lands while the page is open (or the first visit after).
    if (count === 3 && !state.dailyDone[day] && (lastCount === null || lastCount < 3)) {
      markDayComplete(day);
      celebrate();
      showDayComplete(threeStreak(getState()));
    }
    lastCount = count;
  };
  render();
  subscribe(render);
  renderMoment(card);
}

let askTomorrow = false;

// The strip under the list. Morning: last night's plan for today. Evening: one line about today and
// the first thing for tomorrow. Rendered on its own so typing isn't wiped when the list re-renders.
function renderMoment(card) {
  const box = $('[data-today-moment]', card);
  if (!box) return;
  const state = getState();
  const today = getDayKey();
  const when = partOfDay();
  const plan = state.tomorrowPlan;
  if (when === 'morning') {
    const planned = plan.date === today && plan.text;
    const ask = sleepQuestion(hours => { toast(`${hoursText(Number(hours))} of sleep saved. See the week on Progress.`); renderMoment(card); });
    box.hidden = !planned && !ask;
    box.replaceChildren(...[h('p', { class: 'eyebrow' }, 'This morning'), planned ? h('p', {}, h('strong', {}, 'Your plan from last night: '), plan.text) : null, ask].filter(Boolean));
    return;
  }
  if (when !== 'evening') { box.hidden = true; box.replaceChildren(); return; }
  box.hidden = false;
  const reflected = state.journal.some(entry => entry.date === today && entry.type === 'evening');
  const tomorrow = getDayKey(new Date(Date.now() + 864e5));
  const planned = plan.date === tomorrow && plan.text;
  const parts = [h('p', { class: 'eyebrow' }, 'This evening')];
  if (reflected) parts.push(h('p', { class: 'field-note' }, '✓ Today’s reflection saved.'));
  else {
    const input = h('input', { type: 'text', id: 'evening-reflection', maxlength: '300', placeholder: 'One good thing' });
    const form = h('form', { class: 'row today-moment-form' }, h('label', { for: 'evening-reflection' }, 'How did today go?'), input, h('button', { class: 'ghost small' }, 'Save'));
    form.addEventListener('submit', event => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      update(draft => { draft.journal.unshift({ id: `evening-${crypto.randomUUID()}`, date: today, at: Date.now(), text, type: 'evening' }); });
      toast('Saved privately, in your Journal.');
      renderMoment(card);
    });
    parts.push(form);
  }
  if (planned) parts.push(h('p', { class: 'field-note' }, `✓ Tomorrow starts with: ${plan.text}`));
  else if (!reflected && !askTomorrow) {
    // One question at a time: tomorrow comes after today, or when you ask for it.
    const later = h('button', { type: 'button', class: 'link-btn' }, 'Plan tomorrow');
    later.addEventListener('click', () => { askTomorrow = true; renderMoment(card); $('#tomorrow-plan', card)?.focus(); });
    parts.push(later);
  } else {
    const input = h('input', { type: 'text', id: 'tomorrow-plan', maxlength: '120', placeholder: 'e.g. Finish essay' });
    const form = h('form', { class: 'row today-moment-form' }, h('label', { for: 'tomorrow-plan' }, 'First thing tomorrow'), input, h('button', { class: 'ghost small' }, 'Plan it'));
    form.addEventListener('submit', event => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      update(draft => {
        draft.tomorrowPlan = { date: tomorrow, text };
        draft.focusTasks.push({ id: `task-${crypto.randomUUID()}`, title: text.slice(0, 120), done: false, createdAt: Date.now() });
      });
      toast('Planned. It’ll be on Today in the morning and in your Focus tasks.');
      renderMoment(card);
    });
    parts.push(form);
  }
  box.replaceChildren(...parts);
}

export function showDayComplete(streak) {
  const state = getState();
  const share = h('button', { type: 'button' }, 'Share my day');
  const close = h('button', { type: 'button', class: 'ghost' }, 'Done');
  const dialog = h('dialog', { class: 'dialog day-complete', 'aria-labelledby': 'day-complete-title' },
    h('div', { class: 'day-burst', 'aria-hidden': 'true' }, ...Array.from({ length: 14 }, (_, index) => h('i', { style: `--i:${index}` }))),
    h('p', { class: 'eyebrow' }, 'Daily Three complete'),
    h('h2', { id: 'day-complete-title' }, streak > 1 && !getState().appPrefs.grace ? `${streak} full days in a row` : 'You did all three today'),
    h('p', {}, `${state.dailyPicks.map(area => AREA_INFO[area].label).join(', ')}: done.`),
    h('div', { class: 'dialog-actions' }, close, share));
  close.addEventListener('click', () => dialog.close());
  share.addEventListener('click', () => shareDay(streak));
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  share.focus();
}

async function shareDay(streak) {
  const state = getState();
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1080;
  const context = canvas.getContext('2d');
  const gradient = context.createLinearGradient(0, 0, 1080, 1080);
  gradient.addColorStop(0, '#13203a');
  gradient.addColorStop(1, '#070a18');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 1080, 1080);
  context.textAlign = 'center';
  context.fillStyle = '#d9b25c';
  context.font = '600 40px Inter, Arial, sans-serif';
  context.fillText('ALTERITY · DAILY THREE', 540, 170);
  context.fillStyle = '#e8ecf4';
  context.font = '800 120px Inter, Arial, sans-serif';
  context.fillText(streak > 1 ? `${streak} days` : 'Day done', 540, 360);
  context.font = '400 44px Inter, Arial, sans-serif';
  context.fillStyle = '#a9b3c8';
  context.fillText(streak > 1 ? 'all three, every day' : 'all three, today', 540, 440);
  state.dailyPicks.forEach((area, index) => {
    const y = 590 + index * 130;
    context.fillStyle = '#d9b25c';
    context.beginPath();
    context.arc(330, y - 16, 38, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = '#14110a';
    context.font = '700 44px Inter, Arial, sans-serif';
    context.fillText('✓', 330, y);
    context.textAlign = 'left';
    context.fillStyle = '#e8ecf4';
    context.font = '600 56px Inter, Arial, sans-serif';
    context.fillText(AREA_INFO[area].label, 400, y);
    context.textAlign = 'center';
  });
  context.fillStyle = '#a9b3c8';
  context.font = '400 34px Inter, Arial, sans-serif';
  context.fillText(new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }), 540, 1000);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) { toast('Could not create the share image.'); return; }
  const file = new File([blob], `alterity-day-${getDayKey()}.png`, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'My Daily Three' }); return; } catch (error) { if (error?.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob);
  const link = h('a', { href: url, download: file.name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Share card saved as an image.');
}
