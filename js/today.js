// Home's "Today" card: the Daily Three, the full-day streak and the day-complete celebration.
import { getDayKey, getState, markDayComplete, subscribe, toggleDailyCheck } from './store.js';
import { AREA_INFO, doneCount, isDone, autoDone, suggestion, threeStreak } from './daily-three.js';
import { $, h, icon, toast } from './ui.js';

const CIRCUMFERENCE = 2 * Math.PI * 15.9;

export function mountToday() {
  const card = $('#today');
  if (!card) return;
  const list = $('[data-today-list]', card);
  let lastCount = null;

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
    const firstOpen = state.dailyPicks.find(area => !isDone(area, state, day));
    list.replaceChildren(...state.dailyPicks.map(area => {
      const info = AREA_INFO[area];
      const done = isDone(area, state, day);
      const auto = autoDone(area, state, day);
      const tip = suggestion(area, state);
      const check = h('button', {
        type: 'button', class: 'today-check', 'aria-pressed': String(done),
        'aria-label': done ? `${info.label} done${auto ? '' : '. Undo'}` : `Mark ${info.label} done`,
        ...(auto ? { disabled: '', title: 'Done: logged automatically' } : {})
      }, done ? '✓' : '');
      check.addEventListener('click', () => toggleDailyCheck(area, !done));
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
    const streak = threeStreak(state);
    $('[data-today-count]', card).textContent = `${count}/3`;
    $('[data-three-ring]', card).setAttribute('aria-label', `${count} of 3 done today`);
    const arc = $('[data-today-arc]', card);
    arc.style.strokeDasharray = `${CIRCUMFERENCE * count / 3} ${CIRCUMFERENCE}`;
    arc.style.opacity = count ? '1' : '0';
    card.classList.toggle('is-complete', count === 3);
    $('[data-today-foot]', card).textContent = count === 3
      ? `Day complete. ${streak > 1 ? `${streak} full days in a row.` : 'Day 1 of a new run. See you tomorrow.'}`
      : `${3 - count} to go.${streak ? ` Full-day streak: ${streak}.` : ' Small counts: any one action checks it off.'}`;
    // Celebrate once, when the third one lands while the page is open (or the first visit after).
    if (count === 3 && !state.dailyDone[day] && (lastCount === null || lastCount < 3)) {
      markDayComplete(day);
      showDayComplete(threeStreak(getState()));
    }
    lastCount = count;
  };
  render();
  subscribe(render);
}

export function showDayComplete(streak) {
  const state = getState();
  const share = h('button', { type: 'button' }, 'Share my day');
  const close = h('button', { type: 'button', class: 'ghost' }, 'Done');
  const dialog = h('dialog', { class: 'dialog day-complete', 'aria-labelledby': 'day-complete-title' },
    h('div', { class: 'day-burst', 'aria-hidden': 'true' }, ...Array.from({ length: 14 }, (_, index) => h('i', { style: `--i:${index}` }))),
    h('p', { class: 'eyebrow' }, 'Daily Three complete'),
    h('h2', { id: 'day-complete-title' }, streak > 1 ? `${streak} full days in a row` : 'You did all three today'),
    h('p', {}, `${state.dailyPicks.map(area => AREA_INFO[area].label).join(', ')}: done. +30 XP.`),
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
