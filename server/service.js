/* Business logic — ทุก method รับ user และบังคับสิทธิ์เองที่ชั้นนี้ (ไม่พึ่ง UI) */
'use strict';
const crypto = require('node:crypto');
const AI = require('./ai.js');
const D = require('./domain.js');
const { hashPassword, verifyPassword, passwordProblem, randomPassword } = require('./auth.js');
const { CFG, Engine, TYPES } = D;

class ApiError extends Error { constructor(status, message, details) { super(message); this.status = status; this.details = details; } }
const fail = (status, msg, details) => { throw new ApiError(status, msg, details); };
const requireRole = (user, roles) => { if (!roles.includes(user.role)) fail(403, 'ไม่มีสิทธิ์ดำเนินการนี้'); };
const need = (v, msg) => { if (typeof v !== 'string' || !v.trim()) fail(422, msg); return cleanText(v); };
const cleanText = v => {
  const s = v.trim();
  if (s.length > 2000) fail(422, 'ข้อความยาวเกินกำหนด');
  if (D.containsPersonalId(s)) fail(422, 'พบเลขที่เข้าข่ายข้อมูลส่วนบุคคล กรุณาลบออก');
  return s;
};
const CONFLICT = 'รายการนี้ถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดใหม่';
const ACP_STATES = { DRAFT: 'ร่าง', SUBMITTED: 'รออนุมัติ', APPROVED: 'อนุมัติแล้ว' };

