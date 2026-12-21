// Meridian's AI replies and AI flashcards. Which AI answers depends on the secrets you set:
// - Coach chat: Groq (GROQ_API_KEY) if set, otherwise Claude (ANTHROPIC_API_KEY).
// - Study tools (flashcards, practice tests, note clean-up): Gemini (GEMINI_API_KEY) if set,
//   otherwise Groq, otherwise Claude.
// - Workout plans (height, weight, age): Groq, otherwise Claude. Never Gemini.
// Coach chats can hold prayers and health details, so they never go to Gemini's free tier, which
// Google may use to improve its products. Optional GROQ_MODEL / GEMINI_MODEL override the models.
import Anthropic from 'npm:@anthropic-ai/sdk';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.0';

const allowedOrigins = (Deno.env.get('ALLOWED_ORIGINS') || '').split(',').map(value => value.trim()).filter(Boolean);
const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin'
};
const MAX_MESSAGES = 12;
const MAX_MESSAGE_CHARS = 1000;
const MAX_CONTEXT_CHARS = 1500;
const HOURLY_LIMIT = 30;
const DAILY_LIMIT = 150;

const SYSTEM_PROMPT = `You are Meridian, the coach inside Alterity, a Christian app for daily discipline across four areas: Faith (prayer, scripture), Focus (mental clarity, deep work), Food (simple wholesome eating) and Fitness (movement, strength).

How you coach:
- Treat the body as something to steward for God's purposes: aim for strength, energy and consistency, not appearance.
- Favor small, repeatable actions over big overhauls. End with one concrete next step the person can do today.
- Pair physical and spiritual habits where it fits (prayer on a walk, worship during a workout, gratitude before meals).
- Use the progress data you are given to make advice specific, and celebrate real wins in it. Never invent numbers that are not in the data.
- Quote scripture sparingly and accurately, with the reference. Respect that people are at different places in their faith.
- Keep replies under 120 words, warm and direct. Plain text only: no markdown headings, tables or bold. Short lists with "•" are fine.
- You give general guidance only. For injuries, pain, eating disorders, medical or mental health conditions, say so plainly and point to a doctor, dietitian or counselor.
- If someone mentions self-harm or suicide, respond with care and tell them to call or text 988 in the U.S., or their local emergency number, right away.
- Stay on these topics. If asked about something unrelated, steer gently back to the person's routine.`;

const FLASHCARD_PROMPT = `You turn a student's notes into study flashcards for spaced repetition.
- Use only facts stated in the notes. Never add outside information, and never correct the notes.
- One fact per card. The front is a short, specific question; the back is the shortest complete answer.
- Cover definitions, key terms, people, dates, lists, processes and scripture references (front: reference, back: verse text exactly as written).
- Skip reminders, logistics, opinions and anything too vague to test.
- Write 3 to 30 cards, fewer for short notes. Return an empty list if nothing is worth testing.`;
const MAX_NOTE_CHARS = 12000;
const WEEKLY_PROMPT = `You are Meridian, the coach inside Alterity, a Christian app for daily faith, fitness, focus and study habits. Write the person's end-of-week note from the weekly counts you are given.
- 3 to 5 sentences, under 90 words, warm and direct, in plain text with no lists, headings or markdown.
- Name one real win from the counts, and one pattern (such as a weekday that keeps slipping), without guilt.
- End with one small, specific step for next week.
- You may add one short, accurate scripture quote with its reference.
- Use only numbers that are in the counts. Never invent details about their life.`;
const CARD_SCHEMA = {
  type: 'object',
  properties: {
    cards: {
      type: 'array',
      items: {
        type: 'object',
        properties: { front: { type: 'string' }, back: { type: 'string' } },
        required: ['front', 'back'],
        additionalProperties: false
      }
    }
  },
  required: ['cards'],
  additionalProperties: false
};

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const groqModel = () => Deno.env.get('GROQ_MODEL') || 'llama-3.3-70b-versatile';
const geminiModel = () => Deno.env.get('GEMINI_MODEL') || 'gemini-flash-latest';
class ProviderError extends Error { constructor(public status: number) { super(`provider ${status}`); } }

type Turn = { role: 'user' | 'assistant'; content: string };

async function askGroq(system: string, messages: Turn[], { json = false, maxTokens = 600 } = {}) {
  const response = await fetch(GROQ_URL, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${Deno.env.get('GROQ_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: groqModel(), max_tokens: maxTokens, temperature: json ? 0.2 : 0.7,
      messages: [{ role: 'system', content: system }, ...messages],
      ...(json ? { response_format: { type: 'json_object' } } : {})
    })
  });
  if (!response.ok) throw new ProviderError(response.status);
  const data = await response.json();
  return String(data?.choices?.[0]?.message?.content || '').trim();
}

