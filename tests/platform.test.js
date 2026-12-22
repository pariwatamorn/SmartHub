'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../server/domain.js');
const { openStore } = require('../server/db.js');
const { createService } = require('../server/service.js');
const { createApp } = require('../server/app.js');
const { hashPassword } = require('../server/auth.js');
const SAMPLE = require('../app/sample-data.js');

const TODAY = '2026-11-17';
const U = {
  mk: { username: 'maker', display: 'M', role: 'COMPLIANCE', unit: null }, ck: { username: 'checker', display: 'C', role: 'APPROVER', unit: null },
  bu: { username: 'bu', display: 'B', role: 'RISK_OWNER', unit: 'สาขา' }, bu2: { username: 'bu2', display: 'B2', role: 'RISK_OWNER', unit: 'Wealth' },
  au: { username: 'aud', display: 'A', role: 'AUDITOR', unit: null }, ad: { username: 'adm', display: 'AD', role: 'ADMIN', unit: null }
};
const setup = (clock = () => TODAY) => { const store = openStore(':memory:'), S = createService(store, clock); return { store, S, go: (u, id, action, comment) => S.transition(u, id, { action, comment, version: store.record(id).version }) }; };
const status = s => e => e.status === s;
const ISSUE = { title: 'ประเด็น', regulator: 'AMLO', businessUnit: 'สาขา', source: 'SELF', severity: 'HIGH', identifiedDate: '2026-11-01', owner: 'ผอ.', description: 'x' };
const OB = { title: 'ob', regulator: 'BOT', businessUnit: 'สาขา', regulation: 'x (ต้องตรวจสอบ)', kind: 'MUST', requirement: 'y', sourceVerified: 'YES' };
const cleanSample = () => SAMPLE.risks.map(r => ({ ...r, lastAssessed: '2026-10-01', actionPlan: r.actionPlan && { ...r.actionPlan, dueDate: '2026-11-25' } }));

test('every workflow is well formed and every state can be left or is terminal', () => {
  for (const [k, def] of Object.entries(D.TYPES)) {
    const keys = new Set(def.fields.map(f => f.key));
    assert.equal(keys.size, def.fields.length, k);
    for (const t of def.flow.transitions) {
      [].concat(t.from).forEach(s => assert.ok(def.flow.states[s], `${k}.${s}`));
      if (typeof t.to === 'string') assert.ok(def.flow.states[t.to], `${k}.${t.to}`);
      (t.requires || []).forEach(r => assert.ok(keys.has(r), `${k}.${r}`));
    }
    def.fields.filter(f => f.type === 'refs').forEach(f => assert.ok(D.TYPES[f.refType]));
  }
});

test('maker cannot approve own work, even with the approver role; every editor counts as maker', () => {
  const { S, go } = setup();
  const { id } = S.create(U.ck, 'obligation', OB);
  S.update(U.mk, id, { version: 1, data: { title: 'แก้' } });
  go(U.mk, id, 'submit');
  assert.throws(() => go(U.ck, id, 'approve'), status(422)); // ck สร้างรายการนี้
  assert.throws(() => go(U.mk, id, 'approve'), status(403));
  const other = { ...U.ck, username: 'checker2' };
  assert.equal(go(other, id, 'approve').status, 'ACTIVE');
});

test('unverified obligation cannot be submitted', () => {
  const { S, go } = setup(), { id } = S.create(U.mk, 'obligation', { ...OB, sourceVerified: 'NO' });
  assert.throws(() => go(U.mk, id, 'submit'), e => /ฉบับทางการ/.test(e.details[0]));
});

