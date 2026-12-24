import { addDays, krasnodarNow, monday } from './calendar.js';
import { dateText, schedule } from './dashboard.js';
import { changeDay, enterSection, turnMonth } from './motion.js';
import { picker } from './picker.js';
import { installApp, offlineReady } from './pwa.js';
import { formatGroup, groupHints, lastGroup, publicSchedule, scheduleLink, shareSchedule } from './study.js';

const form = document.querySelector('#lookup');
const input = form.elements.group;
const page = document.querySelector('#page');
const notice = document.querySelector('#notice-guest');
const info = document.querySelector('#lesson-info');
const monthOf = day => day.slice(0, 7) + '-01';
let state;
let request = 0;
picker(input, () => groupHints(input.value, 'Прикладной информатики', '1 курс'), {
  custom: true, format: formatGroup, search: value => value.toUpperCase().replace(/[\s-]/g, ''),
});

async function show(group) {
  const sequence = ++request;
  state = null;
  page.replaceChildren();
  input.value = group;
  if (!group) {
    notice.textContent = 'Введите свою группу или выберите её из подсказок.';
    return;
  }
  notice.textContent = `Загружаем расписание ${group}…`;
  try {
    const result = await publicSchedule(group);
    if (sequence !== request) return;
    if (!result.schedule) {
      notice.textContent = `Расписание ${group} не найдено. Проверьте номер группы.`;
      return;
    }
    const now = krasnodarNow();
    const selected = Object.hasOwn(result.schedule.weeks, monday(now.day)) ?
      now.day : Object.keys(result.schedule.weeks).sort()[0];
    state = {
      ...result, guest: true, sync: 'ready', user: { groupName: result.group },
      now, selected, month: monthOf(selected), tasks: [], lessons: result.schedule.lessons,
    };
    lastGroup(result.group);
    input.value = result.group;
    document.title = `${result.group} · Расписание — КубСтуд`;
    const stamp = new Date(result.fetchedAt).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' });
    notice.textContent = result.offline ? `Без сети · сохранено ${stamp}` : '';
    page.innerHTML = schedule(state);
    enterSection(page);
  } catch (error) {
    if (sequence === request) notice.textContent = error instanceof TypeError || !navigator.onLine
      ? 'Нет связи. Откройте ранее сохранённую группу или повторите попытку позже.' : error.message;
  }
}

form.onsubmit = event => {
  event.preventDefault();
  const group = formatGroup(input.value).toUpperCase();
  history.pushState(null, '', scheduleLink(group));
  show(group);
};

document.addEventListener('click', event => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const { action, day, step, id } = button.dataset;
  if (action === 'install') return installApp();
  if (!state) return;
  if (action === 'share') return shareSchedule(state.group, message => { notice.textContent = message; });
  if (action === 'view-lesson') {
    const lesson = state.lessons.find(row => row.id === Number(id));
    info.querySelector('h2').textContent = lesson.subject;
    const lines = [`${dateText(lesson.day)} · ${lesson.start} – ${lesson.end}`, lesson.room, lesson.teacher];
    info.querySelectorAll('p').forEach((line, index) => { line.textContent = lines[index]; });
    return info.showModal();
  }
  if (action === 'month') {
    const date = new Date(state.month);
    date.setUTCMonth(date.getUTCMonth() + Number(step));
    state.month = date.toISOString().slice(0, 10);
    page.innerHTML = schedule(state);
    return turnMonth(page, Number(step));
  }
  const previous = state.selected;
  state.selected = day || addDays(previous, 7 * Number(step));
  state.month = monthOf(state.selected);
  page.innerHTML = schedule(state);
  changeDay(page, state.selected > previous ? 1 : -1, monday(previous) !== monday(state.selected));
});

async function openLocation() {
  await offlineReady;
  const group = new URLSearchParams(location.search).get('group') ?? lastGroup() ?? '';
  show(formatGroup(group.slice(0, 32)).toUpperCase());
}
window.addEventListener('popstate', openLocation);
window.addEventListener('online', () => { if (state?.offline) show(state.group); });
openLocation();
