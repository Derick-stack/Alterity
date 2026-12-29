// Helpers for AI note tools. Pure, so they can be tested on their own.
export const NOTE_LIMIT = 20000; // the most one note can hold
const PART = 9000; // the server reads at most 12,000 characters at a time

/** Splits a long note into parts the AI can read in full, at a blank line if possible, then a line, a sentence, a word. Nothing is dropped. */
export function splitNote(text, max = PART) {
  const parts = [];
  let rest = text.trim();
  while (rest.length > max) {
    const slice = rest.slice(0, max);
    const cut = ['\n\n', '\n', '. ', ' '].map(mark => { const at = slice.lastIndexOf(mark); return at < max * 0.4 ? 0 : at + mark.length; }).find(Boolean) || max;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

const numbers = text => new Set((text.match(/\d+(?:[.,:/]\d+)*/g) || []).map(value => value.replace(/,(?=\d{3}\b)/g, '')));
/** What to double-check after AI reworked a note: numbers (dates, amounts) that aren't in the new version, or a much shorter result. '' when nothing stands out. */
export function checkRework(before, after) {
  // List numbers ("1.", "2)") may change when things are regrouped, so they don't count.
  const kept = numbers(after);
  const gone = [...numbers(before.replace(/^\s*\d+[.)]\s+/gm, ''))].filter(value => !kept.has(value));
  if (gone.length) return `Check these, they aren’t in the new version: ${gone.slice(0, 6).join(', ')}${gone.length > 6 ? ` and ${gone.length - 6} more` : ''}.`;
  const words = text => (text.match(/[\p{L}\p{N}]+/gu) || []).length;
  return words(before) > 60 && words(after) < words(before) * 0.6 ? 'This version is a lot shorter. Check that nothing important is missing.' : '';
}
