import { rateLimit } from 'express-rate-limit';

const windowMs = 15 * 60_000;
const loginLimit = 5;
const ipLimit = 25;
const hashSlots = 3;
const hashQueue = 20;

const tooMany = { error: 'Слишком много запросов. Подождите немного.' };
const locked = { error: 'Слишком много неверных попыток. Подождите 15 минут.' };

function limiter(limit, window, message = tooMany) {
  return rateLimit({
    windowMs: window,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message,
  });
}

export function clientIp(req) {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function setupGuard(app, db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS auth_guard (
      key TEXT PRIMARY KEY, fails INTEGER NOT NULL, lockedUntil INTEGER NOT NULL, updated INTEGER NOT NULL
    );
  `);

  app.set('trust proxy', process.env.TRUST_PROXY === '1' ? 1 : false);
  app.use((req, res, next) => {
    res.set('Referrer-Policy', 'no-referrer');
    res.set('X-Frame-Options', 'DENY');
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  app.use(limiter(180, 60_000));
  app.use('/api', limiter(80, 60_000));

  const read = db.prepare('SELECT fails, lockedUntil FROM auth_guard WHERE key = ?');
  const write = db.prepare(`INSERT INTO auth_guard (key, fails, lockedUntil, updated) VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET fails=excluded.fails, lockedUntil=excluded.lockedUntil, updated=excluded.updated`);
  const clear = db.prepare('DELETE FROM auth_guard WHERE key = ?');
  const purge = db.prepare('DELETE FROM auth_guard WHERE lockedUntil < ? AND updated < ?');

  function state(key, now) {
    const row = read.get(key);
    if (!row) return { fails: 0, lockedUntil: 0 };
    if (row.lockedUntil && row.lockedUntil <= now) {
      clear.run(key);
      return { fails: 0, lockedUntil: 0 };
    }
    return row;
  }

  function hit(key, limit, now) {
    const current = state(key, now);
    const fails = current.fails + 1;
    const lockedUntil = fails >= limit ? now + windowMs : 0;
    write.run(key, fails, lockedUntil, now);
    return lockedUntil;
  }

  let active = 0;
  const waiting = [];

  app.locals.authBlocked = req => {
    const now = Date.now();
    purge.run(now, now - windowMs);
    const ip = state(`ip:${clientIp(req)}`, now);
    const login = typeof req.body?.username === 'string' ? state(`login:${req.body.username.toLowerCase()}`, now) : { lockedUntil: 0 };
    return ip.lockedUntil > now || login.lockedUntil > now;
  };
  app.locals.authFailed = req => {
    const now = Date.now();
    hit(`ip:${clientIp(req)}`, ipLimit, now);
    if (typeof req.body?.username === 'string') hit(`login:${req.body.username.toLowerCase()}`, loginLimit, now);
  };
  app.locals.authPassed = req => {
    if (typeof req.body?.username === 'string') clear.run(`login:${req.body.username.toLowerCase()}`);
  };
  app.locals.withHashSlot = async work => {
    if (active >= hashSlots) {
      if (waiting.length >= hashQueue) {
        const error = new Error('busy');
        error.status = 503;
        throw error;
      }
      await new Promise(resolve => waiting.push(resolve));
    }
    active += 1;
    try {
      return await work();
    } finally {
      active -= 1;
      waiting.shift()?.();
    }
  };

  return {
    authLimiter: limiter(10, windowMs, locked),
    locked,
  };
}

export function applyServerLimits(server) {
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  server.maxConnections = 200;
}