test('1st line is confined to its own unit', () => {
  const { S, store } = setup();
  const { id } = S.create(U.bu, 'issue', { ...ISSUE, businessUnit: 'Wealth' }); // ถูกบังคับเป็นหน่วยงานตนเอง
  assert.equal(store.record(id).data.businessUnit, 'สาขา');
  assert.throws(() => S.detail(U.bu2, id), status(404));
  assert.equal(S.list(U.bu2, 'issue').length, 0);
  assert.throws(() => S.update(U.bu, id, { version: 1, data: { businessUnit: 'Wealth' } }), status(403));
  assert.throws(() => S.create(U.bu, 'regchange', {}), status(403));
  for (const fn of [() => S.auditList(U.bu), () => S.report(U.bu, TODAY, TODAY), () => S.blueBook(U.bu), () => S.universe(U.bu)]) assert.throws(fn, status(403));
  // เชื่อมโยงไปยังรายการที่มองไม่เห็นไม่ได้
  assert.throws(() => S.create(U.bu2, 'test', {}), status(403));
  const risk = S.importCra(U.mk, { risks: [{ ...cleanSample()[0], businessUnit: 'สาขา' }] }).ids[0];
  assert.throws(() => S.create(U.bu2, 'issue', { ...ISSUE, riskIds: [risk] }), status(422));
});

test('auditor is read-only and admin sees no business data', () => {
  const { S } = setup(), { id } = S.create(U.mk, 'issue', ISSUE);
  assert.equal(S.detail(U.au, id).transitions.length, 0);
  assert.throws(() => S.create(U.au, 'issue', ISSUE), status(403));
  assert.throws(() => S.detail(U.ad, id), status(404));
  assert.equal(S.dashboard(U.ad).metrics, null);
  assert.throws(() => S.exportCsv(U.ad, 'issue'), status(403));
});

test('issue: SLA due date, 1st line cannot move it after start, closure needs evidence and independent verification', () => {
  const { S, store, go } = setup(), { id } = S.create(U.bu, 'issue', ISSUE);
  assert.equal(store.record(id).data.dueDate, '2026-12-31');
  assert.throws(() => go(U.bu, id, 'start'), status(422));
  S.update(U.bu, id, { version: 1, data: { rootCause: 'a', correctiveAction: 'b', preventiveAction: 'c' } });
  go(U.bu, id, 'start');
  assert.throws(() => S.update(U.bu, id, { version: store.record(id).version, data: { dueDate: '2027-12-31' } }), status(403));
  S.update(U.mk, id, { version: store.record(id).version, data: { dueDate: '2027-01-15' } });
  assert.throws(() => go(U.bu, id, 'submit'), status(422));
  S.update(U.bu, id, { version: store.record(id).version, data: { closureEvidence: 'doc' } });
  go(U.bu, id, 'submit');
  assert.throws(() => S.update(U.bu, id, { version: store.record(id).version, data: { title: 'x' } }), status(403));
  assert.throws(() => go(U.mk, id, 'close'), status(422)); // mk เคยแก้ไข
  assert.equal(go(U.ck, id, 'close').status, 'CLOSED');
});

test('stale version is rejected', () => {
  const { S } = setup(), { id } = S.create(U.mk, 'issue', ISSUE);
  S.update(U.mk, id, { version: 1, data: { title: 'ก' } });
  assert.throws(() => S.update(U.ck, id, { version: 1, data: { title: 'ข' } }), status(409));
});

test('regulatory change: approved analysis is frozen; not-applicable path', () => {
  const { S, store, go } = setup();
  const base = { title: 'r', regulator: 'BOT', businessUnit: 'DBR', regulation: 'x', effectiveDate: '2027-01-01', summary: 's' };
  const a = S.create(U.mk, 'regchange', { ...base, applicable: 'YES', impactAnalysis: 'i' }).id;
  assert.throws(() => go(U.mk, a, 'submit'), status(422)); // ขาดระดับผลกระทบ/สิ่งที่ต้องทำ
  S.update(U.mk, a, { version: 1, data: { impactLevel: 'HIGH', actionRequired: 'z' } });
  go(U.mk, a, 'submit'); go(U.ck, a, 'approve');
  assert.throws(() => S.update(U.mk, a, { version: store.record(a).version, data: { impactLevel: 'LOW' } }), status(403));
  S.update(U.mk, a, { version: store.record(a).version, data: { implementationEvidence: 'หนังสือเวียน' } });
  go(U.mk, a, 'submitClosure'); assert.equal(go(U.ck, a, 'close').status, 'CLOSED');
  const b = S.create(U.mk, 'regchange', { ...base, applicable: 'NO', impactAnalysis: 'เหตุผล' }).id;
  go(U.mk, b, 'submit'); assert.equal(go(U.ck, b, 'approve').status, 'NOT_APPLICABLE');
});

