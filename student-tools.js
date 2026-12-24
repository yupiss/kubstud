import { rateLimit } from 'express-rate-limit';
import { krasnodarNow, validDay } from './public/calendar.js';
import { formatGroup } from './public/study.js';
import { universitySchedule } from './university-schedule.js';

function groupCode(value) {
  if (typeof value !== 'string' || value.length > 32) return '';
  const group = formatGroup(value).toUpperCase();
  return /^(?=.*\d)[А-ЯЁA-Z][А-ЯЁA-Z0-9 ./_-]{2,31}$/.test(group) ? group : '';
}

export function setupStudentTools(app, db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS attendance (
      owner INTEGER NOT NULL REFERENCES users(id), day TEXT NOT NULL, start TEXT NOT NULL,
      subject TEXT NOT NULL, status TEXT NOT NULL, PRIMARY KEY(owner, day, start, subject)
    );
    CREATE TABLE IF NOT EXISTS friends (
      id INTEGER PRIMARY KEY AUTOINCREMENT, owner INTEGER NOT NULL REFERENCES users(id),
      name TEXT NOT NULL, groupName TEXT NOT NULL, UNIQUE(owner, name, groupName)
    );
  `);
  app.get('/api/schedule', rateLimit({
    windowMs: 60_000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false,
    message: { error: 'Слишком много запросов. Подождите минуту.' },
  }), async (req, res) => {
    const group = groupCode(req.query.group);
    if (!group) return res.status(400).json({ error: 'Введите номер группы, например ПИ2604.' });
    try {
      res.json({ group, schedule: await universitySchedule(group), fetchedAt: Date.now() });
    } catch {
      res.status(502).json({ error: 'КубГАУ не отвечает. Повторите попытку позже.' });
    }
  });
  app.post('/api/cabinet/attendance', (req, res) => {
    const { day, start, subject, status } = req.body ?? {};
    if (!validDay(day) || day > krasnodarNow().day || typeof start !== 'string' ||
        !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(start) || typeof subject !== 'string' ||
        !subject.trim() || subject.length > 500 || !['present', 'absent', 'excused', 'clear'].includes(status)) {
      return res.status(400).json({ error: 'Проверьте дату, предмет и отметку посещения.' });
    }
    const key = [req.student.id, day, start, subject.trim()];
    if (status === 'clear') {
      db.prepare('DELETE FROM attendance WHERE owner=? AND day=? AND start=? AND subject=?').run(...key);
    } else {
      db.prepare(`INSERT INTO attendance (owner, day, start, subject, status) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(owner, day, start, subject) DO UPDATE SET status=excluded.status`).run(...key, status);
    }
    res.json({ ok: true });
  });
  app.post('/api/cabinet/friends', (req, res) => {
    const { name, groupName } = req.body ?? {};
    const group = groupCode(groupName);
    if (typeof name !== 'string' || !name.trim() || name.length > 48 || !group) {
      return res.status(400).json({ error: 'Укажите имя и группу, например ПИ2604.' });
    }
    if (db.prepare('SELECT count(*) AS n FROM friends WHERE owner=?').get(req.student.id).n >= 20) {
      return res.status(400).json({ error: 'Можно сохранить до 20 друзей.' });
    }
    const result = db.prepare('INSERT OR IGNORE INTO friends (owner, name, groupName) VALUES (?, ?, ?)')
      .run(req.student.id, name.trim(), group);
    if (!result.changes) return res.status(409).json({ error: 'Этот друг уже в списке.' });
    res.json({ ok: true });
  });

  return owner => ({
    attendance: db.prepare('SELECT day, start, subject, status FROM attendance WHERE owner=? ORDER BY day DESC, start').all(owner),
    friends: db.prepare('SELECT id, name, groupName FROM friends WHERE owner=? ORDER BY name').all(owner),
  });
}
