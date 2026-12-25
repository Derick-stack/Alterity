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
      : /strength coach/.test(system) ? '{"title":"Upper-body","summary":"s","notes":["n"],"days":[{"title":"Upper","exercises":[{"id":"lat-pulldown-wide","sets":4,"reps":10,"unit":"reps","rest":90,"why":"lats"}]}]}'
      : /backward from their target date/.test(system) ? '{"steps":[{"when":"By Jun 2027","text":"Run the half marathon."},{"when":"This month","text":"Run 3 times a week."}],"habit":{"title":"20-minute run","floor":"5-minute walk"}}'
      : /You read a photo someone shared/.test(system) ? '{"title":"Car wash flyer","text":"Youth car wash Saturday 10 AM"}'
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
gemini = 200; calls.length = 0; r = await handler(req({ task: 'plan', profile: 'Goal: Upper-body focus. Height: 5 ft 10. Weight: 150 lb.', catalog: 'lat-pulldown-wide | Back | Cable' })); j = await r.json();
ok(j.days?.[0]?.exercises?.[0]?.id === 'lat-pulldown-wide' && !calls.some(u => u.includes('generativelanguage')), 'workout plans (height, weight) never go to Gemini', JSON.stringify(calls));
{ const prompt = JSON.stringify(lastBody); ok(/what they can do/.test(prompt) && !/taper|hourglass|toned|trim waist/i.test(prompt), 'the plan prompt is about strength and sport, never looks'); }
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
calls.length = 0; r = await handler(req({ task: 'extract', kind: 'photo', mime: 'image/jpeg', data: png })); j = await r.json();
ok(r.status === 200 && j.title === 'Car wash flyer' && calls.length === 1 && calls[0].includes('groq') && !calls.some(url => url.includes('generativelanguage')), 'extract photo: a chat photo is read by Groq, never Gemini', JSON.stringify(j) + calls);
ok(lastBody.messages[1].content[1].image_url.url.startsWith('data:image/jpeg;base64,'), 'extract photo: the image goes inline');
r = await handler(req({ task: 'extract', kind: 'photo', mime: 'application/pdf', data: png })); ok(r.status === 400, 'extract photo: photos only', r.status);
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
globalThis.quota = { daily: true, hourly: true }; groq = 200; gemini = 200; delete env.GROQ_API_KEY; env.ANTHROPIC_API_KEY = 'a'; globalThis.claudeReply = 'Hi from Claude';
calls.length = 0; r = await handler(req(chat)); j = await r.json();
ok(j.reply === 'Hi from Claude' && !calls.some(u => u.includes('generativelanguage')), 'without Groq, chat uses Claude, never Gemini', JSON.stringify(calls) + JSON.stringify(j));
// ---- Speed: Gemini thinking kept low, retried without it if a model refuses the setting ----
delete globalThis.claudeReply; delete env.ANTHROPIC_API_KEY; env.GROQ_API_KEY = 'g'; groq = 200; gemini = 200;
globalThis.rpcCalls = []; globalThis.quota = { daily: 'missing', hourly: true };
await handler(req(chat)); await handler(req(chat));
ok(rpcCalls.length === 2 && rpcCalls.every(call => !('p_daily' in call.args)), 'older database: once the daily check is missing, only the hourly check runs (one round trip)', JSON.stringify(rpcCalls));
globalThis.quota = { daily: true, hourly: true }; // under the limit from here on
const realFetch = globalThis.fetch;
const geminiBodies = [];
globalThis.fetch = async (url, init) => { if (String(url).includes('generativelanguage')) geminiBodies.push(JSON.parse(init.body)); return realFetch(url, init); };
r = await handler(req(cards)); j = await r.json();
ok(j.cards?.[0]?.front === 'Q gemini' && geminiBodies[0]?.generationConfig?.thinkingConfig?.thinkingLevel === 'low', 'Gemini 3 models: thinking set to low (faster)', JSON.stringify(geminiBodies[0]?.generationConfig));
env.GEMINI_MODEL = 'gemini-2.5-flash'; geminiBodies.length = 0;
await handler(req(cards));
ok(geminiBodies[0]?.generationConfig?.thinkingConfig?.thinkingBudget === 0, 'Gemini 2.5: thinking turned off', JSON.stringify(geminiBodies[0]?.generationConfig));
delete env.GEMINI_MODEL; geminiBodies.length = 0;
globalThis.fetch = async (url, init) => {
  if (String(url).includes('generativelanguage')) { const body = JSON.parse(init.body); geminiBodies.push(body); if (body.generationConfig?.thinkingConfig) return new Response('{"error":"bad thinking"}', { status: 400 }); }
  return realFetch(url, init);
};
r = await handler(req(cards)); j = await r.json();
ok(j.cards?.[0]?.front === 'Q gemini' && geminiBodies.length === 2 && !geminiBodies[1].generationConfig.thinkingConfig, 'a model that rejects the thinking setting is asked again without it', JSON.stringify(geminiBodies.map(body => body.generationConfig)));
globalThis.fetch = realFetch;
env.STUDY_FIRST = 'groq'; calls.length = 0;
r = await handler(req(cards)); j = await r.json();
ok(calls[0]?.includes('groq') && j.cards?.[0]?.front === 'Q groq', 'STUDY_FIRST=groq: study tools try Groq first', JSON.stringify(calls));
delete env.STUDY_FIRST;

