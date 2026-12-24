import { addDays, lessonsFor, minutes, monday } from './calendar.js';
import { dateText, escape, icon } from './dashboard.js';
import { publicSchedule, scheduleLink } from './study.js';

const choices = { present: 'Был', absent: 'Пропуск', excused: 'По причине' };

function dayControls(day, today, action, last) {
  return `<div class="panel-heading day-controls">
    <button class="square" data-action="${action}" data-step="-1" aria-label="Предыдущий день">${icon('chevron-left')}</button>
    <h2>${dateText(day, { weekday: 'short', day: 'numeric', month: 'long' })}</h2>
    <button class="square" data-action="${action}" data-step="1" aria-label="Следующий день" ${day >= last ? 'disabled' : ''}>${icon('chevron-right')}</button>
    <button class="text-action" data-action="${action}" data-day="${today}">Сегодня</button>
  </div>`;
}

export function attendanceRows(state) {
  const day = state.attendanceDay || state.now.day;
  const entries = new Map();
  for (const item of [...lessonsFor(state.lessons || [], day), ...(state.attendance || []).filter(mark => mark.day === day)]) {
    entries.set(`${item.start}:${item.subject}`, { day, start: item.start, subject: item.subject, status: item.status });
  }
  return [...entries.values()].sort((a, b) => a.start.localeCompare(b.start));
}

export function attendancePage(state) {
  const day = state.attendanceDay || state.now.day;
  const records = state.attendance || [];
  const subjects = new Map();
  for (const mark of records) {
    if (!subjects.has(mark.subject)) subjects.set(mark.subject, { present: 0, absent: 0, excused: 0 });
    subjects.get(mark.subject)[mark.status]++;
  }
  const present = records.filter(mark => mark.status === 'present').length;
  const rows = attendanceRows(state).map((row, i) => `<div class="roll-row">
    <div class="row-copy"><small>${row.start}</small><strong>${escape(row.subject)}</strong></div>
    <div class="filters">${Object.entries(choices).map(([status, label]) =>
      `<button data-action="mark" data-row="${i}" data-mark="${status}" aria-pressed="${status === row.status}">${label}</button>`).join('')}</div>
  </div>`).join('');
  const stats = [...subjects].map(([subject, count]) => {
    const total = count.present + count.absent + count.excused;
    return `<div class="roll-row"><div class="row-copy"><strong>${escape(subject)}</strong>
      <small>Посещено: ${count.present} из ${total} · Пропуски: ${count.absent} · По причине: ${count.excused}</small></div>
      <progress aria-label="${escape(subject)}" max="${total}" value="${count.present}"></progress></div>`;
  }).join('');
  return `<div class="columns"><div class="stack"><section class="panel">
    ${dayControls(day, state.now.day, 'roll-day', state.now.day)}
    <p class="muted">Отметки видны только вам. Нажмите на выбранную отметку ещё раз, чтобы снять её.</p>
    ${rows || `<div class="empty">${state.sync === 'loading' ? 'Загружаем пары…' : 'За этот день нет пар или отметок.'}</div>`}
    <button class="text-action" data-action="manual-mark">${icon('plus')}Отметить другую пару</button>
  </section></div><div class="stack">
    <section class="panel"><h2>По предметам</h2>
      ${stats ? `<p class="roll-total">${Math.round(100 * present / records.length)}%</p>
        <p class="muted">Посещено ${present} из ${records.length} отмеченных пар</p>${stats}` :
        '<div class="empty">Отметьте первую пару, чтобы увидеть статистику.</div>'}
    </section>
    ${records.length ? `<section class="panel shortcuts"><h2>Последние отметки</h2>
      ${[...new Set(records.map(r => r.day))].slice(0, 7).map(date =>
        `<button class="text-action" data-action="roll-day" data-day="${date}">${dateText(date)}${icon('arrow-right')}</button>`).join('')}</section>` : ''}
  </div></div>`;
}

