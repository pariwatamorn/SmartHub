'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../app/outsourcing-agent.js');
const CFG = require('../app/outsourcing-config.js');

const noFactors = { serviceCritical: false, criticalIT: false, customerImpact: false, customerData: false, regulatoryFunction: false, hardToSubstitute: false, highValue: false };
const base = { recurring: true, bankFunction: true, exclusion: 'NONE', decisionAuthority: false, offshore: false, subOutsourcing: false, cloud: false, factors: noFactors };

test('exclusion → NOT_OUTSOURCING', () => {
  const r = A.classify({ ...base, title: 'ซื้อ license ซอฟต์แวร์สำนักงาน', functionType: 'OTHER', exclusion: 'GOODS_LICENSE' });
  assert.equal(r.category, 'NOT_OUTSOURCING');
  assert.equal(r.status, 'CLASSIFIED');
});

test('one-off service → NOT_OUTSOURCING', () => {
  const r = A.classify({ ...base, functionType: 'OTHER', recurring: false });
  assert.equal(r.category, 'NOT_OUTSOURCING');
});

test('credit approval decision → PROHIBITED and escalated', () => {
  const r = A.classify({ ...base, functionType: 'CREDIT_DECISION' });
  assert.equal(r.category, 'PROHIBITED');
  assert.equal(r.humanReview.escalate, true);
  assert.ok(r.controls[0].includes('ไม่ดำเนินการ'));
});

test('decision authority flag makes any function PROHIBITED', () => {
  const r = A.classify({ ...base, functionType: 'DATA_PROCESSING', decisionAuthority: true });
  assert.equal(r.category, 'PROHIBITED');
});

test('general support with no factors → NON_MATERIAL, HIGH confidence', () => {
  const r = A.classify({ ...base, title: 'จ้างทำความสะอาดอาคารสำนักงาน', functionType: 'GENERAL_SUPPORT' });
  assert.equal(r.category, 'NON_MATERIAL');
  assert.equal(r.confidence, 'HIGH');
  assert.equal(r.humanReview.required, true);
});

test('critical factor escalates support work to MATERIAL', () => {
  const r = A.classify({ ...base, functionType: 'NON_CORE_IT', factors: { ...noFactors, serviceCritical: true } });
  assert.equal(r.category, 'MATERIAL');
  assert.deepEqual(r.materiality.critical, ['serviceCritical']);
});

test('weighted score reaches threshold → MATERIAL', () => {
  const r = A.classify({ ...base, functionType: 'DATA_PROCESSING', factors: { ...noFactors, customerData: true, highValue: true } });
  assert.equal(r.materiality.score, 3);
  assert.equal(r.category, 'MATERIAL');
  assert.ok(r.overlays.some(o => o.id === 'PDPA'));
});

test('score below threshold → NON_MATERIAL', () => {
  const r = A.classify({ ...base, functionType: 'DATA_PROCESSING', factors: { ...noFactors, customerData: true } });
  assert.equal(r.category, 'NON_MATERIAL');
});

test('material + offshore → MATERIAL_APPROVAL with cross-border overlay', () => {
  const r = A.classify({ ...base, functionType: 'CORE_IT', cloud: true, offshore: true, factors: { ...noFactors, criticalIT: true, customerData: true } });
  assert.equal(r.category, 'MATERIAL_APPROVAL');
  const ids = r.overlays.map(o => o.id);
  ['PDPA', 'PDPA_XB', 'IT_RISK', 'CLOUD', 'CII'].forEach(id => assert.ok(ids.includes(id), id));
  assert.equal(r.humanReview.escalate, true);
});

test('material + sub-outsourcing → MATERIAL_APPROVAL', () => {
  const r = A.classify({ ...base, functionType: 'CUSTOMER_FACING', subOutsourcing: true });
  assert.equal(r.category, 'MATERIAL_APPROVAL');
});

