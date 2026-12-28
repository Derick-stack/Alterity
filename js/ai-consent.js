// Permission before anything goes to an outside AI company. Nothing is sent until the signed-in
// person has said yes here, once per account on this device. They can change it any time in
// Settings › Meridian & chat. Study files have their own question (confirmAiStudy in mastery.js).
const KEY = 'alterity-ai-ok';
const STUDY_KEY = 'alterity-ai-cards-ok';

function read() {
  try { const saved = JSON.parse(localStorage.getItem(KEY) || 'null'); return saved && typeof saved.ok === 'boolean' ? saved : null; } catch { return null; }
}

/** true (allowed), false (said no) or null (not asked yet). With a user id, someone else's answer on this device doesn't count. */
export function aiChoice(user = null) {
  const saved = read();
  return saved && (!user || saved.user === user) ? saved.ok : null;
}

export function setAiChoice(user, ok) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ user, ok, at: Date.now() }));
    if (!ok) localStorage.removeItem(STUDY_KEY); // taking it back covers the study tools too
  } catch { /* Not saved: it asks again next time. */ }
}

let asking = null;
/** Asks the first time (or again, when they tap to turn it on) and resolves to whether AI may be used. */
export async function askAiConsent(user, { again = false } = {}) {
  const choice = aiChoice(user);
  if (choice === true || (choice === false && !again)) return choice;
  asking ||= (async () => {
    const { confirmDialog, h } = await import('./ui.js');
    const ok = await confirmDialog({
      title: 'Let AI write Meridian’s answers?',
      message: 'If you allow it, what you ask is sent to Groq, an AI company. If Groq is busy, it goes to Anthropic (Claude) instead.',
      body: h('div', { class: 'ai-consent' },
        h('ul', {},
          h('li', {}, h('strong', {}, 'Sent: '), 'your message, recent chat, photos you add, and what you let Meridian see, like goals and test dates. Workout plans also send any height and weight you type.'),
          h('li', {}, h('strong', {}, 'Never sent: '), 'your journal, prayer list or password.')),
        h('p', {}, 'Without it, Meridian uses its built-in answers. You can change this in Settings › Meridian & chat. ', h('a', { href: 'privacy.html' }, 'Privacy'))),
      confirmLabel: 'Allow AI', cancelLabel: 'No thanks'
    });
    setAiChoice(user, ok);
    return ok;
  })().finally(() => { asking = null; });
  return asking;
}
