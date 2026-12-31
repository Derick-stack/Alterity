// Levels and skill trees, for people who like them: one closed section on Progress. Nothing else in the app
// needs these; the Daily Three streak is the one number to follow.
import { getState, subscribe } from './store.js';
import { focusTree, renderSkillTree, skillSummary, studyClasses, studyTree, workoutTree } from './skill-tree.js';
import { allCards } from './study-cards.js';
import { emptyState, h } from './ui.js';

export function mountLevels(box) {
  if (!box) return;
  const chips = box.querySelector('[data-level-trees]');
  const slot = box.querySelector('[data-level-tree]');
  let shown = '';
  let drawn = '';

  // One tree each for training and focus, then one per class.
  const trees = () => {
    const state = getState();
    const cards = allCards(state);
    return [
      { id: 'fitness', label: 'Fitness', tree: workoutTree(state), empty: state.workoutLogs.length ? null : ['Finish or log your first workout to light up the first skill.', 'Go to Workouts', 'workouts.html'] },
      { id: 'focus', label: 'Focus', tree: focusTree(state), empty: state.focusSessions.length ? null : ['Finish your first focus session to light up the first skill.', 'Go to Focus', 'focus.html'] },
      ...studyClasses(state, cards).map(name => ({ id: `class-${name}`, label: name, tree: studyTree(state, cards, name), empty: null }))
    ];
  };
  const render = () => {
    const { xp } = getState();
    box.querySelector('[data-stat="xp"]').textContent = String(xp);
    box.querySelector('[data-stat="level"]').textContent = String(Math.floor(xp / 100) + 1);
    if (!box.open) return; // the trees are drawn when you open it
    const all = trees();
    // Start on the tree with the most done.
    if (!all.some(item => item.id === shown)) shown = [...all].sort((a, b) => Number.parseInt(skillSummary(b.tree), 10) - Number.parseInt(skillSummary(a.tree), 10))[0].id;
    const summary = all.map(item => `${item.id}:${skillSummary(item.tree)}`).join('|') + shown;
    if (summary === drawn) return;
    drawn = summary;
    const focused = chips.contains(document.activeElement);
    chips.replaceChildren(...all.map(item => {
      const button = h('button', { type: 'button', role: 'tab', class: 'chip', 'data-tree': item.id, 'aria-selected': String(item.id === shown) }, item.label, h('small', {}, ` ${skillSummary(item.tree)}`));
      button.addEventListener('click', () => { shown = item.id; render(); });
      return button;
    }));
    if (focused) chips.querySelector('[aria-selected=true]')?.focus();
    const current = all.find(item => item.id === shown);
    slot.replaceChildren(renderSkillTree(current.tree, { id: 'level-tree' }), ...(current.empty ? [emptyState('p', current.empty[0], current.empty[1], () => { location.href = current.empty[2]; })] : []));
  };
  box.addEventListener('toggle', render);
  render();
  subscribe(render);
}
