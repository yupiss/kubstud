import { createHash, randomBytes } from 'node:crypto';
import { studentTasks } from './planner.js';
import { addDays, krasnodarNow, lessonsFor, monday } from './public/calendar.js';
import { formatGroup } from './public/study.js';
import { universitySchedule } from './university-schedule.js';

const minute = 60_000;
const digest = code => createHash('sha256').update(code).digest('hex');
const dateLabel = day => day.split('-').reverse().join('.');

function lessonLine(lesson) {
  return [`${lesson.start}–${lesson.end} ${lesson.subject}`, lesson.kind, lesson.room, lesson.teacher]
    .filter(Boolean).join(' · ');
}

function morningText(day, personal, schedule, group) {
  const available = schedule && Object.hasOwn(schedule.weeks, monday(day));
  const lines = lessonsFor([...personal, ...(available ? schedule.lessons : [])], day)
    .map(lesson => `${lesson.official ? '' : 'Личная · '}${lessonLine(lesson)}`);
  if (!available) lines.push(group ? 'Расписание КубГАУ недоступно.' : 'Укажите группу в профиле для пар КубГАУ.');
  return `КубСтуд · ${dateLabel(day)}\n${lines.join('\n') || 'Сегодня пар нет.'}`;
}

function snapshot(schedule, today) {
  const days = {};
  for (const week of Object.keys(schedule.weeks)) {
    for (let n = 0; n < 7; n++) {
      const day = addDays(week, n);
      if (day >= today) days[day] = lessonsFor(schedule.lessons, day).map(lessonLine).sort();
    }
  }
  return days;
}

function changesText(previous, current) {
  const changes = [];
  for (const day of Object.keys(current).sort()) {
    if (!previous[day]) continue;
    const removed = previous[day].filter(line => !current[day].includes(line));
    const added = current[day].filter(line => !previous[day].includes(line));
    if (removed.length || added.length) {
      changes.push(dateLabel(day), ...removed.map(line => `− ${line}`), ...added.map(line => `+ ${line}`));
    }
  }
  return changes.length ? `Изменения в расписании КубГАУ\n${changes.join('\n')}` : '';
}

async function repeat(work, interval) {
  let delay = interval;
  try {
    await work();
  } catch (error) {
    console.warn('КубСтуд: сбой Telegram, повторим позже.', error.status ?? '');
    delay = Math.max(5000, interval, error.retryAfter ?? 0);
  }
  setTimeout(() => repeat(work, interval), delay);
}