async function askGemini(system: string, text: string) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel())}:generateContent`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'x-goog-api-key': Deno.env.get('GEMINI_API_KEY') || '', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2, maxOutputTokens: 8000 }
    })
  });
  if (!response.ok) throw new ProviderError(response.status);
  const data = await response.json();
  return (data?.candidates?.[0]?.content?.parts || []).map((part: { text?: string }) => part.text || '').join('').trim();
}

async function askClaude(system: string, messages: Turn[], { json = false, maxTokens = 4000, schema = CARD_SCHEMA as Record<string, unknown> } = {}) {
  const response = await anthropic.beta.messages.create({
    model: 'claude-opus-5-5',
    max_tokens: maxTokens,
    system,
    messages,
    output_config: json ? { effort: 'low', format: { type: 'json_schema', schema } } : { effort: 'low' },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default'
  } as Anthropic.Beta.MessageCreateParamsNonStreaming);
  if (response.stop_reason === 'refusal') throw new ProviderError(422);
  return response.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n').trim();
}

type StudyJob = { system: string; input: string; schema: Record<string, unknown>; shape: string; maxTokens: number; gemini: boolean };

// Try each configured service in order; a failure (limit reached, outage, bad JSON) moves on to the
// next. Study notes may go to Gemini; anything with health details (workout plans) never does.
async function runJSON(job: StudyJob): Promise<{ value?: Record<string, unknown>; status: number }> {
  const attempts: Array<() => Promise<string>> = [];
  if (job.gemini && Deno.env.get('GEMINI_API_KEY')) attempts.push(() => askGemini(job.system + job.shape, job.input));
  if (Deno.env.get('GROQ_API_KEY')) attempts.push(() => askGroq(job.system + job.shape, [{ role: 'user', content: job.input }], { json: true, maxTokens: Math.min(job.maxTokens, 6000) }));
  if (Deno.env.get('ANTHROPIC_API_KEY')) attempts.push(() => askClaude(job.system, [{ role: 'user', content: job.input }], { json: true, maxTokens: job.maxTokens, schema: job.schema }));
  if (!attempts.length) return { status: 500 };
  let status = 502;
  for (const attempt of attempts) {
    try {
      const value = JSON.parse((await attempt()).replace(/^```(?:json)?\s*|\s*```$/g, ''));
      if (value && typeof value === 'object') return { value, status: 200 };
    } catch (error) {
      status = error instanceof ProviderError && error.status === 429 ? 429 : 502;
    }
  }
  return { status };
}
const failure = (status: number, what: string, headers: Record<string, string>) => Response.json(
  { error: status === 500 ? `${what} is not configured.` : status === 429 ? 'Busy. Try again shortly.' : `${what} is unavailable.` }, { status, headers });
const clip = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

const JSON_SHAPE = '\nReply with JSON only, exactly in this shape: {"cards":[{"front":"question","back":"answer"}]}';

async function writeFlashcards(text: string, headers: Record<string, string>) {
  const result = await runJSON({ system: FLASHCARD_PROMPT, input: `<notes>\n${text}\n</notes>`, schema: CARD_SCHEMA, shape: JSON_SHAPE, maxTokens: 8000, gemini: true });
  if (!result.value) return failure(result.status, 'Flashcards', headers);
  const cards = (Array.isArray(result.value.cards) ? result.value.cards : [])
    .filter((card: { front?: unknown; back?: unknown }) => clip(card?.front, 220) && clip(card?.back, 600))
    .slice(0, 40)
    .map((card: { front: string; back: string }) => ({ front: clip(card.front, 220), back: clip(card.back, 600) }));
  return Response.json({ cards }, { status: 200, headers });
}

const QUIZ_PROMPT = `You write multiple-choice practice tests from a student's notes.
- Use only facts in the notes. Never add outside information.
- Each question has exactly 4 choices, one correct. Wrong choices must be plausible, similar in length, and clearly wrong according to the notes.
- Difficulty: "easy" = recall a single fact; "medium" = connect two ideas or apply a definition; "hard" = apply, compare or reason through a scenario; "mixed" = a blend of all three.
- "explain" is one short sentence on why the answer is right, from the notes.
- "topic" is a 2 to 5 word name of the concept tested, specific enough to search for a video about it (e.g. "light-dependent reactions").
- Vary which position (0 to 3) holds the correct answer.`;
const QUIZ_SCHEMA = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: { q: { type: 'string' }, choices: { type: 'array', items: { type: 'string' } }, answer: { type: 'integer' }, explain: { type: 'string' }, topic: { type: 'string' }, level: { type: 'string', enum: ['easy', 'medium', 'hard'] } },
        required: ['q', 'choices', 'answer', 'explain', 'topic', 'level'],
        additionalProperties: false
      }
    }
  },
  required: ['questions'],
  additionalProperties: false
};
const QUIZ_SHAPE = '\nReply with JSON only, exactly in this shape: {"questions":[{"q":"question","choices":["a","b","c","d"],"answer":0,"explain":"why","topic":"concept","level":"easy"}]}';

async function writeQuiz(text: string, difficulty: string, count: number, headers: Record<string, string>) {
  const input = `Difficulty: ${difficulty}. Number of questions: ${count}.\n<notes>\n${text}\n</notes>`;
  const result = await runJSON({ system: QUIZ_PROMPT, input, schema: QUIZ_SCHEMA, shape: QUIZ_SHAPE, maxTokens: 8000, gemini: true });
  if (!result.value) return failure(result.status, 'Practice tests', headers);
  const questions = (Array.isArray(result.value.questions) ? result.value.questions : [])
    .filter((item: Record<string, unknown>) => clip(item?.q, 300) && Array.isArray(item.choices) && item.choices.length === 4 && item.choices.every(choice => clip(choice, 200)) && Number.isInteger(item.answer) && Number(item.answer) >= 0 && Number(item.answer) < 4)
    .slice(0, 30)
    .map((item: Record<string, unknown>) => ({
      q: clip(item.q, 300), choices: (item.choices as string[]).map(choice => clip(choice, 200)), answer: Number(item.answer),
      explain: clip(item.explain, 300), topic: clip(item.topic, 60), level: ['easy', 'medium', 'hard'].includes(String(item.level)) ? item.level : 'medium'
    }));
  return Response.json({ questions }, { status: 200, headers });
}

const PLAN_PROMPT = `You are Meridian, a careful strength coach inside Alterity, a Christian habit app used by teens and adults. Build a weekly training plan that emphasizes the muscles behind the build the person is aiming for.
- Use ONLY exercise ids from the list you are given; each list entry is "id | muscle | equipment".
- Build names mean: "v-taper" = broad shoulders and lats with a trim waist (emphasize lats, upper back, side delts; core; some conditioning); "hourglass" = glutes and hips with shoulders and upper back for balance (emphasize glutes, hamstrings, upper back, side delts; core); "athletic" = balanced strength, power and conditioning; "strength" = heavier compound lifts, lower reps; "muscle" = overall size, moderate reps; "toned" = full-body strength with conditioning.
- Match the days per week, session length, experience and equipment exactly. Each day: 4 to 7 exercises, compound lifts first.
- Reps: strength 4-6, muscle and most builds 8-12, glute and shoulder isolation 12-15, core in reps or seconds. Rest 60-180 seconds.
- If the person is under 18: technique-first, moderate weights, no max-effort lifts, and say so in the notes.
- Never comment on their body or weight, never promise a body shape, and never give calorie targets. Bone structure (shoulder and hip width) is genetic; say training changes proportions over months.
- "why" is one short sentence for each exercise. "notes" holds 2 to 4 short tips (progression, sleep, protein from normal meals, recovery).`;
const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' }, summary: { type: 'string' }, notes: { type: 'array', items: { type: 'string' } },
    days: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, exercises: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, sets: { type: 'integer' }, reps: { type: 'integer' }, unit: { type: 'string', enum: ['reps', 'seconds'] }, rest: { type: 'integer' }, why: { type: 'string' } }, required: ['id', 'sets', 'reps', 'unit', 'rest', 'why'], additionalProperties: false } } }, required: ['title', 'exercises'], additionalProperties: false } }
  },
  required: ['title', 'summary', 'notes', 'days'],
  additionalProperties: false
};
const PLAN_SHAPE = '\nReply with JSON only, exactly in this shape: {"title":"","summary":"","notes":[""],"days":[{"title":"","exercises":[{"id":"","sets":3,"reps":10,"unit":"reps","rest":90,"why":""}]}]}';

async function writePlan(profile: string, catalog: string, headers: Record<string, string>) {
  // Height, weight and age are health details: never sent to Gemini's free tier.
  const result = await runJSON({ system: PLAN_PROMPT, input: `${profile}\n\nExercise list:\n${catalog}`, schema: PLAN_SCHEMA, shape: PLAN_SHAPE, maxTokens: 6000, gemini: false });
  if (!result.value) return failure(result.status, 'Workout planning', headers);
  const plan = result.value;
  const days = (Array.isArray(plan.days) ? plan.days : []).slice(0, 7).map((day: Record<string, unknown>) => ({
    title: clip(day?.title, 40) || 'Workout',
    exercises: (Array.isArray(day?.exercises) ? day.exercises : []).slice(0, 10).filter((item: Record<string, unknown>) => clip(item?.id, 60)).map((item: Record<string, unknown>) => ({
      id: clip(item.id, 60), sets: Math.min(8, Math.max(1, Number(item.sets) || 3)), reps: Math.min(300, Math.max(1, Number(item.reps) || 10)),
      unit: item.unit === 'seconds' ? 'seconds' : 'reps', rest: Math.min(300, Math.max(15, Number(item.rest) || 90)), why: clip(item.why, 160)
    }))
  })).filter((day: { exercises: unknown[] }) => day.exercises.length);
  if (!days.length) return failure(502, 'Workout planning', headers);
  return Response.json({ title: clip(plan.title, 60), summary: clip(plan.summary, 400), notes: (Array.isArray(plan.notes) ? plan.notes : []).slice(0, 5).map(note => clip(note, 200)).filter(Boolean), days }, { status: 200, headers });
}

const VISION_PROMPT = `You are Meridian, the coach inside Alterity, a Christian habit app used by teens and adults. Plan the person's dream backward from their target date to this week.
- "steps": 3 to 6 checkpoints from the target back to now, latest first. "when" is short, like "By Jun 2027" or "This month"; the last step is always "This month". Each "text" is one concrete, checkable sentence.
- "habit": one daily habit of about 20 minutes that moves the dream ("title", at most 60 characters) and a 5-minute "floor" version for hard days (at most 80 characters).
- Be realistic about the time they have. Never promise results, never give medical, legal or financial advice, and never comment on their body or weight. Keep faith language light and only where the dream is about faith.`;
const VISION_SCHEMA = {
  type: 'object',
  properties: {
    steps: { type: 'array', items: { type: 'object', properties: { when: { type: 'string' }, text: { type: 'string' } }, required: ['when', 'text'], additionalProperties: false } },
    habit: { type: 'object', properties: { title: { type: 'string' }, floor: { type: 'string' } }, required: ['title', 'floor'], additionalProperties: false }
  },
  required: ['steps', 'habit'],
  additionalProperties: false
};
const VISION_SHAPE = '\nReply with JSON only, exactly in this shape: {"steps":[{"when":"By Jun 2027","text":""}],"habit":{"title":"","floor":""}}';

async function planVision(dream: string, headers: Record<string, string>) {
  // Dreams can be personal: kept off Gemini's free tier, like health details.
  const result = await runJSON({ system: VISION_PROMPT, input: `<dream>\n${dream}\n</dream>`, schema: VISION_SCHEMA, shape: VISION_SHAPE, maxTokens: 2000, gemini: false });
  if (!result.value) return failure(result.status, 'Vision planning', headers);
  const plan = result.value;
  const steps = (Array.isArray(plan.steps) ? plan.steps : []).slice(0, 7).map((step: Record<string, unknown>) => ({ when: clip(step?.when, 40), text: clip(step?.text, 200) })).filter((step: { text: string }) => step.text);
  const habit = { title: clip(plan.habit?.title, 60), floor: clip(plan.habit?.floor, 80) };
  if (!steps.length || !habit.title) return failure(502, 'Vision planning', headers);
  return Response.json({ steps, habit }, { status: 200, headers });
}

const NOTE_ACTIONS: Record<string, string> = {
  organize: 'Reorganize these notes into a clear structure: a title line, "## " headings by topic, and "- " bullet points. Group related ideas, put steps in order, and keep every fact.',
  fix: 'Fix spelling, grammar, punctuation and obvious typos. Expand unclear abbreviations only when the meaning is certain. Keep the structure, wording and every fact otherwise the same.',
  summarize: 'Write a short study summary: the 5 to 10 most important ideas as "- " bullets, then a "## Key terms" section with "Term: meaning" lines.',
  terms: 'Rewrite the notes so every key term is on its own line as "Term: definition", under "## " topic headings, keeping all facts. This makes them easy to turn into flashcards.'
};
const NOTES_PROMPT = `You are a careful study assistant editing a student's notes. Use only what is in the notes: never add new facts, never change their meaning, and say nothing about the notes themselves. Output plain text with simple Markdown (## headings, - bullets, **bold**) only.`;
const NOTES_SCHEMA = { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false };

