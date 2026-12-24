import { addDays, diffDays, lessonsFor, minutes, monday, nextLesson, studyWeek } from './calendar.js';

export const escape = text => String(text ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
export const icon = name => `<svg class="icon" aria-hidden="true"><use href="/icons.svg#${name}"/></svg>`;
export const capitalize = value => value.charAt(0).toUpperCase() + value.slice(1);
export const dateText = (day, options = { day: 'numeric', month: 'long' }) =>
  new Date(day).toLocaleDateString('ru-RU', { timeZone: 'UTC', ...options });
const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const dayLabel = (day, today) => {
  const distance = diffDays(day, today);
  return distance === 0 ? 'Сегодня' : distance === 1 ? 'Завтра' : dateText(day);
};
const arrows = (unit, label) => `
  <div class="arrows">
    <button class="square" data-action="${unit}" data-step="-1" aria-label="${label} назад">${icon('chevron-left')}</button>
    <button class="square" data-action="${unit}" data-step="1" aria-label="${label} вперёд">${icon('chevron-right')}</button>
  </div>`;

export function calendar({ tasks, lessons, month, selected, now }) {
  const first = monday(month);
  const last = new Date(month);
  last.setUTCMonth(last.getUTCMonth() + 1);
  const count = 7 * Math.ceil(diffDays(last.toISOString().slice(0, 10), first) / 7);
  const days = Array.from({ length: count }, (_, index) => {
    const day = addDays(first, index);
    const marked = tasks.some(task => !task.done && task.due === day) || lessonsFor(lessons, day).length;
    const classes = [day.slice(0, 7) !== month.slice(0, 7) ? 'outside' : '',
      day === now.day ? 'today' : '', marked ? 'marked' : ''].join(' ');
    return `<button data-action="date" data-day="${day}" class="${classes}" aria-pressed="${day === selected}"
      aria-label="${dateText(day)}${marked ? ', есть события' : ''}">${Number(day.slice(-2))}</button>`;
  });
  return `<section class="panel calendar">
    <div class="panel-heading">
      <h2>${capitalize(dateText(month, { month: 'long' }))} ${month.slice(0, 4)}</h2>${arrows('month', 'Месяц')}
    </div>
    <div class="month-grid">${weekdays.map(day => `<span>${day}</span>`).join('')}${days.join('')}</div>
  </section>`;
}

function duration(value) {
  const hours = Math.floor(value / 60);
  const mins = value % 60;
  return [hours ? `${hours} ч` : '', mins ? `${mins} мин` : ''].filter(Boolean).join(' ');
}

function teacherText(teacher) {
  const names = teacher.split(', ');
  return escape(names.length > 2 ? `${names[0]} и ещё ${names.length - 1}` : teacher);
}

export function spotlight({ lessons, now, user, sync }) {
  const next = nextLesson(lessons, now);
  const art = '<img class="flower" src="/sunflower.svg" alt="">';
  if (!next) {
    if (sync === 'loading') return `<section class="spotlight">${art}
      <div class="hero-label">${icon('calendar-days')}КубГАУ · ${escape(user.groupName)}</div>
      <h2>Загружаем расписание…</h2></section>`;
    return `<section class="spotlight">${art}
      <div class="hero-label">${icon('calendar-plus')}Моё расписание</div>
      <h2>${sync === 'ready' ? 'Впереди нет пар' : 'Личное расписание'}</h2>
      <p>Здесь можно добавить занятие, которого нет в расписании группы.</p>
      <button data-action="add-lesson" class="accent">${icon('plus')}Добавить пару</button>
    </section>`;
  }
  const start = minutes(next.start);
  const end = minutes(next.end);
  const current = minutes(now.time);
  const today = next.day === now.day;
  const active = today && start <= current;
  const countdown = active ? `До конца ${duration(end - current)}` :
    today ? `Через ${duration(start - current)}` : dayLabel(next.day, now.day);
  return `<section class="spotlight">${art}
    <div class="hero-label">${icon(active ? 'radio' : 'clock-3')}${active ? 'Сейчас идёт' : 'Ближайшая пара'}</div>
    <h2>${escape(next.subject)}</h2>
    <p class="meta">${next.start} – ${next.end}${next.room ? ` · ${escape(next.room)}` : ''}</p>
    <p>${next.kind}${next.teacher ? ` · ${teacherText(next.teacher)}` : ''}</p>
    <button class="countdown" data-action="date" data-day="${next.day}">${countdown}${icon('arrow-right')}</button>
    ${active ? `<progress value="${current - start}" max="${end - start}" aria-label="Ход занятия"></progress>` : ''}
  </section>`;
}

function scheduleNotice({ user, schedule, sync, guest }, day) {
  const group = escape(user.groupName);
  const profile = guest ? '' : '<a class="text-action" href="#profile">Открыть профиль</a>';
  if (!group) return `Укажите группу, чтобы увидеть пары КубГАУ. ${profile}`;
  if (sync === 'loading' && !schedule) return `Загружаем расписание ${group}…`;
  if (sync === 'missing') return `КубГАУ не вернул расписание для ${group}. Проверьте группу. ${profile}`;
  if (sync === 'error') return `Не удалось ${schedule ? 'обновить' : 'загрузить'} расписание ${group}.
    ${guest ? '' : '<button class="text-action" data-action="sync">Повторить</button>'}`;
  if (!Object.hasOwn(schedule.weeks, monday(day))) return 'КубГАУ показывает только текущую и следующую недели.';
  return '';
}

export function lessonList(state, day) {
  const { lessons, now } = state;
  const items = lessonsFor(lessons, day);
  const notice = scheduleNotice(state, day);
  const status = notice ? `<p class="muted">${notice}</p>` : '';
  if (!items.length && notice) return `<div class="empty">${icon('calendar-days')}${status}</div>`;
  if (!items.length) return `<div class="empty">${icon('calendar-check')}<strong>На этот день пар нет</strong>
    <span>Можно запланировать самостоятельную работу.</span></div>`;
  return status + items.map(item => {
    const finished = day < now.day || (day === now.day && now.time >= item.end);
    const active = !finished && day === now.day && now.time >= item.start;
    return `<div class="lesson-row">
      <button class="lesson ${finished ? 'past' : active ? 'current' : ''}" data-action="${item.official ? 'view-lesson' : 'edit-lesson'}" data-id="${item.id}">
      <span class="time-block">${item.start}<small>${item.end}</small></span>
      <span class="row-copy"><strong>${escape(item.subject)}</strong>
        <small>${item.official ? item.kind : `Личная · ${item.kind}`}${item.teacher ? ` · ${state.guest ? escape(item.teacher) : teacherText(item.teacher)}` : ''}</small>
        ${item.room ? `<small class="room">${icon('map-pin')}${escape(item.room)}</small>` : ''}
      </span>${icon(finished ? 'circle-check' : 'chevron-right')}
      </button>
      ${state.guest ? '' : `<button class="lesson-task" data-action="task-for-lesson" data-id="${item.id}" data-day="${day}"
        title="Добавить задание" aria-label="Добавить задание: ${escape(item.subject)}">${icon('list-plus')}</button>`}
    </div>`;
  }).join('');
}

export function taskRows(items, today, compact = false) {
  if (!items.length) return `<div class="empty">${icon('list-checks')}<strong>Заданий нет</strong></div>`;
  return items.map(task => {
    const overdue = !task.done && task.due < today;
    const date = dayLabel(task.due, today);
    return `<div class="task ${task.done ? 'completed' : ''}">
      <button class="check" role="checkbox" aria-checked="${Boolean(task.done)}" data-action="toggle"
        data-id="${task.id}" aria-label="${escape(task.title)}">${icon('check')}</button>
      <button class="task-link" data-action="edit-task" data-id="${task.id}">
        <span class="row-copy"><strong>${escape(task.title)}</strong>
        ${task.sharedGroup ? `<small class="shared-label">${icon('users-round')}Группа ${escape(task.sharedGroup)}</small>` : ''}
        ${task.subject ? `<small>${escape(task.subject)}</small>` : ''}
        ${task.details && !compact ? `<span class="notes">${escape(task.details)}</span>` : ''}</span>
        <span class="due ${overdue ? 'late' : ''}">${overdue ? 'Просрочено · ' : ''}${date}</span>
      </button>
    </div>`;
  }).join('');
}

function deadlines(state, byDay = false) {
  const tasks = state.tasks.filter(task => !task.done && (!byDay || task.due === state.selected));
  return `<section class="panel deadlines">
    <div class="panel-heading"><h2>${byDay ? 'Сдать в этот день' : 'Ближайшие задания'}</h2>
      <button class="square" data-action="add-task" aria-label="Добавить задание">${icon('plus')}</button>
    </div>
    ${taskRows(tasks.slice(0, 4), state.now.day, true)}
    <a class="text-action" href="#tasks">Все задания ${icon('arrow-right')}</a>
  </section>`;
}

export function home(state) {
  const day = state.now.day;
  return `<div class="columns">
    <div class="stack">
      <div id="spot">${spotlight(state)}</div>
      <section class="panel">
        <div class="panel-heading"><h2>Сегодня, ${dateText(day)}</h2>
          <a href="#schedule" class="text-action">Расписание ${icon('arrow-right')}</a>
        </div>
        ${lessonList(state, day)}
      </section>
    </div>
    <div class="stack">${calendar(state)}${deadlines(state)}</div>
  </div>`;
}

export function schedule(state) {
  const { selected, now } = state;
  const first = monday(selected);
  const number = studyWeek(selected);
  const officialWeek = state.schedule?.weeks[first];
  const group = state.user.groupName;
  const week = weekdays.map((name, i) => {
    const day = addDays(first, i);
    return `<button data-action="date" data-day="${day}" aria-pressed="${day === selected}"
      class="${day === now.day ? 'today' : ''}">${name}<strong>${Number(day.slice(-2))}</strong></button>`;
  }).join('');
  return `<div class="columns">
    <div class="stack">
      <section class="panel">
        <div class="panel-heading week-title"><h2>${dateText(first)} — ${dateText(addDays(first, 6))}</h2>
          <button class="text-action" data-action="date" data-day="${now.day}">Сегодня</button>${arrows('week', 'Неделя')}</div>
        ${officialWeek ? `<p class="week-info">${escape(group)} · ${officialWeek}-я неделя КубГАУ · ${officialWeek === 1 ? 'Числитель' : 'Знаменатель'}</p>` :
          `<details class="week-info"><summary>${number}-я неделя · ${number % 2 ? 'Числитель' : 'Знаменатель'}</summary>
          Отсчёт в личном календаре начинается с недели 1 сентября. Чередование в вузе может отличаться.
        </details>`}
        <div class="week">${week}</div>
        <div class="panel-heading"><h2>${capitalize(dateText(selected, { weekday: 'long', day: 'numeric', month: 'long' }))}</h2>
          ${state.guest ? `<button class="quiet" data-action="share">${icon('share-2')}Поделиться</button>` :
            `<button class="accent" data-action="add-lesson">${icon('plus')}Добавить пару</button>`}
        </div>
        <div class="day-content">${lessonList(state, selected)}</div>
      </section>
      <a class="official" href="https://s.kubsau.ru/${group ? `?type_schedule=1&amp;val=${encodeURIComponent(group)}` : ''}" target="_blank" rel="noopener noreferrer">
        ${icon('external-link')}Открыть официальное расписание КубГАУ</a>
    </div>
    <div class="stack">${calendar(state)}${state.guest ? '' : `
      <section class="panel shortcuts">
        <button class="text-action" data-action="share">${icon('share-2')}Поделиться расписанием</button>
        <a class="text-action" href="#attendance">${icon('chart-no-axes-column')}Отметить посещаемость</a>
        <a class="text-action" href="/schedule.html">${icon('search')}Найти другую группу</a>
      </section>${deadlines(state, true)}`}</div>
  </div>`;
}

export function tasksPage(state) {
  const lists = {
    open: ['Активные', state.tasks.filter(task => !task.done)],
    late: ['Просрочены', state.tasks.filter(task => !task.done && task.due < state.now.day)],
    done: ['Выполнены', state.tasks.filter(task => task.done)],
    group: ['Группа', state.tasks.filter(task => task.sharedGroup)],
  };
  const filters = Object.entries(lists).map(([id, [label, items]]) =>
    `<button data-action="filter" data-filter="${id}" aria-pressed="${state.filter === id}">${label} ${items.length}</button>`).join('');
  return `<div class="columns"><section class="panel">
    <div class="panel-heading"><h2>Мои задания</h2>
      <button class="accent" data-action="add-task">${icon('plus')}Добавить задание</button>
    </div>
    <div class="filters">${filters}</div>
    ${state.filter === 'group' ? `<p class="muted">${state.leader ?
      'Вы староста. При создании задания выберите «Для группы».' :
      'Задания публикует староста. Отметку о выполнении видите только вы.'}</p>` : ''}
    <div class="task-results">${taskRows(lists[state.filter][1], state.now.day)}</div>
  </section>${calendar(state)}</div>`;
}
