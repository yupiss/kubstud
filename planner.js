import { courses, faculties, formatGroup } from './public/study.js';
import { lessonTypes, validDay } from './public/calendar.js';
import { universitySchedule } from './university-schedule.js';
import { setupStudentTools } from './student-tools.js';

const time = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
const text = (value, max, min = 0) =>
  typeof value === 'string' && value.trim().length >= min && value.length <= max;

export function validStudent(data) {
  return text(data.fullName, 120, 3) && data.fullName.trim().split(/\s+/).length >= 2 &&
    text(data.groupName, 32, 1) && formatGroup(data.groupName).length <= 32 &&
    faculties.includes(data.faculty) && courses.includes(data.course);
}

export function studentTasks(db, student) {
  return db.prepare(`SELECT t.id, t.title, t.subject, t.due, t.details, t.sharedGroup,
    CASE WHEN t.sharedGroup IS NULL THEN t.done ELSE c.task IS NOT NULL END AS done
    FROM tasks t LEFT JOIN completions c ON c.task=t.id AND c.student=?
    WHERE (t.sharedGroup IS NULL AND t.owner=?) OR t.sharedGroup=?
    ORDER BY t.due, t.id`).all(student.id, student.id, student.groupName);
}

function isLeader(db, student) {
  return !!db.prepare('SELECT 1 FROM leaders WHERE student=? AND groupName=?')
    .get(student.id, student.groupName);
}

