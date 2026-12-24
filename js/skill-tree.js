// Skill trees: your progress drawn as branches of nodes that light up as you reach milestones.
// Focus has one tree (sessions, hours, deep work, consistency), Workouts one (training, time, strength,
// personal bests, cardio, steady weeks). Study has one per class (notes,
// flashcards, memory, tests). Each branch unlocks in order, and some branches open only after
// another branch's first step, so new paths appear as you go. Everything is worked out from data
// the app already keeps; nothing new is stored.
import { h } from './ui.js';
import { tick } from './haptics.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}) => {
  const node = document.createElementNS(NS, tag);
  Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, String(value)));
  return node;
};
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---------- Trees from data ----------
export function focusTree(state) {
  const sessions = (state.focusSessions || []).filter(item => item.type === 'focus' && !item.withered);
  const minutes = sessions.reduce((sum, item) => sum + (Number(item.focusMinutes) || 0), 0);
  const deep = sessions.filter(item => Number(item.focusMinutes) >= 45).length;
  const days = new Set(sessions.map(item => item.date)).size;
  return {
    title: 'Focus',
    hub: '◎',
    branches: [
      { name: 'Sessions', icon: '●', have: sessions.length, unit: 'session', steps: [1, 5, 15, 40, 100] },
      { name: 'Hours', icon: '◷', have: Math.floor(minutes / 60), unit: 'hour', steps: [1, 5, 20, 50], show: () => `${Math.floor(minutes / 60)} h ${minutes % 60} min` },
      { name: 'Deep work', icon: '◆', have: deep, unit: 'session of 45+ min', steps: [1, 5, 20], after: ['Sessions', 0] },
      { name: 'Consistency', icon: '✦', have: days, unit: 'day', steps: [3, 7, 30, 100], after: ['Sessions', 1] }
    ]
  };
}

// Workouts: training, time, strength, personal bests, cardio and steady weeks. Strength opens after
// your first workout; personal bests after your first strength session; steady weeks after five workouts.
export function workoutTree(state) {
  const logs = state.workoutLogs || [];
  const minutes = logs.reduce((sum, item) => sum + (Number(item.minutes) || 0), 0);
  const sessions = [...(state.workoutSessions || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)) || (a.finishedAt || 0) - (b.finishedAt || 0));
  let strength = 0;
  let records = 0;
  const best = new Map();
  sessions.forEach(session => {
    const sets = (session.exercises || []).flatMap(exercise => (exercise.sets || []).map(set => ({ ...set, key: exercise.id || exercise.name })));
    if (sets.some(set => Number(set.weight) > 0)) strength += 1;
    // A personal best: an exercise done heavier (or for more reps, if bodyweight) than ever before.
    const top = new Map();
    sets.forEach(set => {
      const score = Number(set.weight) > 0 ? 1000 + Number(set.weight) : Number(set.reps) || 0;
      if (score > (top.get(set.key) || 0)) top.set(set.key, score);
    });
    top.forEach((score, key) => { if (best.has(key) && score > best.get(key)) records += 1; if (!best.has(key) || score > best.get(key)) best.set(key, score); });
  });
  const cardio = (state.cardioLogs || []).length;
  // Weeks (Monday to Sunday) with at least two workouts.
  const perWeek = new Map();
  logs.forEach(item => {
    const date = new Date(`${item.date}T12:00`);
    if (Number.isNaN(date.getTime())) return;
    date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
    const week = date.toISOString().slice(0, 10);
    perWeek.set(week, (perWeek.get(week) || 0) + 1);
  });
  const steady = [...perWeek.values()].filter(count => count >= 2).length;
  return {
    title: 'Fitness',
    hub: '⚡',
    branches: [
      { name: 'Workouts', icon: '●', have: logs.length, unit: 'workout', steps: [1, 5, 15, 40, 100] },
      { name: 'Hours', icon: '◷', have: Math.floor(minutes / 60), unit: 'hour', steps: [1, 5, 20, 50] },
      { name: 'Strength', icon: '▲', have: strength, unit: 'session with weights', steps: [1, 5, 20], after: ['Workouts', 0], extra: { at: 1, have: records, unit: 'record (beat your best)', steps: [1, 5, 15] } },
      { name: 'Cardio', icon: '〜', have: cardio, unit: 'session of cardio', steps: [1, 5, 20, 50] },
      { name: 'Steady weeks', icon: '✦', have: steady, unit: 'week with 2+ workouts', steps: [1, 4, 12, 26], after: ['Workouts', 1] }
    ]
  };
}

