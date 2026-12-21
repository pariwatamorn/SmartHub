'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../app/outsourcing-agent.js');
const CFG = require('../app/outsourcing-config.js');

const noFactors = { riskImpact: false, customerServiceImpact: false, criticalIT: false, customerData: false, regulatoryFunction: false, hardToSubstitute: false, highValue: false };
const base = {
  partnerType: 'OUTSOURCING', exclusion: 'NONE', strategicFunction: 'NONE', decisionFramework: false,
  providerType: 'THIRD_PARTY', offshore: false, subOutsourcing: false, cloud: false, factors: noFactors
};

test('exclusion or non-partner → NOT_BUSINESS_PARTNER', () => {
  assert.equal(A.classify({ ...base, title: 'ซื้อ license ซอฟต์แวร์', exclusion: 'GOODS_LICENSE' }).category, 'NOT_BUSINESS_PARTNER');
  assert.equal(A.classify({ ...base, title: 'x', partnerType: 'NONE' }).category, 'NOT_BUSINESS_PARTNER');
});

test('strategic function by third party without decision framework → STRATEGIC_RETAIN (ข้อ 5.2.1)', () => {
  const r = A.classify({ ...base, title: 'จ้างบริษัทภายนอกอนุมัติเปิดบัญชี', strategicFunction: 'DP_OPEN' });
  assert.equal(r.category, 'STRATEGIC_RETAIN');
  assert.equal(r.status, 'CLASSIFIED');
  assert.equal(r.humanReview.escalate, true);
  assert.ok(r.controls[0].includes('ธนาคารต้องดำเนินการเอง'));
});

test('strategic function by intra-group company → STRATEGIC_BOT_APPROVAL (ข้อ 5.3.1(2))', () => {
  const r = A.classify({ ...base, title: 'บริษัทในกลุ่มทำ portfolio management', strategicFunction: 'RM_PORTFOLIO', providerType: 'INTRA_GROUP' });
  assert.equal(r.category, 'STRATEGIC_BOT_APPROVAL');
  assert.match(r.clause, /5\.3\.1\(2\)/);
});

test('strategic function under bank decision framework → STRATEGIC_FRAMEWORK (FAQ 9)', () => {
  const r = A.classify({ ...base, title: 'loan review ตามกรอบของธนาคาร', strategicFunction: 'CR_REVIEW', decisionFramework: true });
  assert.equal(r.category, 'STRATEGIC_FRAMEWORK');
  assert.ok(r.controls.some(c => c.includes('FAQ ข้อ 9')));
});

test('credit analysis under framework: formula based OK, non-formula needs BOT approval (FAQ 9)', () => {
  const f = A.classify({ ...base, title: 'สินเชื่อบุคคล', strategicFunction: 'CR_APPROVAL', decisionFramework: true, formulaBased: true });
  assert.equal(f.category, 'STRATEGIC_FRAMEWORK');
  const n = A.classify({ ...base, title: 'สินเชื่อธุรกิจ', strategicFunction: 'CR_ANALYSIS', decisionFramework: true, formulaBased: false });
  assert.equal(n.category, 'STRATEGIC_BOT_APPROVAL');
  const u = A.classify({ ...base, title: 'สินเชื่อ', strategicFunction: 'CR_ANALYSIS', decisionFramework: true });
  assert.equal(u.status, 'NEEDS_INFO');
  assert.ok(u.followUpQuestions.some(q => q.key === 'formulaBased'));
});

test('debt restructuring under framework is not subject to the formula-based rule', () => {
  const r = A.classify({ ...base, title: 'แก้ไขหนี้', strategicFunction: 'CR_RESTRUCTURE', decisionFramework: true });
  assert.equal(r.category, 'STRATEGIC_FRAMEWORK');
});

test('compliance support carve-out is non-strategic (เอกสารแนบ 1 เชิงอรรถ 3)', () => {
  const r = A.classify({ ...base, title: 'จ้าง mystery shopping', strategicFunction: 'CARVE_OUT' });
  assert.equal(r.category, 'NON_STRATEGIC');
  assert.ok(r.trace.some(t => t.includes('เชิงอรรถ 3')));
});