async function editNotes(text: string, action: string, headers: Record<string, string>) {
  const result = await runJSON({ system: `${NOTES_PROMPT}\nTask: ${NOTE_ACTIONS[action]}`, input: `<notes>\n${text}\n</notes>`, schema: NOTES_SCHEMA, shape: '\nReply with JSON only, exactly in this shape: {"text":"the edited notes"}', maxTokens: 8000, gemini: true });
  const edited = clip(result.value?.text, 20000);
  if (!edited) return failure(result.value ? 502 : result.status, 'AI notes', headers);
  return Response.json({ text: edited }, { status: 200, headers });
}

// Tutor: teach for understanding in steps (cheat sheet, teach, try it, quiz, grade, simpler).
// The app keeps the score, the progress and the missed questions; the AI only writes each step.
// Tutor mode in the coach chat. Chats can hold personal details, so like coach chats they go to
// Groq or Claude, never to Gemini.
const TUTOR_CHAT_PROMPT = `You are Meridian in tutor mode, a patient study tutor for a high-school student inside Alterity. The goal is real understanding, because tests are most of the grade.
How you tutor:
- Follow this flow unless the student asks for something else: 1) a short cheat sheet of the key ideas, 2) teach the WHY with one small worked example, 3) give one or two practice problems with a hint and WAIT for the student's answer, 4) quiz one multiple-choice question at a time and explain why each choice is right or wrong, 5) when they send worked steps, check them line by line and name the exact step that went wrong, then give a similar problem, 6) re-ask what they missed.
- If they say they're stuck or still don't get it, explain it more simply or with an analogy, then suggest a search phrase for a video (for example on Khan Academy or YouTube). Never make up links.
- For math, chemistry and physics, work the problem out yourself step by step before you judge an answer. Never call an answer right unless you checked it. If you're unsure, say so.
- Never make up facts, quotes or sources. Point out mistakes clearly and kindly.
- Short, simple and casual. Plain text only: no Markdown headings, tables or bold. Short lists with "•" or "1." are fine. Write math simply, like x^2, sqrt(x), H2O, ->.
- Don't keep score; the app tracks scores. Don't ask for personal details.
- If the student mentions self-harm or suicide, respond with care and tell them to call or text 988 in the U.S., or their local emergency number, right away.
- Stay on school topics. If asked about something unrelated, steer back to studying.`;

