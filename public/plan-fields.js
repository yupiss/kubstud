import { addDays, endOfLesson, formatTime, lessonTypes, nextSubjectDay, repeats, validDay } from './calendar.js';
import { calendar, dateText, escape, icon } from './dashboard.js';
import { picker } from './picker.js';
import { turnMonth } from './motion.js';

export function combo(label, name, value, attributes = 'readonly', symbol = 'chevron-down') {
  return `<label>${label}<span class="combo">
    <input name="${name}" value="${escape(value)}" ${attributes}>${icon(symbol)}
  </span></label>`;
}

const displayDate = value => dateText(value, { day: 'numeric', month: 'long', year: 'numeric' });

export function dateField(label, name, value) {
  return `<label>${label}
    <input type="hidden" name="${name}" value="${escape(value)}">
    <button class="choose-date" type="button" aria-haspopup="dialog">
      <span>${displayDate(value)}</span>${icon('calendar-days')}
    </button>
  </label>`;
}

function dateControl(form, state) {
  const dialog = document.querySelector('#date-dialog');
  const grid = dialog.querySelector('#date-month');
  const button = form.querySelector('.choose-date');
  const field = form.elements.day || form.elements.due;
  let month;
  function select(day) {
    if (!validDay(day)) return;
    field.value = day;
    button.querySelector('span').textContent = displayDate(day);
    if (dialog.open) dialog.close();
  }
  function draw() {
    grid.innerHTML = calendar({ ...state, month, selected: field.value });
    grid.querySelectorAll('[data-day]').forEach(day => {
      day.disabled = !validDay(day.dataset.day);
    });
  }
  button.onclick = () => {
    month = `${field.value.slice(0, 7)}-01`;
    draw();
    dialog.showModal();
    grid.querySelector('[aria-pressed=true]')?.focus();
  };
  dialog.onclick = event => {
    event.stopPropagation();
    const target = event.target.closest('button');
    if (!target) return;
    const { step, day, offset } = target.dataset;
    if (step) {
      const date = new Date(month);
      date.setUTCMonth(date.getUTCMonth() + Number(step));
      const next = date.toISOString().slice(0, 10);
      if (!validDay(next)) return;
      month = next;
      draw();
      turnMonth(grid, Number(step));
      grid.querySelector(`[data-step="${step}"]`).focus();
    } else if (day) select(day);
    else if (offset !== undefined) select(addDays(state.now.day, Number(offset)));
    else dialog.close();
  };
  return select;
}

const times = Array.from({ length: 24 * 12 }, (_, i) =>
  `${String(Math.floor(i / 12)).padStart(2, '0')}:${String(i % 12 * 5).padStart(2, '0')}`);
const timeOptions = { custom: true, format: formatTime, search: text => text.replace(':', '') };
export const validTime = value => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);

export function setupPlanFields(form, state, day) {
  const controls = form.elements;
  const selectDate = dateControl(form, state);
  const subjects = [...new Set(state.lessons.map(item => item.subject))];
  picker(controls.subject, subjects, { custom: true });
  if (controls.kind) {
    picker(controls.kind, lessonTypes);
    picker(controls.repeat, repeats);
    picker(controls.start, times, timeOptions);
    picker(controls.end, times, timeOptions);
    let autoEnd = !form.dataset.id;
    controls.end.addEventListener('change', () => { autoEnd = false; });
    controls.start.addEventListener('change', () => {
      const start = formatTime(controls.start.value);
      if (autoEnd && validTime(start)) controls.end.value = endOfLesson(start);
    });
  } else {
    const shortcut = form.querySelector('.next-lesson');
    function update() {
      const afterDay = day < state.now.day ? state.now.day : day;
      const next = nextSubjectDay(state.lessons, controls.subject.value, afterDay);
      shortcut.hidden = !validDay(next);
      if (shortcut.hidden) return;
      shortcut.textContent = `К следующей паре · ${dateText(next)}`;
      shortcut.onclick = () => selectDate(next);
    }
    controls.subject.addEventListener('change', update);
    controls.subject.addEventListener('input', update);
    update();
  }
}
