// AI text with readable math. $…$, $$…$$, \(…\) and \[…\] become typeset math (KaTeX, stored on this
// site and loaded only when a reply has math), and [[calc: …]] becomes the calculator's exact result.
// Until KaTeX loads (or if it can't), the math shows as plain text. **Bold**, "- " bullets and "## " headings show as such.
import { resolveCalc } from './calc.js';

const MATH = /\$\$([^$]{1,600}?)\$\$|\\\[([\s\S]{1,600}?)\\\]|\\\(([\s\S]{1,400}?)\\\)|\$(?!\s)([^$\n]{0,399}?[^\s$])\$/g;
const BASE = new URL('./vendor/katex/', import.meta.url);
let loading = null;

export const hasMath = text => { MATH.lastIndex = 0; const found = MATH.test(String(text)); MATH.lastIndex = 0; return found; };

export function loadKatex() {
  if (window.katex) return Promise.resolve(window.katex);
  loading ||= new Promise(resolve => {
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = new URL('katex.min.css', BASE).href;
    document.head.append(style);
    const script = document.createElement('script');
    script.src = new URL('katex.min.js', BASE).href;
    script.onload = () => resolve(window.katex || null);
    script.onerror = () => resolve(null);
    document.head.append(script);
  });
  return loading;
}

function pieces(text) {
  const parts = [];
  let last = 0;
  MATH.lastIndex = 0;
  for (const match of text.matchAll(MATH)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    const tex = match[1] ?? match[2] ?? match[3] ?? match[4];
    parts.push({ tex: tex.trim(), block: match[1] !== undefined || match[2] !== undefined });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

// "**two**", but not "2**3": the stars touch the word, with a space or punctuation outside.
const BOLD = /(^|[\s(“"'•:,-])\*\*(\S(?:[^*\n]*?\S)?)\*\*(?=$|[\s).,;:!?”"'’-])/g;
/** The lines of a text: [{ item, parts: [{ text, bold? }] }]. */
export function plainParts(text) {
  return String(text ?? '').split('\n').filter(line => !/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)).map(line => {
    const heading = /^\s*#{1,6}\s+(.+?)\s*#*$/.exec(line);
    if (heading) return { item: false, parts: [{ text: heading[1].replace(/\*\*/g, ''), bold: true }] };
    const bullet = /^\s*[-*]\s+(?=\S)/.exec(line);
    const words = bullet ? line.slice(bullet[0].length) : line; const parts = []; let last = 0;
    for (const match of words.matchAll(BOLD)) {
      const from = match.index + match[1].length;
      if (from > last) parts.push({ text: words.slice(last, from) });
      parts.push({ text: match[2], bold: true });
      last = match.index + match[0].length;
    }
    if (last < words.length || !parts.length) parts.push({ text: words.slice(last) });
    return { item: Boolean(bullet), parts };
  });
}

function fill(element, text, katex) {
  const nodes = [];
  let before = 'start';
  const math = (words, into) => {
    for (const part of pieces(words)) {
      if (part.text !== undefined) { into.push(document.createTextNode(part.text)); continue; }
      const span = document.createElement('span');
      span.className = part.block ? 'math math-block' : 'math';
      if (katex) {
        try { katex.render(part.tex, span, { throwOnError: false, displayMode: part.block, output: 'htmlAndMathml', trust: false, strict: 'ignore', maxSize: 20, maxExpand: 200 }); }
        catch { span.textContent = part.tex; }
      } else span.textContent = part.tex;
      into.push(span);
    }
  };
  for (const { item, parts } of plainParts(text)) {
    const line = [];
    for (const part of parts) {
      if (!part.bold) { math(part.text, line); continue; }
      const strong = document.createElement('strong'); const inside = []; math(part.text, inside); strong.append(...inside); line.push(strong);
    }
    if (item) {
      // A bullet keeps its words in line under each other.
      const row = document.createElement('span'); row.className = `rich-item${before === 'blank' ? ' after-gap' : ''}`; row.append('• ', ...line); nodes.push(row); before = 'item'; continue;
    }
    const blank = parts.length === 1 && !parts[0].text;
    if (before !== 'start' && before !== 'item') nodes.push(document.createElement('br'));
    nodes.push(...line);
    before = blank ? 'blank' : 'line';
  }
  element.replaceChildren(...nodes);
}

/** A span with the text: line breaks kept, calculator results filled in, math typeset once KaTeX loads. */
export function richText(text, tag = 'span', className = '') {
  const value = resolveCalc(String(text ?? ''));
  const element = document.createElement(tag);
  if (className) element.className = className;
  fill(element, value, window.katex || null);
  if (!window.katex && hasMath(value)) void loadKatex().then(katex => { if (katex) fill(element, value, katex); });
  return element;
}
