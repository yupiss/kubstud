const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const ease = 'cubic-bezier(.22,.78,.22,1)';

reduced.addEventListener('change', () => {
  if (!reduced.matches) return;
  for (const animation of document.getAnimations()) {
    if (animation.id === 'portal') animation.finish();
  }
});

function animate(node, frames, duration, delay = 0, fill = 'backwards') {
  if (!node || reduced.matches) return;
  for (const animation of node.getAnimations()) {
    if (animation.id === 'portal') animation.cancel();
  }
  return node.animate(frames, { id: 'portal', easing: ease, duration, delay, fill });
}

function enter(node, x, y, delay = 0, duration = 400) {
  return animate(node, [
    { opacity: 0, transform: `translate(${x}px, ${y}px)` },
    { opacity: 1, transform: 'translate(0, 0)' },
  ], duration, delay);
}

export function enterSection(page) {
  enter(document.querySelector('#heading'), 0, 14, 0, 330);
  const panels = page.querySelectorAll('.columns > .panel, .stack > *, .personal');
  panels.forEach((node, i) => enter(node, 0, 30, i * 55, 450));
  animate(page.querySelector('progress'), [
    { transform: 'scaleX(0)' }, { transform: 'scaleX(1)' },
  ], 650, 150);
}

export function turnMonth(container, step) {
  enter(container.querySelector('.month-grid'), 32 * Math.sign(step), 0, 0, 350);
}

export function changeDay(page, direction, newWeek) {
  if (newWeek) enter(page.querySelector('.week'), direction * 40, 0);
  animate(page.querySelector('.week [aria-pressed="true"]'), [
    { transform: 'scale(.76)' }, { transform: 'scale(1.06)' }, { transform: 'scale(1)' },
  ], 370);
  enter(page.querySelector('.day-content'), direction * 24, 0, 35);
  enter(page.querySelector('.deadlines'), 0, 14, 55, 320);
}

export function filterTasks(page, direction) {
  enter(page.querySelector('.task-results'), direction * 24, 0, 0, 340);
}

export function markTask(button, done) {
  if (reduced.matches) return;
  const row = button.closest('.task');
  row.classList.toggle('completed', done);
  button.setAttribute('aria-checked', String(done));
  animate(button, [
    { transform: 'scale(1)' }, { transform: 'scale(1.32)' }, { transform: 'scale(1)' },
  ], 310);
  return animate(row, [
    { opacity: 1, transform: 'translateX(0)' },
    { opacity: 1, transform: 'translateX(0)', offset: .52 },
    { opacity: 0, transform: `translateX(${done ? 28 : -28}px)` },
  ], 440, 0, 'both');
}
