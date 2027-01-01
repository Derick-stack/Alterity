import { addCalendarEvent, getDayKey, getState, update, updateCalendarEvent } from '../store.js';
import { $, $$, confirmDialog, h, saved, toast } from '../ui.js';
import { slideIn } from '../interactions.js';
import { askToNotify } from '../reminders.js';
import { addToPhoneCalendar } from '../phone-calendar.js';
import { addDays, dateKey, dayCodes, fromKey, googleCalendarUrl, occursOn, parseICS, routinesForDate, serializeICS, startOfWeek } from '../calendar-utils.js';
import { howOften } from '../commands.js';
import { ensureEventPush } from '../push.js';
import { saveQuickEvent } from '../quick-event.js';
import { STUDY_TIMES, WEIGHTS, guessWeight, parseQuickAdd, sessionsFor } from '../study-plan.js';

const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const dayLabels = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const eventTypes = [
  ['workout', 'Workout'], ['faith', 'Prayer / faith'], ['focus', 'Focus block'],
  ['deadline', 'Goal deadline'], ['custom', 'Custom']
];

export function initCalendar() {
  let cursor = fromKey(getDayKey());
  let view = 'month';
  let selected = getDayKey();
  let studyPlan = { blocks: [], byDate: {}, summary: [] };
  const grid = $('#calendar-grid');
  const title = $('#calendar-heading');
  const range = $('#calendar-range');
  const eventStatus = $('#calendar-status');
  const viewButtons = $$('[data-calendar-view]');

  viewButtons.forEach(button => button.addEventListener('click', () => {
    view = button.dataset.calendarView;
    render();
  }));
  $('#calendar-prev').addEventListener('click', () => moveCursor(-1));
  $('#calendar-next').addEventListener('click', () => moveCursor(1));
  $('#calendar-today').addEventListener('click', () => { cursor = fromKey(getDayKey()); selected = getDayKey(); render(); });
  $('#calendar-add').addEventListener('click', () => openEventDialog(selected));
  $('#calendar-export').addEventListener('click', () => { $('.cal-more').open = false; exportICS(); });
  $('#calendar-import-button').addEventListener('click', () => { $('.cal-more').open = false; $('#calendar-import').click(); });
  $('#calendar-feed').addEventListener('click', () => { $('.cal-more').open = false; import('../calendar-feed.js').then(module => module.openCalendarFeed()); });
  document.addEventListener('click', event => { const menu = $('.cal-more'); if (menu?.open && !menu.contains(event.target)) menu.open = false; });
  $('#calendar-import').addEventListener('change', importICS);
  initQuickAdd();
  render();
  if (location.hash === '#feed') import('../calendar-feed.js').then(module => module.openCalendarFeed());

  function moveCursor(direction) {
    if (view === 'month') cursor = new Date(cursor.getFullYear(), cursor.getMonth() + direction, 1);
    else cursor = addDays(cursor, direction * (view === 'week' ? 7 : 1));
    render();
    slideIn(grid, direction);
  }

  function render() {
    studyPlan = buildStudyPlan();
    renderStudyPlan();
    viewButtons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.calendarView === view)));
    title.textContent = view === 'day' ? cursor.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }) : cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const first = view === 'month' ? startOfWeek(new Date(cursor.getFullYear(), cursor.getMonth(), 1)) : view === 'week' ? startOfWeek(cursor) : cursor;
    const count = view === 'month' ? 42 : view === 'week' ? 7 : 1;
    const last = addDays(first, count - 1);
    range.textContent = view === 'month' ? '' : count === 1 ? first.getFullYear() : `${first.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${last.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
    // Already there? Then the button would do nothing.
    $('#calendar-today').hidden = selected === getDayKey() && fromKey(getDayKey()) >= first && fromKey(getDayKey()) <= last && (view !== 'month' || cursor.getMonth() === new Date().getMonth());
    $('#calendar-prev').setAttribute('aria-label', `Previous ${view}`);
    $('#calendar-next').setAttribute('aria-label', `Next ${view}`);
    grid.className = `calendar-grid calendar-view-${view}`;
    grid.replaceChildren();
    if (view !== 'day') dayLabels.forEach(label => grid.append(h('div', { class: 'calendar-weekday', 'aria-hidden': 'true' }, label)));
    for (let offset = 0; offset < count; offset += 1) {
      const date = addDays(first, offset);
      grid.append(renderDay(date));
    }
    const eventCount = getState().calendarEvents.length;
    eventStatus.textContent = `${eventCount} saved event${eventCount === 1 ? '' : 's'}.${eventCount && matchMedia('(hover:hover) and (pointer:fine)').matches ? ' Drag an event to another day to move it.' : ''}`;
    renderAgenda();
  }

  // The list under the calendar: everything on the selected day, readable at full width.
  function renderAgenda() {
    const panel = $('#calendar-agenda');
    if (view === 'day') { panel.hidden = true; return; }
    panel.hidden = false;
    const date = fromKey(selected);
    const events = getEventsForDay(date);
    const habits = Object.values(getState().habits[selected] || {}).filter(Boolean).length;
    const add = h('button', { type: 'button', class: 'ghost small-btn' }, '+ Add');
    add.addEventListener('click', () => openEventDialog(selected));
    const heading = selected === getDayKey() ? 'Today' : date.toLocaleDateString(undefined, { weekday: 'long' });
    panel.replaceChildren(
      h('div', { class: 'agenda-head' }, h('div', {}, h('h2', {}, heading), h('p', {}, `${date.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}${habits ? ` · ✓ ${habits} habit${habits === 1 ? '' : 's'} done` : ''}`)), add),
      events.length ? h('ul', { class: 'agenda-list' }, events.map(event => renderAgendaItem(event, date))) : h('p', { class: 'agenda-empty' }, 'Nothing planned. Tap “+ Add” to schedule something.'));
  }

  function renderAgendaItem(event, date) {
    const editable = !event.readOnly && !event.virtual;
    const item = h('li', { class: `agenda-item type-${event.type}` },
      h('span', { class: 'agenda-time' }, event.time ? formatTime(event.time) : 'All day'),
      h('span', { class: 'agenda-main' }, h('strong', {}, event.title), h('small', {}, `${event.typeLabel || typeLabel(event.type)}${event.recurrence && event.recurrence.frequency !== 'none' ? ' · repeats' : ''}`)));
    if (event.study) item.append(h('span', { class: 'agenda-actions' }, h('a', { class: 'btn ghost small-btn', href: 'focus.html#study' }, 'Start')));
    if (editable) {
      const edit = h('button', { type: 'button', class: 'ghost small-btn' }, 'Edit');
      edit.addEventListener('click', () => openEventDialog(event.date, event));
      const remove = h('button', { type: 'button', class: 'x', 'aria-label': `Delete ${event.title}` }, '×');
      remove.addEventListener('click', () => deleteEvent(event, date));
      // Send it to the calendar you already use: Google opens prefilled; Apple and Outlook get a .ics file.
      const google = h('a', { class: 'ghost small-btn btn', href: googleCalendarUrl(event), target: '_blank', rel: 'noopener noreferrer', 'aria-label': `Add ${event.title} to Google Calendar` }, 'Google');
      const apple = h('button', { type: 'button', class: 'ghost small-btn', 'aria-label': `Add ${event.title} to Apple or Outlook calendar` }, '.ics');
      apple.addEventListener('click', () => downloadFile(`${(event.title || 'event').replace(/[^\w-]+/g, '-').slice(0, 40)}.ics`, serializeICS([getState().calendarEvents.find(item => item.id === event.id) || event]), 'text/calendar;charset=utf-8'));
      const send = h('details', { class: 'agenda-send' }, h('summary', { 'aria-label': `Add ${event.title} to another calendar` }, 'Add to…'), h('span', {}, google, apple));
      item.append(h('span', { class: 'agenda-actions' }, send, edit, remove));
    }
    if (event.removable) {
      const remove = h('button', { type: 'button', class: 'x', 'aria-label': `${event.removable === 'log' ? 'Delete' : 'Remove'} ${event.title}`, 'data-remove-workout': event.removable }, '×');
      remove.addEventListener('click', () => (event.removable === 'log' ? deleteWorkoutLog(event) : removePlanned(event, date)));
      item.append(h('span', { class: 'agenda-actions' }, remove));
    }
    item.dataset.date = dateKey(date);
    return item;
  }

  // A workout logged by mistake: removed from history (and its guided session, if it had one), with Undo.
  async function deleteWorkoutLog(event) {
    const ok = await confirmDialog({ title: 'Delete this workout?', message: `“${event.title}” on ${fromKey(event.date).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })} will be removed from your history and counts.`, confirmLabel: 'Delete workout' });
    if (!ok) return;
    const before = getState();
    const log = before.workoutLogs.find(item => item.id === event.id);
    const session = before.workoutSessions.find(item => item.id === event.id);
    update(state => { state.workoutLogs = state.workoutLogs.filter(item => item.id !== event.id); state.workoutSessions = state.workoutSessions.filter(item => item.id !== event.id); });
    toast('Workout deleted.', { actionLabel: 'Undo', duration: 6000, onAction: () => { update(state => { if (log) state.workoutLogs.unshift(log); if (session) state.workoutSessions.unshift(session); }); render(); } });
    render();
  }

  // A planned workout comes from your weekly plan: skip just this date, or take it off this weekday.
  function removePlanned(event, date) {
    const weekday = date.toLocaleDateString(undefined, { weekday: 'long' });
    const dialog = h('dialog', { class: 'dialog', 'aria-labelledby': 'remove-plan-title' });
    const once = h('button', { type: 'button', value: 'once' }, 'Skip this day only');
    const always = h('button', { type: 'button', class: 'ghost', value: 'always' }, `Remove from every ${weekday}`);
    const cancel = h('button', { type: 'button', class: 'ghost', value: 'cancel' }, 'Cancel');
    dialog.append(h('h2', { id: 'remove-plan-title' }, `Remove “${event.title}”?`), h('p', {}, `It’s part of your weekly plan. The routine itself stays saved in Workouts.`), h('div', { class: 'dialog-actions' }, cancel, always, once));
    const close = () => { dialog.close(); dialog.remove(); };
    const change = mutate => {
      const before = JSON.parse(JSON.stringify(getState().workoutRoutines.find(routine => routine.id === event.routineId) || null));
      update(state => { const routine = state.workoutRoutines.find(item => item.id === event.routineId); if (routine) mutate(routine); });
      close();
      render();
      return before;
    };
    once.addEventListener('click', () => {
      const before = change(routine => { routine.skip = [...new Set([...(routine.skip || []), event.date])].slice(-60); });
      toast(`Skipped ${event.title} on ${weekday}.`, { actionLabel: 'Undo', duration: 6000, onAction: () => restore(before) });
    });
    always.addEventListener('click', () => {
      const before = change(routine => { routine.days = routine.days.filter(day => day !== date.getDay()); if (!routine.days.length) routine.active = false; });
      toast(`${event.title} is off your ${weekday}s.`, { actionLabel: 'Undo', duration: 6000, onAction: () => restore(before) });
    });
    cancel.addEventListener('click', close);
    dialog.addEventListener('cancel', close);
    document.body.append(dialog);
    dialog.showModal();
    once.focus();
  }
  function restore(routine) {
    if (!routine) return;
    update(state => { state.workoutRoutines = state.workoutRoutines.map(item => (item.id === routine.id ? routine : item)); });
    render();
  }

  function formatTime(value) {
    const [hours, minutes] = value.split(':').map(Number);
    return new Date(2000, 0, 1, hours, minutes).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  function deleteEvent(event, date) {
    const saved = getState().calendarEvents.find(item => item.id === event.id);
    const restore = () => { update(state => { state.calendarEvents = [saved, ...state.calendarEvents.filter(item => item.id !== saved.id)]; }); render(); };
    const all = () => {
      update(state => { state.calendarEvents = state.calendarEvents.filter(item => item.id !== event.id); });
      toast(`Deleted “${event.title}”.`, { actionLabel: 'Undo', duration: 6000, onAction: restore });
      render();
    };
    if (!date || (event.recurrence?.frequency || 'none') === 'none') { all(); return; }
    // It repeats: this day, or all of them?
    const day = date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
    const once = h('button', { type: 'button' }, 'Skip this day only');
    const always = h('button', { type: 'button', class: 'ghost' }, 'Delete every one');
    const cancel = h('button', { type: 'button', class: 'ghost' }, 'Cancel');
    const dialog = h('dialog', { class: 'dialog', 'aria-labelledby': 'delete-repeat-title' }, h('h2', { id: 'delete-repeat-title' }, `Remove “${event.title}”?`), h('p', {}, `It repeats. Skip ${day}, or delete all of them?`), h('div', { class: 'dialog-actions' }, cancel, always, once));
    once.addEventListener('click', () => {
      dialog.close();
      updateCalendarEvent(event.id, { skip: [...(saved.skip || []), dateKey(date)] });
      toast(`Skipped “${event.title}” on ${day}.`, { actionLabel: 'Undo', duration: 6000, onAction: restore });
      render();
    });
    always.addEventListener('click', () => { dialog.close(); all(); });
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
    once.focus();
  }

  function renderDay(date) {
    const key = dateKey(date);
    const today = key === getDayKey();
    const outsideMonth = view === 'month' && date.getMonth() !== cursor.getMonth();
    const events = getEventsForDay(date);
    const cell = h('section', { class: `calendar-day${today ? ' is-today' : ''}${outsideMonth ? ' is-outside' : ''}${key === selected ? ' is-selected' : ''}`, 'aria-label': `${date.toLocaleDateString(undefined, { dateStyle: 'full' })}${today ? ', today' : ''}, ${events.length} event${events.length === 1 ? '' : 's'}` });
    const dayButton = h('button', { type: 'button', class: 'calendar-day-number', 'aria-pressed': String(key === selected), 'aria-label': `Show ${date.toLocaleDateString(undefined, { dateStyle: 'full' })}` }, String(date.getDate()));
    const select = () => {
      selected = key;
      if (view === 'day') return;
      $$('.calendar-day.is-selected', grid).forEach(day => day.classList.remove('is-selected'));
      $$('.calendar-day-number[aria-pressed="true"]', grid).forEach(button => button.setAttribute('aria-pressed', 'false'));
      cell.classList.add('is-selected');
      dayButton.setAttribute('aria-pressed', 'true');
      renderAgenda();
      if (matchMedia('(max-width: 640px)').matches) $('#calendar-agenda').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };
    dayButton.addEventListener('click', select);
    cell.addEventListener('click', event => { if (!event.target.closest('.calendar-event, button')) select(); });
    cell.append(h('div', { class: 'calendar-day-head', 'data-weekday': date.toLocaleDateString(undefined, { weekday: 'short' }) }, dayButton, renderHabitIndicator(key)));
    const list = h('ul', { class: 'calendar-day-events', 'aria-label': `Events for ${date.toLocaleDateString()}` });
    events.forEach(event => list.append(renderEvent(event, date)));
    if (view === 'month' && events.length > 3) {
      list.replaceChildren(...events.slice(0, 3).map(event => renderEvent(event, date)));
      list.append(h('li', { class: 'calendar-more' }, `+${events.length - 3}`, h('span', { class: 'calendar-more-word' }, ' more')));
    }
    cell.append(list);
    cell.addEventListener('dragover', event => { if (event.dataTransfer?.types.includes('text/plain')) event.preventDefault(); });
    cell.addEventListener('drop', event => {
      event.preventDefault();
      const id = event.dataTransfer?.getData('text/plain');
      const saved = getState().calendarEvents.find(item => item.id === id);
      if (!saved || saved.date === key) return;
      const dayShift = Math.round((fromKey(key) - fromKey(saved.date)) / 86400000);
      const recurrence = { ...(saved.recurrence || { frequency: 'none', interval: 1, days: [], until: '' }) };
      if (recurrence.frequency === 'weekly' && recurrence.days?.length) {
        recurrence.days = recurrence.days.map(code => dayCodes[(dayCodes.indexOf(code) + dayShift + 7) % 7]);
      }
      updateCalendarEvent(id, { date: key, recurrence, remindedFor: '' });
      toast(`Moved “${saved.title}” to ${date.toLocaleDateString()}.`, { actionLabel: 'Undo', duration: 5000, onAction: () => { updateCalendarEvent(id, { date: saved.date, recurrence: saved.recurrence, remindedFor: saved.remindedFor || '' }); render(); } });
      render();
    });
    return cell;
  }

  function renderHabitIndicator(key) {
    const habits = getState().habits[key] || {};
    const count = Object.values(habits).filter(Boolean).length;
    return count ? h('span', { class: 'habit-indicator has-habits', title: `${count} habit${count === 1 ? '' : 's'} completed`, 'aria-label': `${count} habit${count === 1 ? '' : 's'} completed` }, `✓${count}`) : '';
  }

  function renderEvent(event, occurrenceDate) {
    const label = event.typeLabel || typeLabel(event.type);
    const item = h('li', { class: `calendar-event type-${event.type}`, draggable: !event.readOnly, tabindex: '0', title: `${event.time ? `${formatTime(event.time)} · ` : ''}${event.title} (${label})` },
      h('span', { class: 'event-marker', 'aria-hidden': 'true' }, eventIcon(event.type)),
      h('span', { class: 'event-type' }, label),
      h('span', { class: 'event-time' }, event.time ? formatTime(event.time).replace(/\s?(AM|PM)$/i, match => match.trim().charAt(0).toLowerCase()) : ''),
      h('span', { class: 'event-title' }, event.title));
    if (!event.readOnly && !event.virtual) {
      item.addEventListener('dragstart', drag => {
        drag.dataTransfer?.setData('text/plain', event.id);
        if (drag.dataTransfer) drag.dataTransfer.effectAllowed = 'move';
      });
      item.addEventListener('keydown', keyEvent => {
        if (keyEvent.key === 'Enter' || keyEvent.key === ' ') {
          keyEvent.preventDefault();
          openEventDialog(event.date, event);
        }
      });
      item.addEventListener('click', click => {
        if (!click.target.closest('button')) openEventDialog(event.date, event);
      });
      const remove = h('button', { class: 'x event-delete', type: 'button', 'aria-label': `Delete ${event.title}${event.recurrence?.frequency !== 'none' ? ' (it repeats)' : ''}` }, '×');
      remove.addEventListener('click', click => { click.stopPropagation(); deleteEvent(event, occurrenceDate); });
      item.append(remove);
    }
    if (event.virtual) item.setAttribute('aria-label', `${event.typeLabel}: ${event.title}`);
    item.dataset.date = dateKey(occurrenceDate);
    return item;
  }

  function getEventsForDay(date) {
    const key = dateKey(date);
    const state = getState();
    const plannedWorkouts = routinesForDate(state.workoutRoutines, date).map(routine => ({
      id: `planned-${routine.id}-${key}`, routineId: routine.id, title: routine.title, date: key, time: '09:00', type: 'workout', typeLabel: 'Planned workout', virtual: true, readOnly: true, removable: 'planned'
    }));
    const recurring = state.calendarEvents.filter(event => occursOn(event, date));
    const logs = state.workoutLogs.filter(log => (log.date || log.d) === key).map(log => ({
      id: log.id, title: log.title || log.t || 'Workout completed', date: key, time: '', type: 'workout', typeLabel: 'Completed workout', virtual: true, readOnly: true, removable: 'log'
    }));
    const deadlines = state.goals.filter(goal => goal.dueDate === key && !goal.done).map(goal => ({
      id: `goal-${goal.id || goal.title}`, title: goal.title || goal.t || 'Goal deadline', date: key, time: '', type: 'deadline', typeLabel: 'Goal deadline', virtual: true, readOnly: true
    }));
    const study = (studyPlan.byDate[key] || []).map(block => ({
      id: `${block.id}-${key}`, title: `${block.kind}: ${block.name}`, date: key, time: block.time, type: 'focus', study: true,
      typeLabel: `Study block · ${block.minutes} min${block.moved ? ' · moved to fit' : ''}`, virtual: true, readOnly: true
    }));
    const tests = Object.entries(state.studyExams).filter(([name, date]) => date === key && !recurring.some(event => event.title.toLowerCase().includes(name.toLowerCase()))).map(([name]) => ({
      id: `exam-${name}-${key}`, title: name, date: key, time: '', type: 'deadline', typeLabel: WEIGHTS[state.studyWeights[name] || guessWeight(name)].label, virtual: true, readOnly: true
    }));
    return [...plannedWorkouts, ...recurring, ...logs, ...deadlines, ...study, ...tests].sort((left, right) => (left.time || '').localeCompare(right.time || '') || left.title.localeCompare(right.title));
  }

  function openEventDialog(dateKeyValue, existing = null) {
    const dialog = h('dialog', { class: 'dialog calendar-dialog', 'aria-labelledby': 'calendar-dialog-title' });
    const title = h('input', { id: 'event-name', type: 'text', maxlength: '100', required: true, value: existing?.title || '' });
    const date = h('input', { id: 'event-date', type: 'date', required: true, value: existing?.date || dateKeyValue });
    const time = h('input', { id: 'event-time', type: 'time', value: existing ? existing.time : '09:00' });
    const type = h('select', { id: 'event-type' }, eventTypes.map(([value, label]) => h('option', { value, selected: (existing?.type || 'custom') === value }, label)));
    const existingDays = existing?.recurrence?.days || [];
    const startDay = existing ? dayCodes[fromKey(existing.date).getDay()] : '';
    const existingRepeat = existing?.recurrence?.frequency === 'monthly' && existing.recurrence.nth?.length ? 'monthly-nth' : existing?.recurrence?.frequency === 'weekly' && (existingDays.length > 1 || (existingDays.length === 1 && existingDays[0] !== startDay)) ? 'custom' : existing?.recurrence?.frequency || 'none';
    const recurrence = h('select', { id: 'event-recurrence' }, [['none', 'Does not repeat'], ['daily', 'Every day'], ['weekly', 'Every week'], ['custom', 'Custom weekdays'], ['monthly', 'Every month (same date)'], ['monthly-nth', 'Every month (same weekday, like the 1st Sunday)'], ['yearly', 'Every year']].map(([value, label]) => h('option', { value, selected: existingRepeat === value }, label)));
    const until = h('input', { id: 'event-until', type: 'date', value: existing?.recurrence?.until || '' });
    const days = h('fieldset', { class: 'calendar-days-picker', hidden: true }, h('legend', {}, 'Repeat on'), dayCodes.slice(1).concat(dayCodes[0]).map(code => {
      const index = dayCodes.indexOf(code);
      return h('label', { class: 'choice' }, h('input', { type: 'checkbox', name: 'repeat-day', value: code, checked: existing?.recurrence?.days?.includes(code) || (existing?.recurrence?.frequency === 'weekly' && existing.date === dateKeyValue && code === dayCodes[fromKey(dateKeyValue).getDay()]) }), h('span', {}, dayNames[index]));
    }));
    const reminder = h('input', { id: 'event-reminder', type: 'checkbox', checked: Boolean(existing?.reminder) });
    const message = h('p', { class: 'form-error', role: 'alert', hidden: true });
    const close = h('button', { type: 'button', class: 'ghost' }, 'Cancel');
    close.addEventListener('click', () => dialog.close());
    recurrence.addEventListener('change', () => { days.hidden = recurrence.value !== 'custom'; });
    days.hidden = recurrence.value !== 'custom';
    const form = h('form', { class: 'calendar-event-form' },
      h('label', { for: 'event-name' }, 'Event name'), title,
      h('label', { for: 'event-date' }, 'Date'), date,
      h('label', { for: 'event-time' }, 'Time ', h('span', { class: 'field-note' }, '(empty means all day)')), time,
      h('label', { for: 'event-type' }, 'Type'), type,
      h('label', { for: 'event-recurrence' }, 'Repeat'), recurrence,
      days,
      h('label', { for: 'event-until' }, 'Repeat until (optional)'), until,
      h('label', { class: 'choice', for: 'event-reminder' }, reminder, h('span', {}, 'Remind me')),
      h('p', { class: 'field-note' }, 'Signed in with notifications allowed, it can reach you with Alterity closed. Otherwise it shows while Alterity is open. To be extra sure, save, then add it to your phone’s calendar.'),
      message,
      h('div', { class: 'dialog-actions' }, close, h('button', { type: 'submit' }, existing ? 'Save changes' : 'Add event')));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!title.value.trim()) { message.hidden = false; message.textContent = 'Enter an event name.'; title.focus(); return; }
      if (until.value && until.value < date.value) { message.hidden = false; message.textContent = 'The repeat-until date must be on or after the event date.'; until.focus(); return; }
      const selectedDays = $$('input[name="repeat-day"]:checked', days).map(input => input.value);
      if (recurrence.value === 'custom' && !selectedDays.length) { message.hidden = false; message.textContent = 'Choose at least one day for this repeat pattern.'; return; }
      if (reminder.checked) await askToNotify();
      const repeat = recurrence.value;
      const weeklyDays = repeat === 'custom' ? selectedDays : repeat === 'weekly' ? [dayCodes[fromKey(date.value).getDay()]] : [];
      const frequency = repeat === 'custom' ? 'weekly' : repeat === 'monthly-nth' ? 'monthly' : repeat;
      // "The 1st Sunday": kept as it was when the weekday didn't change, else read from the date.
      const startCode = dayCodes[fromKey(date.value).getDay()];
      const nth = repeat !== 'monthly-nth' ? null : existing?.recurrence?.nth?.length && existing.recurrence.days?.[0] === startCode ? existing.recurrence.nth : [Math.ceil(fromKey(date.value).getDate() / 7) > 4 ? 0 : Math.ceil(fromKey(date.value).getDate() / 7)];
      // "Every other week", said to Meridian, stays that way when the event is edited here.
      const interval = existing?.recurrence?.frequency === frequency ? existing.recurrence.interval || 1 : 1;
      const savedEvent = {
        title: title.value.trim(), date: date.value, time: time.value, type: type.value,
        recurrence: { frequency, interval, days: nth ? [startCode] : weeklyDays, until: until.value, ...(nth ? { nth } : {}) },
        reminder: reminder.checked, remindedFor: ''
      };
      if (existing) updateCalendarEvent(existing.id, savedEvent);
      else addCalendarEvent(savedEvent);
      // So the reminder also arrives with the app closed (signed in, push supported).
      if (reminder.checked) void ensureEventPush();
      dialog.close();
      const message = existing ? 'Event updated.' : 'Event saved.';
      if (reminder.checked) saved(message, { duration: 9000, actionLabel: 'Add to phone calendar', onAction: () => addToPhoneCalendar({ id: existing?.id || getState().calendarEvents[0].id, ...savedEvent }) });
      else saved(message);
      render();
    });
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    dialog.append(h('h2', { id: 'calendar-dialog-title' }, existing ? 'Edit event' : 'Add event'), form);
    document.body.append(dialog);
    dialog.showModal();
    title.focus();
  }

  // Your events stay put; the study plan fits around them.
  function buildStudyPlan() {
    return sessionsFor(getState());
  }

  function renderStudyPlan() {
    const panel = $('#study-plan');
    if (!panel) return;
    const state = getState();
    const timeSelect = h('select', { id: 'study-time' }, STUDY_TIMES.map(([value, label]) => h('option', { value, selected: state.studyPrefs.time === value }, label)));
    timeSelect.addEventListener('change', () => { update(draft => { draft.studyPrefs.time = timeSelect.value; }); toast('Study blocks moved to your best time.'); render(); });
    const rows = studyPlan.summary.map(item => {
      const id = `weight-${item.name.replace(/[^a-z0-9]+/gi, '-')}`;
      const weight = h('select', { id, 'aria-label': `How big is ${item.name}?` }, Object.entries(WEIGHTS).map(([value, info]) => h('option', { value, selected: item.weight === value }, info.label)));
      weight.addEventListener('change', () => { update(draft => { draft.studyWeights[item.name] = weight.value; }); render(); });
      const remove = h('button', { type: 'button', class: 'x', 'aria-label': `Remove ${item.name} and its study plan` }, '×');
      remove.addEventListener('click', () => {
        const before = { date: state.studyExams[item.name], weight: state.studyWeights[item.name] };
        update(draft => { delete draft.studyExams[item.name]; delete draft.studyWeights[item.name]; });
        toast(`${item.name} removed.`, { actionLabel: 'Undo', duration: 5000, onAction: () => { update(draft => { draft.studyExams[item.name] = before.date; if (before.weight) draft.studyWeights[item.name] = before.weight; }); render(); } });
        render();
      });
      const when = fromKey(item.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
      const next = item.next ? `Next: ${item.next.kind.toLowerCase()} ${item.next.date === getDayKey() ? 'today' : fromKey(item.next.date).toLocaleDateString(undefined, { weekday: 'long' })} at ${formatTime(item.next.time)}` : 'No sessions left before the test.';
      const notes = [
        `${item.planned} of ${item.wanted} sessions planned`,
        item.moved ? `${item.moved} moved earlier to fit your week` : '',
        item.late ? `started late, so ${item.late} skipped` : '',
        item.lost ? `${item.lost} didn't fit. Free up a slot or start sooner` : ''
      ].filter(Boolean).join(' · ');
      return h('li', { class: `study-plan-item${item.lost || item.late ? ' is-tight' : ''}` },
        h('div', {}, h('strong', {}, item.name), h('span', { class: 'field-note' }, ` · ${when}`), h('p', { class: 'field-note' }, notes), h('p', { class: 'field-note' }, next)),
        h('div', { class: 'study-plan-controls' }, weight, remove));
    });
    panel.replaceChildren(
      h('div', { class: 'section-heading' }, h('div', {}, h('p', { class: 'eyebrow' }, 'Worked back from your tests'), h('h2', {}, 'Study plan')),
        h('div', { class: 'study-time' }, h('label', { for: 'study-time' }, 'Best time to study'), timeSelect)),
      rows.length ? h('ul', { class: 'study-plan-list' }, rows) : h('p', { class: 'empty' }, 'No tests coming up. Type one in the box above, like “Bio test Friday”, or set a test date on a class in Study.'),
      h('p', { class: 'field-note' }, 'Study blocks fill free slots, skip the 90 minutes after practice or a workout, and move earlier when a day is packed. Your own events never move. At most two blocks a day.'));
  }

  // Type it the way you'd say it: "Bio test Friday 3pm", "Practice Tue and Thu 4-6pm every week".
  function initQuickAdd() {
    const form = $('#quick-add');
    if (!form) return;
    const input = $('#quick-add-input');
    const preview = $('#quick-add-preview');
    const describe = () => {
      const parsed = parseQuickAdd(input.value);
      if (!parsed) { preview.textContent = ''; return null; }
      const when = fromKey(parsed.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
      const repeat = parsed.interval > 1 || parsed.nth ? ` · ${howOften(parsed.repeat, parsed.days, parsed.date, parsed.interval, parsed.nth)}` : ['daily', 'monthly', 'yearly'].includes(parsed.repeat) ? ` · every ${{ daily: 'day', monthly: 'month', yearly: 'year' }[parsed.repeat]}` : parsed.repeat === 'weekly' ? ` · every ${parsed.days.map(code => dayNames[dayCodes.indexOf(code)].slice(0, 3)).join(', ')}` : '';
      const last = parsed.until ? ` until ${fromKey(parsed.until).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : '';
      const extra = `${parsed.once ? ` · just this one (it can’t repeat on the ${parsed.once} of every month yet)` : ''}${parsed.exam ? ` · plans ${WEIGHTS[parsed.weight].offsets.length} study sessions` : ''}`;
      preview.textContent = `${parsed.title} · ${when}${parsed.time ? ` · ${formatTime(parsed.time)}${parsed.minutes ? ` for ${parsed.minutes} min` : ''}` : ''}${repeat}${last} · ${typeLabel(parsed.type)}${extra}`;
      return parsed;
    };
    input.addEventListener('input', describe);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const parsed = describe();
      if (!parsed) { input.focus(); return; }
      saveQuickEvent(parsed);
      selected = parsed.date;
      cursor = fromKey(parsed.date);
      input.value = '';
      preview.textContent = '';
      saved(parsed.exam ? `${parsed.title} added, with a study plan.` : `${parsed.title} added.`);
      render();
    });
  }

  function exportICS() {
    downloadFile('alterity-calendar.ics', serializeICS(getState().calendarEvents), 'text/calendar;charset=utf-8');
    toast('Calendar exported as an ICS file.');
  }

  async function importICS(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 1024 * 1024) { toast('That calendar file is too large (1 MB max).'); return; }
    try {
      const text = await file.text();
      const imported = parseICS(text);
      if (!imported.length) { toast('No supported calendar events were found.'); return; }
      update(state => {
        state.calendarEvents.unshift(...imported);
        state.firstWeek.calendarEvent = true;
      });
      render();
      toast(`${imported.length} event${imported.length === 1 ? '' : 's'} imported.`);
    } catch {
      toast('Could not read that calendar file. Use a valid ICS file.');
    }
  }
}

function typeLabel(type) {
  return eventTypes.find(([value]) => value === type)?.[1] || 'Custom';
}

function eventIcon(type) {
  const paths = {
    workout: 'M6 8v8m12-8v8M3 10v4m18-4v4M6 12h12',
    faith: 'M12 3v18m-7-11h14m-12-4h10',
    focus: 'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
    deadline: 'M5 21V4m0 1h13l-3 4 3 4H5',
    custom: 'M5 5h14v14H5zM8 9h8m-8 4h8m-8 4h5'
  };
  const svg = h('svg', { viewBox: '0 0 24 24', focusable: 'false' });
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.append(h('path', { d: paths[type] || paths.custom }));
  return svg;
}

function downloadFile(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = h('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
