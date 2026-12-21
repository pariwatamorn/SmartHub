/* create-admin <username> | seed-demo | verify-audit | backup <ไฟล์ปลายทาง> */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { openStore } = require('./db.js');
const { hashPassword, randomPassword } = require('./auth.js');
const DB = process.env.SMARTHUB_DB || path.join(__dirname, '..', 'data', 'smarthub.db');

(async () => {
  const [cmd, arg] = process.argv.slice(2);
  fs.mkdirSync(path.dirname(DB), { recursive: true, mode: 0o700 });
  const store = openStore(DB);
  if (cmd === 'create-admin') {
    if (!/^[a-z0-9._-]{3,40}$/.test(arg || '')) throw new Error('ระบุชื่อผู้ใช้ (a-z 0-9 . _ - ยาว 3–40 ตัว)');
    const pw = randomPassword(), hash = await hashPassword(pw);
    store.tx(() => {
      store.q('INSERT INTO users (username, display, role, password) VALUES (?,?,?,?)').run(arg, 'ผู้ดูแลระบบ', 'ADMIN', hash);
      store.audit('system', 'USER_CREATE', `USER-${arg}`, { role: 'ADMIN', via: 'cli' });
    });
    console.log(`สร้างผู้ดูแลระบบ "${arg}" แล้ว\nรหัสผ่านชั่วคราว: ${pw}\n(ต้องเปลี่ยนเมื่อเข้าสู่ระบบครั้งแรก)`);
  } else if (cmd === 'seed-demo') {
    await require('./seed-demo.js').seed(store, console.log);
  } else if (cmd === 'verify-audit') {
    const r = store.verifyAudit(); console.log(JSON.stringify(r)); if (!r.ok) process.exitCode = 1;
  } else if (cmd === 'backup') {
    if (!arg || fs.existsSync(arg)) throw new Error('ระบุไฟล์ปลายทางที่ยังไม่มีอยู่');
    store.q('VACUUM INTO ?').run(arg); fs.chmodSync(arg, 0o600); // สำเนาที่สอดคล้องกันแม้ระบบกำลังทำงาน
    console.log(`สำรองข้อมูลไปที่ ${arg}`);
  } else throw new Error('คำสั่ง: create-admin <username> | seed-demo | verify-audit | backup <ไฟล์ปลายทาง>');
  store.close();
})().catch(e => { console.error(e.message); process.exit(1); });