test('non-strategic, no materiality → NON_STRATEGIC, HIGH confidence, no BOT report', () => {
  const r = A.classify({ ...base, title: 'จ้างทำความสะอาดอาคาร', functionType: 'GENERAL_SUPPORT' });
  assert.equal(r.category, 'NON_STRATEGIC');
  assert.equal(r.confidence, 'HIGH');
  assert.equal(r.reportToBOT, false);
  assert.equal(r.humanReview.required, true);
});

test('FAQ 19 test makes work material and reportable (ข้อ 5.4)', () => {
  const r = A.classify({ ...base, title: 'call center', functionType: 'CUSTOMER_FACING', factors: { ...noFactors, customerServiceImpact: true } });
  assert.equal(r.category, 'NON_STRATEGIC_MATERIAL');
  assert.equal(r.reportToBOT, true);
  assert.ok(r.controls.some(c => c.includes('Data Acquisition')));
  assert.ok(r.overlays.some(o => o.id === 'BCM'));
});

test('internal weighted score reaches threshold → material', () => {
  const r = A.classify({ ...base, title: 'data entry', functionType: 'DATA_PROCESSING', factors: { ...noFactors, customerData: true, highValue: true } });
  assert.equal(r.materiality.score, 3);
  assert.equal(r.category, 'NON_STRATEGIC_MATERIAL');
  assert.ok(r.overlays.some(o => o.id === 'PDPA'));
  assert.ok(r.overlays.some(o => o.id === 'IT_RISK'), 'access to customer data → IT Risk (FAQ 20)');
});

test('offshore non-strategic work is allowed without BOT approval but adds country-risk overlay', () => {
  const r = A.classify({ ...base, title: 'cloud hosting', functionType: 'IT', cloud: true, offshore: true, factors: { ...noFactors, customerData: true } });
  assert.equal(r.category, 'NON_STRATEGIC');
  const ids = r.overlays.map(o => o.id);
  ['OFFSHORE', 'PDPA', 'PDPA_XB', 'IT_RISK'].forEach(id => assert.ok(ids.includes(id), id));
});

test('banking agent is always reported to BOT', () => {
  const r = A.classify({ ...base, title: 'ตัวแทนรับถอนเงิน', partnerType: 'BANKING_AGENT' });
  assert.equal(r.reportToBOT, true);
  assert.ok(r.overlays.some(o => o.id === 'BANKING_AGENT'));
});

test('missing answers → NEEDS_INFO with conservative provisional result', () => {
  const r = A.classify({ title: 'จ้างบริษัทภายนอกอนุมัติสินเชื่อรายย่อย' });
  assert.equal(r.status, 'NEEDS_INFO');
  assert.equal(r.provisional, true);
  assert.equal(r.category, 'STRATEGIC_RETAIN');
  assert.equal(r.confidence, 'LOW');
  const keys = r.followUpQuestions.map(q => q.key);
  ['partnerType', 'exclusion', 'strategicFunction', 'decisionFramework', 'providerType'].forEach(k => assert.ok(keys.includes(k), k));
  assert.ok(r.strategicSuggestions.some(s => s.code === 'CR_APPROVAL'));
  r.followUpQuestions.forEach(q => assert.ok(q.question));
});

test('offshore/subcontract unknown does not block classification', () => {
  const r = A.classify({ ...base, title: 'รปภ.', functionType: 'GENERAL_SUPPORT', offshore: null, subOutsourcing: null });
  assert.equal(r.status, 'CLASSIFIED');
  assert.deepEqual(r.optionalQuestions.map(q => q.key), ['offshore', 'subOutsourcing']);
});