export function setupPlanner(app, db, session) {
  const existing = db.prepare('PRAGMA table_info(users)').all();
  for (const column of ['fullName', 'groupName']) {
    if (!existing.some(field => field.name === column)) {
      db.exec(`ALTER TABLE users ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
    }
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS lessons (
      id INTEGER PRIMARY KEY AUTOINCREMENT, owner INTEGER NOT NULL REFERENCES users(id),
      subject TEXT NOT NULL, kind TEXT NOT NULL, teacher TEXT NOT NULL, room TEXT NOT NULL,
      day TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL, interval INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT, owner INTEGER NOT NULL REFERENCES users(id),
      title TEXT NOT NULL, subject TEXT NOT NULL, due TEXT NOT NULL, details TEXT NOT NULL,
      done INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS lessons_owner ON lessons(owner);
    CREATE INDEX IF NOT EXISTS tasks_owner ON tasks(owner);
    CREATE TABLE IF NOT EXISTS leaders (
      groupName TEXT PRIMARY KEY, student INTEGER NOT NULL REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS completions (
      task INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      student INTEGER NOT NULL REFERENCES users(id), PRIMARY KEY(task, student)
    );
  `);
  if (!db.prepare('PRAGMA table_info(tasks)').all().some(field => field.name === 'sharedGroup')) {
    db.exec('ALTER TABLE tasks ADD COLUMN sharedGroup TEXT');
  }
  db.exec('CREATE INDEX IF NOT EXISTS tasks_group ON tasks(sharedGroup)');
  app.use('/api/cabinet', (req, res, next) => {
    req.student = session(req);
    if (!req.student) return res.status(401).json({ error: 'Войдите в аккаунт заново.' });
    const id = req.body?.id;
    if ((id !== undefined || /\/(delete|status)$/.test(req.path)) &&
        (!Number.isSafeInteger(id) || id < 1)) {
      return res.status(400).json({ error: 'Некорректный номер записи.' });
    }
    next();
  });
  const tools = setupStudentTools(app, db);
  app.get('/api/cabinet', (req, res) => {
    const { id, ...user } = req.student;
    const lessons = db.prepare(`SELECT id, subject, kind, teacher, room, day, start, end, interval
      FROM lessons WHERE owner = ? ORDER BY day, start`).all(id);
    const tasks = studentTasks(db, req.student);
    res.json({ user, lessons, tasks, ...tools(id), leader: isLeader(db, req.student) });
  });
  app.get('/api/cabinet/schedule', async (req, res) => {
    const group = req.student.groupName;
    if (!group) return res.json({ group, schedule: null });
    try {
      res.json({ group, schedule: await universitySchedule(group) });
    } catch (error) {
      console.warn('Расписание КубГАУ:', error.message);
      res.status(502).json({ error: 'Не удалось загрузить расписание КубГАУ.' });
    }
  });
  app.post('/api/cabinet/profile', (req, res) => {
    if (!validStudent(req.body ?? {})) {
      return res.status(400).json({ error: 'Укажите фамилию, имя, группу, факультет и курс.' });
    }
    const { fullName, groupName, faculty, course } = req.body;
    db.prepare('UPDATE users SET fullName=?, groupName=?, faculty=?, course=? WHERE id=?')
      .run(fullName.trim(), formatGroup(groupName), faculty, course, req.student.id);
    res.json({ ok: true });
  });

  const changed = (res, result) => result.changes
    ? res.json({ ok: true })
    : res.status(404).json({ error: 'Запись не найдена. Обновите страницу.' });

  app.post('/api/cabinet/lessons', (req, res) => {
    const { id, subject, teacher, kind, room, day, start, end, interval } = req.body ?? {};
    if (!text(subject, 100, 1) || !text(teacher, 100) || !text(room, 60) ||
        !lessonTypes.includes(kind) || !validDay(day) || !time(start) || !time(end) ||
        start >= end || ![0, 7, 14].includes(interval)) {
      return res.status(400).json({ error: 'Проверьте предмет, дату и время начала и окончания пары.' });
    }
    const values = [subject.trim(), teacher.trim(), kind, room.trim(), day, start, end, interval, req.student.id];
    const result = id == null
      ? db.prepare(`INSERT INTO lessons (subject, teacher, kind, room, day, start, end, interval, owner)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(...values)
      : db.prepare(`UPDATE lessons SET subject=?, teacher=?, kind=?, room=?, day=?, start=?, end=?, interval=?
          WHERE owner=? AND id=?`).run(...values, id);
    changed(res, result);
  });
  app.post('/api/cabinet/tasks', (req, res) => {
    const { id, title, subject, due, details, shared } = req.body ?? {};
    if (!text(title, 150, 1) || !text(subject, 100) || !text(details, 600) || !validDay(due)) {
      return res.status(400).json({ error: 'Проверьте задание и срок сдачи.' });
    }
    if (shared && !isLeader(db, req.student)) {
      return res.status(403).json({ error: 'Публиковать задания для группы может только староста.' });
    }
    const values = [title.trim(), subject.trim(), due, details.trim()];
    const group = shared ? req.student.groupName : null;
    const result = id == null
      ? db.prepare('INSERT INTO tasks (title, subject, due, details, owner, sharedGroup) VALUES (?, ?, ?, ?, ?, ?)')
        .run(...values, req.student.id, group)
      : db.prepare(`UPDATE tasks SET title=?, subject=?, due=?, details=?
          WHERE id=? AND sharedGroup IS ? AND (sharedGroup IS NOT NULL OR owner=?)`)
        .run(...values, id, group, req.student.id);
    changed(res, result);
  });
  app.post('/api/cabinet/tasks/status', (req, res) => {
    const { id, done } = req.body ?? {};
    if (typeof done !== 'boolean') return res.status(400).json({ error: 'Неверный статус.' });
    if (db.prepare('SELECT 1 FROM tasks WHERE id=? AND sharedGroup=?').get(id, req.student.groupName)) {
      const sql = done ? 'INSERT OR IGNORE INTO completions(task, student) VALUES (?, ?)' :
        'DELETE FROM completions WHERE task=? AND student=?';
      db.prepare(sql).run(id, req.student.id);
      return res.json({ ok: true });
    }
    changed(res, db.prepare('UPDATE tasks SET done=? WHERE id=? AND owner=? AND sharedGroup IS NULL')
      .run(Number(done), id, req.student.id));
  });
  app.post('/api/cabinet/tasks/delete', (req, res) => {
    const group = isLeader(db, req.student) ? req.student.groupName : null;
    changed(res, db.prepare(`DELETE FROM tasks WHERE id=? AND
      ((owner=? AND sharedGroup IS NULL) OR sharedGroup=?)`).run(req.body?.id, req.student.id, group));
  });
  for (const table of ['lessons', 'friends']) {
    app.post(`/api/cabinet/${table}/delete`, (req, res) => {
      changed(res, db.prepare(`DELETE FROM ${table} WHERE id=? AND owner=?`)
        .run(req.body?.id, req.student.id));
    });
  }
}
