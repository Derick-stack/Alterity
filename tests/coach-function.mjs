// Checks which AI service the nadir-coach Edge Function uses for chat and flashcards, with every
// service faked: chats must never go to Gemini, and each limit must fall back sensibly.
// Run: node tests/coach-function.mjs
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const here = new URL('.', import.meta.url).pathname;
const source = readFileSync(new URL('../supabase/functions/nadir-coach/index.ts', import.meta.url), 'utf8')
  .replace("from 'npm:@anthropic-ai/sdk'", `from '${here}coach/anthropic-stub.mjs'`)
  .replace("from 'https://esm.sh/@supabase/supabase-js@2.57.0'", `from '${here}coach/supabase-stub.mjs'`);
const dir = mkdtempSync(join(tmpdir(), 'coach-'));
writeFileSync(join(dir, 'coach.ts'), source);
await build({ entryPoints: [join(dir, 'coach.ts')], outfile: join(dir, 'coach.mjs'), format: 'esm', logLevel: 'warning' });
let handler; const env = { ALLOWED_ORIGINS: 'https://site' };
globalThis.Deno = { env: { get: k => env[k] }, serve: fn => { handler = fn; } };
await import(join(dir, 'coach.mjs'));
const calls = []; let gemini = 200, groq = 200;
globalThis.fetch = async (url, init) => {
  calls.push(String(url)); const body = JSON.parse(init.body); globalThis.lastBody = body;
  if (String(url).includes('groq')) {
    if (groq !== 200) return new Response('{}', { status: groq });
    const system = body.messages?.[0]?.content || '';
    const content = !body.response_format ? 'Hi from Groq' : /multiple-choice/.test(system)
      ? '{"questions":[{"q":"What makes ATP?","choices":["Mitochondria","Nucleus","Wall","Ribosome"],"answer":0,"explain":"From the notes.","topic":"mitochondria","level":"easy"},{"q":"bad","choices":["x"],"answer":0,"explain":"","topic":"","level":"easy"}]}'
      : /strength coach/.test(system) ? '{"title":"V-taper","summary":"s","notes":["n"],"days":[{"title":"Upper","exercises":[{"id":"lat-pulldown-wide","sets":4,"reps":10,"unit":"reps","rest":90,"why":"lats"}]}]}'
      : /backward from their target date/.test(system) ? '{"steps":[{"when":"By Jun 2027","text":"Run the half marathon."},{"when":"This month","text":"Run 3 times a week."}],"habit":{"title":"20-minute run","floor":"5-minute walk"}}'
      : /editing a student's notes/.test(system) ? '{"text":"## Cells\\n- Mitochondria: powerhouse"}' : '{"cards":[{"front":"Q groq","back":"A"}]}';
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }));
  }
  if (gemini !== 200) return new Response('{}', { status: gemini });
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '```json\n{"cards":[{"front":"Q gemini","back":"A"}]}\n```' }] } }] }));
};
const req = body => new Request('https://x/', { method: 'POST', headers: { origin: 'https://site', authorization: 'Bearer t', 'content-type': 'application/json' }, body: JSON.stringify(body) });
const chat = { messages: [{ role: 'user', content: 'I prayed today' }] }, cards = { task: 'flashcards', text: 'Mitochondria is the powerhouse' };
let fails = 0; const ok = (c, m, x='') => { console.log((c?'PASS ':'FAIL ')+m+(c?'':' — '+x)); if (!c) fails++; };
env.ALLOWED_ORIGINS = 'https://site';
let r = await handler(req(chat)); ok(r.status === 500, 'no keys: coach not configured', r.status);
env.GROQ_API_KEY = 'g'; env.GEMINI_API_KEY = 'm';
calls.length = 0; r = await handler(req(chat)); let j = await r.json();
ok(j.reply === 'Hi from Groq' && calls.every(u => u.includes('groq')), 'chat goes to Groq only', JSON.stringify(calls));
calls.length = 0; r = await handler(req(cards)); j = await r.json();
ok(j.cards?.[0]?.front === 'Q gemini' && calls.length === 1 && calls[0].includes('generativelanguage'), 'flashcards go to Gemini', JSON.stringify(j));
gemini = 429; calls.length = 0; r = await handler(req(cards)); j = await r.json();
ok(j.cards?.[0]?.front === 'Q groq', 'Gemini limit reached: flashcards fall back to Groq', JSON.stringify(j));
calls.length = 0; r = await handler(req({ task: 'weekly', summary: 'Daily Three: all three done on 5 of 7 days.' })); j = await r.json();
ok(j.reply === 'Hi from Groq' && calls.length === 1 && calls[0].includes('groq') && /end-of-week note/.test(JSON.stringify(lastBody)), 'weekly note goes to Groq with the weekly prompt', JSON.stringify(calls));
r = await handler(req({ task: 'weekly', summary: '' })); ok(r.status === 400, 'weekly note needs counts', r.status);
calls.length = 0; r = await handler(req({ task: 'quiz', text: 'Mitochondria make ATP', difficulty: 'easy', count: 5 })); j = await r.json();
ok(j.questions?.length === 1 && j.questions[0].choices.length === 4 && calls.at(-1).includes('groq'), 'Gemini limited: practice test falls back to Groq, broken questions dropped', JSON.stringify(j));
gemini = 200; calls.length = 0; r = await handler(req({ task: 'quiz', text: 'Mitochondria make ATP' })); ok(calls[0]?.includes('generativelanguage'), 'practice tests try Gemini first (study notes only)', JSON.stringify(calls));
gemini = 429; calls.length = 0; r = await handler(req({ task: 'notes', action: 'organize', text: 'cells mitochondria powerhouse' })); j = await r.json();
ok(/## Cells/.test(j.text || ''), 'notes clean-up returns edited text', JSON.stringify(j));
r = await handler(req({ task: 'notes', action: 'delete-everything', text: 'x' })); ok(r.status === 400, 'unknown note action refused', r.status);
gemini = 200; calls.length = 0; r = await handler(req({ task: 'plan', profile: 'Goal build: v-taper. Height: 5 ft 10. Weight: 150 lb.', catalog: 'lat-pulldown-wide | Back | Cable' })); j = await r.json();
ok(j.days?.[0]?.exercises?.[0]?.id === 'lat-pulldown-wide' && !calls.some(u => u.includes('generativelanguage')), 'workout plans (height, weight) never go to Gemini', JSON.stringify(calls));
calls.length = 0; r = await handler(req({ task: 'vision', dream: 'Dream: Run a half marathon\nTarget: Jun 2027' })); j = await r.json();
ok(j.steps?.length === 2 && j.habit?.floor === '5-minute walk' && !calls.some(u => u.includes('generativelanguage')), 'vision plans never go to Gemini', JSON.stringify(j));
r = await handler(req({ task: 'vision', dream: '' })); ok(r.status === 400, 'vision plan needs a dream', r.status);
gemini = 429;
groq = 429; r = await handler(req(chat)); ok(r.status === 429, 'Groq limit reached: chat says busy (app uses built-in coach)', r.status);
r = await handler(req(cards)); ok(r.status === 429, 'both limited: flashcards busy', r.status);
groq = 200; gemini = 200; delete env.GROQ_API_KEY; env.ANTHROPIC_API_KEY = 'a'; globalThis.claudeReply = 'Hi from Claude';
calls.length = 0; r = await handler(req(chat)); j = await r.json();
ok(j.reply === 'Hi from Claude' && !calls.some(u => u.includes('generativelanguage')), 'without Groq, chat uses Claude, never Gemini', JSON.stringify(calls));
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
