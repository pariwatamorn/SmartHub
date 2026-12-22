/* ข้อมูลสมมติสำหรับสาธิต/อบรม — ผ่าน service จริงทุกขั้น จึงได้ audit trail และ maker–checker ครบ */
'use strict';
const { createService } = require('./service.js');
const { hashPassword, randomPassword } = require('./auth.js');
const D = require('./domain.js');
const SAMPLE = require('../app/sample-data.js');

const USERS = [
  ['admin', 'ผู้ดูแลระบบ (สาธิต)', 'ADMIN', null],
  ['compliance', 'เจ้าหน้าที่ DBR (สาธิต)', 'COMPLIANCE', null],
  ['head', 'Head of Compliance (สาธิต)', 'APPROVER', null],
  ['branch', 'ผู้จัดการความเสี่ยง (สาธิต)', 'RISK_OWNER', 'สายงานลูกค้าบุคคล'],
  ['audit', 'ผู้ตรวจสอบภายใน (สาธิต)', 'AUDITOR', null]
];
async function seed(store, log = () => {}) {
  if (store.q('SELECT 1 FROM users').get() || store.q('SELECT 1 FROM records').get()) throw new Error('ฐานข้อมูลมีข้อมูลอยู่แล้ว — ใช้ SMARTHUB_DB ชี้ไปยังไฟล์ใหม่สำหรับสาธิต');
  const password = randomPassword(), hash = await hashPassword(password);
  store.tx(() => USERS.forEach(([u, display, role, unit]) => {
    store.q('INSERT INTO users (username, display, role, unit, password, must_change) VALUES (?,?,?,?,?,0)').run(u, display, role, unit, hash);
    store.audit('system', 'USER_CREATE', `USER-${u}`, { role, unit, via: 'seed-demo' });
  }));
  const S = createService(store), who = Object.fromEntries(USERS.map(([username, display, role, unit]) => [username, { username, display, role, unit }]));
  const mk = who.compliance, ck = who.head, day = n => D.addDays(D.today(), n);
  const go = (user, id, action, comment) => S.transition(user, id, { action, version: store.record(id).version, comment });
  const lib = (type, data, activate = true) => { const { id } = S.create(mk, type, data); if (activate) { go(mk, id, 'submit'); go(ck, id, 'approve'); } return id; };
  const REF = ' (ตัวอย่าง — ต้องตรวจสอบเลขที่)';

  const polAml = lib('policy', { title: 'นโยบาย AML/CFT (ตัวอย่าง)', businessUnit: 'ฝ่าย AML Compliance', level: 'POLICY', docVersion: '1.0', approvedBy: 'คณะกรรมการธนาคาร', effectiveDate: day(-340), nextReviewDate: day(20) });
  const polPdpa = lib('policy', { title: 'ระเบียบการคุ้มครองข้อมูลส่วนบุคคล (ตัวอย่าง)', businessUnit: 'DPO Office', level: 'PROCEDURE', docVersion: '2.1', approvedBy: 'คณะกรรมการกำกับความเสี่ยง', effectiveDate: day(-200), nextReviewDate: day(165) });
  const ctScreen = lib('control', { title: 'Sanction / PEP screening ก่อนเปิดบัญชี', businessUnit: 'สายงานลูกค้าบุคคล', owner: 'ผู้อำนวยการฝ่ายปฏิบัติการสาขา', nature: 'PREVENTIVE', mode: 'AUTOMATED', frequency: 'ทุกธุรกรรม', description: 'ระบบตรวจชื่อกับฐานข้อมูลก่อนอนุมัติเปิดบัญชี', evidence: 'Screening log ในระบบเปิดบัญชี' });
  const ctPrivacy = lib('control', { title: 'Privacy review ใน release gate', businessUnit: 'สายงาน Digital Banking', owner: 'ผู้อำนวยการฝ่าย Digital Product', nature: 'PREVENTIVE', mode: 'MANUAL', frequency: 'ทุก release', description: 'ตรวจ checklist ด้านข้อมูลส่วนบุคคลก่อนขึ้นระบบ', evidence: 'แบบฟอร์ม release gate' });
  const obCdd = lib('obligation', { title: 'จัดให้ลูกค้าแสดงตนและตรวจสอบเพื่อทราบข้อเท็จจริง (CDD)', regulator: 'AMLO', businessUnit: 'สายงานลูกค้าบุคคล', regulation: 'กฎหมายป้องกันและปราบปรามการฟอกเงิน' + REF, kind: 'MUST', frequency: 'ONGOING', requirement: 'ข้อความตัวอย่าง: ดำเนินการ CDD ตามระดับความเสี่ยงของลูกค้า', sourceVerified: 'YES', policyIds: [polAml], controlIds: [ctScreen] });
  const obNotice = lib('obligation', { title: 'แจ้งวัตถุประสงค์การเก็บรวบรวมข้อมูลส่วนบุคคล', regulator: 'DPA', businessUnit: 'สายงาน Digital Banking', regulation: 'พ.ร.บ.คุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562' + REF, kind: 'MUST', frequency: 'ONGOING', requirement: 'ข้อความตัวอย่าง: แจ้ง Privacy Notice ก่อนหรือขณะเก็บข้อมูล', sourceVerified: 'YES', policyIds: [polPdpa], controlIds: [ctPrivacy] });
  lib('obligation', { title: 'รายงานเหตุภัยคุกคามทางไซเบอร์', regulator: 'NCSA', businessUnit: 'สายงาน IT Security', regulation: 'พ.ร.บ.การรักษาความมั่นคงปลอดภัยไซเบอร์ พ.ศ. 2562' + REF, kind: 'REPORT', frequency: 'EVENT', requirement: 'ข้อความตัวอย่าง: รายงานเหตุภายในเวลาที่กำหนด', sourceVerified: 'NO' }, false);

  const { ids } = S.importCra(mk, { risks: SAMPLE.risks });
  ids.forEach((id, i) => {
    if (i === 0 || i === 1) S.update(mk, id, { version: store.record(id).version, data: i ? { obligationIds: [obNotice], controlIds: [ctPrivacy] } : { obligationIds: [obCdd], controlIds: [ctScreen] } });
    go(mk, id, 'submit'); if (i !== 7) go(ck, id, 'approve');
  });
  Object.entries(SAMPLE.universe).filter(([, u]) => !u.applicable).forEach(([code, u]) => S.setUniverse(mk, code, u));

  const rc = (data, steps) => { const { id } = S.create(mk, 'regchange', { regulation: 'ร่าง/ประกาศตัวอย่าง (ต้องตรวจสอบ)', ...data }); if (steps > 0) go(mk, id, 'submit'); if (steps > 1) go(ck, id, 'approve'); return id; };
  rc({ title: 'แนวปฏิบัติการบริหารความเสี่ยงการใช้ AI (ตัวอย่าง)', regulator: 'BOT', businessUnit: 'DBR', effectiveDate: day(45), summary: 'ข้อมูลสมมติ: หลักการกำกับการใช้ AI ในสถาบันการเงิน', applicable: 'YES', impactLevel: 'HIGH', impactAnalysis: 'ต้องจัดทำ AI inventory และกำหนด human oversight', actionRequired: 'ทบทวนนโยบาย AI และ model risk', obligationIds: [] }, 2);
  rc({ title: 'ปรับปรุงหลักเกณฑ์การแจ้งเหตุละเมิดข้อมูล (ตัวอย่าง)', regulator: 'DPA', businessUnit: 'DPO Office', effectiveDate: day(75), summary: 'ข้อมูลสมมติ', applicable: 'YES', impactLevel: 'MEDIUM', impactAnalysis: 'กระทบขั้นตอนแจ้งเหตุ', actionRequired: 'ปรับ playbook', obligationIds: [obNotice] }, 1);
  rc({ title: 'แก้ไขเพิ่มเติมหลักเกณฑ์ CDD (ตัวอย่าง)', regulator: 'AMLO', businessUnit: 'ฝ่าย AML Compliance', effectiveDate: day(-5), summary: 'ข้อมูลสมมติ' }, 0);

  const isCdd = S.create(who.branch, 'issue', { title: 'เอกสาร EDD ไม่ครบ 3 จาก 50 ตัวอย่าง', regulator: 'AMLO', source: 'TESTING', severity: 'HIGH', identifiedDate: day(-70), owner: 'ผู้อำนวยการฝ่ายปฏิบัติการสาขา', description: 'ข้อมูลสมมติ: ขาดเอกสารแหล่งที่มาของเงิน', rootCause: 'ระบบไม่บังคับกรอก', correctiveAction: 'เก็บเอกสารเพิ่มเติม', preventiveAction: 'บังคับกรอกในระบบ', riskIds: [ids[0]] }).id;
  go(who.branch, isCdd, 'start');
  const isPriv = S.create(mk, 'issue', { title: 'Privacy Notice บางหน้าจอไม่เป็นฉบับล่าสุด', regulator: 'DPA', businessUnit: 'สายงาน Digital Banking', source: 'SELF', severity: 'MEDIUM', identifiedDate: day(-20), owner: 'ฝ่าย Digital Product', description: 'ข้อมูลสมมติ', rootCause: 'ไม่มีจุดควบคุมเวอร์ชัน', correctiveAction: 'ปรับหน้าจอ', preventiveAction: 'เพิ่มใน release checklist', closureEvidence: 'ภาพหน้าจอหลังแก้ไข (ตัวอย่าง)', riskIds: [ids[1]] }).id;
  go(mk, isPriv, 'start'); go(mk, isPriv, 'submit');
  const wp = S.create(mk, 'test', { title: 'ทดสอบ EDD ลูกค้าความเสี่ยงสูง', businessUnit: 'สายงานลูกค้าบุคคล', riskIds: [ids[0]], obligationIds: [obCdd], controlIds: [ctScreen], objective: 'ยืนยันความครบถ้วนของ EDD', procedure: 'สุ่มตัวอย่างแฟ้มและเทียบ checklist', period: 'ไตรมาสล่าสุด', dueDate: day(10), population: 1200, sampleSize: 50, exceptions: 3, conclusion: 'NEEDS_IMPROVEMENT', result: 'พบเอกสารไม่ครบ 3 ราย', evidence: 'แฟ้ม WP (ตัวอย่าง)', issueIds: [isCdd] }).id;
  go(mk, wp, 'start'); go(mk, wp, 'submit');

  const months = [3, 2, 1].map(n => { const t = D.today().split('-').map(Number), m = new Date(Date.UTC(t[0], t[1] - 1 - n, 1)); return m.toISOString().slice(0, 7); });
  const kri = (data, values, note) => { const id = lib('kri', { frequency: 'MONTHLY', definition: 'ข้อมูลสมมติ', ...data }); values.forEach((value, i) => S.measure(mk, id, { period: months[i], value, commentary: note })); };
  kri({ title: 'สัดส่วน EDD ที่ล่าช้า', businessUnit: 'สายงานลูกค้าบุคคล', uom: '%', direction: 'LOWER', green: 2, amber: 5, riskIds: [ids[0]] }, [3, 4.5, 6.2], 'ตัวอย่าง: ปริมาณบัญชีเปิดใหม่สูงกว่าแผน กำลังเพิ่มอัตรากำลังชั่วคราว');
  kri({ title: 'คำขอใช้สิทธิเจ้าของข้อมูลที่ตอบทันกำหนด', businessUnit: 'DPO Office', uom: '%', direction: 'HIGHER', green: 98, amber: 95, riskIds: [ids[1]] }, [97, 98, 99]);
  kri({ title: 'รายงานต่อหน่วยงานกำกับที่ส่งล่าช้า', businessUnit: 'สายงานปฏิบัติการ', uom: 'ฉบับ', direction: 'LOWER', green: 0, amber: 1 }, [0, 0, 1]);
  S.generateAcp(mk, { year: Number(D.today().slice(0, 4)) + 1 });

  log(`สร้างข้อมูลสาธิตแล้ว (ข้อมูลสมมติทั้งหมด)\nผู้ใช้: ${USERS.map(u => u[0]).join(', ')}\nรหัสผ่านร่วม (เฉพาะสาธิต): ${password}`);
  return { password, ids };
}
module.exports = { seed };