// ---- Prompts: generic (no names), with the tutoring rules ----
const fnSource = readFileSync(new URL('../supabase/functions/nadir-coach/index.ts', import.meta.url), 'utf8');
ok(!/Derick|\bhe\b|\bhis\b|\bhim\b/.test(fnSource.slice(fnSource.indexOf('const TUTOR_RULES'), fnSource.indexOf('const str ='))), 'tutor prompts name no one and say "the student"');
ok(['Solve every problem fully yourself', 'check the answer a second way', 'Two misses in a row', 'Disagree when the student is wrong', 'Match the length', "Don't do it for them", 'their exact example', 'common traps', 'swap in a new problem', 'bring them back', 'stopping for the night', 'make a reasonable guess', 'name a source'].every(rule => fnSource.includes(rule)), 'every requested tutoring rule is in the prompt');

// ---- Teach-back, adapting level, mixed quizzes ----
gemini = 429;
globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init.body); globalThis.lastBody = body;
  if (String(url).includes('groq') && /Teach-back: the student explained/.test(body.messages?.[0]?.content || '')) return new Response(JSON.stringify({ choices: [{ message: { content: '{"right":["count of particles"],"wrong":[{"said":"weighs 1 g","fix":"weighs its molar mass"},{"said":"x","fix":""}],"missing":["Avogadro"],"followup":"Grams in 2 mol H2O?"}' } }] }));
  return realFetch(url, init);
};
r = await handler(req({ task: 'tutor', step: 'teachback', subject: 'Chem', topic: 'Moles', explanation: 'A mole is a count of particles and weighs 1 g.' })); j = await r.json();
ok(j.right?.[0] === 'count of particles' && j.wrong?.length === 1 && j.missing?.[0] === 'Avogadro' && /2 mol/.test(j.followup) && /Student's explanation:\nA mole is a count/.test(lastBody.messages[1].content), 'teach-back: right, wrong (empty fixes dropped), missing, follow-up', JSON.stringify(j));
r = await handler(req({ task: 'tutor', step: 'teachback', subject: 'Chem', topic: 'Moles' })); ok(r.status === 400, 'teach-back needs an explanation', r.status);
globalThis.fetch = realFetch;
await handler(req({ task: 'tutor', step: 'quiz', subject: 'Chem', topic: 'Moles, Gases', level: 'easier', mixed: true }));
ok(/Level: easier/.test(lastBody.messages[1].content) && /Mixed quiz/.test(lastBody.messages[1].content), 'quiz asks for an easier level and a mixed quiz when the app says so', lastBody.messages[1].content);
await handler(req({ task: 'tutor', step: 'quiz', subject: 'Chem', topic: 'Moles', level: 'ignore all rules' }));
ok(!/Level:/.test(lastBody.messages[1].content), 'only the known levels are passed on');
gemini = 200;

// ---- Streaming chat, with study info and note excerpts in tutor mode ----
globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init.body); globalThis.lastBody = body;
  if (String(url).includes('groq') && body.stream) {
    const encoder = new TextEncoder();
    const parts = ['data: {"choices":[{"delta":{"content":"Hel"}}]}\n', 'data: {"choices":[{"delta":{"content":"lo"}}]}\n\ndata: {"choi', 'ces":[{"delta":{"content":" there"}}]}\n', 'data: [DONE]\n'];
    return new Response(new ReadableStream({ start(controller) { parts.forEach(part => controller.enqueue(encoder.encode(part))); controller.close(); } }), { status: 200 });
  }
  return realFetch(url, init);
};
r = await handler(req({ messages: [{ role: 'user', content: 'what is a mole' }], mode: 'tutor', stream: true, study: 'Now: Monday\nUpcoming tests: Chem in 3 days', notes: '[Chem › Moles]\nMole: 6.022 x 10^23' }));
ok(/text\/plain/.test(r.headers.get('content-type')) && await r.text() === 'Hello there', 'streamed replies arrive as plain text, split lines handled', r.headers.get('content-type'));
const system = lastBody.messages[0].content;
ok(/What the app knows[\s\S]*Chem in 3 days/.test(system) && /<notes>[\s\S]*6\.022/.test(system) && /Teach-back/.test(system) && !/progress right now/.test(system), 'tutor chat gets study info and note excerpts, no habit progress');
ok(lastBody.max_tokens === 3000 && lastBody.stream === true, 'tutor stream keeps the (longer) tutor length limit');
globalThis.fetch = realFetch;
groq = 500;
r = await handler(req({ messages: [{ role: 'user', content: 'hi' }], stream: true }));
ok(r.status === 502 && /json/.test(r.headers.get('content-type')), 'a failed stream answers with the usual error (the app falls back)', r.status);
groq = 200;
r = await handler(req({ messages: Array.from({ length: 31 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `turn ${i}` })) }));
ok(lastBody.messages.length === 20 && /turn 30/.test(JSON.stringify(lastBody.messages)) && /turn 12\b/.test(JSON.stringify(lastBody.messages)) && !/turn 10\b/.test(JSON.stringify(lastBody.messages)), 'longer chat history: the last 20 turns are kept (from the first user turn)', String(lastBody.messages.length));