test('keyword suggestion is word-bounded for English keywords', () => {
  const s = A.suggestFunctionType('maintenance of printers');
  assert.ok(!s.some(x => x.code === 'ANALYTICS_AI'), 'ai must not match inside "maintenance"');
  assert.equal(s[0].code, 'IT');
  assert.equal(A.suggestFunctionType('outsource call center และทวงถามหนี้')[0].code, 'CUSTOMER_FACING');
});

test('debt collection and AML overlays', () => {
  const r = A.classify({ ...base, title: 'บริษัทติดตามทวงถามหนี้บัตรเครดิต', functionType: 'CUSTOMER_FACING' });
  assert.ok(r.overlays.some(o => o.id === 'DEBT_COLLECTION'));
  assert.ok(r.overlays.some(o => o.id === 'MARKET_CONDUCT'));
  const k = A.classify({ ...base, title: 'ตรวจ KYC', strategicFunction: 'DP_KYC', decisionFramework: true });
  assert.ok(k.overlays.some(o => o.id === 'AML'));
});

test('PII in description is masked and warned', () => {
  const r = A.classify({ ...base, title: 'ทดสอบ', description: 'ติดต่อ 1-2345-67890-12-3 โทร 081-234-5678 อีเมล a.b@example.com' });
  assert.ok(r.piiWarning);
  assert.ok(!/\d{4}-\d{5}/.test(r.description));
  assert.ok(!r.description.includes('@example.com'));
  assert.ok(r.description.includes('[ปิดบัง:'));
});

test('references: verified ones cite an official source; others are flagged ต้องตรวจสอบ', () => {
  Object.entries(CFG.REFERENCES).forEach(([k, ref]) => {
    assert.ok(['TEXT', 'INDEX', 'NONE'].includes(ref.verification), k);
    if (ref.verification === 'TEXT') assert.match(ref.source, /^https:\/\/www\.bot\.or\.th\//, k);
    else assert.ok(ref.number.includes(CFG.VERIFY), k);
  });
  assert.equal(CFG.REFERENCES.SNS_16_2563.verification, 'TEXT');
  assert.match(CFG.REFERENCES.SNS_16_2563.number, /16\/2563/);
});

test('every category carries a clause reference', () => {
  Object.values(CFG.CATEGORIES).forEach(c => assert.ok(c.clause && c.reference, c.code));
});

test('exclusion conflicting with strategic function is flagged for escalation', () => {
  const r = A.classify({ ...base, title: 'x', strategicFunction: 'DP_OPEN', exclusion: 'MARKET_INFRA' });
  assert.equal(r.category, 'NOT_BUSINESS_PARTNER');
  assert.equal(r.humanReview.escalate, true);
});

test('human review: confirm, override requires reason, cannot confirm provisional', () => {
  const r = A.classify({ ...base, title: 'รปภ.', functionType: 'GENERAL_SUPPORT' });
  const c = A.review(r, { reviewer: 'DBR Analyst', decision: 'CONFIRM' });
  assert.equal(c.review.finalCategory, 'NON_STRATEGIC');
  assert.throws(() => A.review(r, { reviewer: 'DBR', decision: 'OVERRIDE', finalCategory: 'NON_STRATEGIC_MATERIAL', reason: 'สั้น' }));
  const o = A.review(r, { reviewer: 'DBR', decision: 'OVERRIDE', finalCategory: 'NON_STRATEGIC_MATERIAL', reason: 'ผู้ให้บริการเข้าถึงพื้นที่เก็บเงินสด' });
  assert.equal(o.review.finalCategory, 'NON_STRATEGIC_MATERIAL');
  assert.equal(o.review.agentCategory, 'NON_STRATEGIC');
  assert.throws(() => A.review(r, { decision: 'CONFIRM' }));
  const p = A.classify({ title: 'x' });
  assert.throws(() => A.review(p, { reviewer: 'DBR', decision: 'CONFIRM' }));
});

test('CSV export guards against formula injection', () => {
  const r = A.classify({ ...base, functionType: 'GENERAL_SUPPORT', title: '=HYPERLINK("x")' });
  const csv = A.toCSV([r]);
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));
});
