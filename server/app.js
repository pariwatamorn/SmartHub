/* HTTP layer — node:http ล้วน ไม่มี dependency ภายนอก */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createAuth } = require('./auth.js');
const { createService, ApiError } = require('./service.js');

const ROOT = path.join(__dirname, '..');
const STATIC = { '/': 'web/index.html', '/main.js': 'web/main.js', '/styles.css': 'web/styles.css', '/lib/config.js': 'app/config.js', '/lib/engine.js': 'app/engine.js' }; // allowlist: ไม่มี path traversal
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store'
};
const MAX_BODY = 2 * 1024 * 1024;

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > MAX_BODY) { req.removeAllListeners('data'); req.resume(); reject(new ApiError(413, 'ข้อมูลใหญ่เกินกำหนด')); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks)) : {}); } catch { reject(new ApiError(400, 'JSON ไม่ถูกต้อง')); } });
    req.on('error', reject);
  });
}

function createApp(store, { secureCookie = false, clock, ai } = {}) {
  const auth = createAuth(store), svc = createService(store, clock, ai);
  const cookie = (v, age) => `sid=${v}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${secureCookie ? '; Secure' : ''}`;
  // [method, pattern, handler({user, p: params, q: query, body})]
  const routes = [
    ['GET', '/api/meta', c => svc.meta(c.user)],
    ['GET', '/api/dashboard', c => svc.dashboard(c.user)],
    ['GET', '/api/records', c => svc.list(c.user, c.q.get('type'))],
    ['POST', '/api/records', c => svc.create(c.user, c.body.type, c.body.data)],
    ['GET', '/api/records/:id', c => svc.detail(c.user, c.p.id)],
    ['PUT', '/api/records/:id', c => svc.update(c.user, c.p.id, c.body)],
    ['POST', '/api/records/:id/transition', c => svc.transition(c.user, c.p.id, c.body)],
    ['POST', '/api/records/:id/measurements', c => svc.measure(c.user, c.p.id, c.body)],
    ['GET', '/api/ai/drafts', c => svc.aiDrafts(c.user)],
    ['POST', '/api/ai/drafts', c => svc.aiStart(c.user, c.body)],
    ['GET', '/api/ai/drafts/:id', c => svc.aiDraft(c.user, c.p.id)],
    ['POST', '/api/ai/drafts/:id/accept', c => svc.aiAccept(c.user, c.p.id, c.body)],
    ['GET', '/api/universe', c => svc.universe(c.user)],
    ['PUT', '/api/universe/:code', c => svc.setUniverse(c.user, c.p.code, c.body)],
    ['GET', '/api/acp', c => svc.getAcp(c.user, c.q.get('year'))],
    ['POST', '/api/acp', c => svc.generateAcp(c.user, c.body)],
    ['PUT', '/api/acp/:year/activities/:id', c => svc.updateActivity(c.user, c.p.year, c.p.id, c.body)],
    ['POST', '/api/acp/:year/transition', c => svc.acpTransition(c.user, c.p.year, c.body)],
    ['GET', '/api/bluebook', c => svc.blueBook(c.user, c.q.get('year'))],
    ['GET', '/api/report', c => svc.report(c.user, c.q.get('from'), c.q.get('to'))],
    ['GET', '/api/audit', c => svc.auditList(c.user, { entity: c.q.get('entity'), before: c.q.get('before') })],
    ['GET', '/api/audit/verify', c => svc.auditVerify(c.user)],
    ['GET', '/api/export/:type', c => ({ csv: svc.exportCsv(c.user, c.p.type), name: `${c.p.type}.csv` })],
    ['POST', '/api/import/cra', c => svc.importCra(c.user, c.body)],
    ['GET', '/api/users', c => svc.users(c.user)],
    ['POST', '/api/users', c => svc.createUser(c.user, c.body)],
    ['PUT', '/api/users/:username', c => svc.updateUser(c.user, c.p.username, c.body)]
  ].map(([m, p, h]) => ({ m, h, re: new RegExp(`^${p.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`) }));

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const send = (status, body, headers = {}) => { res.writeHead(status, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8', ...headers }); res.end(JSON.stringify(body)); };
    if (!url.pathname.startsWith('/api/')) {
      const file = req.method === 'GET' && Object.hasOwn(STATIC, url.pathname) && STATIC[url.pathname];
      if (!file) return send(404, { error: 'ไม่พบหน้า' });
      res.writeHead(200, { ...HEADERS, 'Content-Type': MIME[path.extname(file)] });
      return res.end(fs.readFileSync(path.join(ROOT, file)));
    }
    let body = {};
    if (req.method !== 'GET') {
      // CSRF: header นี้ส่งข้าม origin ไม่ได้โดยไม่ผ่าน CORS preflight (ซึ่งเราไม่อนุญาต)
      if (req.headers['x-smarthub'] !== '1' || !/^application\/json\b/.test(req.headers['content-type'] || '')) throw new ApiError(403, 'คำขอไม่ถูกต้อง');
      body = await readJson(req);
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ApiError(400, 'รูปแบบข้อมูลไม่ถูกต้อง');
    }
    const token = (/(?:^|;\s*)sid=([\w-]+)/.exec(req.headers.cookie || '') || [])[1];
    if (req.method === 'POST' && url.pathname === '/api/login') {
      const t = await auth.login(body.username, body.password);
      if (!t) throw new ApiError(401, 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง หรือบัญชีถูกระงับชั่วคราว');
      return send(200, {}, { 'Set-Cookie': cookie(t, 12 * 3600) });
    }
    const user = auth.session(token);
    if (!user) throw new ApiError(401, 'กรุณาเข้าสู่ระบบ');
    if (req.method === 'POST' && url.pathname === '/api/logout') { auth.logout(token, user.username); return send(200, {}, { 'Set-Cookie': cookie('', 0) }); }
    if (req.method === 'POST' && url.pathname === '/api/password') return send(200, await svc.changePassword(user, body), { 'Set-Cookie': cookie('', 0) });
    if (user.mustChange) throw new ApiError(403, 'ต้องเปลี่ยนรหัสผ่านก่อนใช้งาน', ['MUST_CHANGE_PASSWORD']);
    for (const r of routes) {
      const m = r.m === req.method && r.re.exec(url.pathname);
      if (!m) continue;
      let p; try { p = Object.fromEntries(Object.entries(m.groups || {}).map(([k, v]) => [k, decodeURIComponent(v)])); } catch { throw new ApiError(400, 'URL ไม่ถูกต้อง'); }
      const out = await r.h({ user, p, q: url.searchParams, body });
      if (out && out.csv !== undefined) { res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${out.name}"` }); return res.end(out.csv); }
      return send(200, out);
    }
    throw new ApiError(404, 'ไม่พบ API');
  }
  return http.createServer((req, res) => {
    handle(req, res).catch(e => {
      const known = e instanceof ApiError;
      if (!known) console.error(`${new Date().toISOString()} ${req.method} ${req.url.split('?')[0]}`, e);
      if (res.headersSent) return res.end();
      res.writeHead(known ? e.status : 500, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: known ? e.message : 'เกิดข้อผิดพลาดภายในระบบ', details: known ? e.details : undefined }));
    });
  });
}
module.exports = { createApp };
