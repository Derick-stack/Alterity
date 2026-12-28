// Turning files into study text. Plain text and Markdown are read right here and never leave the
// device. PDFs and photos (notes, study guides, past tests, handwritten work) are read by the AI
// study function after the usual consent, and the result is shown to you before anything is saved.
import { h, toast } from './ui.js';
import { aiError, askCoach } from './tutor.js';

export const MAX_FILE_BYTES = 4 * 1024 * 1024;
const TEXT = /\.(txt|md|markdown|csv|tsv)$/i;
const AI_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif'];
export const ACCEPT = '.txt,.md,.markdown,.csv,.tsv,text/plain,text/markdown,application/pdf,image/*';

const titleFrom = name => name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 120);

function dataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

// Big phone photos are shrunk (longest side 2000 px, JPEG) so they upload fast and fit the limit.
async function shrink(file, always = false) {
  // always: chat photos are turned into a JPEG even when small (iPhone HEIC included, where the browser can open it).
  if (!file.type.startsWith('image/') || (!always && (file.size < 1_500_000 || /hei[cf]/.test(file.type)))) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    return blob && (blob.size < file.size || (always && /hei[cf]/.test(file.type))) ? new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' }) : file;
  } catch {
    return file;
  }
}

/**
 * Reads a file into { title, text }, or { error } with a message to show.
 * kind: 'notes' (notes, guides, tests) or 'work' (a photo of handwritten work).
 */
export async function readStudyFile(file, kind = 'notes') {
  if (!file) return { error: 'No file chosen.' };
  if (TEXT.test(file.name) || file.type.startsWith('text/')) {
    if (file.size > 400_000) return { error: 'That text file is too long. Paste the part you need instead.' };
    const text = (await file.text()).replace(/\r\n?/g, '\n').trim().slice(0, 20000);
    return text ? { title: titleFrom(file.name), text } : { error: 'That file is empty.' };
  }
  const ready = await shrink(file, kind === 'photo' || /hei[cf]/.test(file.type));
  if (!AI_TYPES.includes(ready.type)) return { error: 'Use a PDF, a photo or a text file.' };
  if (/hei[cf]/.test(ready.type)) return { error: 'This browser can’t open that iPhone photo. Take a screenshot of it and use that.' };
  if (ready.size > MAX_FILE_BYTES) return { error: aiError('too-big') };
  const data = (await dataUrl(ready)).split(',')[1] || '';
  const { data: result, error } = await askCoach({ task: 'extract', kind, mime: ready.type, data });
  if (error) return { error: error === 'signed-out' ? 'Sign in to read PDFs and photos. Text files work without signing in.' : aiError(error) };
  if (!result?.text) return { error: aiError('failed') };
  return { title: result.title || titleFrom(file.name), text: result.text };
}

/** A "📷 Photo of my work" button that types your handwritten steps into `target` for you to check. */
export function photoWorkButton(target) {
  const input = h('input', { type: 'file', accept: 'image/*', class: 'sr', tabindex: '-1', 'aria-hidden': 'true', 'aria-label': 'Choose a photo' });
  const button = h('button', { type: 'button', class: 'ghost', 'data-photo-work': '' }, '📷 Photo of my work');
  button.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    button.disabled = true;
    button.textContent = 'Reading your work…';
    const result = await readStudyFile(file, 'work');
    button.disabled = false;
    button.textContent = '📷 Photo of my work';
    if (result.error) { toast(result.error); return; }
    target.value = result.text;
    target.dispatchEvent(new Event('input'));
    target.focus();
    toast('Typed from your photo. Check it matches what you wrote, then tap Check my work.', { duration: 5000 });
  });
  return h('span', { class: 'photo-work' }, button, input);
}
