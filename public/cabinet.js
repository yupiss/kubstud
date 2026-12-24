import { courses, faculties, formatGroup, lastGroup, publicSchedule, shareSchedule } from './study.js';
import { addDays, formatTime, krasnodarNow, lessonsFor, lessonTypes, monday, nextSubjectDay, repeats } from './calendar.js';
import { capitalize, dateText, escape, home, icon, schedule, spotlight, taskRows, tasksPage } from './dashboard.js';
import { groupPicker, picker } from './picker.js';
import { combo, dateField, setupPlanFields, validTime } from './plan-fields.js';
import { changeDay, enterSection, filterTasks, markTask, turnMonth } from './motion.js';
import { attendancePage, attendanceRows, friendsPage, morePage, preferences, showFriends } from './student-views.js';
import { campus, setupCampus } from './campus.js';
import { installApp } from './pwa.js';

const $ = selector => document.querySelector(selector);
const page = $('#page');
const editor = $('#editor');
const content = $('#editor-content');
const now = krasnodarNow();
const monthOf = day => `${day.slice(0, 7)}-01`;
const state = { now, selected: now.day, month: monthOf(now.day), filter: 'open' };
const titles = { home: 'Главная', schedule: 'Расписание', tasks: 'Задания', profile: 'Профиль',
  campus: 'Карта кампуса', attendance: 'Посещаемость', friends: 'Друзья', more: 'КубСтуд' };
const views = { home, schedule, tasks: tasksPage, profile, campus, attendance: attendancePage, friends: friendsPage, more: morePage };
let busy = false;
let toastTimer;

async function api(path, body) {
  const response = await fetch(`/api/${path}`, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  } : {});
  if (response.status === 401) location.replace('/');
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Не удалось сохранить изменения.');
  return result;
}

function toast(message) {
  const status = $('#status');
  status.textContent = message;
  status.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { status.hidden = true; }, 3200);
}

function showError(error) {
  const message = error instanceof TypeError ? 'Нет связи с сервером. Повторите попытку.' : error.message;
  if (editor.open) $('.form-error').textContent = message;
  else toast(message);
}

function route() {
  const key = location.hash.slice(1).split('?')[0];
  return Object.hasOwn(views, key) ? key : 'home';
}

function identity() {
  const { fullName, username, groupName, course, faculty } = state.user;
  const words = fullName.split(/\s+/);
  const initials = fullName ? words.slice(0, 2).map(word => word[0]).join('') : username[0];
  const hour = Number(state.now.time.slice(0, 2));
  const greeting = hour < 5 ? 'Доброй ночи' : hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер';
  $('.avatar').textContent = initials.toUpperCase();
  $('#heading').textContent = state.view === 'home' ? `${greeting}, ${words[1] || username}!` : titles[state.view];
  const today = capitalize(dateText(state.now.day, { weekday: 'long', day: 'numeric', month: 'long' }));
  $('#subtitle').textContent = state.view === 'home'
    ? [faculty, course, groupName].filter(Boolean).join(' · ') : `${today} · Краснодар`;
  const active = state.tasks.filter(task => !task.done);
  $('#task-count').textContent = active.length || '';
  $('[data-action="alerts"]').classList.toggle('unread', active.some(task => task.due <= addDays(state.now.day, 1)));
}