/** ai = ผลของ AI.fromEnv() หรือ null เมื่อปิดใช้ */
function createService(store, clock = D.today, ai = null) {
  // ---------- records ----------
  const visible = (user, type) => store.records(type).filter(r => D.canRead(user, r.type, r.data));
  function getRecord(user, id) {
    const rec = store.record(id);
    if (!rec || !D.canRead(user, rec.type, rec.data)) fail(404, 'ไม่พบรายการ');
    return rec;
  }
  function checkRefs(user, type, data, old = {}) {
    for (const fd of TYPES[type].fields.filter(x => x.type === 'refs' && data[x.key])) {
      for (const id of data[fd.key]) {
        if ((old[fd.key] || []).includes(id)) continue; // ลิงก์เดิมที่ผู้ใช้มองไม่เห็นต้องไม่หาย
        const r = store.record(id);
        if (!r || r.type !== fd.refType || !D.canRead(user, r.type, r.data)) fail(422, `${fd.label}: ไม่พบ ${id}`);
      }
    }
  }
  const summary = r => ({ id: r.id, type: r.type, status: r.status, statusTh: TYPES[r.type].flow.states[r.status].th, title: r.data.title, unit: r.data.businessUnit });
  const kriMeasures = id => store.q('SELECT period, value, commentary, rag, updated_by, updated_at FROM measurements WHERE kri_id = ? ORDER BY period').all(id);

  function listItem(r) {
    const x = { ...summary(r), regulator: r.data.regulator, severity: r.data.severity || r.data.impactLevel, updatedAt: r.updated_at };
    const dl = D.deadline(r);
    if (dl) x.deadline = { ...dl, overdue: dl.date < clock() };
    if (r.type === 'risk') { const a = Engine.assessRisk(D.toEngineRisk(r), CFG); x.level = a.complete ? a.residualLevel : null; x.score = a.residualScore; }
    if (r.type === 'kri') { const m = kriMeasures(r.id).at(-1); x.rag = m ? m.rag : null; x.value = m ? `${m.value} ${r.data.uom} (${m.period})` : null; }
    if (r.type === 'obligation') x.controls = (r.data.controlIds || []).length;
    return x;
  }
  function detail(user, id) {
    const rec = getRecord(user, id);
    const out = [], inn = [];
    TYPES[rec.type].fields.filter(x => x.type === 'refs').forEach(fd => (rec.data[fd.key] || []).forEach(rid => {
      const r = store.record(rid); if (r && D.canRead(user, r.type, r.data)) out.push(summary(r));
    }));
    visible(user).forEach(r => { if (TYPES[r.type].fields.some(fd => fd.type === 'refs' && (r.data[fd.key] || []).includes(id))) inn.push(summary(r)); });
    return {
      id: rec.id, type: rec.type, status: rec.status, statusTh: TYPES[rec.type].flow.states[rec.status].th, version: rec.version, data: rec.data,
      createdBy: rec.created_by, createdAt: rec.created_at, updatedBy: rec.updated_by, updatedAt: rec.updated_at,
      editable: D.editableFields(user, rec),
      transitions: D.availableTransitions(user, rec).map(x => ({ action: x.action, th: x.th, comment: !!x.comment, blocked: x.blocked })),
      links: { out, in: inn },
      history: store.q('SELECT ts, username, action, detail FROM audit_log WHERE entity = ? ORDER BY seq DESC').all(id).map(h => ({ ...h, detail: JSON.parse(h.detail) })),
      ai: aiOrigin(id), canAiAssist: rec.type === 'regchange' && rec.status === 'ASSESSING' && D.canMake(user, rec.type, rec.data),
      assessment: rec.type === 'risk' ? Engine.assessRisk(D.toEngineRisk(rec), CFG) : undefined,
      measurements: rec.type === 'kri' ? kriMeasures(id) : undefined,
      canMeasure: rec.type === 'kri' && canMeasure(user, rec)
    };
  }
  function insert(user, type, data, extra) {
    const def = TYPES[type];
    if (def.derive) def.derive(data);
    const id = store.nextId(def.prefix);
    store.insertRecord(type, id, def.flow.initial, data, user.username);
    store.audit(user.username, 'CREATE', id, { type, data, ...extra });
    return id;
  }
  function create(user, type, input) {
    if (!Object.hasOwn(TYPES, type)) fail(404, 'ไม่รู้จักประเภทข้อมูล');
    if (!TYPES[type].makers.includes(user.role)) fail(403, 'ไม่มีสิทธิ์สร้างรายการนี้');
    if (user.role === 'RISK_OWNER') input = { ...input, businessUnit: user.unit };
    const { data, errors } = D.parseData(type, input);
    if (errors.length) fail(422, 'ข้อมูลไม่ถูกต้อง', errors);
    return store.tx(() => { checkRefs(user, type, data); return { id: insert(user, type, data) }; });
  }
  const update = (user, id, body) => store.tx(() => applyUpdate(user, id, body));
  /** ต้องเรียกภายใน tx */
  function applyUpdate(user, id, { version, data: input } = {}, extra) {
    const rec = getRecord(user, id);
    if (rec.version !== version) fail(409, CONFLICT);
    const allowed = D.editableFields(user, rec);
    if (!allowed.length) fail(403, 'แก้ไขรายการในสถานะนี้ไม่ได้ หรือไม่มีสิทธิ์');
    const { data, errors } = D.parseData(rec.type, input, { partial: true });
    if (errors.length) fail(422, 'ข้อมูลไม่ถูกต้อง', errors);
    const same = (a, b) => JSON.stringify(D.empty(a) ? null : a) === JSON.stringify(D.empty(b) ? null : b);
    const changes = {};
    for (const [k, v] of Object.entries(data)) if (!same(v, rec.data[k])) changes[k] = [rec.data[k] ?? null, v];
    const denied = Object.keys(changes).filter(k => !allowed.includes(k));
    if (denied.length) fail(403, `ไม่มีสิทธิ์แก้ไขฟิลด์: ${denied.join(', ')}`);
    if (rec.type === 'kri' && changes.frequency && kriMeasures(id).length) fail(422, 'มีผลวัดแล้ว เปลี่ยนความถี่ไม่ได้ — ให้ยกเลิกและสร้าง KRI ใหม่');
    if (!Object.keys(changes).length && !extra) return { version: rec.version };
    checkRefs(user, rec.type, data, rec.data);
    const next = { ...rec.data, ...data };
    if (TYPES[rec.type].derive) TYPES[rec.type].derive(next);
    if (!store.updateRecord(rec, { data: next, makers: [...new Set([...rec.makers, user.username])] }, user.username)) fail(409, CONFLICT);
    store.audit(user.username, 'UPDATE', id, { changes, ...extra });
    return { version: rec.version + 1 };
  }
  function transition(user, id, { action, version, comment } = {}) {
    return store.tx(() => {
      const rec = getRecord(user, id);
      if (rec.version !== version) fail(409, CONFLICT);
      const tr = D.availableTransitions(user, rec).find(x => x.action === action);
      if (!tr) fail(403, 'ดำเนินการนี้ไม่ได้ในสถานะปัจจุบัน หรือไม่มีสิทธิ์');
      if (tr.blocked.length) fail(422, 'ยังดำเนินการไม่ได้', tr.blocked);
      const note = tr.comment ? need(comment, 'กรุณาระบุเหตุผล') : (comment ? cleanText(String(comment)) : undefined);
      const to = typeof tr.to === 'function' ? tr.to(rec.data) : tr.to;
      const makers = tr.reset ? [] : tr.checker ? rec.makers : [...new Set([...rec.makers, user.username])];
      if (!store.updateRecord(rec, { status: to, makers }, user.username)) fail(409, CONFLICT);
      store.audit(user.username, 'TRANSITION', id, { action, from: rec.status, to, comment: note });
      if (rec.type === 'risk' && ['CONFIRMED', 'RETIRED'].includes(to)) reopenAcpIfStale(user);
      return { status: to };
    });
  }

  // ---------- AI ช่วยร่าง RCM ----------
  // งานค้างจากการปิดระบบกลางคันจะไม่มีวันเสร็จ
  store.q("UPDATE ai_drafts SET status='FAILED', error='ระบบหยุดทำงานระหว่างวิเคราะห์ กรุณาสั่งใหม่', finished_at=? WHERE status='RUNNING'").run(store.now());
  const aiOrigin = id => {
    const r = store.q('SELECT id, username, finished_at, unchanged FROM ai_drafts WHERE record_id = ? ORDER BY finished_at DESC LIMIT 1').get(id);
    return r && { draftId: r.id, by: r.username, at: r.finished_at, unchanged: JSON.parse(r.unchanged) };
  };
  /** รายการเป้าหมายต้องอยู่ในขั้นวิเคราะห์ ซึ่งยังต้องผ่าน maker–checker ต่อ */
  function aiTarget(user, id) {
    const rec = getRecord(user, id);
    if (rec.type !== 'regchange' || rec.status !== 'ASSESSING' || !D.canMake(user, rec.type, rec.data)) fail(422, 'ใช้ AI ช่วยร่างได้เฉพาะ RCM ที่อยู่ในขั้นวิเคราะห์ผลกระทบ');
    return rec;
  }
  function aiStart(user, { text, sourceUrl, recordId, confirmed } = {}) {
    requireRole(user, D.SECOND_LINE);
    if (!ai) fail(503, 'ยังไม่ได้เปิดใช้ AI ในระบบนี้');
    if (confirmed !== true) fail(422, 'ต้องยืนยันว่าเป็นตัวบทที่เผยแพร่ทั่วไป ไม่มีข้อมูลภายในหรือข้อมูลลูกค้า');
    const source = typeof text === 'string' ? text.trim() : '';
    if (source.length < 200) fail(422, 'กรุณาวางตัวบทกฎเกณฑ์อย่างน้อย 200 ตัวอักษร');
    if (source.length > AI.MAX_SOURCE) fail(422, `ตัวบทยาวเกิน ${AI.MAX_SOURCE.toLocaleString('en')} ตัวอักษร กรุณาแบ่งเป็นส่วน`);
    if (D.containsPersonalId(source)) fail(422, 'พบเลขที่เข้าข่ายเลขบัตรประชาชน/เลขบัตรชำระเงินในตัวบท กรุณาลบออก');
    const url = D.parseData('regchange', { sourceUrl: sourceUrl || null }, { partial: true });
    if (url.errors.length) fail(422, 'ข้อมูลไม่ถูกต้อง', url.errors);
    const register = ai.shareRegister ? {
      units: unitNames(), obligations: store.records('obligation').filter(r => r.status !== 'RETIRED').map(r => ({ id: r.id, regulator: r.data.regulator, title: r.data.title }))
    } : null;
    const id = store.tx(() => {
      if (recordId) aiTarget(user, recordId);
      if (store.q("SELECT 1 FROM ai_drafts WHERE username = ? AND status = 'RUNNING'").get(user.username)) fail(409, 'มีงานวิเคราะห์ของคุณที่ยังไม่เสร็จ กรุณารอ');
      const since = new Date(Date.now() - 86400000).toISOString();
      if (store.q('SELECT COUNT(*) AS n FROM ai_drafts WHERE username = ? AND created_at > ?').get(user.username, since).n >= ai.dailyLimit) fail(429, `ใช้ AI ครบ ${ai.dailyLimit} ครั้งใน 24 ชั่วโมงแล้ว`);
      const id = store.nextId('AI');
      store.q("INSERT INTO ai_drafts (id, username, status, target_id, source, source_url, model, created_at) VALUES (?,?,'RUNNING',?,?,?,?,?)").run(id, user.username, recordId || null, source, url.data.sourceUrl, ai.model, store.now());
      store.audit(user.username, 'AI_REQUEST', id, { model: ai.model, promptVersion: AI.PROMPT_VERSION, recordId: recordId || undefined, chars: source.length, sourceSha256: crypto.createHash('sha256').update(source).digest('hex'), registerShared: !!register });
      return id;
    });
    // เรียกโมเดลนอก transaction และไม่ให้คำขอ HTTP รอ (proxy มักตัดที่ 60 วินาที)
    aiJobs.set(id, runAi(user, id, source, register).finally(() => aiJobs.delete(id)));
    return { id };
  }
  const aiJobs = new Map();
  async function runAi(user, id, source, register) {
    let status = 'DONE', result = null, error = null, log;
    try {
      const out = await ai.draft(AI.buildPrompt(source, register));
      result = AI.verify(out.raw, source, register);
      log = { model: out.model, usage: out.usage, result };
    } catch (e) {
      const known = e instanceof AI.AiError, c = e.cause || e;
      console.error(`${store.now()} ${id} ${c.name}${c.status ? ` ${c.status}` : ''}`, known ? '' : e);
      status = 'FAILED'; error = known ? e.message : 'เกิดข้อผิดพลาดระหว่างวิเคราะห์ กรุณาลองใหม่'; log = { error };
    }
    try {
      store.tx(() => {
        store.q('UPDATE ai_drafts SET status=?, result=?, error=?, model=COALESCE(?, model), finished_at=? WHERE id=?').run(status, result && JSON.stringify(result), error, log.model || null, store.now(), id);
        store.audit(user.username, status === 'DONE' ? 'AI_RESULT' : 'AI_FAILED', id, log);
      });
    } catch (e) { console.error(`${id} บันทึกผล AI ไม่สำเร็จ`, e); }
  }
  function aiDraft(user, id) {
    requireRole(user, D.OVERSIGHT);
    const r = store.q('SELECT * FROM ai_drafts WHERE id = ?').get(id);
    if (!r) fail(404, 'ไม่พบร่าง');
    const target = r.target_id && store.record(r.target_id);
    return {
      id: r.id, by: r.username, status: r.status, error: r.error, model: r.model, createdAt: r.created_at, finishedAt: r.finished_at, source: r.source, sourceUrl: r.source_url, recordId: r.record_id,
      result: r.result && JSON.parse(r.result), target: target ? { id: target.id, version: target.version, data: target.data } : null,
      canAccept: r.status === 'DONE' && !r.record_id && r.username === user.username && D.SECOND_LINE.includes(user.role)
    };
  }
  const aiDrafts = user => {
    requireRole(user, D.SECOND_LINE);
    return store.q('SELECT id, status, created_at AS createdAt, record_id AS recordId, target_id AS targetId, result FROM ai_drafts WHERE username = ? ORDER BY created_at DESC, id DESC LIMIT 20').all(user.username)
      .map(({ result, ...r }) => ({ ...r, title: result ? JSON.parse(result).fields.title : null }));
  };
  /** ผู้ใช้รับร่างหลังแก้ไขแล้ว → RCM อยู่ในขั้นวิเคราะห์ และ obligation ที่เลือกเป็นร่าง "ต้องตรวจสอบ" เสมอ */
  function aiAccept(user, draftId, { data: input, obligations = [], version } = {}) {
    return store.tx(() => {
      const d = aiDraft(user, draftId);
      if (!d.canAccept) fail(d.recordId ? 409 : 403, d.recordId ? `ร่างนี้ใช้ไปแล้วที่ ${d.recordId}` : 'รับร่างนี้ไม่ได้');
      if (!Array.isArray(obligations) || !obligations.every(i => Number.isInteger(i) && d.result.obligations[i])) fail(422, 'รายการ Obligation ไม่ถูกต้อง');
      const { data, errors } = D.parseData('regchange', input);
      if (errors.length) fail(422, 'ข้อมูลไม่ถูกต้อง', errors);
      const old = d.target ? aiTarget(user, d.target.id).data : {};
      checkRefs(user, 'regchange', data, old);
      const made = [...new Set(obligations)].map(i => {
        const { quote, ...x } = d.result.obligations[i];
        const ob = D.parseData('obligation', { ...x, regulator: data.regulator, businessUnit: data.businessUnit, regulation: data.regulation, sourceVerified: 'NO' });
        if (ob.errors.length) fail(422, `Obligation “${x.title}” ไม่ถูกต้อง`, ob.errors);
        return insert(user, 'obligation', ob.data, { ai: { draftId, quote } });
      });
      data.obligationIds = [...(data.obligationIds || []), ...made];
      const s = d.result.fields, unchanged = Object.keys(s).filter(k => !D.empty(s[k]) && k !== 'obligationIds' && s[k] === data[k]);
      const mark = { ai: { draftId, unchanged } };
      let id = d.target && d.target.id;
      if (id) applyUpdate(user, id, { version, data }, mark); else id = insert(user, 'regchange', data, mark);
      store.q('UPDATE ai_drafts SET record_id = ?, unchanged = ? WHERE id = ?').run(id, JSON.stringify(unchanged), draftId);
      return { id, obligations: made };
    });
  }

  // ---------- KRI ----------
  const canMeasure = (user, rec) => rec.status === 'ACTIVE' && D.canMake({ ...user, role: user.role }, 'issue', rec.data); // ผู้ทำ issue ได้ = 2nd line หรือเจ้าของหน่วยงาน
  const periodOf = (freq, date) => (freq === 'MONTHLY' ? date.slice(0, 7) : `${date.slice(0, 4)}-Q${Math.ceil(Number(date.slice(5, 7)) / 3)}`);
  /** งวดล่าสุดที่สิ้นสุดแล้ว */
  function lastClosedPeriod(freq) {
    let d = clock(); const cur = periodOf(freq, d);
    while (periodOf(freq, d) === cur) d = D.addDays(d.slice(0, 8) + '01', -1);
    return periodOf(freq, d);
  }
  function measure(user, id, { period, value, commentary } = {}) {
    return store.tx(() => {
      const rec = getRecord(user, id);
      if (rec.type !== 'kri' || !canMeasure(user, rec)) fail(403, 'บันทึกผล KRI นี้ไม่ได้');
      const pattern = rec.data.frequency === 'MONTHLY' ? /^\d{4}-(0[1-9]|1[0-2])$/ : /^\d{4}-Q[1-4]$/;
      if (typeof period !== 'string' || !pattern.test(period)) fail(422, `งวดต้องอยู่ในรูปแบบ ${rec.data.frequency === 'MONTHLY' ? '2026-01' : '2026-Q1'}`);
      if (period > periodOf(rec.data.frequency, clock())) fail(422, 'บันทึกงวดในอนาคตไม่ได้');
      if (typeof value !== 'number' || !Number.isFinite(value)) fail(422, 'ค่าต้องเป็นตัวเลข');
      const color = D.rag(rec.data, value);
      const note = color === 'RED' ? need(commentary, 'KRI สีแดงต้องมีคำอธิบายสาเหตุและแนวทางแก้ไข') : (commentary ? cleanText(String(commentary)) : null);
      const old = store.q('SELECT value, commentary FROM measurements WHERE kri_id = ? AND period = ?').get(id, period);
      store.q('INSERT INTO measurements VALUES (?,?,?,?,?,?,?) ON CONFLICT(kri_id, period) DO UPDATE SET value=excluded.value, commentary=excluded.commentary, rag=excluded.rag, updated_by=excluded.updated_by, updated_at=excluded.updated_at')
        .run(id, period, value, note, color, user.username, store.now());
      store.audit(user.username, 'MEASURE', id, { period, value, rag: color, commentary: note, previous: old ? { ...old } : undefined });
      return { rag: color };
    });
  }

  // ---------- universe ----------
  function universe(user) {
    requireRole(user, D.OVERSIGHT);
    const saved = Object.fromEntries(store.q('SELECT * FROM universe').all().map(u => [u.code, u]));
    const recs = store.records();
    return CFG.REGULATORS.map(r => {
      const u = saved[r.code], n = t => recs.filter(x => x.type === t && x.status !== 'RETIRED' && x.data.regulator === r.code).length;
      return { code: r.code, th: r.th, applicable: u ? !!u.applicable : true, rationale: u ? u.rationale : '', risks: n('risk'), obligations: n('obligation'), changes: n('regchange') };
    });
  }
  function setUniverse(user, code, { applicable, rationale } = {}) {
    requireRole(user, D.SECOND_LINE);
    if (!CFG.REGULATORS.some(r => r.code === code) || typeof applicable !== 'boolean') fail(422, 'ข้อมูลไม่ถูกต้อง');
    const note = applicable ? cleanText(String(rationale || '')) : need(rationale, 'ต้องระบุเหตุผลที่ไม่เกี่ยวข้อง');
    store.tx(() => {
      store.q('INSERT INTO universe VALUES (?,?,?) ON CONFLICT(code) DO UPDATE SET applicable=excluded.applicable, rationale=excluded.rationale').run(code, applicable ? 1 : 0, note);
      store.audit(user.username, 'UNIVERSE_UPDATE', `UNIVERSE-${code}`, { applicable, rationale: note });
    });
    return {};
  }

  // ---------- ACP & Blue Book ----------
  const liveRisks = () => store.records('risk').filter(r => r.status !== 'RETIRED');
  const riskLevels = risks => Object.fromEntries(risks.map(r => { const a = Engine.assessRisk(D.toEngineRisk(r), CFG); return [r.id, a.complete ? a.residualLevel : null]; }));
  const sameLevels = (a = {}, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(b).every(k => a[k] === b[k]);
  const yearOf = y => { const n = Number(y); if (!Number.isInteger(n) || n < 2020 || n > 2100) fail(422, 'ปีไม่ถูกต้อง'); return n; };
  const defaultYear = () => { const y = store.acpYears(); return y.length ? y[0].year : Number(clock().slice(0, 4)) + 1; };

  function blueBook(year) {
    const acp = store.acp(year);
    const uni = Object.fromEntries(store.q('SELECT * FROM universe').all().map(u => [u.code, { applicable: !!u.applicable, rationale: u.rationale }]));
    const log = store.q('SELECT DISTINCT action FROM audit_log WHERE entity = ? OR seq = 1').all(`ACP-${year}`);
    return Engine.evaluateBlueBook({ risks: liveRisks().map(D.toEngineRisk), acp: acp ? { ...acp.data, year, status: acp.status } : null, universe: uni, auditLog: log }, clock(), CFG);
  }
  function submitBlockers(acp) {
    const risks = liveRisks(), out = [];
    const pending = risks.filter(r => r.status !== 'CONFIRMED');
    if (pending.length) out.push(`ความเสี่ยงที่ยังไม่ผ่านการสอบทาน: ${pending.map(r => r.id).join(', ')}`);
    if (!sameLevels(acp.data.riskLevels, riskLevels(risks))) out.push('ร่าง ACP ไม่ตรงกับทะเบียนความเสี่ยงปัจจุบัน — กรุณาสร้างร่างใหม่');
    blueBook(acp.year).results.filter(r => r.status === 'FAIL' && !['acpApproved', 'noOverdue'].includes(r.check)).forEach(r => out.push(`${r.id} ${r.area}: ไม่ผ่าน`));
    return out;
  }
  function getAcp(user, y) {
    if (user.role === 'ADMIN') fail(403, 'ไม่มีสิทธิ์');
    const year = y ? yearOf(y) : defaultYear(), acp = store.acp(year);
    const years = store.acpYears();
    if (!acp) return { year, years, status: null };
    let activities = acp.data.activities;
    if (user.role === 'RISK_OWNER') { const ids = new Set(visible(user, 'risk').map(r => r.id)); activities = activities.filter(a => !a.riskId || ids.has(a.riskId)); }
    return {
      year, years, status: acp.status, statusTh: ACP_STATES[acp.status], version: acp.version, approval: acp.data.approval, returned: acp.data.returned, activities,
      canEdit: D.SECOND_LINE.includes(user.role) && acp.status !== 'SUBMITTED',
      blockers: acp.status === 'DRAFT' && D.OVERSIGHT.includes(user.role) ? submitBlockers(acp) : [],
      canDecide: user.role === 'APPROVER' && acp.status === 'SUBMITTED' && !acp.makers.includes(user.username)
    };
  }
  function generateAcp(user, { year: y } = {}) {
    requireRole(user, D.SECOND_LINE);
    const year = yearOf(y);
    return store.tx(() => {
      const old = store.acp(year), risks = liveRisks();
      if (old && old.status !== 'DRAFT') fail(422, 'สร้างร่างใหม่ได้เฉพาะเมื่อ ACP อยู่ในสถานะร่าง');
      if (!risks.length) fail(422, 'ยังไม่มีความเสี่ยงในทะเบียน');
      const acp = Engine.generateACP(risks.map(D.toEngineRisk), year, CFG);
      // คงผู้รับผิดชอบ/สถานะ/หลักฐานที่บันทึกไว้แล้วของกิจกรรมเดียวกัน
      const key = a => (a.riskId ? [a.riskId, a.type, a.quarter] : [a.title, a.quarter]).join('|');
      const prev = new Map((old ? old.data.activities : []).map(a => [key(a), a]));
      acp.activities.forEach(a => { const p = prev.get(key(a)); if (p && p.touched) Object.assign(a, { owner: p.owner, status: p.status, evidence: p.evidence, touched: true }); });
      store.saveAcp(year, 'DRAFT', { activities: acp.activities, approval: null, riskLevels: riskLevels(risks) }, [...new Set([...(old ? old.makers : []), user.username])]);
      store.audit(user.username, 'ACP_GENERATED', `ACP-${year}`, { activities: acp.activities.length });
      return { year };
    });
  }
  const loadAcp = (y, version) => {
    const acp = store.acp(yearOf(y)); if (!acp) fail(404, 'ยังไม่มี ACP ของปีนี้');
    if (acp.version !== version) fail(409, CONFLICT);
    return acp;
  };
  function updateActivity(user, y, activityId, { version, owner, status, evidence } = {}) {
    requireRole(user, D.SECOND_LINE);
    return store.tx(() => {
      const acp = loadAcp(y, version), a = acp.data.activities.find(x => x.id === activityId);
      if (!a) fail(404, 'ไม่พบกิจกรรม');
      if (acp.status === 'SUBMITTED') fail(422, 'ACP อยู่ระหว่างรออนุมัติ');
      const before = { owner: a.owner, status: a.status, evidence: a.evidence };
      if (owner !== undefined && owner !== a.owner) {
        if (acp.status === 'APPROVED') fail(422, 'ACP อนุมัติแล้ว เปลี่ยนผู้รับผิดชอบไม่ได้');
        a.owner = need(owner, 'ต้องระบุผู้รับผิดชอบ');
      }
      if (evidence !== undefined) a.evidence = cleanText(String(evidence || ''));
      if (status !== undefined) {
        if (!['PLANNED', 'IN_PROGRESS', 'DONE', 'N/A'].includes(status)) fail(422, 'สถานะไม่ถูกต้อง');
        if (['DONE', 'N/A'].includes(status) && a.type !== 'NOTE' && !a.evidence) fail(422, 'ต้องระบุหลักฐาน/เหตุผลก่อนปิดกิจกรรม');
        a.status = status;
      }
      a.touched = true;
      const makers = acp.status === 'DRAFT' ? [...new Set([...acp.makers, user.username])] : acp.makers;
      store.saveAcp(acp.year, acp.status, acp.data, makers);
      store.audit(user.username, 'ACP_ACTIVITY', `ACP-${acp.year}`, { activity: a.id, before, after: { owner: a.owner, status: a.status, evidence: a.evidence } });
      return { version: acp.version + 1 };
    });
  }
  function acpTransition(user, y, { action, version, comment, approver, role, date, resolutionRef } = {}) {
    requireRole(user, action === 'submit' ? D.SECOND_LINE : ['APPROVER']);
    return store.tx(() => {
      const acp = loadAcp(y, version), entity = `ACP-${acp.year}`;
      if (action === 'submit') {
        if (acp.status !== 'DRAFT') fail(422, 'ส่งได้เฉพาะร่าง');
        const b = submitBlockers(acp); if (b.length) fail(422, 'ยังเสนออนุมัติไม่ได้', b);
        store.saveAcp(acp.year, 'SUBMITTED', { ...acp.data, returned: undefined }, [...new Set([...acp.makers, user.username])]);
        store.audit(user.username, 'ACP_SUBMITTED', entity);
        return {};
      }
      if (!['approve', 'return'].includes(action)) fail(422, 'ไม่รู้จักการดำเนินการ');
      if (acp.status !== 'SUBMITTED') fail(422, 'ACP ไม่ได้อยู่ในสถานะรออนุมัติ');
      if (acp.makers.includes(user.username)) fail(422, 'ผู้จัดทำอนุมัติรายการของตนเองไม่ได้ (maker–checker)');
      if (action === 'return') {
        const note = need(comment, 'กรุณาระบุเหตุผล');
        store.saveAcp(acp.year, 'DRAFT', { ...acp.data, returned: note }, acp.makers);
        store.audit(user.username, 'ACP_RETURNED', entity, { comment: note });
        return {};
      }
      const b = submitBlockers(acp); if (b.length) fail(422, 'ข้อมูลเปลี่ยนหลังส่งอนุมัติ กรุณาส่งกลับแก้ไข', b);
      const approval = { approver: need(approver, 'ต้องระบุผู้อนุมัติ'), role: need(role, 'ต้องระบุอำนาจอนุมัติ'), date, resolutionRef: need(resolutionRef, 'ต้องระบุเลขที่มติ'), recordedBy: user.username };
      if (!D.isDate(date) || date > clock()) fail(422, 'วันที่อนุมัติไม่ถูกต้อง');
      store.saveAcp(acp.year, 'APPROVED', { ...acp.data, approval }, []);
      store.audit(user.username, 'ACP_APPROVED', entity, approval);
      return {};
    });
  }
  /** ความเสี่ยงที่ยืนยันแล้วเปลี่ยนระดับ → ACP ปีปัจจุบัน/อนาคตต้องทบทวนและอนุมัติใหม่ */
  function reopenAcpIfStale(user) {
    const levels = riskLevels(liveRisks()), thisYear = Number(clock().slice(0, 4));
    store.acpYears().filter(a => a.year >= thisYear && a.status !== 'DRAFT').forEach(({ year }) => {
      const acp = store.acp(year);
      if (sameLevels(acp.data.riskLevels, levels)) return;
      store.saveAcp(year, 'DRAFT', { ...acp.data, approval: null, returned: 'ระดับความเสี่ยงในทะเบียนเปลี่ยน — ต้องสร้างร่างใหม่และอนุมัติอีกครั้ง' }, acp.makers);
      store.audit(user.username, 'ACP_REOPENED', `ACP-${year}`, { previousApproval: acp.data.approval });
    });
  }

  // ---------- dashboard / to-do / report ----------
  function todo(user) {
    const items = [], soon = D.addDays(clock(), 30);
    for (const r of visible(user)) {
      const def = TYPES[r.type], s = summary(r), dl = D.deadline(r), late = dl && dl.date < clock();
      const mine = D.canMake(user, r.type, r.data) && (user.role === 'RISK_OWNER' || r.makers.includes(user.username));
      const push = (kind, text) => items.push({ kind, text, ...s, date: dl ? dl.date : null, overdue: !!late });
      const checks = D.availableTransitions(user, r).filter(x => x.checker);
      if (checks.length && !checks[0].blocked.length) push('APPROVE', `รอท่านพิจารณา: ${s.statusTh}`);
      else if (dl && dl.date <= soon && D.canMake(user, r.type, r.data)) push('DEADLINE', `${late ? 'เกินกำหนด' : 'ใกล้ครบกำหนด'}: ${dl.what}`);
      else if (mine && def.flow.states[r.status].edit) push('WORK', `งานค้าง: ${s.statusTh}`);
      if (r.type === 'kri' && canMeasure(user, r)) {
        const p = lastClosedPeriod(r.data.frequency);
        if (p >= periodOf(r.data.frequency, new Date(Date.parse(r.created_at) + 7 * 3600e3).toISOString().slice(0, 10)) && !kriMeasures(r.id).some(m => m.period === p)) items.push({ kind: 'KRI', text: `ยังไม่บันทึกผล KRI งวด ${p}`, ...s, date: null, overdue: false });
      }
    }
    if (D.SECOND_LINE.includes(user.role)) store.acpYears().forEach(({ year, status }) => {
      const acp = store.acp(year), x = { id: `ACP-${year}`, type: 'acp', title: `Annual Compliance Program ${year}`, status, statusTh: ACP_STATES[status], date: null, overdue: false };
      if (status === 'SUBMITTED' && user.role === 'APPROVER' && !acp.makers.includes(user.username)) items.push({ kind: 'APPROVE', text: 'รอท่านพิจารณา: ACP', ...x });
      if (status === 'DRAFT') items.push({ kind: 'WORK', text: 'งานค้าง: ร่าง ACP', ...x });
      if (status === 'APPROVED') acp.data.activities.filter(a => a.dueDate && a.dueDate < clock() && !['DONE', 'N/A'].includes(a.status)).forEach(a => items.push({ kind: 'DEADLINE', text: 'เกินกำหนด: กิจกรรม ACP', ...x, title: a.title, date: a.dueDate, overdue: true }));
    });
    const order = { APPROVE: 0, DEADLINE: 1, KRI: 2, WORK: 3 };
    return items.sort((a, b) => b.overdue - a.overdue || order[a.kind] - order[b.kind] || String(a.date || '9').localeCompare(String(b.date || '9')));
  }
  const tally = (list, fn) => list.reduce((acc, x) => { const k = fn(x); acc[k] = (acc[k] || 0) + 1; return acc; }, {});
  function metrics(user) {
    const all = visible(user), of = t => all.filter(r => r.type === t), isOpen = r => TYPES[r.type].flow.states[r.status].open;
    const issues = of('issue').filter(isOpen), changes = of('regchange').filter(isOpen), obligations = of('obligation').filter(r => r.status !== 'RETIRED');
    const activeControls = new Set(store.records('control').filter(c => c.status === 'ACTIVE').map(c => c.id));
    const risks = of('risk').filter(r => r.status !== 'RETIRED'), engineRisks = risks.map(D.toEngineRisk);
    const horizon = D.addDays(clock(), 90);
    return {
      asOf: clock(),
      issues: { open: issues.length, bySeverity: tally(issues, r => r.data.severity), overdue: issues.filter(r => r.data.dueDate < clock()).length },
      regchange: {
        open: changes.length, overdue: changes.filter(r => r.data.effectiveDate < clock()).length,
        upcoming: changes.filter(r => r.data.effectiveDate >= clock() && r.data.effectiveDate <= horizon).sort((a, b) => a.data.effectiveDate.localeCompare(b.data.effectiveDate)).map(r => ({ ...summary(r), date: r.data.effectiveDate, regulator: r.data.regulator }))
      },
      obligations: { total: obligations.length, active: obligations.filter(r => r.status === 'ACTIVE').length, noControl: obligations.filter(r => !(r.data.controlIds || []).some(c => activeControls.has(c))).map(summary) },
      risks: { total: risks.length, unconfirmed: risks.filter(r => r.status !== 'CONFIRMED').length, byLevel: tally(engineRisks, r => Engine.assessRisk(r, CFG).residualLevel || 'INCOMPLETE'), heat: Engine.heatMap(engineRisks, 'residual', CFG) },
      kri: of('kri').filter(r => r.status === 'ACTIVE').map(r => { const m = kriMeasures(r.id).at(-1); return { ...summary(r), uom: r.data.uom, period: m && m.period, value: m && m.value, rag: m ? m.rag : null, commentary: m && m.commentary }; }),
      tests: tally(of('test'), r => r.status),
      overdue: all.map(r => ({ r, dl: D.deadline(r) })).filter(x => x.dl && x.dl.date < clock()).map(x => ({ ...summary(x.r), date: x.dl.date, what: x.dl.what })).sort((a, b) => a.date.localeCompare(b.date))
    };
  }
  function acpProgress(year) {
    const acp = store.acp(year); if (!acp) return null;
    const act = acp.data.activities.filter(a => a.type !== 'NOTE' && a.status !== 'N/A');
    return { year, status: acp.status, statusTh: ACP_STATES[acp.status], total: act.length, done: act.filter(a => a.status === 'DONE').length, overdue: act.filter(a => a.dueDate < clock() && a.status !== 'DONE').length };
  }
  function dashboard(user) {
    if (user.role === 'ADMIN') return { todo: [], metrics: null };
    const oversight = D.OVERSIGHT.includes(user.role), year = defaultYear();
    return { todo: todo(user), metrics: metrics(user), acp: oversight ? acpProgress(year) : null, blueBook: oversight ? { year, ...blueBook(year).summary } : null };
  }
  function report(user, from, to) {
    requireRole(user, D.OVERSIGHT);
    if (!D.isDate(from) || !D.isDate(to) || from > to) fail(422, 'ช่วงวันที่ไม่ถูกต้อง');
    const bound = d => new Date(Date.parse(d + 'T00:00:00+07:00')).toISOString(); // audit เก็บ UTC, รายงานใช้เวลาไทย
    const rows = store.q("SELECT entity, action, detail FROM audit_log WHERE ts >= ? AND ts < ? AND action IN ('CREATE','TRANSITION') ORDER BY seq").all(bound(from), bound(D.addDays(to, 1)));
    const moved = (type, status) => [...new Set(rows.filter(r => r.action === 'TRANSITION' && JSON.parse(r.detail).to === status && r.entity.startsWith(TYPES[type].prefix + '-')).map(r => r.entity))].map(id => summary(store.record(id)));
    const made = type => rows.filter(r => r.action === 'CREATE' && r.entity.startsWith(TYPES[type].prefix + '-')).map(r => summary(store.record(r.entity)));
    const year = Number(to.slice(0, 4));
    return {
      from, to, preparedBy: user.display, metrics: metrics(user), acp: acpProgress(year), blueBook: { year, ...blueBook(year).summary },
      period: { changesNew: made('regchange'), changesClosed: moved('regchange', 'CLOSED'), issuesNew: made('issue'), issuesClosed: moved('issue', 'CLOSED'), testsCompleted: moved('test', 'COMPLETED') }
    };
  }

  // ---------- export / import / audit ----------
  function exportCsv(user, type) {
    if (!Object.hasOwn(TYPES, type)) fail(404, 'ไม่รู้จักประเภทข้อมูล');
    if (user.role === 'ADMIN') fail(403, 'ไม่มีสิทธิ์');
    const def = TYPES[type], rows = visible(user, type);
    const cell = v => { let s = v == null ? '' : Array.isArray(v) ? v.join(' ') : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; }; // กัน CSV formula injection
    const show = (fd, v) => (fd.type === 'select' && v != null ? (fd.options.find(x => x.v === v) || { th: v }).th : v);
    const lines = [['รหัส', 'สถานะ', ...def.fields.map(x => x.label)].map(cell).join(',')];
    rows.forEach(r => lines.push([r.id, def.flow.states[r.status].th, ...def.fields.map(fd => show(fd, r.data[fd.key]))].map(cell).join(',')));
    store.tx(() => store.audit(user.username, 'EXPORT', type, { rows: rows.length }));
    return '\ufeff' + lines.join('\r\n');
  }
  /** นำเข้าไฟล์ JSON จากแอป CRA แบบ standalone — เข้าเป็น "ร่าง" เสมอ ต้องผ่านการสอบทานใหม่ */
  function importCra(user, body) {
    requireRole(user, D.SECOND_LINE);
    if (!body || !Array.isArray(body.risks) || !body.risks.length || body.risks.length > 2000) fail(422, 'ไฟล์ไม่ถูกต้อง: ไม่พบรายการ risks');
    const parsed = body.risks.map(r => ({ src: r && r.id, ...D.parseData('risk', r && typeof r === 'object' ? D.fromEngineRisk(r) : null) }));
    const errors = parsed.flatMap(p => p.errors.map(e => `${p.src}: ${e}`));
    if (errors.length) fail(422, 'นำเข้าไม่สำเร็จ ไม่มีรายการใดถูกบันทึก', errors.slice(0, 50));
    return store.tx(() => ({ ids: parsed.map(p => insert(user, 'risk', p.data, { importedFrom: String(p.src).slice(0, 50) })) }));
  }
  function auditList(user, { entity, before } = {}) {
    requireRole(user, D.OVERSIGHT);
    return store.q('SELECT seq, ts, username, action, entity, detail, hash FROM audit_log WHERE (? IS NULL OR entity = ? OR username = ?) AND seq < ? ORDER BY seq DESC LIMIT 200')
      .all(entity || null, entity || null, entity || null, Number(before) || Number.MAX_SAFE_INTEGER).map(r => ({ ...r, detail: JSON.parse(r.detail) }));
  }

  // ---------- users ----------
  function checkUserFields({ display, role, unit }) {
    if (!Object.hasOwn(D.ROLES, role)) fail(422, 'บทบาทไม่ถูกต้อง');
    if (role === 'RISK_OWNER' && !(unit && String(unit).trim())) fail(422, 'Risk Owner ต้องระบุหน่วยงาน');
    return { display: need(display, 'ต้องระบุชื่อที่แสดง/ตำแหน่ง'), role, unit: unit ? cleanText(String(unit)) : null };
  }
  async function createUser(user, body = {}) {
    requireRole(user, ['ADMIN']);
    if (typeof body.username !== 'string' || !/^[a-z0-9._-]{3,40}$/.test(body.username)) fail(422, 'ชื่อผู้ใช้ต้องเป็น a-z 0-9 . _ - ยาว 3–40 ตัว');
    const x = checkUserFields(body), password = randomPassword(), hash = await hashPassword(password);
    store.tx(() => {
      if (store.q('SELECT 1 FROM users WHERE username = ?').get(body.username)) fail(409, 'มีชื่อผู้ใช้นี้แล้ว');
      store.q('INSERT INTO users (username, display, role, unit, password) VALUES (?,?,?,?,?)').run(body.username, x.display, x.role, x.unit, hash);
      store.audit(user.username, 'USER_CREATE', `USER-${body.username}`, x);
    });
    return { temporaryPassword: password };
  }
  async function updateUser(user, username, body = {}) {
    requireRole(user, ['ADMIN']);
    if (username === user.username) fail(422, 'แก้ไขบัญชีของตนเองไม่ได้');
    const x = checkUserFields(body), active = body.active !== false, password = body.resetPassword ? randomPassword() : null;
    const hash = password && await hashPassword(password);
    store.tx(() => {
      const old = store.q('SELECT display, role, unit, active FROM users WHERE username = ?').get(username);
      if (!old) fail(404, 'ไม่พบผู้ใช้');
      store.q('UPDATE users SET display=?, role=?, unit=?, active=? WHERE username=?').run(x.display, x.role, x.unit, active ? 1 : 0, username);
      if (hash) store.q('UPDATE users SET password=?, must_change=1, failed=0, locked_until=0 WHERE username=?').run(hash, username);
      store.q('DELETE FROM sessions WHERE username = ?').run(username); // สิทธิ์ใหม่มีผลทันที
      store.audit(user.username, 'USER_UPDATE', `USER-${username}`, { before: { ...old, active: !!old.active }, after: { ...x, active }, passwordReset: !!hash });
    });
    return password ? { temporaryPassword: password } : {};
  }
  async function changePassword(user, { current, next } = {}) {
    const u = store.q('SELECT password FROM users WHERE username = ?').get(user.username);
    if (!await verifyPassword(String(current || '').slice(0, 200), u.password)) fail(422, 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
    const p = passwordProblem(next, user.username); if (p) fail(422, p);
    if (next === current) fail(422, 'รหัสผ่านใหม่ต้องต่างจากเดิม');
    const hash = await hashPassword(next);
    store.tx(() => {
      store.q('UPDATE users SET password=?, must_change=0 WHERE username=?').run(hash, user.username);
      store.q('DELETE FROM sessions WHERE username = ?').run(user.username);
      store.audit(user.username, 'PASSWORD_CHANGE', `USER-${user.username}`);
    });
    return {};
  }

  const unitNames = (recs = store.records()) => [...new Set([...store.q('SELECT DISTINCT unit FROM users WHERE unit IS NOT NULL').all().map(u => u.unit), ...recs.map(r => r.data.businessUnit)])].filter(Boolean).sort();
  function meta(user) {
    const units = unitNames(visible(user));
    return {
      user, ai: ai && D.SECOND_LINE.includes(user.role) ? { shareRegister: ai.shareRegister, maxSource: AI.MAX_SOURCE } : null, roles: D.ROLES, units, today: clock(), regulators: CFG.REGULATORS, riskLevels: CFG.RISK_LEVELS.map(({ level, th, min, max }) => ({ level, th, min, max })),
      types: Object.fromEntries(Object.entries(TYPES).map(([k, d]) => [k, { th: d.th, short: d.short, fields: d.fields, states: d.flow.states, canCreate: d.makers.includes(user.role) }]))
    };
  }
  return {
    meta, detail, create, update, transition, measure, universe, setUniverse, getAcp, generateAcp, updateActivity, acpTransition,
    list: (user, type) => { if (!Object.hasOwn(TYPES, type)) fail(404, 'ไม่รู้จักประเภทข้อมูล'); return visible(user, type).map(listItem); },
    blueBook: (user, y) => { requireRole(user, D.OVERSIGHT); const year = y ? yearOf(y) : defaultYear(); return { year, ...blueBook(year) }; },
    dashboard, report, exportCsv, importCra, auditList,
    auditVerify: user => { requireRole(user, D.OVERSIGHT); return store.verifyAudit(); },
    users: user => { requireRole(user, ['ADMIN']); return store.q('SELECT username, display, role, unit, active, must_change AS mustChange, locked_until > ? AS locked FROM users ORDER BY username').all(Date.now()); },
    createUser, updateUser, changePassword, aiStart, aiDraft, aiDrafts, aiAccept,
    /** รองานของร่างให้จบ (ใช้ในการทดสอบ) */
    aiSettled: id => aiJobs.get(id)
  };
}
module.exports = { createService, ApiError };