test('missing answers → NEEDS_INFO, conservative provisional result and follow-up questions', () => {
  const r = A.classify({ title: 'จ้างบริษัทภายนอกทำ data entry ใบสมัครลูกค้า' });
  assert.equal(r.status, 'NEEDS_INFO');
  assert.equal(r.provisional, true);
  assert.equal(r.functionType, 'DATA_PROCESSING');
  assert.equal(r.functionTypeInferred, true);
  assert.equal(r.category, 'MATERIAL_APPROVAL'); // unknowns resolved conservatively
  assert.equal(r.confidence, 'LOW');
  const keys = r.followUpQuestions.map(q => q.key);
  ['recurring', 'bankFunction', 'offshore', 'factor:serviceCritical'].forEach(k => assert.ok(keys.includes(k), k));
  r.followUpQuestions.forEach(q => assert.ok(q.question));
});

test('keyword suggestion is word-bounded for English keywords', () => {
  const s = A.suggestFunctionType('maintenance of printers');
  assert.ok(!s.some(x => x.code === 'ANALYTICS_AI'), 'ai must not match inside "maintenance"');
  assert.equal(s[0].code, 'NON_CORE_IT');
  assert.equal(A.suggestFunctionType('outsource call center และทวงถามหนี้')[0].code, 'CUSTOMER_FACING');
});

test('debt collection and AML overlays from description', () => {
  const r = A.classify({ ...base, title: 'บริษัทติดตามทวงถามหนี้บัตรเครดิต', functionType: 'CUSTOMER_FACING' });
  assert.ok(r.overlays.some(o => o.id === 'DEBT_COLLECTION'));
  assert.ok(r.overlays.some(o => o.id === 'MARKET_CONDUCT'));
  const k = A.classify({ ...base, functionType: 'KYC_CDD' });
  assert.ok(k.overlays.some(o => o.id === 'AML'));
});

test('PII in description is masked and warned', () => {
  const r = A.classify({ ...base, functionType: 'OTHER', title: 'ทดสอบ', description: 'ติดต่อ 1-2345-67890-12-3 โทร 081-234-5678 อีเมล a.b@example.com' });
  assert.ok(r.piiWarning);
  assert.ok(!/\d{4}-\d{5}/.test(r.description));
  assert.ok(!r.description.includes('@example.com'));
  assert.ok(r.description.includes('[ปิดบัง:'));
});

test('every reference is unverified template (no fabricated certainty)', () => {
  Object.values(CFG.REFERENCES).forEach(ref => {
    assert.equal(ref.verified, false);
    assert.ok(ref.number.includes(CFG.VERIFY), ref.title);
  });
});

test('exclusion conflicting with core function is flagged for escalation', () => {
  const r = A.classify({ ...base, functionType: 'CORE_BANKING_OPS', exclusion: 'MARKET_INFRA' });
  assert.equal(r.category, 'NOT_OUTSOURCING');
  assert.equal(r.humanReview.escalate, true);
});

test('human review: confirm, override requires reason, cannot confirm provisional', () => {
  const r = A.classify({ ...base, functionType: 'GENERAL_SUPPORT' });
  const c = A.review(r, { reviewer: 'DBR Analyst', decision: 'CONFIRM' });
  assert.equal(c.review.finalCategory, 'NON_MATERIAL');
  assert.throws(() => A.review(r, { reviewer: 'DBR', decision: 'OVERRIDE', finalCategory: 'MATERIAL', reason: 'สั้น' }));
  const o = A.review(r, { reviewer: 'DBR', decision: 'OVERRIDE', finalCategory: 'MATERIAL', reason: 'ผู้ให้บริการเข้าถึงพื้นที่เก็บเงินสด' });
  assert.equal(o.review.finalCategory, 'MATERIAL');
  assert.equal(o.review.agentCategory, 'NON_MATERIAL');
  assert.throws(() => A.review(r, { decision: 'CONFIRM' }));
  const p = A.classify({ title: 'x' });
  assert.throws(() => A.review(p, { reviewer: 'DBR', decision: 'CONFIRM' }));
});

test('CSV export guards against formula injection', () => {
  const r = A.classify({ ...base, functionType: 'GENERAL_SUPPORT', title: '=HYPERLINK("x")' });
  const csv = A.toCSV([r]);
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));
});
