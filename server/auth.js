/* รหัสผ่าน (scrypt) และ session — ออกแบบให้แทนที่ด้วย SSO/IAM ของธนาคารได้ */
'use strict';
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(crypto.scrypt);
const N = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const IDLE_MS = 30 * 60e3, ABSOLUTE_MS = 12 * 3600e3, MAX_FAILED = 5, LOCK_MS = 15 * 60e3;
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(pw, salt, 32, N)).toString('hex')}`;
}
async function verifyPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  return crypto.timingSafeEqual(await scrypt(pw, Buffer.from(salt, 'hex'), 32, N), Buffer.from(hash, 'hex'));
}
function passwordProblem(pw, username) {
  if (typeof pw !== 'string' || pw.length < 12) return 'รหัสผ่านต้องยาวอย่างน้อย 12 ตัวอักษร';
  if (pw.length > 200) return 'รหัสผ่านยาวเกินกำหนด';
  if (pw.toLowerCase().includes(username.toLowerCase())) return 'รหัสผ่านต้องไม่มีชื่อผู้ใช้';
  return null;
}
const randomPassword = () => crypto.randomBytes(15).toString('base64url');
let dummy; // ใช้เวลาเท่ากันแม้ไม่พบผู้ใช้ เพื่อไม่ให้เดารายชื่อผู้ใช้ได้

function createAuth(store) {
  const getUser = u => store.q('SELECT * FROM users WHERE username = ?').get(u);
  return {
    async login(username, password) {
      const u = typeof username === 'string' ? getUser(username) : null;
      dummy = dummy || await hashPassword('x');
      const ok = await verifyPassword(String(password || '').slice(0, 200), u ? u.password : dummy);
      return store.tx(() => {
        const cur = u && getUser(u.username); // อ่านใหม่: คำขอที่มาพร้อมกันต้องนับจำนวนครั้งถูกต้อง
        if (!cur || !cur.active || cur.locked_until > Date.now()) {
          if (cur) store.audit(cur.username, 'LOGIN_DENIED', 'session', { reason: cur.active ? 'locked' : 'inactive' });
          return null;
        }
        if (!ok) {
          const n = cur.failed + 1, lock = n >= MAX_FAILED;
          store.q('UPDATE users SET failed = ?, locked_until = ? WHERE username = ?').run(lock ? 0 : n, lock ? Date.now() + LOCK_MS : 0, cur.username);
          store.audit(cur.username, lock ? 'LOGIN_LOCKED' : 'LOGIN_FAILED', 'session');
          return null;
        }
        store.q('UPDATE users SET failed = 0, locked_until = 0 WHERE username = ?').run(cur.username);
        store.q('DELETE FROM sessions WHERE last_seen < ? OR created < ?').run(Date.now() - IDLE_MS, Date.now() - ABSOLUTE_MS);
        const token = crypto.randomBytes(32).toString('base64url');
        store.q('INSERT INTO sessions VALUES (?,?,?,?)').run(sha(token), cur.username, Date.now(), Date.now());
        store.audit(cur.username, 'LOGIN', 'session');
        return token;
      });
    },
    session(token) {
      if (!token) return null;
      const s = store.q('SELECT * FROM sessions WHERE token_hash = ?').get(sha(token)), t = Date.now();
      if (!s) return null;
      const u = getUser(s.username);
      if (t - s.last_seen > IDLE_MS || t - s.created > ABSOLUTE_MS || !u.active) { store.q('DELETE FROM sessions WHERE token_hash = ?').run(s.token_hash); return null; }
      if (t - s.last_seen > 30e3) store.q('UPDATE sessions SET last_seen = ? WHERE token_hash = ?').run(t, s.token_hash);
      return { username: u.username, display: u.display, role: u.role, unit: u.unit, mustChange: !!u.must_change };
    },
    logout(token, username) {
      store.tx(() => { store.q('DELETE FROM sessions WHERE token_hash = ?').run(sha(token)); store.audit(username, 'LOGOUT', 'session'); });
    },
    revoke: username => store.q('DELETE FROM sessions WHERE username = ?').run(username)
  };
}
module.exports = { createAuth, hashPassword, verifyPassword, passwordProblem, randomPassword };