/** Classes that have anything in them (notes, cards or tests). */
export function studyClasses(state, cards = []) {
  const names = new Set((state.studyNotebooks || []).filter(name => name !== 'Parking lot'));
  (state.studyNotes || []).forEach(note => { if (note.notebook && note.notebook !== 'Parking lot') names.add(note.notebook); });
  cards.forEach(card => card.deck && names.add(card.deck));
  (state.studyTests || []).forEach(test => test.deck && names.add(test.deck));
  return [...names];
}

export function studyTree(state, cards, name) {
  const notes = (state.studyNotes || []).filter(note => (note.notebook || 'General') === name).length;
  const deck = cards.filter(card => (card.deck || 'General') === name);
  const learned = deck.filter(card => (card.schedule?.reps || 0) >= 2).length;
  const mastered = deck.filter(card => (card.schedule?.interval || 0) >= 21).length;
  const tests = (state.studyTests || []).filter(test => test.deck === name);
  const passed = tests.filter(test => (test.best || 0) >= 80 || test.mastered).length;
  const masteredTests = tests.filter(test => test.mastered).length;
  return {
    title: name,
    hub: name.trim().charAt(0).toUpperCase() || '★',
    branches: [
      { name: 'Notes', icon: '✎', have: notes, unit: 'note', steps: [1, 5, 15] },
      { name: 'Flashcards', icon: '▤', have: deck.length, unit: 'card', steps: [5, 20, 50] },
      { name: 'Memory', icon: '✺', have: learned, unit: 'card learned', steps: [5, 20, 50], after: ['Flashcards', 0], extra: { at: 2, have: mastered, unit: 'card mastered (3+ weeks)', steps: [10] } },
      { name: 'Tests', icon: '✓', have: tests.reduce((sum, test) => sum + (test.attempts || 0), 0), unit: 'test taken', steps: [1], after: ['Notes', 0], extra: { at: 1, have: passed, unit: 'test passed (80%+)', steps: [1, 3] }, finale: { have: masteredTests, unit: 'test mastered', need: 1 } }
    ]
  };
}

// Flatten a branch into nodes with a state: done, next (the one you're working on) or locked.
function branchNodes(branch, unlockedBranch) {
  const raw = branch.steps.map(need => ({ need, have: branch.have, unit: branch.unit }));
  if (branch.extra) raw.splice(branch.extra.at, 0, ...branch.extra.steps.map(need => ({ need, have: branch.extra.have, unit: branch.extra.unit })));
  if (branch.finale) raw.push({ need: branch.finale.need, have: branch.finale.have, unit: branch.finale.unit });
  let open = unlockedBranch;
  return raw.map((node, index) => {
    const met = node.have >= node.need;
    const status = !open ? 'locked' : met ? 'done' : 'next';
    if (!met) open = false;
    return { ...node, index, status, label: `${node.need} ${node.need === 1 ? node.unit : pluralUnit(node.unit)}` };
  });
}
const pluralUnit = unit => unit.replace(/^(\w+)/, word => (word.endsWith('s') ? word : `${word}s`));

export function layoutTree(tree) {
  const byName = {};
  const branches = [];
  tree.branches.forEach(branch => {
    const gate = branch.after ? byName[branch.after[0]]?.nodes[branch.after[1]] : null;
    const unlocked = !branch.after || gate?.status === 'done';
    const nodes = branchNodes(branch, unlocked);
    const laid = { ...branch, unlocked, gate: branch.after ? `${branch.after[0]}: ${gate?.label || ''}` : '', nodes };
    byName[branch.name] = laid;
    branches.push(laid);
  });
  const all = branches.flatMap(branch => branch.nodes);
  return { ...tree, branches, done: all.filter(node => node.status === 'done').length, total: all.length };
}

