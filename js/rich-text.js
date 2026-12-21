// AI text with readable math. $…$, $$…$$, \(…\) and \[…\] become typeset math (KaTeX, stored on this
// site and loaded only when a reply has math), and [[calc: …]] becomes the calculator's exact result.
// Until KaTeX loads (or if it can't), the math shows as plain text.
import { resolveCalc } from './calc.js';

const MATH = /\$\$([^$]{1,600}?)\$\$|\\\[([\s\S]{1,600}?)\\\]|\\\(([\s\S]{1,400}?)\\\)|\$(?!\s)([^$\n]{1,400}?)(?<!\s)\$/g;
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

function fill(element, text, katex) {
  const nodes = [];
  text.split('\n').forEach((line, index) => {
    if (index) nodes.push(document.createElement('br'));
    for (const part of pieces(line)) {
      if (part.text !== undefined) { nodes.push(document.createTextNode(part.text)); continue; }
      const span = document.createElement('span');
      span.className = part.block ? 'math math-block' : 'math';
      if (katex) {
        try { katex.render(part.tex, span, { throwOnError: false, displayMode: part.block, output: 'htmlAndMathml', trust: false, strict: 'ignore', maxSize: 20, maxExpand: 200 }); }
        catch { span.textContent = part.tex; }
      } else span.textContent = part.tex;
      nodes.push(span);
    }
  });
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
