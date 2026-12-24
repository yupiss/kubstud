import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { formatGroup } from './public/study.js';

const [code, username] = process.argv.slice(2);
if (!code || !username) throw new Error('node leader.js ПИ2604 логин | node leader.js ПИ2604 --remove');
const group = formatGroup(code);
const db = new DatabaseSync(join(import.meta.dirname, 'data/portal.sqlite'));
if (username === '--remove') {
  db.prepare('DELETE FROM leaders WHERE groupName=?').run(group);
  console.log(`Права старосты ${group} отозваны.`);
} else {
  const account = db.prepare('SELECT id, groupName FROM users WHERE login_key=?').get(username.toLowerCase());
  if (!account || formatGroup(account.groupName) !== group) throw new Error('В этой группе нет такого аккаунта.');
  db.prepare(`INSERT INTO leaders (groupName, student) VALUES (?, ?)
    ON CONFLICT(groupName) DO UPDATE SET student=excluded.student`).run(group, account.id);
  console.log(`Староста ${group}: ${username}`);
}
db.close();