// ---------- Drawing ----------
/** Draws a tree into a card body. Tap (or arrow-key to) a node to see what it takes. */
export function renderSkillTree(tree, { id = 'tree' } = {}) {
  const laid = layoutTree(tree);
  const size = 340;
  const centre = size / 2;
  const map = svg('svg', { viewBox: `-58 -14 ${size + 116} ${size + 28}`, class: 'skill-map', role: 'group', 'aria-label': `${laid.title} skill tree: ${laid.done} of ${laid.total} unlocked` });
  const defs = svg('defs');
  const glow = svg('radialGradient', { id: `${id}-glow` });
  glow.append(svg('stop', { offset: '0%', 'stop-color': 'var(--gold2)', 'stop-opacity': '.55' }), svg('stop', { offset: '100%', 'stop-color': 'var(--gold2)', 'stop-opacity': '0' }));
  defs.append(glow);
  map.append(defs);
  const links = svg('g', { class: 'skill-links' });
  const dots = svg('g', { class: 'skill-nodes' });
  map.append(links, dots);
  const detail = h('div', { class: 'skill-detail', 'aria-live': 'polite' });
  const buttons = [];
  const count = laid.branches.length;
  laid.branches.forEach((branch, b) => {
    const angle = -Math.PI / 2 + (b / count) * Math.PI * 2 + Math.PI / count;
    const bend = 0.32; // each branch curves a little, like a vine
    let px = centre;
    let py = centre;
    const step = (size / 2 - 34) / branch.nodes.length;
    branch.nodes.forEach((node, n) => {
      const r = 46 + step * n;
      const a = angle + Math.sin(n * 1.3) * bend * (n ? 1 / (n + 1) : 0);
      const x = centre + Math.cos(a) * r;
      const y = centre + Math.sin(a) * r;
      const midA = angle + bend * 0.5 * (n % 2 ? 1 : -1) * 0.3;
      const cx = centre + Math.cos(midA) * (r - step / 2);
      const cy = centre + Math.sin(midA) * (r - step / 2);
      links.append(svg('path', { d: `M${px.toFixed(1)} ${py.toFixed(1)} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`, class: `skill-link is-${node.status}` }));
      const g = svg('g', { class: `skill-node is-${node.status}`, transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})`, tabindex: '-1', role: 'button', 'aria-label': `${branch.name}: ${node.label}, ${node.status === 'done' ? 'unlocked' : node.status === 'next' ? `${Math.min(node.have, node.need)} of ${node.need}` : 'locked'}`, 'data-branch': branch.name, 'data-step': String(n) });
      g.style.setProperty('--i', String(b * 3 + n));
      if (node.status === 'done') g.append(svg('circle', { r: 17, fill: `url(#${id}-glow)`, class: 'skill-halo' }));
      g.append(svg('circle', { r: 10, class: 'skill-dot' }));
      if (node.status === 'next') {
        const ring = svg('circle', { r: 13, class: 'skill-ring', pathLength: 100 });
        ring.style.strokeDasharray = `${Math.round(Math.min(1, node.have / node.need) * 100)} 100`;
        g.append(ring);
      }
      if (n === branch.nodes.length - 1) {
        const label = svg('text', { class: 'skill-branch-label', 'text-anchor': Math.cos(angle) > 0.3 ? 'start' : Math.cos(angle) < -0.3 ? 'end' : 'middle', dx: Math.cos(angle) > 0.3 ? 16 : Math.cos(angle) < -0.3 ? -16 : 0, dy: Math.sin(angle) > 0.3 ? 26 : Math.sin(angle) < -0.3 ? -18 : 4 });
        label.textContent = branch.name;
        g.append(label);
      }
      const show = () => {
        buttons.forEach(other => other.classList.toggle('is-picked', other === g));
        const progress = node.status === 'done' ? 'Unlocked.' : node.status === 'next' ? `${Math.min(node.have, node.need)} of ${node.need} so far.` : branch.unlocked ? 'Finish the step before it first.' : `Opens after ${branch.gate}.`;
        const shown = branch.show && node.status !== 'locked' ? ` (${branch.show()})` : '';
        detail.replaceChildren(h('strong', {}, `${branch.icon} ${branch.name} · step ${n + 1} of ${branch.nodes.length}`), h('span', {}, `${node.label}. ${progress}${shown}`));
      };
      g.addEventListener('click', () => { show(); tick(); });
      g.addEventListener('keydown', event => {
        const index = buttons.indexOf(g);
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); show(); }
        if (['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(event.key)) {
          event.preventDefault();
          const next = buttons[(index + (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1) + buttons.length) % buttons.length];
          buttons.forEach(item => item.setAttribute('tabindex', '-1'));
          next.setAttribute('tabindex', '0');
          next.focus();
          next.dispatchEvent(new Event('click'));
        }
      });
      g.show = show;
      buttons.push(g);
      dots.append(g);
      px = x; py = y;
    });
  });
  // The hub in the middle.
  const hub = svg('g', { class: 'skill-hub', transform: `translate(${centre} ${centre})` });
  hub.append(svg('circle', { r: 30, class: 'skill-hub-ring' }));
  const hubText = svg('text', { 'text-anchor': 'middle', dy: '.36em', class: 'skill-hub-text' });
  hubText.textContent = laid.hub;
  hub.append(hubText);
  map.append(hub);
  // Start on the step you're working on (or the first one).
  const current = buttons.find(g => g.classList.contains('is-next')) || buttons[0];
  current?.setAttribute('tabindex', '0');
  current?.show();
  return h('div', { class: 'skill-tree', 'data-skill-tree': laid.title },
    h('p', { class: 'skill-count' }, h('strong', {}, `${laid.done} of ${laid.total}`), ' skills unlocked'),
    map, detail);
}

export const skillSummary = tree => { const laid = layoutTree(tree); return `${laid.done} of ${laid.total}`; };
export { plural };