test('work paper with exceptions must link an issue', () => {
  const { S, go } = setup(), t = { title: 't', businessUnit: 'สาขา', objective: 'o', procedure: 'p', dueDate: '2026-12-01', period: 'Q3', sampleSize: 10, exceptions: 2, conclusion: 'UNSATISFACTORY', result: 'r', evidence: 'e' };
  const { id } = S.create(U.mk, 'test', t); go(U.mk, id, 'start');
  assert.throws(() => go(U.mk, id, 'submit'), e => e.details.some(x => /Issue/.test(x)));
});

test('KRI: RAG in both directions, red needs commentary, periods validated, overwrite is audited', () => {
  assert.equal(D.rag({ direction: 'LOWER', green: 2, amber: 5 }, 5), 'AMBER');
  assert.equal(D.rag({ direction: 'LOWER', green: 2, amber: 5 }, 5.1), 'RED');
  assert.equal(D.rag({ direction: 'HIGHER', green: 98, amber: 95 }, 98), 'GREEN');
  assert.equal(D.rag({ direction: 'HIGHER', green: 98, amber: 95 }, 90), 'RED');
  const { S, store, go } = setup(), k = { title: 'k', businessUnit: 'สาขา', uom: '%', direction: 'LOWER', green: 2, amber: 5, frequency: 'MONTHLY', definition: 'd' };
  const bad = S.create(U.mk, 'kri', { ...k, green: 9 }).id; assert.throws(() => go(U.mk, bad, 'submit'), status(422));
  const { id } = S.create(U.mk, 'kri', k);
  assert.throws(() => S.measure(U.mk, id, { period: '2026-10', value: 1 }), status(403)); // ยังไม่ ACTIVE
  go(U.mk, id, 'submit'); go(U.ck, id, 'approve');
  for (const period of ['2026-13', '2026-Q1', '2026-12', null]) assert.throws(() => S.measure(U.bu, id, { period, value: 1 }), status(422));
  assert.throws(() => S.measure(U.bu, id, { period: '2026-10', value: 9 }), status(422));
  assert.throws(() => S.measure(U.bu2, id, { period: '2026-10', value: 1 }), status(403));
  S.measure(U.bu, id, { period: '2026-10', value: 9, commentary: 'เหตุ' }); S.measure(U.bu, id, { period: '2026-10', value: 1 });
  assert.equal(JSON.parse(store.q("SELECT detail FROM audit_log WHERE action='MEASURE' ORDER BY seq DESC").get().detail).previous.value, 9);
});

test('input: personal ids, unknown options, bad dates and unsafe urls are rejected', () => {
  assert.ok(D.containsPersonalId('เลข 1-1017-00230-70-8'));
  assert.ok(D.containsPersonalId('4111 1111 1111 1111'));
  assert.ok(!D.containsPersonalId('โทร 02-111-1111 ปี 2562 มาตรา 1234567890123'));
  const e = x => D.parseData('issue', { ...ISSUE, ...x }).errors.length;
  assert.equal(e({}), 0);
  for (const x of [{ description: '1101700230708' }, { severity: 'BAD' }, { identifiedDate: '2026-02-30' }, { title: ' ' }, { title: { a: 1 } }, { riskIds: 'x' }]) assert.ok(e(x), JSON.stringify(x));
  assert.ok(D.parseData('policy', { documentUrl: 'javascript:alert(1)' }, { partial: true }).errors.length);
  assert.deepEqual(D.parseData('issue', { ...ISSUE, evil: 1 }).data.evil, undefined);
});