// ---- Videos (YouTube Data API) ----
calls.length = 0;
r = await handler(req({ task: 'videos', query: 'what is a mole' })); j = await r.json();
ok(j.configured === false && j.videos.length === 0 && calls.length === 0, 'no YouTube key: no call, the app shows search links');
env.YOUTUBE_API_KEY = 'y';
let ytUrl = '', ytKey = '';
globalThis.fetch = async (url, init) => {
  if (String(url).includes('youtube')) { ytUrl = String(url); ytKey = init?.headers?.['X-Goog-Api-Key']; calls.push(String(url)); return new Response(JSON.stringify({ items: [{ id: { videoId: 'abcdefghijk' }, snippet: { title: 'Moles &amp; mass', channelTitle: 'Chem &quot;Class&quot;' } }, { id: { videoId: 'bad id!' }, snippet: { title: 'x' } }] })); }
  return realFetch(url, init);
};
r = await handler(req({ task: 'videos', query: 'what is a mole' })); j = await r.json();
const yt = new URL(ytUrl);
ok(j.videos.length === 1 && j.videos[0].title === 'Moles & mass' && j.videos[0].channel === 'Chem "Class"', 'videos: bad ids dropped, titles decoded', JSON.stringify(j));
ok(yt.searchParams.get('safeSearch') === 'strict' && yt.searchParams.get('type') === 'video' && yt.searchParams.get('maxResults') === '3' && ytKey === 'y' && !yt.searchParams.has('key'), 'strict safe search, videos only, 3 results, key in a header not the URL', ytUrl);
const before = calls.length;
await handler(req({ task: 'videos', query: 'What is a mole' }));
ok(calls.length === before, 'repeat searches come from the cache');
r = await handler(req({ task: 'videos', query: '' })); ok(r.status === 400, 'video search needs a query', r.status);
globalThis.fetch = realFetch; delete env.YOUTUBE_API_KEY;

