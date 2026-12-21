// What the tutor chat is told besides the conversation: study info only (today's date, test dates,
// study done today, weak topics, facts it was asked to remember) and the few note excerpts that best
// match the question. No habits, health, faith or contact details.
import { getDayKey, getState, update } from './store.js';

const STOP = new Set('a an and are as at be but by can do does for from how i if in into is it its me my of on or so than that the then this to was what when where which who why will with you your yes no not about just like get got make'.split(' '));
const words = text => String(text).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]+/g)?.filter(word => word.length > 1 && !STOP.has(word)) || [];
const stem = word => word.replace(/(ies|es|s|ing|ed)$/, '') || word;

/** Splits notes into short passages (by blank line, about 700 characters at most). */
export function noteChunks(notes) {
  return notes.flatMap(note => {
    const paragraphs = String(note.body || '').split(/\n\s*\n/).map(part => part.trim()).filter(Boolean);
    const chunks = [];
    let current = '';
    for (const paragraph of paragraphs) {
      if (current && current.length + paragraph.length > 700) { chunks.push(current); current = ''; }
      current = current ? `${current}\n${paragraph}` : paragraph;
      while (current.length > 900) { chunks.push(current.slice(0, 700)); current = current.slice(700); }
    }
    if (current) chunks.push(current);
    return chunks.map(text => ({ title: note.title || 'Note', notebook: note.notebook || '', unit: note.unit || '', text }));
  });
}

/**
 * The note passages that best match a question: keyword overlap weighted by how rare each word is
 * (so "stoichiometry" counts more than "chapter"), plus a bonus when the title, class or unit matches.
 * Returns at most `limit` passages within `budget` characters, best first. Runs on the device.
 */
export function searchNotes(question, notes = getState().studyNotes, { limit = 3, budget = 3500 } = {}) {
  const query = [...new Set(words(question).map(stem))];
  if (!query.length) return [];
  const chunks = noteChunks(notes);
  if (!chunks.length) return [];
  const bags = chunks.map(chunk => { const bag = new Map(); words(chunk.text).forEach(word => { const key = stem(word); bag.set(key, (bag.get(key) || 0) + 1); }); return bag; });
  const rarity = Object.fromEntries(query.map(word => [word, Math.log(1 + chunks.length / (1 + bags.filter(bag => bag.has(word)).length))]));
  const scored = chunks.map((chunk, index) => {
    const label = new Set(words(`${chunk.title} ${chunk.notebook} ${chunk.unit}`).map(stem));
    const score = query.reduce((sum, word) => sum + (bags[index].has(word) ? rarity[word] * (1 + Math.log(bags[index].get(word))) : 0) + (label.has(word) ? rarity[word] : 0), 0);
    return { ...chunk, score };
  }).filter(chunk => chunk.score > 0).sort((a, b) => b.score - a.score);
  const picked = [];
  let used = 0;
  for (const chunk of scored) {
    if (picked.length >= limit || used + chunk.text.length > budget) break;
    picked.push(chunk);
    used += chunk.text.length;
  }
  return picked;
}

export const excerptText = chunks => chunks.map(chunk => `[${[chunk.notebook, chunk.unit, chunk.title].filter(Boolean).join(' › ')}]\n${chunk.text}`).join('\n\n');

/** The study info line block sent with tutor chats. */
export function studyInfo(state = getState(), now = new Date()) {
  const today = getDayKey(now);
  const day = 864e5;
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const tests = Object.entries(state.studyExams || {}).map(([name, date]) => {
    const [y, m, d] = date.split('-').map(Number);
    return { name, date, days: Math.round((new Date(y, m - 1, d).getTime() - midnight) / day) };
  }).filter(test => test.days >= 0).sort((a, b) => a.days - b.days).slice(0, 6);
  const reviews = Number(state.studyDays?.[today]) || 0;
  const focus = (state.focusSessions || []).filter(session => session.type === 'focus' && !session.withered && session.date === today).reduce((sum, session) => sum + (session.focusMinutes || 0), 0);
  const missed = (state.studyMissed || []).length;
  const lines = [
    `Now: ${now.toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}`,
    tests.length ? `Upcoming tests: ${tests.map(test => `${test.name} ${test.days === 0 ? 'today' : test.days === 1 ? 'tomorrow' : `in ${test.days} days`} (${test.date})`).join('; ')}` : 'Upcoming tests: none saved',
    `Studied today: ${reviews} flashcard or quiz reviews, ${focus} focus minutes`,
    missed ? `Missed questions saved for review: ${missed}` : '',
    (state.studyMemory || []).length ? `Remembered from earlier chats:\n${state.studyMemory.map(item => `- ${item.text}`).join('\n')}` : ''
  ];
  return lines.filter(Boolean).join('\n').slice(0, 2000);
}

// ---------- Memory ----------
const PRIVATE = /@|https?:|www\.|\b\d{3}[\s.-]?\d{3}[\s.-]?\d{4}\b|\b(password|address|phone|street|social security|ssn)\b/i;

/** Pulls "REMEMBER: …" lines out of a reply. Returns { text, facts }. */
export function splitRemember(reply) {
  const facts = [];
  const text = String(reply).split('\n').filter(line => {
    const match = line.match(/^\s*\**\s*REMEMBER\s*:\s*\**\s*(.+)$/i);
    if (match) { facts.push(match[1].replace(/\*+$/, '').trim()); return false; }
    return true;
  }).join('\n').trim();
  return { text, facts: facts.filter(fact => fact.length >= 3).slice(0, 1) };
}

/** Saves a study fact (at most 20, newest kept). Facts that look private are refused. Returns its id or null. */
export function rememberFact(text) {
  const fact = String(text).replace(/\s+/g, ' ').trim().slice(0, 200);
  if (fact.length < 3 || PRIVATE.test(fact)) return null;
  const existing = getState().studyMemory.find(item => item.text.toLowerCase() === fact.toLowerCase());
  if (existing) return existing.id;
  const id = `mem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  update(state => { state.studyMemory = [...state.studyMemory, { id, text: fact, at: Date.now() }].slice(-20); });
  return id;
}
export function forgetFact(id) { update(state => { state.studyMemory = state.studyMemory.filter(item => item.id !== id); }); }
