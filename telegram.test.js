import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import express from 'express';
import { setupPlanner } from './planner.js';
import { setupTelegram } from './telegram.js';

const lesson = {
  day: '2026-12-23', start: '08:00', end: '09:30', subject: 'История', kind: 'Лекция',
  teacher: 'Иванов', room: '101', official: true, interval: 0, id: -1,
};

function fixture(t, token = 'test-only') {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-23T03:59:00Z') });
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, groupName TEXT NOT NULL)');
  setupPlanner(express(), db, () => null);
  db.exec("INSERT INTO users (id, groupName) VALUES (1, 'пи-264'), (2, 'ПИ2604')");

  const routes = {};
  const register = (path, handler) => { routes[path] = handler; };
  const app = { get: register, post: register };
  const state = {
    db, calls: [], sent: [], updates: [], groups: [],
    schedule: { weeks: { '2026-12-21': 1 }, lessons: [{ ...lesson }] },
  };
  const options = {
    token,
    run(work, interval) { state[interval ? 'notify' : 'poll'] = work; },
    async scheduleFor(group) {
      state.groups.push(group);
      if (state.schedule instanceof Error) throw state.schedule;
      return state.schedule;
    },
    async fetchApi(url, init) {
      const method = url.split('/').at(-1);
      const body = JSON.parse(init.body);
      state.calls.push({ method, body });
      if (state.fail === method) {
        return Response.json({ ok: false, error_code: 429, parameters: { retry_after: 12 } }, { status: 429 });
      }
      if (method === 'getMe') return Response.json({ ok: true, result: { username: 'KubStudTestBot' } });
      if (method === 'getUpdates') return Response.json({ ok: true, result: state.updates.splice(0) });
      assert.equal(method, 'sendMessage');
      state.sent.push(body);
      return Response.json({ ok: true, result: {} });
    },
  };
  state.start = () => setupTelegram(app, db, options)();
  state.start();
  state.request = async (action = '', id = 1, expected = 200) => {
    const res = {
      code: 200,
      status(code) { this.code = code; return this; },
      json(body) { this.body = body; },
    };
    await routes[`/api/cabinet/telegram${action}`]({ student: { id } }, res);
    assert.equal(res.code, expected);
    return res.body;
  };
  state.command = async id => {
    const { url } = await state.request('/link', id);
    assert.match(url, /^https:\/\/t\.me\/KubStudTestBot\?start=[A-Za-z0-9_-]{32}$/);
    return `/start ${new URL(url).searchParams.get('start')}`;
  };
  let updateId = 0;
  state.receive = async (text, id = 100, type = 'private') => {
    state.updates.push({ update_id: ++updateId, message: { text, chat: { id, type }, from: { id } } });
    await state.poll();
  };
  state.connect = async () => {
    await state.receive(await state.command(1));
    state.sent.length = 0;
  };
  return state;
}

test('Без токена нет опроса и отправок, отключение доступно', async t => {
  const bot = fixture(t, '');
  assert.deepEqual(await bot.request(), { enabled: false, linked: false });
  await bot.request('/link', 1, 503);
  assert.deepEqual(await bot.request('/unlink'), { ok: true });
  assert.equal(bot.poll, undefined);
  assert.equal(bot.notify, undefined);
  assert.deepEqual(bot.calls, []);
});

test('Одноразовая ссылка: перевыпуск, только личный чат, запрет перехвата, /stop', async t => {
  const bot = fixture(t);
  assert.deepEqual(await bot.request(), { enabled: true, linked: false });
  const old = await bot.command(1);
  const command = await bot.command(1);
  await bot.receive(old);
  await bot.receive(command, 100, 'group');
  assert.equal((await bot.request()).linked, false);
  assert.equal(bot.sent.length, 1);
  assert.equal(bot.calls.at(-1).body.offset, 2);
  await bot.receive(command);
  assert.equal((await bot.request()).linked, true);
  await bot.request('/link', 1, 409);
  await bot.receive(await bot.command(2));
  assert.equal((await bot.request('', 2)).linked, false);
  await bot.receive('/stop');
  await bot.receive(command, 101);
  assert.equal((await bot.request()).linked, false);
});