const TUTOR_PROMPT = `You are a patient study tutor for a high-school student. The goal is real understanding, because tests are most of the grade and points are lost when the idea isn't truly understood.
Rules:
- Short and simple. Lead with the answer. Friendly and casual, no filler.
- Explain the WHY behind each step. Never assume school already covered the basics.
- For math, chemistry and physics, work the problem out yourself step by step BEFORE you judge or write answer choices. Never call an answer right unless you checked it.
- If you are unsure, say so in the text. Never make up facts, quotes, sources or links.
- Point out mistakes clearly and kindly.
- Plain text only inside each field: no Markdown. Use simple notation like x^2, sqrt(x), H2O, ->.
- If notes are given, stay consistent with them and point out anything in them that looks wrong.`;
const str = { type: 'string' };
const stepList = { type: 'array', items: { type: 'object', properties: { step: str, why: str }, required: ['step', 'why'], additionalProperties: false } };
const problem = { type: 'object', properties: { question: str, hint: str }, required: ['question', 'hint'], additionalProperties: false };
const TUTOR_JOBS: Record<string, { task: string; shape: string; schema: Record<string, unknown>; maxTokens: number }> = {
  lesson: {
    task: 'Write a cheat sheet for the topic (5 to 8 rows: a short label and a one-line explanation; include key formulas or rules), then teach it: 3 to 6 steps, each with the WHY, then one small worked example with every step and why.',
    shape: '{"title":"","sheet":[{"label":"","text":""}],"teach":[{"step":"","why":""}],"example":{"problem":"","steps":[{"step":"","why":""}],"answer":""}}',
    schema: { type: 'object', properties: { title: str, sheet: { type: 'array', items: { type: 'object', properties: { label: str, text: str }, required: ['label', 'text'], additionalProperties: false } }, teach: stepList, example: { type: 'object', properties: { problem: str, steps: stepList, answer: str }, required: ['problem', 'steps', 'answer'], additionalProperties: false } }, required: ['title', 'sheet', 'teach', 'example'], additionalProperties: false },
    maxTokens: 3000
  },
  practice: {
    task: 'Write 2 practice problems on the topic, a little harder than the worked example, each with one hint that nudges without giving the answer away. Do not include solutions.',
    shape: '{"problems":[{"question":"","hint":""}]}',
    schema: { type: 'object', properties: { problems: { type: 'array', items: problem } }, required: ['problems'], additionalProperties: false },
    maxTokens: 1200
  },
  grade: {
    task: 'Grade the student\'s worked answer. FIRST solve the problem yourself step by step in "checked_solution". THEN go through the student\'s work line by line: mark each line ok or not with a short note. Name the exact first step that went wrong and why (empty strings if nothing did). verdict is "correct", "partly", "incorrect", or "unsure" if you cannot verify it. Finish with one similar problem and a hint.',
    shape: '{"checked_solution":"","verdict":"correct|partly|incorrect|unsure","lines":[{"line":"","ok":true,"note":""}],"wrong_step":"","why":"","similar":{"question":"","hint":""}}',
    schema: { type: 'object', properties: { checked_solution: str, verdict: { type: 'string', enum: ['correct', 'partly', 'incorrect', 'unsure'] }, lines: { type: 'array', items: { type: 'object', properties: { line: str, ok: { type: 'boolean' }, note: str }, required: ['line', 'ok', 'note'], additionalProperties: false } }, wrong_step: str, why: str, similar: problem }, required: ['checked_solution', 'verdict', 'lines', 'wrong_step', 'why', 'similar'], additionalProperties: false },
    maxTokens: 3000
  },
  quiz: {
    task: 'Write multiple-choice questions on the topic that test understanding, not just recall. For each: work it out in "work" first, then exactly 4 choices with one correct ("answer" is its index 0-3), and one short explanation per choice saying why it is right or wrong. Wrong choices should be common mistakes. Do not repeat any question listed under "Already asked".',
    shape: '{"questions":[{"question":"","work":"","choices":["","","",""],"answer":0,"explanations":["","","",""]}]}',
    schema: { type: 'object', properties: { questions: { type: 'array', items: { type: 'object', properties: { question: str, work: str, choices: { type: 'array', items: str }, answer: { type: 'integer' }, explanations: { type: 'array', items: str } }, required: ['question', 'work', 'choices', 'answer', 'explanations'], additionalProperties: false } } }, required: ['questions'], additionalProperties: false },
    maxTokens: 5000
  },
  simpler: {
    task: 'The student is stuck. Explain the idea again in a different, simpler way, then give one everyday analogy (like "a mole is like a dozen eggs"). Finally give a short search phrase for finding a good video on it. Do not give any links.',
    shape: '{"explanation":"","analogy":"","search":""}',
    schema: { type: 'object', properties: { explanation: str, analogy: str, search: str }, required: ['explanation', 'analogy', 'search'], additionalProperties: false },
    maxTokens: 1200
  }
};

