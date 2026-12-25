// Saves an event read from a sentence, the same way for the Calendar's quick add and for Meridian. A test also gets
// its date in Study, so study sessions are planned before it.
import { addCalendarEvent, getState, update } from './store.js';

/** `parsed` is what parseQuickAdd (js/study-plan.js) returns. `extra` can add a reminder or a source. Returns an undo. */
export function saveQuickEvent(parsed, extra = {}) {
  const state = getState();
  const back = [];
  let eventId = '';
  if (parsed.exam) {
    // Link to a class when its name is in the text ("Biology quiz" → Biology).
    const classes = [...new Set([...state.studyNotebooks, ...Object.values(state.studyCards).map(card => card.deck).filter(Boolean)])].filter(name => name !== 'General');
    const name = classes.find(item => parsed.title.toLowerCase().includes(item.toLowerCase())) || parsed.title;
    const [day, weight] = [state.studyExams[name], state.studyWeights[name]];
    update(draft => { draft.studyExams[name] = parsed.date; draft.studyWeights[name] = parsed.weight; });
    back.push(draft => { if (day) draft.studyExams[name] = day; else delete draft.studyExams[name]; if (weight) draft.studyWeights[name] = weight; else delete draft.studyWeights[name]; });
  }
  if (parsed.time || !parsed.exam || extra.reminder) {
    const id = `event-${crypto.randomUUID()}`;
    eventId = id;
    addCalendarEvent({
      id, title: parsed.title, date: parsed.date, time: parsed.time || '', type: parsed.type, minutes: parsed.minutes || undefined,
      recurrence: { frequency: parsed.repeat, interval: parsed.interval || 1, days: parsed.repeat === 'weekly' || parsed.nth ? parsed.days : [], until: parsed.until || '', ...(parsed.nth && parsed.repeat === 'monthly' ? { nth: parsed.nth } : {}) }, reminder: false, remindedFor: '', ...extra
    });
    back.push(draft => { draft.calendarEvents = draft.calendarEvents.filter(event => event.id !== id); });
  }
  const undo = () => update(draft => back.forEach(step => step(draft)));
  undo.eventId = eventId; // so a follow-up ("make it 7 instead") can change this one
  return undo;
}
