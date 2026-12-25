// A workout note as a picture you can post or send.
import { dayText } from './calendar-utils.js';
import { formatSet } from './fitness.js';
import { h, toast } from './ui.js';

/** Draws a workout note as an image to share, and downloads it. Nothing is uploaded. */
export async function shareWorkoutCard(post) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 720;
  const context = canvas.getContext('2d');
  context.fillStyle = '#101b31';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#f3d68f';
  context.font = 'bold 38px Georgia';
  context.fillText('Alterity · Workout log', 64, 82);
  context.fillStyle = '#e8ecf4';
  context.font = '28px Arial';
  context.fillText(`${dayText(post.date)} · ${post.mood} · energy ${post.energy}/10`, 64, 140);
  let y = 205;
  const lines = [post.text, ...(post.exercises || []).map(exercise => `${exercise.name}: ${exercise.sets.map(formatSet).join(', ')}`)].filter(Boolean);
  lines.forEach(line => {
    for (const wrapped of wrapCanvasText(context, line, 930)) {
      if (y > 640) break;
      context.fillText(wrapped, 64, y);
      y += 44;
    }
  });
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) { toast('Could not create the share image.'); return; }
  const url = URL.createObjectURL(blob);
  const link = h('a', { href: url, download: `alterity-workout-${post.date}.png` });
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Share card saved as an image.');
}

function wrapCanvasText(context, text, maxWidth) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  words.forEach(word => {
    const candidate = line ? `${line} ${word}` : word;
    if (context.measureText(candidate).width > maxWidth && line) { lines.push(line); line = word; }
    else line = candidate;
  });
  if (line) lines.push(line);
  return lines;
}