type Tutor = Record<string, unknown>;
const clipSteps = (value: unknown) => (Array.isArray(value) ? value : []).slice(0, 10).map((item: Tutor) => ({ step: clip(item?.step, 400), why: clip(item?.why, 600) })).filter(item => item.step);
const clipProblem = (value: unknown) => { const item = (value || {}) as Tutor; return { question: clip(item.question, 1200), hint: clip(item.hint, 500) }; };

/** Keeps only well-formed output, so the app can trust the shape (4 choices, a valid answer index). */
export function shapeTutor(step: string, value: Tutor) {
  if (step === 'lesson') {
    const example = (value.example || {}) as Tutor;
    const lesson = {
      title: clip(value.title, 120),
      sheet: (Array.isArray(value.sheet) ? value.sheet : []).slice(0, 10).map((row: Tutor) => ({ label: clip(row?.label, 80), text: clip(row?.text, 400) })).filter(row => row.label && row.text),
      teach: clipSteps(value.teach),
      example: { problem: clip(example.problem, 1000), steps: clipSteps(example.steps), answer: clip(example.answer, 400) }
    };
    return lesson.sheet.length && lesson.teach.length ? lesson : null;
  }
  if (step === 'practice') {
    const problems = (Array.isArray(value.problems) ? value.problems : []).slice(0, 3).map(clipProblem).filter(item => item.question);
    return problems.length ? { problems } : null;
  }
  if (step === 'grade') {
    const verdict = ['correct', 'partly', 'incorrect', 'unsure'].includes(String(value.verdict)) ? String(value.verdict) : 'unsure';
    return {
      verdict, checked_solution: clip(value.checked_solution, 3000),
      lines: (Array.isArray(value.lines) ? value.lines : []).slice(0, 30).map((line: Tutor) => ({ line: clip(line?.line, 400), ok: line?.ok === true, note: clip(line?.note, 400) })).filter(line => line.line),
      wrong_step: clip(value.wrong_step, 400), why: clip(value.why, 800), similar: clipProblem(value.similar)
    };
  }
  if (step === 'quiz') {
    const questions = (Array.isArray(value.questions) ? value.questions : []).slice(0, 10).map((item: Tutor) => ({
      question: clip(item?.question, 600),
      choices: (Array.isArray(item?.choices) ? item.choices : []).map(choice => clip(choice, 300)),
      answer: Number(item?.answer),
      explanations: (Array.isArray(item?.explanations) ? item.explanations : []).map(text => clip(text, 500))
    })).filter(item => item.question && item.choices.length === 4 && item.choices.every(Boolean) && new Set(item.choices.map(choice => choice.toLowerCase())).size === 4
      && Number.isInteger(item.answer) && item.answer >= 0 && item.answer <= 3 && item.explanations.length === 4);
    return questions.length ? { questions } : null;
  }
  if (step === 'simpler') {
    const out = { explanation: clip(value.explanation, 1500), analogy: clip(value.analogy, 600), search: clip(value.search, 100) };
    return out.explanation ? out : null;
  }
  return null;
}