test('Истечение через 10 минут, отзыв ссылки и отключение в кабинете', async t => {
  const bot = fixture(t);
  bot.fail = 'getMe';
  await bot.request('/link', 1, 502);
  bot.fail = null;
  const expired = await bot.command(1);
  t.mock.timers.tick(600_000);
  await bot.receive(expired);
  assert.equal((await bot.request()).linked, false);
  const revoked = await bot.command(1);
  await bot.request('/unlink');
  await bot.receive(revoked);
  assert.equal((await bot.request()).linked, false);
  await bot.connect();
  assert.equal((await bot.request()).linked, true);
  await bot.request('/unlink');
  await bot.notify();
  assert.deepEqual(bot.sent, []);
});

test('07:00 Краснодара: личные повторы, пары КубГАУ, свои и общие задания без дублей', async t => {
  const bot = fixture(t);
  bot.db.exec(`
    INSERT INTO lessons (owner, subject, kind, teacher, room, day, start, end, interval) VALUES
      (1, 'Английский', 'Практика', '', '', '2026-12-09', '10:00', '11:30', 14),
      (2, 'Чужая пара', 'Практика', '', '', '2026-12-23', '12:00', '13:30', 0);
    INSERT INTO tasks (owner, title, subject, details, due, done, sharedGroup) VALUES
      (1, 'Доклад', 'История', '', '2026-12-23', 0, NULL),
      (2, 'Проект', '', '', '2026-12-24', 0, 'ПИ2604'),
      (2, 'Уже сдано', '', '', '2026-12-23', 0, 'ПИ2604'),
      (2, 'Чужая задача', '', '', '2026-12-23', 0, NULL),
      (1, 'Рано', '', '', '2026-12-25', 0, NULL),
      (1, 'Готово', '', '', '2026-12-23', 1, NULL);
    INSERT INTO completions VALUES (3, 1);
  `);
  await bot.connect();
  await bot.notify();
  assert.deepEqual(bot.sent, []);
  t.mock.timers.tick(60_000);
  await bot.notify();
  assert.equal(bot.sent.length, 2);
  assert.equal(bot.sent[0].chat_id, 100);
  assert.match(bot.sent[0].text, /08:00.*История.*101.*Иванов\nЛичная · 10:00.*Английский/);
  assert.doesNotMatch(bot.sent[0].text, /Чужая/);
  assert.equal(bot.sent[1].text, 'Сроки сдачи · КубСтуд\nСегодня: Доклад · История\nЗавтра: Проект');
  bot.start();
  await bot.notify();
  assert.equal(bot.sent.length, 2);
  bot.db.exec("UPDATE tasks SET due='2026-12-24' WHERE id=5");
  await bot.notify();
  assert.equal(bot.sent[2].text, 'Сроки сдачи · КубСтуд\nЗавтра: Рано');
  t.mock.timers.tick(86_400_000);
  await bot.notify();
  assert.match(bot.sent[3].text, /Сегодня пар нет/);
  assert.match(bot.sent[4].text, /Сегодня: Проект\nСегодня: Рано/);
});

test('Изменения: общие даты, перенос, отмена, новая группа и повтор после сбоя', async t => {
  const bot = fixture(t);
  await bot.connect();
  await bot.notify();
  assert.deepEqual(bot.groups, ['ПИ2604']);
  const original = bot.schedule;
  bot.schedule = new Error('Нет связи');
  await bot.notify();
  bot.schedule = null;
  await bot.notify();
  bot.schedule = original;
  bot.schedule.weeks['2026-12-28'] = 2;
  bot.schedule.lessons[0].id = -5;
  bot.schedule.lessons.push({ ...lesson, day: '2026-12-28' });
  await bot.notify();
  assert.deepEqual(bot.sent, []);
  bot.schedule.lessons[0].room = '305';
  bot.fail = 'sendMessage';
  await assert.rejects(bot.notify(), { status: 429, retryAfter: 12000 });
  bot.fail = null;
  await bot.notify();
  assert.match(bot.sent[0].text, /23\.12\.2026\n− .*101.*\n\+ .*305/);
  bot.schedule.lessons.shift();
  await bot.notify();
  assert.match(bot.sent[1].text, /− .*305/);
  bot.db.exec("UPDATE users SET groupName='А2501' WHERE id=1");
  bot.schedule.lessons = [];
  await bot.notify();
  assert.equal(bot.sent.length, 2);
});

test('Отключение при загрузке расписания отменяет отправку', async t => {
  const bot = fixture(t);
  t.mock.timers.tick(60_000);
  await bot.connect();
  const pending = bot.notify();
  await bot.request('/unlink');
  await pending;
  assert.deepEqual(bot.sent, []);
});
