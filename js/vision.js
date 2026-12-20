// Living vision board on Future. Ideas worth keeping from the "Mirage" pitch, without AR or generated photos:
// - Commit check: a dream becomes committed only when you name why, what you'll trade for it, and when.
// - Plan backward: target → quarters → this month → a 20-minute habit you can add with one tap.
// - Living cards: a card fills with colour as its habit gains momentum; uncommitted dreams stay outlines
//   and, after 30 untouched days, ask if you still want them.
// - A letter to your future self that stays sealed until the date you pick.
// - A three-minute weekly review: did this week move each one?
import { aiLocked, getDayKey, getState, update } from './store.js';
import { habitMomentum } from './momentum.js';
import { weekKey } from './habit-utils.js';
import { $, confirmDialog, h, saved, toast } from './ui.js';
import { supabaseConfigured } from './config.js';

export const AREAS = [['fitness', 'Fitness'], ['study', 'School / study'], ['faith', 'Faith'], ['focus', 'Work / skill'], ['other', 'Something else']];
const STAGES = ['learn the basics and set your starting point', 'build the routine until it runs on its own', 'raise the level: harder, longer or more often', 'prove it: a test run, a showcase or the real thing'];
const DAY = 86400000;

export const guessArea = title => (/\b(run|5k|10k|marathon|lift|gym|abs|fit|muscle|weight|sport|team|swim|bench|squat)\b/i.test(title) ? 'fitness'
  : /\b(grade|gpa|test|exam|college|class|study|sat|act|school|degree|scholarship)\b/i.test(title) ? 'study'
  : /\b(pray|bible|faith|church|god|jesus|worship|mission)\b/i.test(title) ? 'faith'
  : /\b(job|business|code|app|music|guitar|piano|art|write|book|language|skill|money|save)\b/i.test(title) ? 'focus' : 'other');

const monthLabel = date => date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
const fromMonth = value => { const [year, month] = value.split('-').map(Number); return new Date(year, month - 1, 15, 12); };
export const monthsUntil = (target, today = new Date()) => Math.max(1, (fromMonth(target).getFullYear() - today.getFullYear()) * 12 + fromMonth(target).getMonth() - today.getMonth());

/** The offline plan: evenly spaced stages back from the target, then this month, then a habit. */
export function localTrajectory(item, today = new Date()) {
  const months = Math.min(36, monthsUntil(item.target || '', today));
  const checkpoints = Math.min(4, Math.max(1, Math.round(months / 3)));
  const steps = [];
  for (let index = checkpoints; index >= 1; index -= 1) {
    const at = new Date(today.getFullYear(), today.getMonth() + Math.round((months * index) / checkpoints), 15, 12);
    const stage = STAGES[Math.min(STAGES.length - 1, Math.floor(((index - 1) / checkpoints) * STAGES.length))];
    steps.push({ when: `By ${monthLabel(at)}`, text: index === checkpoints ? `${item.title}: done.` : `${stage.charAt(0).toUpperCase()}${stage.slice(1)}.` });
  }
  steps.push({ when: 'This month', text: `Find out exactly what “${item.title}” takes, and pick one number to track.` });
  const verb = { fitness: '20 minutes of training', study: '20 minutes of study', faith: '20 minutes of prayer and reading', focus: '20 minutes of practice', other: '20 minutes' }[item.area || 'other'];
  return { steps, habit: { title: `${verb} for ${item.title}`.slice(0, 60), floor: `5 minutes on ${item.title}`.slice(0, 80) }, source: 'local' };
}

async function aiTrajectory(item, today = new Date()) {
  if (!supabaseConfigured || aiLocked()) return null;
  try {
    const { supabase } = await import('./auth.js');
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null;
    const months = monthsUntil(item.target, today);
    const dream = [`Dream: ${item.title}`, item.why && `Why it matters: ${item.why}`, item.trade && `What they will trade for it: ${item.trade}`, `Target: ${monthLabel(fromMonth(item.target))} (${months} month${months === 1 ? '' : 's'} from now, today is ${monthLabel(today)})`, `Area: ${item.area}`].filter(Boolean).join('\n');
    const { data, error } = await supabase.functions.invoke('nadir-coach', { body: { task: 'vision', dream } });
    if (error || !Array.isArray(data?.steps) || !data.steps.length || !data.habit?.title) return null;
    return { steps: data.steps.slice(0, 7), habit: data.habit, source: 'ai' };
  } catch {
    return null;
  }
}