function render() {
  if (!state.user) return;
  const previous = state.view;
  state.view = route();
  if (state.view === 'home') state.selected = state.now.day;
  document.title = `${titles[state.view]} — КубСтуд`;
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === `#${state.view}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  identity();
  page.innerHTML = views[state.view](state);
  if (previous !== state.view) enterSection(page);
  if (state.view === 'campus') setupCampus(page, new URLSearchParams(location.hash.split('?')[1]).get('room') || '');
  if (state.view === 'friends') {
    groupPicker(page.querySelector('[name=groupName]'), { value: state.user.faculty }, { value: state.user.course });
    showFriends(page, state);
  }
  if (state.view === 'profile') {
    const form = $('#personal');
    const controls = form.elements;
    picker(controls.faculty, faculties);
    picker(controls.course, courses);
    groupPicker(controls.groupName, controls.faculty, controls.course);
    telegramStatus();
  }
}

async function telegramStatus() {
  const box = $('#telegram');
  if (!box) return;
  try {
    const { enabled, linked } = await api('cabinet/telegram');
    if (linked) box.innerHTML = '<button class="text-action" data-action="telegram-unlink">Отключить уведомления</button>';
    else if (enabled) box.innerHTML = '<button class="text-action" data-action="telegram-link">Подключить Telegram</button>';
    else box.textContent = 'Бот ещё не подключён на сервере.';
  } catch { box.textContent = 'Не удалось проверить подключение.'; }
}

function refreshScheduleView() {
  if (state.view === 'friends') showFriends(page, state);
  else if (['home', 'schedule', 'tasks', 'attendance'].includes(state.view)) render();
}

function mergeLessons() {
  state.lessons = state.personal.concat(state.schedule?.lessons ?? []);
}

async function loadSchedule(initial = false) {
  const group = state.user.groupName;
  if (!group || state.sync === 'loading') return;
  state.sync = 'loading';
  if (initial) render();
  else if (!state.schedule) refreshScheduleView();
  try {
    const result = await publicSchedule(group);
    if (state.user.groupName !== group) return;
    state.schedule = result.schedule;
    if (result.schedule) lastGroup(result.group);
    state.offline = result.offline;
    state.sync = result.schedule ? 'ready' : 'missing';
  } catch {
    if (state.user.groupName !== group) return;
    state.sync = 'error';
  }
  state.lastSync = Date.now();
  mergeLessons();
  refreshScheduleView();
}

async function load(transition) {
  try {
    const { user, lessons, ...student } = await api('cabinet');
    if (transition) await transition.finished.catch(() => {});
    const changed = state.user?.groupName !== user.groupName;
    Object.assign(state, student, { user, personal: lessons });
    if (changed) {
      state.schedule = null;
      state.sync = null;
    }
    mergeLessons();
    if (changed && user.groupName) loadSchedule(true);
    else render();
  } catch (error) {
    if (!navigator.onLine) return location.replace('/schedule.html');
    page.innerHTML = '<button class="accent" data-action="retry">Повторить загрузку</button>';
    showError(error);
  }
}

async function save(path, data, message, checkbox) {
  if (busy) return;
  busy = true;
  const submit = document.querySelector('dialog[open] button[type="submit"], #page form button[type="submit"]');
  if (submit) submit.disabled = true;
  try {
    await api(`cabinet/${path}`, data);
    const transition = checkbox && markTask(checkbox, data.done);
    if (transition && editor.open) await transition.finished.catch(() => {});
    editor.close();
    if (path === 'lessons' && data.id == null) {
      state.selected = data.day;
      state.month = monthOf(data.day);
    }
    if (path === 'tasks' && data.id == null) state.filter = data.shared ? 'group' : 'open';
    if (message) toast(message);
    await load(transition);
  } catch (error) {
    showError(error);
  } finally {
    busy = false;
    if (submit) submit.disabled = false;
  }
}

function input(label, name, value, attributes) {
  return `<label>${label}<input name="${name}" value="${escape(value)}" ${attributes}></label>`;
}

function profile({ user, leader }) {
  return `<div class="columns"><section class="panel personal">
    <div class="profile-head"><span class="avatar">${escape($('.avatar').textContent)}</span>
      <div><h2>${escape(user.fullName || user.username)}</h2><p class="muted">Логин: ${escape(user.username)}${leader ? ' · Староста' : ''}</p></div>
    </div>
    <form id="personal" data-save="profile">
      ${input('Фамилия, имя и отчество', 'fullName', user.fullName, 'required maxlength="120" autocomplete="name"')}
      ${combo('Факультет', 'faculty', user.faculty, 'required')}
      <div class="split">
        ${combo('Курс', 'course', user.course)}
        ${combo('Группа', 'groupName', formatGroup(user.groupName), 'required maxlength="32" placeholder="ПИ2604"')}
      </div>
      <div class="form-actions">
        <button type="button" class="quiet" data-action="logout">${icon('log-out')}Выйти</button>
        <button class="accent" type="submit">Сохранить</button>
      </div>
    </form>
  </section>${preferences()}</div>`;
}

function modal(title, body) {
  $('#editor-title').textContent = title;
  $('.form-error').textContent = '';
  content.innerHTML = body;
  if (!editor.open) editor.showModal();
  content.querySelector('input')?.focus();
}

function edit(kind, item = {}) {
  const lesson = kind === 'lessons';
  const isEdit = Boolean(item.id);
  if (!lesson && item.sharedGroup && !state.leader) {
    return modal(item.title, `<p>Задание группы ${escape(item.sharedGroup)} · до ${dateText(item.due)}</p>
      <p>${escape(item.subject)}</p><p class="notes">${escape(item.details)}</p>
      <div class="form-actions"><button class="accent" data-action="toggle" data-id="${item.id}">${item.done ? 'Вернуть в активные' : 'Выполнено'}</button></div>`);
  }
  const title = lesson ? (isEdit ? 'Изменить пару' : 'Новая пара') : (isEdit ? 'Изменить задание' : 'Новое задание');
  const day = state.view === 'schedule' ? state.selected : state.now.day;
  const clock = 'required maxlength="5" inputmode="numeric" placeholder="ЧЧ:ММ"';
  const fields = lesson ? `
    ${combo('Предмет', 'subject', item.subject, 'required maxlength="100" placeholder="Основы программирования"', 'book-open')}
    <div class="split">
      ${combo('Тип занятия', 'kind', item.kind || lessonTypes[0])}
      ${input('Аудитория', 'room', item.room, 'maxlength="60" placeholder="312 ГУК"')}
    </div>
    ${input('Преподаватель', 'teacher', item.teacher, 'maxlength="100"')}
    <div class="split">
      ${dateField('Первая дата', 'day', item.day || day)}
      ${combo('Повторение', 'repeat', repeats[(item.interval || 0) / 7])}
    </div>
    <div class="split">
      ${combo('Начало', 'start', item.start || '08:00', clock, 'clock-3')}
      ${combo('Окончание', 'end', item.end || '09:30', clock, 'clock-3')}
    </div>
    ${item.interval ? '<small>Изменения применятся ко всей серии занятий.</small>' : ''}` : `
    ${state.leader && !isEdit ? combo('Для кого', 'audience', state.filter === 'group' ? 'Для группы' : 'Только для меня') : ''}
    ${item.sharedGroup ? `<input type="hidden" name="shared" value="1"><small>Для всей группы ${escape(item.sharedGroup)}</small>` : ''}
    ${input('Задание', 'title', item.title, 'required maxlength="150" placeholder="Подготовить отчёт"')}
    ${combo('Предмет', 'subject', item.subject, 'maxlength="100" placeholder="Введите или выберите предмет"', 'book-open')}
    ${dateField('Срок сдачи', 'due', item.due || day)}
    <button type="button" class="next-lesson" hidden></button>
    <label>Описание<textarea name="details" maxlength="600" rows="3">${escape(item.details)}</textarea></label>`;
  modal(title, `<form data-save="${kind}" data-id="${item.id || ''}">
    ${fields}
    <div class="form-actions">
      ${isEdit ? `<button type="button" class="danger" data-action="confirm-delete" data-kind="${kind}" data-id="${item.id}">${icon('trash-2')}Удалить</button>` :
        '<button type="button" class="quiet" data-action="close">Отмена</button>'}
      <button class="accent" type="submit">${isEdit ? 'Сохранить' : 'Добавить'}</button>
    </div>
  </form>`);
  setupPlanFields(content.querySelector('form'), state, day);
  const audience = content.querySelector('[name=audience]');
  if (audience) picker(audience, ['Только для меня', 'Для группы']);
}

document.addEventListener('submit', event => {
  const form = event.target;
  event.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  if (form.dataset.id) data.id = Number(form.dataset.id);
  if (form.dataset.save === 'profile' || form.dataset.save === 'friends') data.groupName = formatGroup(data.groupName);
  if (form.dataset.save === 'tasks') data.shared = Boolean(data.shared || data.audience === 'Для группы');
  if (form.dataset.save === 'attendance') {
    data.start = formatTime(data.start);
    data.day = state.attendanceDay || state.now.day;
    data.status = { 'Был': 'present', 'Пропуск': 'absent', 'По причине': 'excused' }[data.status];
  }
  if (form.dataset.save === 'lessons') {
    data.start = formatTime(data.start);
    data.end = formatTime(data.end);
    if (!validTime(data.start) || !validTime(data.end)) {
      $('.form-error').textContent = 'Укажите время в формате ЧЧ:ММ, например 09:50.';
      return;
    }
    data.interval = repeats.indexOf(data.repeat) * 7;
    if (data.end <= data.start) {
      $('.form-error').textContent = 'Время окончания должно быть позже начала.';
      return;
    }
  }
  save(form.dataset.save, data, 'Сохранено');
});

function selectDay(day) {
  const previous = state.selected;
  const previousMonth = state.month;
  state.selected = day;
  state.month = monthOf(day);
  if (state.view !== 'schedule') location.hash = 'schedule';
  else if (day !== previous || state.month !== previousMonth) {
    render();
    changeDay(page, day > previous ? 1 : -1, monday(day) !== monday(previous));
    if (state.month !== previousMonth) turnMonth(page, state.month > previousMonth ? 1 : -1);
  }
}

document.addEventListener('click', async event => {
  const button = event.target.closest('button[data-action]');
  if (!button || busy) return;
  const { action, day, step, kind, filter } = button.dataset;
  const id = Number(button.dataset.id);
  const task = state.tasks?.find(item => item.id === id);
  switch (action) {
    case 'retry': return load();
    case 'sync': return loadSchedule();
    case 'share': return shareSchedule(state.user.groupName, toast);
    case 'install': return installApp();
    case 'telegram-link':
    case 'telegram-unlink': {
      button.disabled = true;
      try {
        const result = await api(`cabinet/telegram/${action === 'telegram-link' ? 'link' : 'unlink'}`, {});
        if (result.url) {
          modal('Подключить Telegram', `<p>Откройте бота и нажмите «Запустить». Ссылка привяжет этот аккаунт к вашему чату. Не пересылайте её.</p>
            <div class="form-actions"><a class="text-action" target="_blank" rel="noopener noreferrer" href="${escape(result.url)}">Перейти в Telegram ${icon('external-link')}</a>
            <button class="quiet" data-action="telegram-check">Готово</button></div>`);
        } else if ($('#telegram')) telegramStatus();
      } catch (error) { showError(error); }
      finally { button.disabled = false; }
      return;
    }
    case 'telegram-check':
      editor.close();
      return telegramStatus();
    case 'friend-day':
    case 'roll-day': {
      const key = action === 'friend-day' ? 'friendDay' : 'attendanceDay';
      state[key] = day || addDays(state[key] || state.now.day, Number(step));
      render();
      return enterSection(page);
    }
    case 'mark': {
      const mark = attendanceRows(state)[Number(button.dataset.row)];
      mark.status = mark.status === button.dataset.mark ? 'clear' : button.dataset.mark;
      return save('attendance', mark);
    }
    case 'manual-mark':
      modal(`Отметка · ${dateText(state.attendanceDay || state.now.day)}`, `<form data-save="attendance">
        ${combo('Предмет', 'subject', '', 'required maxlength="100"', 'book-open')}
        ${input('Начало', 'start', '08:00', 'required maxlength="5" placeholder="ЧЧ:ММ"')}
        ${combo('Посещение', 'status', 'Был')}
        <button type="submit" class="accent">Сохранить</button></form>`);
      picker(content.querySelector('[name=subject]'), [...new Set(state.lessons.map(row => row.subject))], { custom: true });
      return picker(content.querySelector('[name=status]'), ['Был', 'Пропуск', 'По причине']);
    case 'remove-friend':
      return modal('Убрать из списка?', `<p>${escape(state.friends.find(row => row.id === id).name)}</p>
        <div class="form-actions"><button class="quiet" data-action="close">Отмена</button>
        <button class="danger" data-action="delete" data-kind="friends" data-id="${id}">Убрать</button></div>`);
    case 'logout':
      try {
        await api('logout', {});
        location.replace('/');
      } catch (error) { showError(error); }
      return;
    case 'close': return editor.close();
    case 'alerts':
      if (!state.user) return;
      modal('Уведомления', `<p class="muted">Сроки до завтра включительно</p>${taskRows(
        state.tasks.filter(item => !item.done && item.due <= addDays(state.now.day, 1)), state.now.day, true)}`);
      return;
    case 'filter': {
      if (state.filter === filter) return;
      const tabs = [...button.parentElement.children];
      const direction = tabs.indexOf(button) - tabs.findIndex(tab => tab.ariaPressed === 'true');
      state.filter = filter;
      render();
      filterTasks(page, Math.sign(direction));
      return;
    }
    case 'date': return selectDay(day);
    case 'week': return selectDay(addDays(state.selected, 7 * Number(step)));
    case 'month': {
      const date = new Date(state.month);
      date.setUTCMonth(date.getUTCMonth() + Number(step));
      state.month = date.toISOString().slice(0, 10);
      render();
      return turnMonth(page, Number(step));
    }
    case 'add-task': return edit('tasks');
    case 'task-for-lesson': {
      const { subject } = state.lessons.find(lesson => lesson.id === id);
      const from = day < state.now.day ? state.now.day : day;
      const due = nextSubjectDay(state.lessons, subject, from) || from;
      return edit('tasks', { subject, due });
    }
    case 'edit-task': return edit('tasks', task);
    case 'add-lesson': return edit('lessons');
    case 'view-lesson': {
      const item = state.lessons.find(lesson => lesson.id === id);
      return modal(item.subject, `<p>${dateText(item.day)} · ${item.start} – ${item.end}</p>
        <p class="muted">${item.kind} · ${escape(state.user.groupName)}</p>
        ${item.room ? `<p><a class="text-action" href="#campus?room=${encodeURIComponent(item.room.split(',')[0])}">${icon('map-pin')}${escape(item.room)} · На карте</a></p>` : ''}
        <p>${escape(item.teacher)}</p>
        <div class="form-actions"><button class="accent" data-action="task-for-lesson"
          data-day="${item.day}" data-id="${id}">${icon('list-plus')}Добавить задание</button></div>`);
    }
    case 'edit-lesson': return edit('lessons', state.lessons.find(item => item.id === id));
    case 'toggle': return save('tasks/status', { id, done: !task.done }, null, button.closest('.task') ? button : null);
    case 'confirm-delete': {
      const item = state[kind].find(row => row.id === id);
      const label = item.interval ? 'всю серию занятий' : kind === 'lessons' ? 'пару' : 'задание';
      modal(`Удалить ${label}?`, `<p>${escape(item.title || item.subject)}</p>
        <div class="form-actions"><button class="quiet" data-action="close">Отмена</button>
        <button class="danger" data-action="delete" data-kind="${kind}" data-id="${id}">Удалить</button></div>`);
      return;
    }
    case 'delete': return save(`${kind}/delete`, { id }, 'Запись удалена');
  }
});

window.addEventListener('hashchange', () => {
  $('#date-dialog').close();
  editor.close();
  if (route() === 'home') state.month = monthOf(state.now.day);
  if (route() === 'attendance') state.attendanceDay = state.selected < state.now.day ? state.selected : state.now.day;
  render();
  window.scrollTo(0, 0);
});
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });

setInterval(() => {
  const next = krasnodarNow();
  if (!state.user || (next.day === state.now.day && next.time === state.now.time)) return;
  const newDay = next.day !== state.now.day;
  const changedLesson = !newDay && state.selected === next.day &&
    lessonsFor(state.lessons, next.day).some(lesson =>
      [lesson.start, lesson.end].some(time => state.now.time < time && time <= next.time));
  state.now = next;
  if (state.user.groupName && state.view !== 'profile' && !editor.open && !document.hidden &&
      (newDay || Date.now() - state.lastSync >= 10 * 60_000)) {
    loadSchedule();
  }
  if ((newDay && state.view !== 'profile') || (changedLesson && ['home', 'schedule'].includes(state.view))) {
    if (newDay && state.view === 'home') state.month = monthOf(next.day);
    render();
  } else {
    identity();
    if (state.view === 'home') $('#spot').innerHTML = spotlight(state);
  }
}, 10_000);

load();
