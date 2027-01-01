// "Report a problem": the person says what went wrong, and the report adds the page, browser and the
// last few error messages so the problem can be found. No account data, email or saved progress is
// included, and the person sees everything before it is sent.
import { supabaseConfigured } from './config.js';
import { h, toast } from './ui.js';

const ERRORS_KEY = 'alterity-recent-errors';
const MAX_ERRORS = 5;

/** Removes things that could identify someone (emails, long ids or codes, query strings) from a message. */
export function scrub(text) {
  return String(text || '')
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[email]')
    .replace(/\?[^\s)'"]*/g, '')
    .replace(/\b[a-z0-9_-]{24,}\b/gi, '[id]')
    .slice(0, 300);
}

function recentErrors() {
  try { return JSON.parse(sessionStorage.getItem(ERRORS_KEY)) || []; } catch { return []; }
}

function remember(message, where = '') {
  const list = recentErrors();
  list.push({ at: new Date().toISOString(), message: scrub(message), where: scrub(where) });
  try { sessionStorage.setItem(ERRORS_KEY, JSON.stringify(list.slice(-MAX_ERRORS))); } catch { /* storage full or blocked */ }
}

/** Starts noting uncaught errors for this tab, so a report can include them. */
export function captureErrors() {
  addEventListener('error', event => remember(event.message, event.filename ? `${new URL(event.filename, location.href).pathname}:${event.lineno}` : ''));
  addEventListener('unhandledrejection', event => remember(event.reason?.message || event.reason, 'promise'));
}

export function reportDetails() {
  return {
    page: location.pathname.split('/').pop() || 'index.html',
    browser: navigator.userAgent.slice(0, 400),
    details: {
      screen: `${innerWidth}x${innerHeight}`,
      installed: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
      online: navigator.onLine,
      signedIn: document.documentElement.dataset.account === 'signed-in',
      language: navigator.language,
      errors: recentErrors()
    }
  };
}

export function openReport() {
  const info = reportDetails();
  const field = h('textarea', { id: 'report-message', rows: '4', maxlength: '2000', required: '', placeholder: 'What were you doing, and what happened instead?' });
  const preview = h('pre', { class: 'report-preview' }, JSON.stringify({ page: info.page, browser: info.browser, ...info.details }, null, 2));
  const send = h('button', { type: 'submit' }, 'Send report');
  const cancel = h('button', { type: 'button', class: 'ghost' }, 'Cancel');
  const status = h('p', { class: 'field-note', 'aria-live': 'polite' });
  const form = h('form', {},
    h('h2', { id: 'report-title' }, 'Report a problem'),
    h('label', { for: 'report-message' }, 'What went wrong?'), field,
    h('details', { class: 'report-details' }, h('summary', {}, 'What else is sent'),
      h('p', { class: 'field-note' }, 'The page, your browser and screen size, and the last few error messages. Never your name, email, notes or progress.'), preview),
    status,
    h('div', { class: 'dialog-actions' }, cancel, send));
  const dialog = h('dialog', { class: 'dialog report-dialog', 'aria-labelledby': 'report-title' }, form);
  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const message = field.value.trim();
    if (!message) { field.focus(); return; }
    send.disabled = true;
    status.textContent = 'Sending…';
    const sent = await submit({ message: message.slice(0, 2000), ...reportDetails() });
    if (sent === 'limited') { send.disabled = false; status.textContent = 'You’ve sent a few reports already. Please try again in an hour.'; return; }
    if (sent) { dialog.close(); toast('Thanks. Your report was sent.', { success: true }); return; }
    send.disabled = false;
    // Offline or not set up: let the person copy it instead of losing what they wrote.
    const text = `${message}\n\n${JSON.stringify(reportDetails(), null, 2)}`;
    try { await navigator.clipboard.writeText(text); status.textContent = 'Could not send it right now. The report was copied, so you can paste it in a message to the site owner.'; }
    catch { status.textContent = 'Could not send it right now. Try again when you are online.'; }
  });
  document.body.append(dialog);
  dialog.showModal();
  field.focus();
}

async function submit(report) {
  if (!supabaseConfigured || !navigator.onLine) return false;
  try {
    const { supabase } = await import('./auth.js');
    const { error } = await supabase.from('problem_reports').insert(report);
    // Each sender gets 5 an hour (supabase/schema.sql: limit_problem_reports).
    if (error && /try again in an hour/i.test(error.message || '')) return 'limited';
    return !error;
  } catch {
    return false;
  }
}