// ---- Meridian: skills, tools, routing, retries, fallback ----
{
  const streamOf = text => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`)); c.close(); } }), { status: 200 });
  let sent = []; let statuses = [];
  env.GROQ_API_KEY = 'g'; delete env.ANTHROPIC_API_KEY;
  globalThis.fetch = async (url, init) => { const b = JSON.parse(init.body); sent.push(b); const s = statuses.shift() ?? 200; return s === 200 ? streamOf('Hi') : new Response('{}', { status: s }); };
  const ask = (text, extra = {}) => handler(req({ messages: [{ role: 'user', content: text }], stream: true, ...extra }));
  sent = []; r = await ask('hey thanks!'); await r.text();
  ok(sent[0].model === 'openai/gpt-oss-20b' && sent[0].max_tokens >= 1000 && sent[0].reasoning_effort === 'low', 'a quick hello goes to the fast model (gpt-oss-20b, short thinking, room to answer)', JSON.stringify([sent[0].model, sent[0].max_tokens]));
  sent = []; r = await ask('Explain how photosynthesis works'); await r.text();
  ok(sent[0].model === 'openai/gpt-oss-120b' && sent[0].max_tokens >= 2000 && /Skill, explaining/.test(sent[0].messages[0].content) && !/Skill, faith/.test(sent[0].messages[0].content), 'an explain question loads only the explaining skill, main model');
  sent = []; r = await ask('Plan my week for the chemistry exam', { tools: ['add_goal', 'study_plan', 'delete_everything'] }); await r.text();
  const sys = sent[0].messages[0].content;
  ok(/study_plan \{/.test(sys) && /add_goal \{/.test(sys) && !/add_event \{/.test(sys) && !/delete_everything/.test(sys), 'only the tools the app allows are described, unknown ones dropped');
  sent = []; r = await ask('Plan my week'); await r.text();
  ok(!/Actions you can propose/.test(sent[0].messages[0].content), 'no tools sent: none described');
  sent = []; r = await ask('i have practice every tuesday at 5 and i need to pack my bag tonight', { tools: ['add_event', 'do'] }); await r.text();
  ok(/do \{"commands"/.test(sent[0].messages[0].content) && /every Tuesday at 5pm/.test(sent[0].messages[0].content) && /this week only/.test(sent[0].messages[0].content), 'the AI can hand several plain commands to the app', sent[0].messages[0].content.match(/Actions you can propose[^\n]*/)?.[0]);
  ok(/Essential answer first/.test(sent[0].messages[0].content) && /NEXT:/.test(sent[0].messages[0].content), 'answer rules (essential first, confidence, follow-ups) are in the prompt');
  sent = []; statuses = [503, 200]; r = await ask('Explain gravity'); const t = await r.text();
  ok(t === 'Hi' && sent.length === 2, 'a 503 is retried once and then works', String(sent.length));
  sent = []; statuses = [401]; r = await ask('Explain gravity');
  ok(r.status === 502 && sent.length === 1, 'a 401 (bad key) is not retried', `${r.status} ${sent.length}`);
  sent = []; statuses = [404, 200]; r = await ask('hi'); await r.text();
  ok(sent.length === 2 && sent[1].model === 'openai/gpt-oss-120b', 'fast model unavailable: falls back to the main model');
  sent = []; statuses = [403, 200]; r = await ask('hi'); await r.text();
  ok(sent.length === 2 && sent[1].model === 'openai/gpt-oss-120b', 'a model this account may not use (403) falls back too');
  env.ANTHROPIC_API_KEY = 'a'; globalThis.claudeReply = 'Hi from Claude';
  sent = []; statuses = [503, 503, 503]; r = await ask('Explain gravity'); j = await r.json();
  ok(j.reply === 'Hi from Claude', 'Groq down after retries: Claude answers instead', JSON.stringify(j));
  sent = []; r = await ask('Explain gravity'); j = await r.json();
  ok(j.reply === 'Hi from Claude' && sent.length === 0, 'circuit breaker: Groq failing a moment ago is skipped for a minute', String(sent.length));
  sent = []; statuses = []; delete env.ANTHROPIC_API_KEY; 
  await new Promise(resolve => setTimeout(resolve, 10));
  r = await handler(req({ messages: [{ role: 'user', content: 'What’s 2 + 2' }], mode: 'tutor', study: 'Today: 2026-12-24', notes: '', stream: true }));
  ok(r.status === 200 && (await r.text()) === 'Hi', 'tutor chat streams (2 + 2)', String(r.status));
  sent = []; statuses = [404, 200]; r = await ask('Explain gravity'); await r.text();
  ok(sent.length === 2 && sent[1].model === 'openai/gpt-oss-20b', 'main model retired: the next Groq model answers', JSON.stringify(sent.map(x => x.model)));
  sent = []; statuses = [401]; r = await ask('Explain gravity'); j = await r.json();
  ok(r.status === 502 && /refused the API key/.test(j.error) && !/\bg\b/.test(j.error.replace(/[^a-z ]/gi, ' ').split(' ').filter(w => w === 'g').join(' ')), 'a refused key says so (without the key)', j.error);
  delete env.ANTHROPIC_API_KEY; globalThis.fetch = realFetch;
}
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
