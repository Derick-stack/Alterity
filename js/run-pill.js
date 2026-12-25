// What's still going, on every page but its own: a small button above the bottom bar for the focus timer
// or a guided workout. The timer also finishes here, so a session counts wherever you are when it ends.
import { finishFocusRun, focusUnderway, isStaleWorkout, noteFocusBack, noteFocusLeft, readFocusRun, readWorkoutRun, secondsLeft, setsLabel } from './in-progress.js';
import { h, icon, toast } from './ui.js';

const clock = seconds => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

export function mountRunPill(page = document.body.dataset.page) {
  const holder = h('div', { class: 'run-pills' });
  const pill = (symbol, href) => { const time = h('b', {}); const label = h('span', {}); const link = h('a', { class: 'run-pill', href }, icon(symbol), time, label); return { link, time, label }; };
  const timer = page === 'focusPage' ? null : pill('focus', 'focus.html#timer');
  const workout = page === 'workoutsPage' ? null : pill('workouts', 'workouts.html');
  document.body.append(holder);

  const render = () => {
    const shown = [];
    if (timer) {
      const done = finishFocusRun();
      if (done) announce(done);
      const run = readFocusRun();
      if (focusUnderway(run)) {
        const left = clock(secondsLeft(run));
        const what = run.phase === 'focus' ? 'Focus' : 'Break';
        timer.time.textContent = left;
        timer.label.textContent = run.running ? what : `${what} paused`;
        timer.link.setAttribute('aria-label', `${what} timer, ${left} left${run.running ? '' : ', paused'}. Open it`);
        shown.push(timer.link);
      }
    }
    if (workout) {
      const run = readWorkoutRun();
      if (run && !isStaleWorkout(run)) {
        workout.time.textContent = 'Workout';
        workout.label.textContent = `${setsLabel(run)} · Resume`;
        workout.link.setAttribute('aria-label', `Workout in progress: ${run.title}, ${setsLabel(run)} logged. Resume`);
        shown.push(workout.link);
      }
    }
    // Replace only when something appears or goes, so a tap or keyboard focus on a pill isn't lost each second.
    if (shown.length !== holder.children.length || shown.some((link, index) => holder.children[index] !== link)) holder.replaceChildren(...shown);
  };

  if (timer) {
    noteFocusBack();
    addEventListener('pagehide', () => noteFocusLeft());
  }
  render();
  document.addEventListener('visibilitychange', () => { if (timer) { if (document.hidden) noteFocusLeft(); else noteFocusBack(); } if (!document.hidden) render(); });
  addEventListener('pageshow', event => { if (event.persisted) render(); });
  window.setInterval(render, 1000);
}

function announce({ phase, minutes, withered }) {
  const message = phase !== 'focus' ? 'Break complete. Ready for another round?' : withered ? 'Focus complete, but your tree withered while you were away.' : `Focus complete. ${minutes} minutes saved.`;
  toast(message, { duration: 9000, actionLabel: phase === 'focus' ? 'Take a break' : 'Open timer', onAction: () => { location.href = 'focus.html#timer'; } });
}
