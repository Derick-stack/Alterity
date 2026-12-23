// App sounds, in the theme chosen in Settings › Appearance › App sounds. One shared AudioContext,
// started inside a tap so iPhone allows it.
import { getState } from './store.js';

let audio = null;
export const SOUND_THEMES = {
  soft: { send: [[660, 0]], receive: [[784, 0], [1046, 0.09]], success: [[523, 0], [659, 0.08], [784, 0.16]], type: 'sine', length: 0.35 },
  bell: { send: [[880, 0]], receive: [[1175, 0], [1568, 0.12]], success: [[1047, 0], [1319, 0.1], [1568, 0.2]], type: 'triangle', length: 0.9 },
  wood: { send: [[330, 0]], receive: [[440, 0], [392, 0.07]], success: [[392, 0], [494, 0.06], [587, 0.12]], type: 'square', length: 0.08 }
};
export function playCue(kind, theme = getState().appPrefs.soundTheme) {
  const preset = SOUND_THEMES[theme];
  if (!preset?.[kind]) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume();
    const now = audio.currentTime;
    preset[kind].forEach(([frequency, delay]) => {
      const gain = audio.createGain();
      gain.gain.setValueAtTime(preset.type === 'square' ? 0.025 : 0.08, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + preset.length);
      gain.connect(audio.destination);
      const tone = audio.createOscillator();
      tone.type = preset.type;
      tone.frequency.value = frequency;
      tone.connect(gain);
      tone.start(now + delay);
      tone.stop(now + delay + preset.length + 0.05);
    });
  } catch { /* No audio here; sounds are a nicety. */ }
}

