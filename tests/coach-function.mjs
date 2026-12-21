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
    const content = !body.response_format ? 'Hi from Groq' : !/patient study tutor/.test(system) && /multiple-choice/.test(system)
      ? '{"questions":[{"q":"What makes ATP?","choices":["Mitochondria","Nucleus","Wall","Ribosome"],"answer":0,"explain":"From the notes.","topic":"mitochondria","level":"easy"},{"q":"bad","choices":["x"],"answer":0,"explain":"","topic":"","level":"easy"}]}'
      : /patient study tutor/.test(system) ? (/cheat sheet/.test(system) ? '{"title":"Moles","sheet":[{"label":"Mole","text":"6.022 x 10^23 particles"}],"teach":[{"step":"Find molar mass","why":"It converts grams to moles"}],"example":{"problem":"18 g of H2O","steps":[{"step":"18 / 18 = 1","why":"molar mass of water is 18 g/mol"}],"answer":"1 mol"}}'
        : /multiple-choice questions on the topic/.test(system) ? '{"questions":[{"question":"Moles in 36 g H2O?","work":"36/18","choices":["1","2","3","4"],"answer":1,"explanations":["no","yes","no","no"]},{"question":"bad","work":"","choices":["a","b","c"],"answer":0,"explanations":["","",""]},{"question":"dup","work":"","choices":["a","a","b","c"],"answer":0,"explanations":["","","",""]},{"question":"range","work":"","choices":["a","b","c","d"],"answer":7,"explanations":["","","",""]}]}'
        : /Grade the student/.test(system) ? '{"checked_solution":"36/18 = 2","verdict":"wrong-ish","lines":[{"line":"36/18 = 3","ok":false,"note":"36/18 is 2"}],"wrong_step":"Dividing","why":"arithmetic slip","similar":{"question":"Moles in 54 g H2O?","hint":"divide by 18"}}'
        : '{"problems":[{"question":"Moles in 9 g H2O?","hint":"molar mass 18"}]}')
      : /strength coach/.test(system) ? '{"title":"V-taper","summary":"s","notes":["n"],"days":[{"title":"Upper","exercises":[{"id":"lat-pulldown-wide","sets":4,"reps":10,"unit":"reps","rest":90,"why":"lats"}]}]}'
      : /backward from their target date/.test(system) ? '{"steps":[{"when":"By Jun 2027","text":"Run the half marathon."},{"when":"This month","text":"Run 3 times a week."}],"habit":{"title":"20-minute run","floor":"5-minute walk"}}'
      : /editing a student's notes/.test(system) ? '{"text":"## Cells\\n- Mitochondria: powerhouse"}' : '{"cards":[{"front":"Q groq","back":"A"}]}';
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }));
  }
  if (gemini !== 200) return new Response('{}', { status: gemini });
  if (body.contents?.[0]?.parts?.[0]?.inline_data) return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: /handwritten work/.test(body.systemInstruction.parts[0].text) ? '{"title":"2x+5=17","text":"2x = 12\\nx = 7"}' : '{"title":"Unit 3 test","text":"## Moles\\nMole: 6.022 x 10^23"}' }] } }] }));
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
// Tutor steps: study content may use Gemini; output is checked so the app can trust it.
gemini = 429;
calls.length = 0; r = await handler(req({ task: 'tutor', step: 'lesson', subject: 'Chem', topic: 'Moles' })); j = await r.json();
ok(j.sheet?.[0]?.label === 'Mole' && j.example?.answer === '1 mol' && calls[0]?.includes('generativelanguage'), 'tutor lesson: tries Gemini, falls back, returns a cheat sheet and worked example', JSON.stringify(j));
r = await handler(req({ task: 'tutor', step: 'quiz', subject: 'Chem', topic: 'Moles', count: 5, avoid: ['old question'] })); j = await r.json();
ok(j.questions?.length === 1 && j.questions[0].answer === 1 && !('work' in j.questions[0]), 'tutor quiz: drops broken questions (3 choices, duplicates, bad answer index)', JSON.stringify(j));
ok(/Already asked:\\n- old question/.test(JSON.stringify(lastBody)), 'tutor quiz: tells the AI what was already asked');
r = await handler(req({ task: 'tutor', step: 'grade', topic: 'Moles', question: 'Moles in 36 g H2O?', answer: '36/18 = 3' })); j = await r.json();
ok(j.verdict === 'unsure' && j.lines?.[0]?.ok === false && j.similar?.question, 'tutor grade: unknown verdicts become "unsure", line notes and a similar problem kept', JSON.stringify(j));
r = await handler(req({ task: 'tutor', step: 'practice', topic: 'Moles' })); j = await r.json();
ok(j.problems?.[0]?.hint === 'molar mass 18' && !('solution' in j.problems[0]), 'tutor practice: problems with hints, no solutions sent', JSON.stringify(j));
r = await handler(req({ task: 'tutor', step: 'hack', topic: 'Moles' })); ok(r.status === 400, 'tutor: unknown step refused', r.status);
r = await handler(req({ task: 'tutor', step: 'lesson', topic: '' })); ok(r.status === 400, 'tutor: topic required', r.status);
// Tutor mode in the chat: its own prompt, no progress data, still never Gemini.
calls.length = 0; r = await handler(req({ ...chat, mode: 'tutor', context: 'Weight: 70 kg' })); j = await r.json();
ok(j.reply === 'Hi from Groq' && calls.every(u => u.includes('groq')) && /tutor mode/.test(lastBody.messages[0].content) && !/70 kg/.test(JSON.stringify(lastBody)), 'tutor chat: tutor prompt, no progress data, Groq only', JSON.stringify(lastBody).slice(0, 200));
// Reading files: PDFs and photos go to Gemini (study files), then Claude; Groq can't read files.
const png = Buffer.from('fake image bytes').toString('base64'); const geminiBefore = gemini; gemini = 200;
calls.length = 0; r = await handler(req({ task: 'extract', kind: 'notes', mime: 'application/pdf', data: png })); j = await r.json();
ok(r.status === 200 && j.title === 'Unit 3 test' && /Mole:/.test(j.text) && calls.length === 1 && calls[0].includes('generativelanguage'), 'extract: a PDF becomes note text via Gemini', JSON.stringify(j));
ok(lastBody.contents[0].parts[0].inline_data.mime_type === 'application/pdf', 'extract: the file is sent inline with its type');
r = await handler(req({ task: 'extract', kind: 'work', mime: 'image/jpeg', data: png })); j = await r.json();
ok(j.text === '2x = 12\nx = 7' && /Do NOT fix/.test(lastBody.systemInstruction.parts[0].text), 'extract work: transcribes without fixing mistakes', JSON.stringify(j));
r = await handler(req({ task: 'extract', kind: 'notes', mime: 'text/html', data: png })); ok(r.status === 400, 'extract: other file types refused', r.status);
r = await handler(req({ task: 'extract', kind: 'notes', mime: 'image/png', data: 'not base64!' })); ok(r.status === 400, 'extract: bad data refused', r.status);
r = await handler(req({ task: 'extract', kind: 'notes', mime: 'image/png', data: 'A'.repeat(6_100_000) })); ok(r.status === 413, 'extract: files over about 4.5 MB refused', r.status);
r = await handler(req({ task: 'quiz', text: 'x'.repeat(70_000) })); ok(r.status === 413, 'non-file requests still capped at 64 KB', r.status);
gemini = 429; calls.length = 0; env.ANTHROPIC_API_KEY = 'a'; globalThis.claudeReply = '{"title":"From Claude","text":"Notes"}';
r = await handler(req({ task: 'extract', kind: 'notes', mime: 'image/png', data: png })); j = await r.json();
ok(j.title === 'From Claude' && !calls.some(u => u.includes('groq')), 'extract: Gemini busy, Claude reads it, never Groq', JSON.stringify(j));
gemini = geminiBefore; delete globalThis.claudeReply; delete env.ANTHROPIC_API_KEY;
// Usage limits: the daily cap is asked for first; old databases fall back to the hourly one.
globalThis.rpcCalls = []; globalThis.quota = { daily: false, hourly: true };
r = await handler(req(chat)); ok(r.status === 429 && rpcCalls[0]?.args?.p_daily === 150 && rpcCalls[0]?.args?.p_limit === 30, 'daily cap reached: 429', JSON.stringify(rpcCalls));
globalThis.rpcCalls = []; globalThis.quota = { daily: 'missing', hourly: false };
r = await handler(req(chat)); ok(r.status === 429 && rpcCalls.length === 2 && !('p_daily' in rpcCalls[1].args), 'older database: hourly limit still enforced', JSON.stringify(rpcCalls));
globalThis.quota = { daily: true, hourly: true };
r = await handler(req(chat)); ok(r.status === 200, 'under both limits: answered', r.status);
globalThis.quota = undefined;
groq = 429; r = await handler(req(chat)); ok(r.status === 429, 'Groq limit reached: chat says busy (app uses built-in coach)', r.status);
r = await handler(req(cards)); ok(r.status === 429, 'both limited: flashcards busy', r.status);
groq = 200; gemini = 200; delete env.GROQ_API_KEY; env.ANTHROPIC_API_KEY = 'a'; globalThis.claudeReply = 'Hi from Claude';
calls.length = 0; r = await handler(req(chat)); j = await r.json();
ok(j.reply === 'Hi from Claude' && !calls.some(u => u.includes('generativelanguage')), 'without Groq, chat uses Claude, never Gemini', JSON.stringify(calls));
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