export function setupTelegram(app, db, {
  token = process.env.TELEGRAM_BOT_TOKEN, fetchApi = fetch, scheduleFor = universitySchedule,
  run = repeat,
} = {}) {
  token = token?.trim();
  const enabled = Boolean(token);
  db.exec(`
    CREATE TABLE IF NOT EXISTS telegram_codes (
      student INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      hash TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS telegram_links (
      linkId INTEGER PRIMARY KEY AUTOINCREMENT,
      student INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      chat INTEGER NOT NULL UNIQUE,
      morning TEXT, taskDay TEXT, sentTasks TEXT, scheduleGroup TEXT, snapshot TEXT
    );
  `);
  const linked = id => Boolean(db.prepare('SELECT 1 FROM telegram_links WHERE student=?').get(id));
  function unlink(id) {
    db.prepare('DELETE FROM telegram_codes WHERE student=?').run(id);
    db.prepare('DELETE FROM telegram_links WHERE student=?').run(id);
  }

  async function api(method, body = {}) {
    const response = await fetchApi(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(method === 'getUpdates' ? 35_000 : 10_000), redirect: 'error',
    });
    const data = await response.json();
    if (!response.ok || !data.ok) {
      throw Object.assign(new Error('Telegram API'), {
        status: data.error_code || response.status, retryAfter: (data.parameters?.retry_after ?? 0) * 1000,
      });
    }
    return data.result;
  }

  let username;
  app.get('/api/cabinet/telegram', (req, res) => {
    res.json({ enabled, linked: linked(req.student.id) });
  });
  app.post('/api/cabinet/telegram/link', async (req, res) => {
    if (!enabled) return res.status(503).json({ error: 'Бот не настроен.' });
    try {
      username ??= (await api('getMe')).username;
      if (!/^[A-Za-z0-9_]+$/.test(username ?? '')) throw new Error('Telegram username');
    } catch {
      return res.status(502).json({ error: 'Telegram недоступен. Попробуйте позже.' });
    }
    const { id } = req.student;
    if (linked(id)) return res.status(409).json({ error: 'Сначала отключите текущий чат.' });
    const code = randomBytes(24).toString('base64url');
    db.prepare('DELETE FROM telegram_codes WHERE expires <= ?').run(Date.now());
    db.prepare('INSERT OR REPLACE INTO telegram_codes (student, hash, expires) VALUES (?, ?, ?)')
      .run(id, digest(code), Date.now() + 10 * minute);
    res.json({ url: `https://t.me/${username}?start=${code}` });
  });
  app.post('/api/cabinet/telegram/unlink', (req, res) => {
    unlink(req.student.id);
    res.json({ ok: true });
  });

  async function send(chat, text) {
    if (text.length > 4096) text = `${text.slice(0, 4000)}\n… Полный список — в личном кабинете.`;
    await api('sendMessage', { chat_id: chat, text, link_preview_options: { is_disabled: true } });
  }

  async function message({ chat, from, text }) {
    if (chat?.type !== 'private' || !from || chat.id !== from.id || from.is_bot || !text) return;
    if (text === '/stop') {
      const link = db.prepare('SELECT student FROM telegram_links WHERE chat=?').get(chat.id);
      if (link) unlink(link.student);
      return send(chat.id, 'Уведомления КубСтуд отключены.');
    }
    const start = text.match(/^\/start(?: ([A-Za-z0-9_-]{32}))?$/);
    if (!start) return;
    const code = start[1] && db.prepare('DELETE FROM telegram_codes WHERE hash=? AND expires>? RETURNING student')
      .get(digest(start[1]), Date.now());
    if (!code) return send(chat.id, 'Получите новую ссылку в профиле КубСтуд и нажмите «Запустить».');
    const result = db.prepare('INSERT OR IGNORE INTO telegram_links (student, chat) VALUES (?, ?)')
      .run(code.student, chat.id);
    await send(chat.id, result.changes
      ? 'Уведомления КубСтуд подключены. Для отключения отправьте /stop.'
      : 'Чат или профиль уже привязан. Сначала отключите прежнюю привязку.');
  }

  let offset = 0;
  async function poll() {
    const updates = await api('getUpdates', { offset, timeout: 25, allowed_updates: ['message'] });
    for (const update of updates) {
      offset = update.update_id + 1;
      if (update.message) await message(update.message);
    }
  }

  async function notify(link, schedule) {
    const { day, time } = krasnodarNow();
    const { linkId, student: id, groupName, chat } = link;

    async function deliver(text) {
      const current = db.prepare(`SELECT groupName FROM users JOIN telegram_links ON student=users.id
        WHERE linkId=?`).get(linkId);
      if (!current || formatGroup(current.groupName) !== groupName) return false;
      await send(chat, text);
      return true;
    }
    if (time >= '07:00' && time < '12:00' && link.morning !== day) {
      const personal = db.prepare('SELECT * FROM lessons WHERE owner=?').all(id);
      if (!await deliver(morningText(day, personal, schedule, groupName))) return;
      db.prepare('UPDATE telegram_links SET morning=? WHERE linkId=?').run(day, linkId);
    }
    if (time >= '07:00' && time < '21:00') {
      const tomorrow = addDays(day, 1);
      const sent = new Set(link.taskDay === day ? JSON.parse(link.sentTasks) : []);
      const lines = [];
      for (const task of studentTasks(db, { id, groupName })) {
        const key = `${task.id}:${task.due}`;
        if (task.done || sent.has(key) || (task.due !== day && task.due !== tomorrow)) continue;
        lines.push(`${task.due === day ? 'Сегодня' : 'Завтра'}: ${task.title}${task.subject ? ` · ${task.subject}` : ''}`);
        sent.add(key);
      }
      if (lines.length) {
        if (!await deliver(`Сроки сдачи · КубСтуд\n${lines.join('\n')}`)) return;
        db.prepare('UPDATE telegram_links SET taskDay=?, sentTasks=? WHERE linkId=?')
          .run(day, JSON.stringify([...sent]), linkId);
      }
    }
    if (!schedule) return;
    const current = snapshot(schedule, day);
    const json = JSON.stringify(current);
    if (link.scheduleGroup === groupName && link.snapshot === json) return;
    const changes = link.scheduleGroup === groupName && changesText(JSON.parse(link.snapshot), current);
    if (changes && !await deliver(changes)) return;
    db.prepare('UPDATE telegram_links SET scheduleGroup=?, snapshot=? WHERE linkId=?').run(groupName, json, linkId);
  }

  async function notifyAll() {
    const links = db.prepare('SELECT telegram_links.*, groupName FROM telegram_links JOIN users ON student=users.id').all();
    const schedules = new Map();
    for (const link of links) {
      const group = formatGroup(link.groupName);
      link.groupName = group;
      if (group && !schedules.has(group)) {
        try {
          schedules.set(group, await scheduleFor(group));
        } catch {
          schedules.set(group, null);
        }
      }
      try {
        await notify(link, schedules.get(group));
      } catch (error) {
        if (error.status === 403) db.prepare('DELETE FROM telegram_links WHERE linkId=?').run(link.linkId);
        else if (error.status === 429) throw error;
        else console.warn('КубСтуд: не удалось отправить уведомление.', error.status ?? '');
      }
    }
  }

  let started = false;
  return function startTelegram() {
    if (!enabled || started) return;
    started = true;
    run(poll, 0);
    run(notifyAll, minute);
  };
}