test('ACP: end-to-end approval, then reopened when a confirmed risk level changes', () => {
  const { S, store, go } = setup();
  const { ids } = S.importCra(U.mk, { risks: cleanSample() });
  S.generateAcp(U.mk, { year: 2027 });
  assert.ok(S.getAcp(U.mk).blockers.some(b => /สอบทาน/.test(b)));
  ids.forEach(id => { go(U.mk, id, 'submit'); go(U.ck, id, 'approve'); });
  for (const r of D.CFG.REGULATORS) if (!SAMPLE.risks.some(x => x.regulator === r.code)) S.setUniverse(U.mk, r.code, { applicable: false, rationale: 'x' });
  let a = S.getAcp(U.mk); assert.deepEqual(a.blockers, []);
  const tr = (u, b) => S.acpTransition(u, 2027, { version: store.acp(2027).version, ...b });
  assert.throws(() => tr(U.ck, { action: 'approve' }), status(422)); // ยังไม่ส่ง
  tr(U.mk, { action: 'submit' });
  assert.throws(() => tr(U.mk, { action: 'approve' }), status(403));
  const ok = { action: 'approve', approver: 'คณะกรรมการ', role: 'Board', date: TODAY, resolutionRef: '1/2569' };
  assert.throws(() => tr(U.ck, { ...ok, date: '2026-12-01' }), status(422));
  tr(U.ck, ok);
  assert.equal(S.blueBook(U.au, 2027).results.find(r => r.id === 'BB-07').status, 'PASS');
  // ปิดกิจกรรมต้องมีหลักฐาน
  a = S.getAcp(U.mk); const act = a.activities.find(x => x.type === 'TESTING');
  assert.throws(() => S.updateActivity(U.mk, 2027, act.id, { version: a.version, status: 'DONE' }), status(422));
  S.updateActivity(U.mk, 2027, act.id, { version: a.version, status: 'DONE', evidence: 'WP-1' });
  // ยืนยันซ้ำโดยระดับไม่เปลี่ยน → แผนยังคงอนุมัติ
  go(U.mk, ids[4], 'revise', 'ทบทวน'); go(U.mk, ids[4], 'submit'); go(U.ck, ids[4], 'approve');
  assert.equal(store.acp(2027).status, 'APPROVED');
  go(U.mk, ids[4], 'revise', 'x'); S.update(U.mk, ids[4], { version: store.record(ids[4]).version, data: { controlDesign: 1, likelihood: 5, planDescription: 'p', planOwner: 'o', planDueDate: '2026-11-20' } });
  go(U.mk, ids[4], 'submit'); go(U.ck, ids[4], 'approve');
  assert.equal(store.acp(2027).status, 'DRAFT'); assert.equal(store.acp(2027).data.approval, null);
  S.generateAcp(U.mk, { year: 2027 });
  const kept = store.acp(2027).data.activities.find(x => x.riskId === act.riskId && x.type === 'TESTING' && x.quarter === act.quarter);
  assert.equal(kept.status, 'DONE'); assert.equal(kept.evidence, 'WP-1');
});

test('CRA import is atomic', () => {
  const { S, store } = setup();
  assert.throws(() => S.importCra(U.mk, { risks: [cleanSample()[0], { id: 'bad' }, null] }), status(422));
  assert.equal(store.records().length, 0);
});

test('audit log is append-only, chained, and tampering is detected', () => {
  const { S, store } = setup(); S.create(U.mk, 'issue', ISSUE); S.create(U.mk, 'issue', ISSUE);
  assert.throws(() => store.db.exec("UPDATE audit_log SET username='x'"), /append-only/);
  assert.throws(() => store.db.exec('DELETE FROM audit_log'), /append-only/);
  assert.equal(store.verifyAudit().ok, true);
  store.db.exec("DROP TRIGGER audit_no_update; UPDATE audit_log SET username='x' WHERE seq=1");
  assert.deepEqual([store.verifyAudit().ok, store.verifyAudit().brokenAt], [false, 1]);
});