export function friendsPage(state) {
  const day = state.friendDay || state.now.day;
  return `<div class="columns"><section class="panel">
    ${dayControls(day, state.now.day, 'friend-day', addDays(monday(state.now.day), 13))}
    <p class="muted">Только открытые пары групп. Личные планы друзей не учитываются.</p>
    ${(state.friends || []).map(friend => `<div class="friend-row">
      <div class="panel-heading"><div class="row-copy"><strong>${escape(friend.name)}</strong>
        <a href="${scheduleLink(friend.groupName)}" class="text-action">${escape(friend.groupName)} ${icon('arrow-right')}</a></div>
        <button class="square" data-action="remove-friend" aria-label="Удалить из списка" data-id="${friend.id}">${icon('trash-2')}</button>
      </div><div id="friend-${friend.id}" class="muted">Загружаем расписание…</div>
    </div>`).join('') || `<div class="empty">${icon('users-round')}Добавьте друга, чтобы увидеть время его пар и общие окна.</div>`}
  </section><section class="panel">
    <div class="panel-heading"><h2>Добавить друга</h2></div>
    <form data-save="friends">
      <label>Имя для вашего списка<input name="name" maxlength="48" required placeholder="Например, Саша"></label>
      <label>Группа<span class="combo"><input name="groupName" maxlength="32" required placeholder="ПИ2604">${icon('chevron-down')}</span></label>
      <button class="accent" type="submit">${icon('plus')}Добавить</button>
    </form>
  </section></div>`;
}

export function commonBreak(lessons, from) {
  let free = from < '08:00' ? '08:00' : from;
  for (const { start, end } of [...lessons, { start: '19:00', end: '19:00' }].sort((a, b) => a.start.localeCompare(b.start))) {
    if (minutes(start) - minutes(free) >= 30) return `${free} – ${start}`;
    if (end > free) free = end;
    if (free >= '19:00') break;
  }
  return '';
}

export async function showFriends(page, state) {
  const day = state.friendDay || state.now.day;
  const requests = new Map();
  await Promise.all(state.friends.map(async friend => {
    const box = page.querySelector(`#friend-${friend.id}`);
    if (!requests.has(friend.groupName)) requests.set(friend.groupName, publicSchedule(friend.groupName));
    try {
      const { schedule, offline } = await requests.get(friend.groupName);
      if (!schedule) { box.textContent = 'Группа не найдена.'; return; }
      if (!Object.hasOwn(schedule.weeks, monday(day))) { box.textContent = 'Нет данных на эту неделю.'; return; }
      const rows = lessonsFor(schedule.lessons, day);
      const own = lessonsFor(state.lessons, day);
      const from = day === state.now.day ? state.now.time : '08:00';
      const gap = state.schedule?.weeks[monday(day)] && commonBreak([...own, ...rows], from);
      box.innerHTML = `${offline ? '<p>Сохранённые данные</p>' : ''}
        <p>${rows.length ? `Последняя пара до ${rows.at(-1).end}` : 'На этот день пар нет'}</p>
        ${gap ? `<p class="shared-label">Общее окно: ${gap}</p>` : ''}
        ${rows.length ? `<details><summary>Пары за день</summary>${rows.map(item =>
          `<p>${item.start} – ${item.end} · ${escape(item.subject)}</p>`).join('')}</details>` : ''}`;
    } catch { box.textContent = 'Расписание сейчас недоступно.'; }
  }));
}

export function morePage() {
  return `<section class="panel shortcuts more-links">
    <a href="#attendance">${icon('chart-no-axes-column')}Посещаемость</a>
    <a href="#friends">${icon('users-round')}Друзья</a>
    <a href="/schedule.html">${icon('search')}Найти группу</a>
    <a href="#profile">${icon('settings')}Профиль и настройки</a>
    <button data-action="install">${icon('download')}Установить КубСтуд</button>
  </section>`;
}

export function preferences() {
  const { preference, density } = document.documentElement.dataset;
  return `<div class="stack">
    <section class="panel settings">
      <h2>Оформление</h2>
      <p class="muted">Тема</p>
      <div class="filters">${[['light', 'Светлая'], ['dark', 'Тёмная'], ['system', 'Как в системе']].map(([value, name]) =>
        `<button data-theme-choice="${value}" aria-pressed="${preference === value}">${name}</button>`).join('')}</div>
      <p class="muted">Интервалы</p>
      <div class="filters"><button data-size="normal" aria-pressed="${density === 'normal'}">Обычные</button>
        <button data-size="compact" aria-pressed="${density === 'compact'}">Компактные</button></div>
    </section>
    <section class="panel shortcuts"><h2>Telegram</h2>
      <p class="muted">Пары утром, изменения в расписании и сроки сдачи заданий.</p>
      <div id="telegram" class="muted">Проверяем подключение…</div>
    </section>
    <section class="panel shortcuts"><h2>КубСтуд на телефоне</h2>
      <p class="muted">Последнее открытое расписание группы доступно и без интернета.</p>
      <button class="text-action" data-action="install">${icon('download')}Установить приложение</button>
    </section>
  </div>`;
}