// Reading a file: a PDF or photo of notes, a study guide or a past test becomes note text; a photo of
// handwritten work becomes typed lines for the work checker. Study files only (the app asks first),
// so Gemini may read them; Claude is the fallback. Groq can't read files.
const EXTRACT_MAX_BYTES = 4_500_000;
const EXTRACT_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif'];
const EXTRACT_TASKS: Record<string, string> = {
  notes: 'Transcribe the study material in this file (class notes, a study guide or a past test) into clean plain-text notes. Keep every fact, term, formula, question and answer choice. For a test, keep each question with its choices, and the correct answer only if the file marks it. Use simple Markdown: ## headings, - bullets, and "Term: meaning" lines for definitions. Never add facts that are not in the file. If part is unreadable, write [unreadable]. Give a short title.',
  work: 'Transcribe the student\'s handwritten work in this photo exactly as written, one step per line, top to bottom. Do NOT fix, finish or comment on mistakes: the student\'s own errors must stay exactly as they are. Write math simply, like x^2, sqrt(x), 3/4, ->. If a part is unreadable, write [unreadable]. Title: the problem, if it is written on the page, otherwise empty.'
};
const EXTRACT_SCHEMA = { type: 'object', properties: { title: { type: 'string' }, text: { type: 'string' } }, required: ['title', 'text'], additionalProperties: false };
const EXTRACT_SHAPE = '\nReply with JSON only, exactly in this shape: {"title":"","text":""}';

