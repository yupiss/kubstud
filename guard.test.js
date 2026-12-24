import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createApp } from './server.js';
import { faculties, courses } from './public/study.js';

const profile = {
  username: 'student', password: 'password1', faculty: faculties[0], course: courses[0],
  fullName: 'Иванов Иван', groupName: 'ПИ2604',
};

async function start(t) {
  const app = createApp(':memory:');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body) => fetch(url + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: url },
    body: JSON.stringify(body),
  });
  return { url, post };
}

test('После пяти неверных паролей вход блокируется', async t => {
  const { post } = await start(t);
  assert.equal((await post('/api/register', profile)).status, 200);
  for (let i = 0; i < 5; i++) {
    const response = await post('/api/login', { ...profile, password: 'wrong-password' });
    assert.equal(response.status, 401);
  }
  const blocked = await post('/api/login', profile);
  assert.equal(blocked.status, 429);
  assert.match((await blocked.json()).error, /15 минут/);
});

test('Успешный вход снимает счётчик ошибок аккаунта', async t => {
  const { post } = await start(t);
  assert.equal((await post('/api/register', profile)).status, 200);
  for (let i = 0; i < 4; i++) {
    assert.equal((await post('/api/login', { ...profile, password: 'wrong-password' })).status, 401);
  }
  assert.equal((await post('/api/login', profile)).status, 200);
  assert.equal((await post('/api/login', { ...profile, password: 'wrong-password' })).status, 401);
  assert.equal((await post('/api/login', profile)).status, 200);
});

test('Сервер отклоняет слишком частые запросы', async t => {
  const { url } = await start(t);
  let limited = 0;
  for (let i = 0; i < 190; i++) {
    const response = await fetch(url + '/api/session');
    if (response.status === 429) limited += 1;
  }
  assert.ok(limited > 0);
});
