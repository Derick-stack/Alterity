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

let speaking = null;
/** Starts reading `text`, or stops if this button is already reading. `onEnd` runs when it finishes or stops. */
export function toggleSpeak(text, owner, onEnd = () => {}) {
  if (!canSpeak()) return false;
  const synth = globalThis.speechSynthesis;
  const was = speaking;
  synth.cancel();
  if (was) { was.onEnd(); speaking = null; if (was.owner === owner) return false; }
  const words = spoken(text);
  if (!words) return false;
  const utterance = new SpeechSynthesisUtterance(words.slice(0, 4000));
  const lang = languageOf(text);
  utterance.lang = lang === 'es' ? 'es-ES' : lang === 'fr' ? 'fr-FR' : lang === 'pt' ? 'pt-BR' : (document.documentElement.lang || navigator.language || 'en-US');
  utterance.rate = 1;
  const done = () => { if (speaking?.owner === owner) { speaking = null; onEnd(); } };
  utterance.onend = done;
  utterance.onerror = done;
  speaking = { owner, onEnd };
  synth.speak(utterance);
  return true;
}
export const stopSpeaking = () => { if (canSpeak()) globalThis.speechSynthesis.cancel(); if (speaking) { speaking.onEnd(); speaking = null; } };