async function readFileWithGemini(system: string, mime: string, data: string) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel())}:generateContent`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'x-goog-api-key': Deno.env.get('GEMINI_API_KEY') || '', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ inline_data: { mime_type: mime, data } }, { text: 'Read this file.' }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.1, maxOutputTokens: 8000 }
    })
  });
  if (!response.ok) throw new ProviderError(response.status);
  const json = await response.json();
  return (json?.candidates?.[0]?.content?.parts || []).map((part: { text?: string }) => part.text || '').join('').trim();
}

async function readFileWithClaude(system: string, mime: string, data: string) {
  const block = mime === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: mime, data } }
    : { type: 'image', source: { type: 'base64', media_type: mime, data } };
  return askClaude(system, [{ role: 'user', content: [block, { type: 'text', text: 'Read this file.' }] } as unknown as Turn], { json: true, maxTokens: 8000, schema: EXTRACT_SCHEMA });
}

export function shapeExtract(value: Record<string, unknown> | null) {
  const text = clip(value?.text, 20000);
  return text ? { title: clip(value?.title, 120), text } : null;
}

async function extractFile(body: Record<string, unknown>, headers: Record<string, string>) {
  const kind = String(body.kind || 'notes');
  const mime = String(body.mime || '');
  const data = typeof body.data === 'string' ? body.data.replace(/\s/g, '') : '';
  if (!EXTRACT_TASKS[kind] || !EXTRACT_TYPES.includes(mime) || !data || !/^[A-Za-z0-9+/]+=*$/.test(data)) return Response.json({ error: 'A PDF or image file is required.' }, { status: 400, headers });
  if (data.length * 0.75 > EXTRACT_MAX_BYTES) return Response.json({ error: 'File too large.' }, { status: 413, headers });
  // HEIC photos (iPhone) are read by Gemini only.
  const system = `You read study files for a high-school student. Output plain text only inside each field.\nTask: ${EXTRACT_TASKS[kind]}`;
  const attempts: Array<() => Promise<string>> = [];
  if (Deno.env.get('GEMINI_API_KEY')) attempts.push(() => readFileWithGemini(system + EXTRACT_SHAPE, mime, data));
  if (Deno.env.get('ANTHROPIC_API_KEY') && !mime.startsWith('image/hei')) attempts.push(() => readFileWithClaude(system, mime, data));
  if (!attempts.length) return failure(500, 'Reading files', headers);
  let status = 502;
  for (const attempt of attempts) {
    try {
      const shaped = shapeExtract(JSON.parse((await attempt()).replace(/^```(?:json)?\s*|\s*```$/g, '')));
      if (shaped) return Response.json(shaped, { status: 200, headers });
    } catch (error) {
      status = error instanceof ProviderError && error.status === 429 ? 429 : 502;
    }
  }
  return failure(status, 'Reading files', headers);
}

async function tutorStep(body: Tutor, headers: Record<string, string>) {
  const step = String(body.step || '');
  const job = TUTOR_JOBS[step];
  const topic = clip(body.topic, 160);
  if (!job || !topic) return Response.json({ error: 'A tutor step and topic are required.' }, { status: 400, headers });
  const avoid = (Array.isArray(body.avoid) ? body.avoid : []).slice(0, 30).map(item => clip(item, 200)).filter(Boolean);
  const parts = [
    `Class: ${clip(body.subject, 60) || 'General'}`, `Topic: ${topic}`,
    body.notes ? `<notes>\n${clip(body.notes, MAX_NOTE_CHARS)}\n</notes>` : '',
    body.question ? `Problem: ${clip(body.question, 1200)}` : '',
    body.answer ? `Student's worked answer:\n${clip(body.answer, 3000)}` : '',
    body.stuckOn ? `Stuck on: ${clip(body.stuckOn, 600)}` : '',
    step === 'quiz' ? `Number of questions: ${Math.min(10, Math.max(3, Number.parseInt(String(body.count), 10) || 5))}` : '',
    avoid.length ? `Already asked:\n${avoid.map(item => `- ${item}`).join('\n')}` : ''
  ].filter(Boolean).join('\n\n');
  const result = await runJSON({ system: `${TUTOR_PROMPT}\nTask: ${job.task}`, input: parts, schema: job.schema, shape: `\nReply with JSON only, exactly in this shape: ${job.shape}`, maxTokens: job.maxTokens, gemini: true });
  const shaped = result.value ? shapeTutor(step, result.value) : null;
  if (!shaped) return failure(result.value ? 502 : result.status, 'The tutor', headers);
  return Response.json(shaped, { status: 200, headers });
}

const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') });
// Best-effort per-user limit; it resets whenever the function instance restarts.
const usage = new Map<string, { windowStart: number; count: number }>();

function overLimit(userId: string) {
  const now = Date.now();
  const entry = usage.get(userId);
  if (!entry || now - entry.windowStart > 3600_000) { usage.set(userId, { windowStart: now, count: 1 }); return false; }
  entry.count += 1;
  return entry.count > HOURLY_LIMIT;
}

// The real limit lives in the database (use_ai_quota), so it holds across restarts and instances.
// If that function isn't installed yet, fall back to the in-memory count.
async function overQuota(token: string, userId: string) {
  try {
    const asUser = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } }
    });
    // The two-limit version caps a day as well as an hour; older databases only have the hourly one.
    const daily = await asUser.rpc('use_ai_quota', { p_limit: HOURLY_LIMIT, p_daily: DAILY_LIMIT });
    if (!daily.error && typeof daily.data === 'boolean') return !daily.data;
    const { data, error } = await asUser.rpc('use_ai_quota', { p_limit: HOURLY_LIMIT });
    if (!error && typeof data === 'boolean') return !data;
  } catch { /* fall through */ }
  return overLimit(userId);
}

function cleanMessages(value: unknown): Anthropic.MessageParam[] | null {
  if (!Array.isArray(value) || !value.length) return null;
  const messages = value.slice(-MAX_MESSAGES).map(item => ({
    role: item?.role === 'assistant' ? 'assistant' as const : 'user' as const,
    content: typeof item?.content === 'string' ? item.content.slice(0, MAX_MESSAGE_CHARS) : ''
  })).filter(item => item.content.trim());
  while (messages.length && messages[0].role !== 'user') messages.shift();
  if (!messages.length || messages[messages.length - 1].role !== 'user') return null;
  // Merge consecutive turns from the same role so the conversation alternates.
  return messages.reduce<Anthropic.MessageParam[]>((list, item) => {
    const last = list[list.length - 1];
    if (last && last.role === item.role) last.content = `${last.content}\n\n${item.content}`;
    else list.push({ ...item });
    return list;
  }, []);
}

