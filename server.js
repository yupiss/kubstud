import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import express from 'express';
import { courses, faculties, formatGroup } from './public/study.js';
import { setupPlanner, validStudent } from './planner.js';
import { setupTelegram } from './telegram.js';
import { applyServerLimits, setupGuard } from './guard.js';

const root = import.meta.dirname;
const derive = promisify(scrypt);
const hash = (password, salt) => derive(password, salt, 64, {
  N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024,
});
const sessionLifetime = 12 * 60 * 60 * 1000;

export function createApp(database) {
  const db = new DatabaseSync(database);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, username TEXT NOT NULL, login_key TEXT UNIQUE NOT NULL,
      salt BLOB NOT NULL, digest BLOB NOT NULL, faculty TEXT NOT NULL, course TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id), expires INTEGER NOT NULL
    );
  `);
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    res.set('X-Content-Type-Options', 'nosniff');
    next();
  });
  const guard = setupGuard(app, db);
  app.use(express.static(join(root, 'public')));
  app.use('/fonts', express.static(join(root, 'node_modules/@fontsource-variable/nunito/files')));
  app.get('/icons.svg', (req, res) => res.sendFile(join(root, 'node_modules/lucide-static/sprite.svg')));
  app.get('/logo_mobile_white.png', (req, res) => res.sendFile(join(root, 'logo_mobile_white.png')));

  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method === 'POST' && (!req.is('application/json') ||
        (req.headers.origin && req.headers.origin !== `${req.protocol}://${req.headers.host}`))) {
      return res.sendStatus(403);
    }
    req.sessionToken = req.headers.cookie?.match(/(?:^|;\s*)sid=([a-f0-9]{64})(?:;|$)/)?.[1] ?? '';
    next();
  }, express.json({ limit: '4kb' }));

  function session(req) {
    const user = db.prepare(`SELECT users.id, username, faculty, course, fullName, groupName FROM users
      JOIN sessions ON users.id = sessions.user_id WHERE token = ? AND expires > ?`)
      .get(req.sessionToken, Date.now());
    if (user) user.groupName = formatGroup(user.groupName);
    return user;
  }
  setupPlanner(app, db, session);
  app.locals.startTelegram = setupTelegram(app, db);
  app.get('/api/session', (req, res) => {
    const { id, ...user } = session(req) ?? {};
    res.json({ user: id ? user : null });
  });

  app.post('/api/logout', (req, res) => {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(req.sessionToken);
    res.clearCookie('sid').json({ user: null });
  });

  app.post(['/api/register', '/api/login'], guard.authLimiter, async (req, res) => {
    const { username, password, faculty, course, fullName, groupName } = req.body ?? {};
    if (typeof username !== 'string' || !/^[\p{L}\p{N}._-]{3,40}$/u.test(username)) {
      return res.status(400).json({ error: 'Логин: от 3 до 40 символов. Используйте буквы, цифры, точку, дефис или подчёркивание.' });
    }
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'Пароль должен содержать от 8 до 128 символов.' });
    }
    if (!faculties.includes(faculty) || !courses.includes(course)) {
      return res.status(400).json({ error: 'Выберите факультет и курс из списка.' });
    }
    if (app.locals.authBlocked(req)) return res.status(429).json(guard.locked);

    const key = username.toLowerCase();
    const register = req.path === '/api/register';
    if (register && !validStudent(req.body)) {
      return res.status(400).json({ error: 'Укажите фамилию, имя и учебную группу.' });
    }
    const account = db.prepare('SELECT * FROM users WHERE login_key = ?').get(key);
    const salt = register || !account ? randomBytes(16) : account.salt;
    let digest;
    try {
      digest = await app.locals.withHashSlot(() => hash(password, salt));
    } catch (error) {
      if (error.status === 503) return res.status(503).json({ error: 'Сервер занят. Повторите попытку позже.' });
      throw error;
    }
    let userId;
    if (register) {
      const result = db.prepare(`INSERT INTO users (username, login_key, salt, digest, faculty, course, fullName, groupName)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(login_key) DO NOTHING`)
        .run(username, key, salt, digest, faculty, course, fullName.trim(), formatGroup(groupName));
      if (!result.changes) return res.status(409).json({ error: 'Такой логин уже занят.' });
      userId = result.lastInsertRowid;
    } else {
      if (!account || !timingSafeEqual(digest, account.digest)) {
        app.locals.authFailed(req);
        return res.status(401).json({ error: 'Неверный логин или пароль.' });
      }
      app.locals.authPassed(req);
      userId = account.id;
      db.prepare('UPDATE users SET faculty = ?, course = ? WHERE id = ?').run(faculty, course, userId);
    }

    const token = randomBytes(32).toString('hex');
    db.prepare('DELETE FROM sessions WHERE token = ? OR expires <= ?').run(req.sessionToken, Date.now());
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(token, userId, Date.now() + sessionLifetime);
    res.cookie('sid', token, { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge: sessionLifetime });
    const { id, ...user } = session({ sessionToken: token });
    res.json({ user });
  });
  app.use((error, req, res, next) => {
    if (error.status === 400 || error.status === 413) {
      return res.status(error.status).json({ error: 'Проверьте данные формы.' });
    }
    if (error.status === 429) {
      return res.status(429).json({ error: 'Слишком много запросов. Подождите немного.' });
    }
    res.status(500).json({ error: 'Ошибка сервера. Повторите попытку позже.' });
  });
  return app;
}

if (import.meta.main) {
  mkdirSync(join(root, 'data'), { recursive: true });
  const port = Number(process.env.PORT || 3000);
  const app = createApp(join(root, 'data/portal.sqlite'));
  const server = app.listen(port, '127.0.0.1', () => {
    app.locals.startTelegram();
    console.log(`КубСтуд: http://127.0.0.1:${port}`);
  });
  applyServerLimits(server);
}
