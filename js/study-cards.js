// Counting flashcards: how many are due, which a note makes, how long until a test. Its own small file, so
// Today and Progress can show the numbers without loading the whole study tool (study.js).
import { extractCards } from './card-maker.js';
import { getState } from './store.js';

export const DAY = 864e5;
export const NEW_PER_SESSION = 20;
export const hash = text => [...text].reduce((value, char) => (Math.imul(31, value) + char.charCodeAt(0)) | 0, 0).toString(36);

// Every card a note produces, including ones the person has hidden (marked `skipped`).
// AI-written cards, when present, replace the automatic ones; "::" lines are always kept.
export function noteCardCandidates(note) {
  const automatic = extractCards(note.body);
  const source = note.aiCards?.length ? [...automatic.filter(card => card.kind === 'manual'), ...note.aiCards.map(card => ({ ...card, kind: 'ai' }))] : automatic;
  const skipped = new Set(note.skipCards || []);
  return source.map(card => {
    const id = `n:${note.id}:${hash(card.front.toLowerCase())}`;
    return { id, front: card.front, back: card.back, kind: card.kind, deck: note.notebook, noteId: note.id, skipped: skipped.has(id) };
  });
}
export const cardsFromNote = note => noteCardCandidates(note).filter(card => !card.skipped);

export function allCards(state = getState()) {
  const fromNotes = state.studyNotes.flatMap(cardsFromNote);
  const manual = Object.entries(state.studyCards).filter(([, card]) => card.manual).map(([id, card]) => ({ id, front: card.front, back: card.back, deck: card.deck || 'General' }));
  return [...fromNotes, ...manual].map(card => ({ ...card, schedule: state.studyCards[card.id] || null }));
}


export const isDue = (card, now = Date.now()) => !card.schedule?.due || card.schedule.due <= now;
export function dueCount(state = getState()) {
  const cards = allCards(state);
  const reviews = cards.filter(card => card.schedule?.reps && isDue(card)).length;
  const fresh = Math.min(NEW_PER_SESSION, cards.filter(card => !card.schedule?.reps).length);
  return reviews + fresh;
}

// Days until a deck's test date (counting the test day), or null when no upcoming test is set.
export function daysUntilTest(deck, state = getState(), now = Date.now()) {
  const date = state.studyExams?.[deck];
  if (!date) return null;
  const [year, month, day] = date.split('-').map(Number);
  const today = new Date(now); today.setHours(12, 0, 0, 0);
  // Whole calendar days, so "Friday" is 3 days away on Tuesday at any hour.
  const days = Math.round((new Date(year, month - 1, day, 12).getTime() - today.getTime()) / DAY);
  return days >= 0 ? days : null;
}
// "Learned" = answered correctly at least twice in a row; "mastered" = scheduled three weeks out.
export const isLearned = card => (card.schedule?.reps || 0) >= 2;
export const isMastered = card => (card.schedule?.interval || 0) >= 21;
