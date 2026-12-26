// Reads Meridian's answers out loud with the browser's own voice (speechSynthesis): nothing is sent anywhere by
// Alterity. Math and formatting are turned into plain words first.
import { languageOf } from './languages.js';

export const canSpeak = () => typeof globalThis.speechSynthesis !== 'undefined' && typeof globalThis.SpeechSynthesisUtterance === 'function';

/** What a reply sounds like: no markdown, links, emoji or LaTeX symbols. */
export function spoken(text) {
  return String(text || '')
    .replace(/\[\[calc:[^\]]*\]\]/g, ' ')
    .replace(/\$\$?([^$]+)\$\$?/g, (all, math) => math.replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '$1 over $2').replace(/\\times|\\cdot/g, ' times ').replace(/\^2\b/g, ' squared').replace(/\^\{?([^}\s]+)\}?/g, ' to the $1').replace(/\\sqrt\{([^}]*)\}/g, 'the square root of $1').replace(/\\[a-z]+/gi, ' ').replace(/[{}]/g, ''))
    .replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'link')
    .replace(/[*_`#>]+/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
    .replace(/\s*\n+\s*/g, '. ')
    .replace(/\.\s*\./g, '.')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** A long answer in pieces, cut at the end of a sentence: some browsers stop by themselves after about 15 seconds of one piece. */
export function pieces(text, most = 200) {
  const out = [];
  for (const sentence of String(text).match(/[\s\S]+?(?:[.!?…:;]+(?=\s|$)\s*|$)/g) || []) {
    if (out.length && (out.at(-1) + sentence).length <= most) out[out.length - 1] += sentence;
    // One endless sentence is cut at a space.
    else for (let rest = sentence; rest; ) { const at = rest.length <= most ? rest.length : rest.lastIndexOf(' ', most) > 0 ? rest.lastIndexOf(' ', most) + 1 : most; out.push(rest.slice(0, at)); rest = rest.slice(at); }
  }
  return out.map(piece => piece.trim()).filter(Boolean);
}

let speaking = null;
// Leaving the page stops the voice; some phones would go on reading.
globalThis.window?.addEventListener?.('pagehide', () => stopSpeaking());
/** Starts reading `text`, or stops if this button is already reading. `onEnd` runs when it finishes or stops. */
export function toggleSpeak(text, owner, onEnd = () => {}) {
  if (!canSpeak()) return false;
  const synth = globalThis.speechSynthesis;
  const was = speaking;
  synth.cancel();
  if (was) { was.onEnd(); speaking = null; if (was.owner === owner) return false; }
  const words = spoken(text);
  if (!words) return false;
  const lang = languageOf(text);
  const voice = lang === 'es' ? 'es-ES' : lang === 'fr' ? 'fr-FR' : lang === 'pt' ? 'pt-BR' : (document.documentElement.lang || navigator.language || 'en-US');
  const run = { owner, onEnd };
  // Kept in `run` while it reads: Chrome can throw away a piece nothing holds on to, and then never says it finished.
  run.queue = pieces(words.slice(0, 4000)).map(piece => Object.assign(new SpeechSynthesisUtterance(piece), { lang: voice, rate: 1 }));
  const done = () => { if (speaking === run) { speaking = null; onEnd(); } };
  run.queue.forEach(utterance => { utterance.onerror = done; });
  run.queue.at(-1).onend = done;
  speaking = run;
  run.queue.forEach(utterance => synth.speak(utterance));
  return true;
}
export const stopSpeaking = () => { if (canSpeak()) globalThis.speechSynthesis.cancel(); if (speaking) { speaking.onEnd(); speaking = null; } };