/** Mounts the board, the weekly review and the letter. */
export function mountVision() {
  const board = $('#vision-board');
  if (!board) return;
  const form = $('#visionForm');
  form.addEventListener('submit', event => {
    event.preventDefault();
    const input = $('#v');
    const title = input.value.trim();
    if (!title) return;
    const id = `vision-${crypto.randomUUID()}`;
    update(state => state.vision.push({ id, title, done: false, date: getDayKey(), touched: getDayKey(), committed: false, area: guessArea(title), why: '', trade: '', target: '', steps: [], habit: null, habitId: '', reviews: {} }));
    input.value = '';
    render();
    openCommit(id);
  });
  render();
  renderLetters();

  function find(id) { return getState().vision.find(item => item.id === id); }
  function change(id, mutate) { update(state => { const item = state.vision.find(entry => entry.id === id); if (item) { mutate(item, state); item.touched = getDayKey(); } }); render(); }

  function render() {
    const state = getState();
    const items = state.vision;
    board.replaceChildren(...(items.length ? items.map(item => card(item, state)) : [h('p', { class: 'empty' }, 'Nothing here yet. Add one thing you want your life to hold in a year.')]));
    renderReview(state);
  }

  function card(item, state) {
    const habit = item.habitId ? state.habitDefinitions.find(entry => entry.id === item.habitId && !entry.archived) : null;
    const charge = habit ? habitMomentum(habit, state.habitLogs, state.floorLogs).charge : 0;
    const stale = !item.committed && !item.done && (Date.now() - new Date(`${item.touched || item.date || getDayKey()}T12:00:00`).getTime()) > 30 * DAY;
    const button = (label, run, extra = {}) => { const node = h('button', { type: 'button', class: 'ghost small-btn', ...extra }, label); node.addEventListener('click', run); return node; };
    const actions = h('div', { class: 'vision-actions' });
    if (item.done) actions.append(button('Undo achieved', () => change(item.id, entry => { entry.done = false; })));
    else if (!item.committed) actions.append(button('Commit', () => openCommit(item.id)));
    else {
      actions.append(button(item.steps?.length ? 'Re-plan' : 'Plan backward', event => planBackward(item.id, event.currentTarget)));
      actions.append(button('Achieved', () => achieve(item.id)));
    }
    actions.append(h('button', { type: 'button', class: 'x', 'aria-label': `Delete ${item.title}` }, '×'));
    actions.lastChild.addEventListener('click', () => remove(item));
    const meta = item.committed && item.target ? `By ${monthLabel(fromMonth(item.target))} · ${monthsUntil(item.target)} month${monthsUntil(item.target) === 1 ? '' : 's'} away` : item.done ? 'Achieved' : 'A dream for now. Commit to it to give it a plan.';
    const path = item.committed && item.steps?.length ? h('ol', { class: 'vision-path', 'aria-label': `Plan for ${item.title}` }, item.steps.map(step => h('li', {}, h('strong', {}, step.when), ` ${step.text}`))) : null;
    let habitLine = null;
    if (item.committed && !item.done) {
      if (habit) habitLine = h('p', { class: 'vision-habit' }, h('span', {}, `Daily: ${habit.title}`), h('span', { class: 'vision-life', 'aria-label': `Momentum ${charge} of 100` }, `Momentum ${charge}`));
      else if (item.habit?.title) habitLine = h('p', { class: 'vision-habit' }, button(`+ Add habit: ${item.habit.title}`, () => addHabit(item.id)));
    }
    const staleBox = stale ? h('div', { class: 'vision-stale', role: 'group', 'aria-label': `Still want ${item.title}?` }, h('span', {}, 'Still want this?'), button('Yes, keep it', () => change(item.id, () => {})), button('Let it go', () => remove(item))) : null;
    const life = item.done ? 1 : item.committed ? 0.25 + (charge / 100) * 0.75 : 0;
    return h('article', { class: `vision-card${item.committed ? ' is-committed' : ' is-dream'}${item.done ? ' is-done' : ''}${stale ? ' is-stale' : ''}`, style: `--life:${life.toFixed(2)}`, 'data-vision': item.id },
      h('p', { class: 'eyebrow' }, AREAS.find(([value]) => value === item.area)?.[1] || 'Vision'),
      h('h3', {}, item.title),
      h('p', { class: 'field-note' }, meta),
      item.why ? h('p', { class: 'vision-why' }, `Why: ${item.why}`) : null,
      item.trade ? h('p', { class: 'vision-why' }, `Trading: ${item.trade}`) : null,
      path, habitLine, staleBox, actions);
  }

  function openCommit(id) {
    const item = find(id);
    if (!item) return;
    const dialog = h('dialog', { class: 'dialog', 'aria-labelledby': 'commit-title' });
    const now = new Date();
    const defaultTarget = item.target || `${now.getFullYear() + 1}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const why = h('input', { id: 'commit-why', type: 'text', maxlength: '200', value: item.why || '', placeholder: 'So I can…' });
    const trade = h('input', { id: 'commit-trade', type: 'text', maxlength: '200', value: item.trade || '', placeholder: 'e.g. 30 minutes of phone time a day' });
    const target = h('input', { id: 'commit-target', type: 'month', value: defaultTarget, min: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}` });
    const area = h('select', { id: 'commit-area' }, AREAS.map(([value, label]) => h('option', { value, selected: item.area === value }, label)));
    const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
    const later = h('button', { type: 'button', class: 'ghost' }, 'Keep as a dream');
    later.addEventListener('click', () => dialog.close());
    const formNode = h('form', {},
      h('p', {}, 'Most visions stay wishes because nothing gets traded for them. Answer two questions to commit.'),
      h('label', { for: 'commit-why' }, 'Why does this matter to you?'), why,
      h('label', { for: 'commit-trade' }, 'What will you give up or trade to make room for it?'), trade,
      h('label', { for: 'commit-target' }, 'By when?'), target,
      h('label', { for: 'commit-area' }, 'Area'), area,
      error,
      h('div', { class: 'dialog-actions' }, later, h('button', { type: 'submit' }, 'Commit')));
    formNode.addEventListener('submit', event => {
      event.preventDefault();
      if (!why.value.trim() || !trade.value.trim()) { error.hidden = false; error.textContent = 'Fill in both: why it matters and what you’ll trade. That’s the commitment.'; (why.value.trim() ? trade : why).focus(); return; }
      if (!/^\d{4}-\d{2}$/.test(target.value)) { error.hidden = false; error.textContent = 'Pick a month to aim for.'; target.focus(); return; }
      change(id, entry => { entry.committed = true; entry.why = why.value.trim(); entry.trade = trade.value.trim(); entry.target = target.value; entry.area = area.value; });
      dialog.close();
      saved(`Committed to “${item.title}”. Plan it backward next.`);
      document.querySelector(`[data-vision="${id}"] .vision-actions button`)?.focus();
    });
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    dialog.append(h('h2', { id: 'commit-title' }, `Commit to “${item.title}”?`), formNode);
    document.body.append(dialog);
    dialog.showModal();
    why.focus();
  }

  async function planBackward(id, trigger) {
    const item = find(id);
    if (!item) return;
    trigger.disabled = true;
    trigger.textContent = 'Planning…';
    const plan = (await aiTrajectory(item)) || localTrajectory(item);
    change(id, entry => { entry.steps = plan.steps; entry.habit = plan.habit; });
    toast(plan.source === 'ai' ? 'Plan written by the coach AI. Add the habit to start this week.' : 'Plan built on this device. Add the habit to start this week.', { duration: 5000 });
  }

  function addHabit(id) {
    const item = find(id);
    if (!item?.habit) return;
    const habitId = `habit-${crypto.randomUUID()}`;
    update(state => {
      state.habitDefinitions.push({ id: habitId, title: item.habit.title.slice(0, 60), schedule: { type: 'daily', days: [], target: 3, floor: (item.habit.floor || '').slice(0, 80), goal: id }, archived: false, order: state.habitDefinitions.length });
      const entry = state.vision.find(vision => vision.id === id);
      if (entry) entry.habitId = habitId;
      state.firstWeek.habitAdded = true;
    });
    render();
    saved('Habit added. Log it on Habits, and this card fills in as momentum builds.', { actionLabel: 'Open Habits', duration: 6000, onAction: () => { location.href = 'habits.html'; } });
  }

  function achieve(id) {
    const item = find(id);
    change(id, (entry, state) => { entry.done = true; state.miles.unshift({ id: `miles-${crypto.randomUUID()}`, title: `Achieved: ${entry.title}`, date: getDayKey() }); });
    saved(`You did it: ${item.title}. Added to your milestones.`);
  }

  async function remove(item) {
    const index = getState().vision.findIndex(entry => entry.id === item.id);
    if (item.committed && !(await confirmDialog({ title: 'Let this go?', message: `“${item.title}” and its plan will be removed. Its habit stays on Habits.`, confirmLabel: 'Let it go', danger: true }))) return;
    update(state => { state.vision = state.vision.filter(entry => entry.id !== item.id); });
    render();
    toast('Removed.', { actionLabel: 'Undo', duration: 5000, onAction: () => { update(state => state.vision.splice(index, 0, item)); render(); } });
  }

  // Three minutes, once a week: did this week move each committed vision?
  function renderReview(state) {
    const box = $('#vision-review');
    const committed = state.vision.filter(item => item.committed && !item.done);
    box.hidden = !committed.length;
    if (!committed.length) return;
    const week = weekKey(new Date());
    const done = committed.every(item => item.reviews?.[week] !== undefined);
    const heading = h('div', { class: 'section-heading' }, h('div', {}, h('p', { class: 'eyebrow' }, 'Three minutes'), h('h2', {}, 'Weekly review')));
    if (done) {
      const stuck = committed.filter(item => Object.entries(item.reviews || {}).sort().slice(-3).length === 3 && Object.entries(item.reviews).sort().slice(-3).every(([, score]) => score === 0));
      box.replaceChildren(heading, h('p', {}, 'Reviewed this week. See you next week.'),
        ...stuck.map(item => h('p', { class: 'field-note' }, `“${item.title}” hasn't moved for three weeks. Try Re-plan, or set a smaller floor rep on its habit.`)));
      return;
    }
    const choices = [[2, 'Moved it'], [1, 'A little'], [0, 'Not this week']];
    const formNode = h('form', { class: 'vision-review-form' }, ...committed.map((item, index) => h('fieldset', {},
      h('legend', {}, item.title),
      ...choices.map(([score, label]) => h('label', { class: 'choice' }, h('input', { type: 'radio', name: `review-${index}`, value: String(score), required: true, checked: item.reviews?.[week] === score }), h('span', {}, label))))),
    h('button', { type: 'submit' }, 'Save review'));
    formNode.addEventListener('submit', event => {
      event.preventDefault();
      const scores = committed.map((item, index) => Number(formNode.querySelector(`input[name="review-${index}"]:checked`)?.value));
      update(draft => committed.forEach((item, index) => { const entry = draft.vision.find(vision => vision.id === item.id); if (entry) { entry.reviews = { ...(entry.reviews || {}), [week]: scores[index] }; entry.touched = getDayKey(); } }));
      saved(scores.some(score => score === 2) ? 'Review saved. Real progress this week.' : 'Review saved. Next week is a fresh one.');
      render();
    });
    box.replaceChildren(heading, h('p', { class: 'field-note' }, 'One tap each. Honest answers make the plan better.'), formNode);
  }

  // A letter to your future self, sealed until the day you choose.
  function renderLetters() {
    const box = $('#future-letter');
    if (!box) return;
    const today = getDayKey();
    const letters = getState().futureLetters;
    const ready = letters.filter(letter => letter.opens <= today);
    const sealed = letters.filter(letter => letter.opens > today);
    const text = h('textarea', { id: 'letter-text', rows: '5', maxlength: '4000', placeholder: 'Dear future me…' });
    const when = h('select', { id: 'letter-opens' }, [[3, 'In 3 months'], [6, 'In 6 months'], [12, 'In 1 year']].map(([months, label]) => h('option', { value: String(months), selected: months === 6 }, label)));
    const formNode = h('form', { class: 'letter-form' }, h('label', { for: 'letter-text' }, 'Write to who you’ll be. What do you hope has changed? What do you want to remember about now?'), text, h('label', { for: 'letter-opens' }, 'Open it'), when, h('button', { type: 'submit' }, 'Seal the letter'));
    formNode.addEventListener('submit', event => {
      event.preventDefault();
      if (!text.value.trim()) { text.focus(); return; }
      const date = new Date();
      date.setMonth(date.getMonth() + Number(when.value));
      update(state => state.futureLetters.push({ id: `letter-${crypto.randomUUID()}`, text: text.value.trim(), written: today, opens: getDayKey(date), opened: false }));
      saved(`Sealed. It opens on ${date.toLocaleDateString(undefined, { dateStyle: 'long' })}.`);
      renderLetters();
    });
    const readyNodes = ready.map(letter => {
      const body = h('div', { class: 'letter-body', hidden: !letter.opened }, ...letter.text.split(/\n+/).map(line => h('p', {}, line)));
      const open = h('button', { type: 'button' }, letter.opened ? 'Read again' : 'Open it');
      open.addEventListener('click', () => { body.hidden = false; open.hidden = true; update(state => { const entry = state.futureLetters.find(item => item.id === letter.id); if (entry) entry.opened = true; }); });
      return h('article', { class: 'letter-ready' }, h('p', { class: 'eyebrow' }, letter.opened ? 'Opened' : 'Ready to open'), h('h3', {}, `A letter from you, written ${new Date(`${letter.written}T12:00:00`).toLocaleDateString(undefined, { dateStyle: 'long' })}`), open, body);
    });
    box.replaceChildren(
      h('div', { class: 'section-heading' }, h('div', {}, h('p', { class: 'eyebrow' }, 'Time capsule'), h('h2', {}, 'Letter to future you'))),
      ...readyNodes,
      ...sealed.map(letter => h('p', { class: 'letter-sealed' }, `✉ Sealed letter · opens ${new Date(`${letter.opens}T12:00:00`).toLocaleDateString(undefined, { dateStyle: 'long' })}`)),
      formNode,
      h('p', { class: 'field-note' }, 'Sealed means hidden here until the date. It is saved on this device and, if you sign in, in your private account like your journal.'));
  }
}
