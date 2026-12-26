// "Clear your head": type everything on your mind, one thing per line, and each line is sorted for you. A line
// with a day or time becomes a calendar event (or a repeat), "remind me…" a reminder, "add a habit…" a habit,
// and anything else goes on your to-do list. Read on this device, like Meridian's commands; nothing is sent.
import { eventProposal, parseCommand } from './commands.js';
import { understand } from './meridian-answers.js';
import { parseQuickAdd, readWhen } from './study-plan.js';
import { getState, update } from './store.js';

const MAX_LINES = 30;
// Proposals that save something (a "show" answer, like "what's due", isn't a thing to add).
const SAVES = new Set(['event', 'reminder', 'habit', 'goal', 'task', 'grade', 'note', 'water', 'sets', 'cardio', 'workout', 'verse', 'reading', 'faith']);
const tidy = line => line.replace(/^\s*(?:[-*•·]|\d+[.)]|\[ ?\])\s*/, '').replace(/\s+/g, ' ').trim();
const capital = text => text.charAt(0).toUpperCase() + text.slice(1);

function todo(title) {
  const text = capital(title.replace(/[.!]+$/, '')).slice(0, 120);
  return {
    kind: 'todo', icon: '☑', summary: `Add “${text}” to your to-do list.`,
    apply() {
      const id = `task-${crypto.randomUUID()}`;
      update(draft => { draft.focusTasks.push({ id, title: text, done: false, createdAt: Date.now() }); });
      return () => update(draft => { draft.focusTasks = draft.focusTasks.filter(task => task.id !== id); });
    }
  };
}

/** One line, sorted: { kind, icon, summary, apply() → undo }. */
export function sortThought(line, now = new Date(), state = getState()) {
  const text = tidy(line);
  if (!text || text.length < 2) return null;
  const command = parseCommand(text, now) || understand(text, now, { state });
  if (command?.apply && (SAVES.has(command.kind) || command.kind === 'event' || /^(?:add|log|save|remind|check)/i.test(command.confirm || ''))) {
    return {
      kind: command.kind, icon: /^Remind/.test(command.summary) ? '⏰' : command.kind === 'event' ? (command.followable?.parsed?.repeat && command.followable.parsed.repeat !== 'none' ? '🔁' : '📅') : command.kind === 'reminder' ? '⏰' : command.kind === 'habit' ? '🌱' : command.kind === 'goal' ? '🎯' : '✓',
      summary: command.summary.replace(/\.\s*It also plans (\d+) study sessions before it\./, ', with $1 study sessions before it.'),
      apply() {
        const result = command.apply();
        return typeof result === 'function' ? result : result?.undo || (() => {});
      }
    };
  }
  // A day or time the readers didn't take ("dentist tue 4pm"): a calendar event all the same.
  const when = readWhen(text, now);
  if (when.date || when.time || when.repeat !== 'none') {
    const parsed = parseQuickAdd(text, now);
    if (parsed && /[a-z]{2}/i.test(parsed.title)) {
      const proposal = eventProposal(parsed);
      return { kind: 'event', icon: parsed.repeat !== 'none' ? '🔁' : '📅', summary: proposal.summary, apply() { const result = proposal.apply(); return typeof result === 'function' ? result : result?.undo || (() => {}); } };
    }
  }
  return todo(text);
}

/** Every line of `text`, sorted (at most 30). */
export function sortThoughts(text, now = new Date(), state = getState()) {
  return String(text || '').split(/\r?\n/).map(tidy).filter(Boolean).slice(0, MAX_LINES).map(line => ({ line, ...sortThought(line, now, state) })).filter(item => item.apply);
}

/** Saves the picked ones; returns one undo for all of them. */
export function saveThoughts(items) {
  const undos = items.map(item => item.apply());
  return () => undos.reverse().forEach(undo => { try { undo(); } catch { /* already gone */ } });
}