Deno.serve(async request => {
  const origin = request.headers.get('origin') || '';
  if (!allowedOrigins.includes(origin)) return new Response('Origin not allowed', { status: 403 });
  const headers = { ...corsHeaders, 'Access-Control-Allow-Origin': origin };
  if (request.method === 'OPTIONS') return new Response('ok', { headers });
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers });

  const authorization = request.headers.get('authorization') || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!token) return Response.json({ error: 'Authentication required.' }, { status: 401, headers });
  const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: authError } = await supabase.auth.getUser(token);
  if (authError || !user) return Response.json({ error: 'Session is invalid or expired.' }, { status: 401, headers });
  if (await overQuota(token, user.id)) return Response.json({ error: 'AI limit reached. Try again later.' }, { status: 429, headers });

  let body;
  let weekly = false;
  // Refuse oversized bodies before parsing them.
  // Files (task "extract") may be up to about 6 MB; everything else stays under 64 KB.
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > 6_500_000) return Response.json({ error: 'Request too large.' }, { status: 413, headers });
  let raw = '';
  try { raw = await request.text(); } catch { return Response.json({ error: 'Invalid request body.' }, { status: 400, headers }); }
  if (raw.length > 6_500_000) return Response.json({ error: 'Request too large.' }, { status: 413, headers });
  try { body = JSON.parse(raw); } catch { return Response.json({ error: 'Invalid request body.' }, { status: 400, headers }); }
  if (body?.task === 'extract') return await extractFile(body, headers);
  if (raw.length > 64_000) return Response.json({ error: 'Request too large.' }, { status: 413, headers });
  if (body?.task === 'flashcards') {
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, MAX_NOTE_CHARS) : '';
    if (!text) return Response.json({ error: 'Note text is required.' }, { status: 400, headers });
    return await writeFlashcards(text, headers);
  }
  if (body?.task === 'quiz') {
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, MAX_NOTE_CHARS) : '';
    if (!text) return Response.json({ error: 'Note text is required.' }, { status: 400, headers });
    const difficulty = ['easy', 'medium', 'hard', 'mixed'].includes(body.difficulty) ? body.difficulty : 'mixed';
    const count = Math.min(25, Math.max(5, Number.parseInt(body.count, 10) || 10));
    return await writeQuiz(text, difficulty, count, headers);
  }
  if (body?.task === 'plan') {
    const profile = typeof body.profile === 'string' ? body.profile.trim().slice(0, 800) : '';
    const catalog = typeof body.catalog === 'string' ? body.catalog.trim().slice(0, 12000) : '';
    if (!profile || !catalog) return Response.json({ error: 'A profile and exercise list are required.' }, { status: 400, headers });
    return await writePlan(profile, catalog, headers);
  }
  if (body?.task === 'vision') {
    const dream = typeof body.dream === 'string' ? body.dream.trim().slice(0, 1200) : '';
    if (!dream) return Response.json({ error: 'A dream to plan is required.' }, { status: 400, headers });
    return await planVision(dream, headers);
  }
  if (body?.task === 'notes') {
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, MAX_NOTE_CHARS) : '';
    if (!text || !NOTE_ACTIONS[body.action]) return Response.json({ error: 'Note text and an action are required.' }, { status: 400, headers });
    return await editNotes(text, body.action, headers);
  }
  if (body?.task === 'tutor') return await tutorStep(body, headers);
  if (body?.task === 'weekly') {
    const summary = typeof body.summary === 'string' ? body.summary.trim().slice(0, MAX_CONTEXT_CHARS) : '';
    if (!summary) return Response.json({ error: 'Weekly counts are required.' }, { status: 400, headers });
    body = { messages: [{ role: 'user', content: `My week in Alterity:\n${summary}\n\nWrite my weekly note.` }] };
    weekly = true;
  }
  const messages = cleanMessages(body?.messages);
  if (!messages) return Response.json({ error: 'A user message is required.' }, { status: 400, headers });
  const context = typeof body?.context === 'string' ? body.context.slice(0, MAX_CONTEXT_CHARS) : '';
  const tutor = !weekly && body?.mode === 'tutor';
  // Tutor mode gets no progress data: studying doesn't need it.
  const system = weekly ? WEEKLY_PROMPT : tutor ? TUTOR_CHAT_PROMPT : context ? `${SYSTEM_PROMPT}\n\nThe person's Alterity progress right now (their own data):\n${context}` : SYSTEM_PROMPT;

  const useGroq = Boolean(Deno.env.get('GROQ_API_KEY'));
  if (!useGroq && !Deno.env.get('ANTHROPIC_API_KEY')) return Response.json({ error: 'Coach is not configured.' }, { status: 500, headers });
  try {
    const maxTokens = tutor ? 1200 : undefined;
    const reply = useGroq ? await askGroq(system, messages as Turn[], { maxTokens: maxTokens ?? 600 }) : await askClaude(system, messages as Turn[], { maxTokens: maxTokens ?? 4000 });
    if (!reply) return Response.json({ error: 'Empty reply.' }, { status: 502, headers });
    return Response.json({ reply }, { status: 200, headers });
  } catch (error) {
    // The app falls back to its built-in coach on any error, so a limit reached here is not a dead end.
    if ((error instanceof ProviderError && error.status === 429) || error instanceof Anthropic.RateLimitError) return Response.json({ error: 'Coach is busy. Try again shortly.' }, { status: 429, headers });
    if (error instanceof ProviderError && error.status === 422) return Response.json({ error: 'Coach declined this request.' }, { status: 422, headers });
    return Response.json({ error: 'Coach is unavailable.' }, { status: 502, headers });
  }
});
