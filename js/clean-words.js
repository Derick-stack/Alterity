// Words that can't go in anything other people see (shared requests, group names and notes, display
// names, quiz titles). The database checks the same list (has_bad_words in supabase/schema.sql).
// Kept short on purpose: slurs, strong swearing and telling someone to hurt themselves. Bible words and
// honest prayers ("help me quit…", "I was hurt") must always go through.
const GAP = '[._*-]*';
const spell = word => [...word].map(letter => `${letter}+`).join(GAP);
export const BAD_WORDS = [
  `f+${GAP}(u+|v+|[*])${GAP}${spell('ck')}`,
  `\\b(bull|horse|dumb|dip)?${spell('shit')}(s|y|ty|ting|ter|head|heads|hole|holes)?\\b`,
  `\\b${spell('bitch')}(es|y|ing|ass)?\\b`,
  `\\b${spell('cunt')}s?\\b`,
  `\\bn+${GAP}i+${GAP}g+${GAP}g+${GAP}(e+${GAP}r+|a+h*|u+h+)s*\\b`,
  '\\b(fag|fags|faggot|faggots|kike|kikes|spic|spics|chink|chinks|wetback|wetbacks|tranny|trannies|retard|retards|retarded)\\b',
  '\\b(asshole|assholes|dickhead|dickheads|cocksucker|cocksuckers|slut|sluts|slutty|pussy|pussies)\\b',
  '\\b(kys|send nudes|kill (yourself|urself|yourselves)|go die)\\b'
].join('|');
const pattern = new RegExp(BAD_WORDS);
const LOOKALIKES = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's' };

export const hasBadWords = text => pattern.test(String(text ?? '').normalize('NFKD').replace(/[\u0300-\u036f\u200b-\u200d]/g, '').toLowerCase().replace(/[013457@$]/g, mark => LOOKALIKES[mark]));
export const BAD_WORDS_NOTE = 'Some of those words aren’t allowed where others can see them. Change them and try again.';