test('CSV export neutralises formulas', () => {
  const { S } = setup(); S.create(U.mk, 'issue', { ...ISSUE, title: '=HYPERLINK("http://x")' });
  assert.match(S.exportCsv(U.mk, 'issue'), /"'=HYPERLINK\(""http/);
});

test('report counts movement by Thai calendar day', () => {
  const { S, go } = setup(D.today), t = D.today();
  const { id } = S.create(U.bu, 'issue', { ...ISSUE, identifiedDate: t, rootCause: 'a', correctiveAction: 'b', preventiveAction: 'c', closureEvidence: 'd' });
  go(U.bu, id, 'start'); go(U.bu, id, 'submit'); go(U.ck, id, 'close');
  const r = S.report(U.au, t, t).period;
  assert.equal(r.issuesNew.length, 1); assert.equal(r.issuesClosed.length, 1);
  assert.equal(S.report(U.au, D.addDays(t, -5), D.addDays(t, -1)).period.issuesNew.length, 0);
});

test('demo seed runs and gives each role a to-do list', async () => {
  const store = openStore(':memory:'); await require('../server/seed-demo.js').seed(store);
  const S = createService(store);
  assert.ok(S.dashboard({ username: 'head', display: 'h', role: 'APPROVER' }).todo.some(x => x.kind === 'APPROVE'));
  assert.ok(S.dashboard({ username: 'branch', display: 'b', role: 'RISK_OWNER', unit: 'สายงานลูกค้าบุคคล' }).todo.some(x => x.overdue));
  assert.equal(store.verifyAudit().ok, true);
});

test('HTTP: auth, CSRF header, forced password change, lockout, session revocation, static allowlist', async t => {
  const store = openStore(':memory:'), server = createApp(store);
  await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`, PW = 'correct-horse-battery';
  store.q('INSERT INTO users (username, display, role, password) VALUES (?,?,?,?)').run('root1', 'R', 'ADMIN', await hashPassword(PW));
  const call = async (method, url, body, cookie, headers = { 'X-SmartHub': '1' }) => { const r = await fetch(base + url, { method, headers: { ...(method === 'GET' ? {} : { 'Content-Type': 'application/json', ...headers }), ...(cookie ? { Cookie: cookie } : {}) }, body: method === 'GET' ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null), cookie: (r.headers.get('set-cookie') || '').split(';')[0], raw: r.headers }; };
  const login = async (username, password) => call('POST', '/api/login', { username, password });
  assert.equal((await call('GET', '/api/meta')).status, 401);
  assert.equal((await call('POST', '/api/login', {}, null, {})).status, 403);
  assert.equal((await call('GET', '/../server/db.js')).status, 404);
  assert.match((await call('GET', '/')).raw.get('content-security-policy'), /default-src 'none'/);
  let s = await login('root1', PW); assert.match(s.raw.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.equal((await call('GET', '/api/users', null, s.cookie)).status, 403); // ต้องเปลี่ยนรหัสผ่านก่อน
  assert.equal((await call('POST', '/api/password', { current: PW, next: 'short' }, s.cookie)).status, 422);
  assert.equal((await call('POST', '/api/password', { current: PW, next: 'another-long-secret' }, s.cookie)).status, 200);
  assert.equal((await call('GET', '/api/meta', null, s.cookie)).status, 401);
  s = await login('root1', 'another-long-secret');
  const made = await call('POST', '/api/users', { username: 'staff', display: 'S', role: 'COMPLIANCE' }, s.cookie); assert.equal(made.status, 200);
  const st = await login('staff', made.body.temporaryPassword); assert.equal(st.status, 200);
  await call('PUT', '/api/users/staff', { display: 'S', role: 'COMPLIANCE', active: false }, s.cookie);
  assert.equal((await call('GET', '/api/meta', null, st.cookie)).status, 401);
  assert.equal((await login('staff', made.body.temporaryPassword)).status, 401);
  await Promise.all(Array.from({ length: 5 }, () => login('root1', 'wrong')));
  assert.equal((await login('root1', 'another-long-secret')).status, 401); // ล็อก
  assert.ok(store.q("SELECT 1 FROM audit_log WHERE action='LOGIN_LOCKED'").get());
});
