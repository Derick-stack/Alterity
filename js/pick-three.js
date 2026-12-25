// "Pick three": the one question behind the Daily Three, shared by setup and Settings.
import { AREA_INFO } from './daily-three.js';
import { DAILY_AREAS } from './store.js';
import { h, icon } from './ui.js';

const LEFT = ['Pick three.', 'Two more to go.', 'One more to go.', 'That’s your Daily Three.'];

/**
 * Five areas, three picks. A fourth is turned down with a reason, so there are never more than three.
 * onThree gets the picks each time a full three is chosen. Returns the choices, a status line and value().
 */
export function pickThreeOptions(picks, onThree = () => {}) {
  const status = h('p', { class: 'field-note pick-status', 'data-pick-status': '', 'aria-live': 'polite' }, LEFT[picks.length]);
  const inputs = DAILY_AREAS.map(area => h('input', { type: 'checkbox', name: 'daily-area', value: area, checked: picks.includes(area) }));
  const value = () => inputs.filter(input => input.checked).map(input => input.value);
  inputs.forEach(input => input.addEventListener('change', () => {
    if (value().length > 3) { input.checked = false; status.textContent = 'You have three already. Untick one to swap it.'; return; }
    status.textContent = LEFT[value().length];
    if (value().length === 3) onThree(value());
  }));
  const choices = h('div', { class: 'pick-three' }, inputs.map(input => {
    const { label, hint, icon: symbol } = AREA_INFO[input.value];
    return h('label', { class: 'choice pick-area' }, input, icon(symbol), h('span', {}, h('strong', {}, label), h('small', {}, hint)));
  }));
  const set = next => { inputs.forEach(input => { input.checked = next.includes(input.value); }); status.textContent = LEFT[value().length]; };
  return { choices, status, value, set, first: inputs[0] };
}
