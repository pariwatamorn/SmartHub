/*
 * Domain model — ชนิดข้อมูล ฟิลด์ workflow และสิทธิ์ (pure, ไม่มี I/O)
 * UI สร้างฟอร์มจาก definition ชุดนี้ผ่าน /api/meta จึงแก้ไขที่นี่ที่เดียว
 *
 * ค่า SLA และเกณฑ์ทั้งหมดเป็น "ค่าเสนอ" ต้องได้รับอนุมัติจากผู้มีอำนาจก่อนใช้จริง
 */
'use strict';
const CFG = require('../app/config.js');
const Engine = require('../app/engine.js');

const ROLES = {
  RISK_OWNER: 'เจ้าของความเสี่ยง (1st line)',
  COMPLIANCE: 'Compliance / DBR (2nd line)',
  APPROVER: 'ผู้อนุมัติ (Head of Compliance)',
  AUDITOR: 'ผู้ตรวจสอบ (3rd line, อ่านอย่างเดียว)',
  ADMIN: 'ผู้ดูแลระบบ (จัดการผู้ใช้เท่านั้น)'
};
const SECOND_LINE = ['COMPLIANCE', 'APPROVER'];
const OVERSIGHT = [...SECOND_LINE, 'AUDITOR'];

// ค่าเสนอเดียวกับ compliance-program/ (Parameters → Issue SLA)
const ISSUE_SLA_DAYS = { CRITICAL: 30, HIGH: 60, MEDIUM: 90, LOW: 180 };

const o = (v, th) => ({ v, th });
const SEVERITY = [o('CRITICAL', 'วิกฤต'), o('HIGH', 'สูง'), o('MEDIUM', 'ปานกลาง'), o('LOW', 'ต่ำ')];
const YESNO = [o('YES', 'เกี่ยวข้อง'), o('NO', 'ไม่เกี่ยวข้อง')];
const SCORE = list => list.map(l => ({ v: l.score, th: `${l.score} — ${l.label}`, guide: l.guide }));
const CONTROL_SCORE = [o(1, '1 — ไม่มี/ไม่ได้ผล'), o(2, '2 — มีบางส่วน'), o(3, '3 — ครบถ้วน/ได้ผล')];

const f = {
  title: { key: 'title', label: 'ชื่อเรื่อง', type: 'text', required: true, wide: true },
  regulator: { key: 'regulator', label: 'หน่วยงานกำกับ', type: 'select', required: true, options: CFG.REGULATORS.map(r => o(r.code, `${r.code} — ${r.th}`)) },
  unit: { key: 'businessUnit', label: 'หน่วยงานเจ้าของเรื่อง', type: 'unit', required: true },
  regulation: { key: 'regulation', label: 'กฎเกณฑ์อ้างอิง (ชื่อ + เลขที่)', type: 'text', required: true, wide: true, hint: 'ไม่แน่ใจเลขที่ ให้ระบุ "(ต้องตรวจสอบ)" ห้ามเดา' }
};
const t = (key, label, x = {}) => ({ key, label, type: 'text', ...x });
const area = (key, label, x = {}) => ({ key, label, type: 'textarea', wide: true, ...x });
const date = (key, label, x = {}) => ({ key, label, type: 'date', ...x });
const sel = (key, label, options, x = {}) => ({ key, label, type: 'select', options, ...x });
const refs = (key, label, refType, x = {}) => ({ key, label, type: 'refs', refType, wide: true, ...x });

/*
 * Workflow: states[รหัส] = { th, edit: แก้ไขได้, open: ยังนับเป็นงานค้าง }
 * transitions: checker=true → ผู้กดต้องไม่ใช่ผู้จัดทำ (four-eyes) ; comment=true → ต้องระบุเหตุผล
 * reset=true → จบรอบการอนุมัติ ล้างรายชื่อผู้จัดทำ
 */
const libraryFlow = (submitRequires = []) => ({
  initial: 'DRAFT',
  states: {
    DRAFT: { th: 'ร่าง', edit: true, open: true },
    PENDING_APPROVAL: { th: 'รออนุมัติ', open: true },
    ACTIVE: { th: 'ใช้งาน' },
    PENDING_RETIREMENT: { th: 'รออนุมัติยกเลิก', open: true },
    RETIRED: { th: 'ยกเลิกแล้ว' }
  },
  transitions: [
    { action: 'submit', th: 'ส่งอนุมัติ', from: 'DRAFT', to: 'PENDING_APPROVAL', requires: submitRequires },
    { action: 'approve', th: 'อนุมัติ', from: 'PENDING_APPROVAL', to: 'ACTIVE', checker: true, reset: true },
    { action: 'return', th: 'ส่งกลับแก้ไข', from: 'PENDING_APPROVAL', to: 'DRAFT', checker: true, comment: true },
    { action: 'revise', th: 'เปิดแก้ไข', from: 'ACTIVE', to: 'DRAFT', comment: true },
    { action: 'retire', th: 'ขอยกเลิก', from: 'ACTIVE', to: 'PENDING_RETIREMENT', comment: true },
    { action: 'approveRetire', th: 'อนุมัติยกเลิก', from: 'PENDING_RETIREMENT', to: 'RETIRED', checker: true, reset: true },
    { action: 'rejectRetire', th: 'ไม่อนุมัติยกเลิก', from: 'PENDING_RETIREMENT', to: 'ACTIVE', checker: true, comment: true, reset: true }
  ]
});

const TYPES = {
  regchange: {
    th: 'การเปลี่ยนแปลงกฎเกณฑ์', short: 'RCM', prefix: 'RC', makers: SECOND_LINE, checkers: ['APPROVER'],
    fields: [
      f.title, f.regulator, f.unit, f.regulation,
      date('issuedDate', 'วันที่ประกาศ'), date('effectiveDate', 'วันที่มีผลบังคับใช้', { required: true }),
      { key: 'sourceUrl', label: 'ลิงก์แหล่งทางการ', type: 'url', wide: true },
      area('summary', 'สาระสำคัญ', { required: true }),
      sel('applicable', 'เกี่ยวข้องกับธนาคาร', YESNO),
      sel('impactLevel', 'ระดับผลกระทบ', SEVERITY),
      area('impactAnalysis', 'ผลการวิเคราะห์ผลกระทบ / เหตุผลที่ไม่เกี่ยวข้อง'),
      area('actionRequired', 'สิ่งที่ต้องดำเนินการ'),
      area('implementationEvidence', 'หลักฐานการดำเนินการ (เลขที่หนังสือเวียน/ลิงก์เอกสาร)', { editIn: ['IMPLEMENTING'] }),
      refs('obligationIds', 'Obligation ที่เกิดขึ้น/ได้รับผลกระทบ', 'obligation', { editIn: ['ASSESSING', 'IMPLEMENTING'] })
    ],
    flow: {
      initial: 'ASSESSING',
      states: {
        ASSESSING: { th: 'วิเคราะห์ผลกระทบ', edit: true, open: true },
        PENDING_APPROVAL: { th: 'รออนุมัติผลวิเคราะห์', open: true },
        IMPLEMENTING: { th: 'ดำเนินการ', edit: true, open: true },
        PENDING_CLOSURE: { th: 'รออนุมัติปิด', open: true },
        CLOSED: { th: 'ปิดแล้ว' },
        NOT_APPLICABLE: { th: 'ไม่เกี่ยวข้อง' }
      },
      transitions: [
        { action: 'submit', th: 'ส่งผลวิเคราะห์', from: 'ASSESSING', to: 'PENDING_APPROVAL', requires: ['applicable', 'impactAnalysis'] },
        { action: 'approve', th: 'อนุมัติผลวิเคราะห์', from: 'PENDING_APPROVAL', to: d => (d.applicable === 'NO' ? 'NOT_APPLICABLE' : 'IMPLEMENTING'), checker: true, reset: true },
        { action: 'return', th: 'ส่งกลับแก้ไข', from: 'PENDING_APPROVAL', to: 'ASSESSING', checker: true, comment: true },
        { action: 'submitClosure', th: 'ขอปิดเรื่อง', from: 'IMPLEMENTING', to: 'PENDING_CLOSURE', requires: ['implementationEvidence'] },
        { action: 'close', th: 'อนุมัติปิดเรื่อง', from: 'PENDING_CLOSURE', to: 'CLOSED', checker: true, reset: true },
        { action: 'returnClosure', th: 'ส่งกลับดำเนินการ', from: 'PENDING_CLOSURE', to: 'IMPLEMENTING', checker: true, comment: true },
        { action: 'reopen', th: 'เปิดเรื่องใหม่', from: ['CLOSED', 'NOT_APPLICABLE'], to: 'ASSESSING', comment: true }
      ]
    },
    guard(action, d) {
      if (action === 'submit' && d.applicable === 'YES') return missing(d, this, ['impactLevel', 'actionRequired']);
      return [];
    }
  },

  obligation: {
    th: 'ทะเบียน Obligation', short: 'Obligation', prefix: 'OB', makers: SECOND_LINE, checkers: ['APPROVER'],
    fields: [
      f.title, f.regulator, f.unit, f.regulation,
      t('clause', 'มาตรา/ข้อ'),
      sel('kind', 'ลักษณะข้อกำหนด', [o('MUST', 'ต้องปฏิบัติ'), o('MUST_NOT', 'ห้ามปฏิบัติ'), o('REPORT', 'รายงาน/นำส่ง')], { required: true }),
      sel('frequency', 'ความถี่', [o('ONGOING', 'ต่อเนื่อง'), o('MONTHLY', 'รายเดือน'), o('QUARTERLY', 'รายไตรมาส'), o('ANNUAL', 'รายปี'), o('EVENT', 'เมื่อเกิดเหตุการณ์')]),
      area('requirement', 'ข้อกำหนด', { required: true }),
      sel('sourceVerified', 'เทียบกับฉบับทางการแล้ว', [o('YES', 'ตรวจแล้ว'), o('NO', 'ต้องตรวจสอบ')], { required: true }),
      refs('policyIds', 'นโยบาย/ระเบียบที่รองรับ', 'policy'),
      refs('controlIds', 'การควบคุมที่รองรับ', 'control')
    ],
    flow: libraryFlow(),
    guard(action, d) {
      return action === 'submit' && d.sourceVerified !== 'YES' ? ['ต้องเทียบกับกฎเกณฑ์ฉบับทางการก่อนส่งอนุมัติ'] : [];
    }
  },

  policy: {
    th: 'นโยบายและระเบียบ', short: 'นโยบาย', prefix: 'PL', makers: SECOND_LINE, checkers: ['APPROVER'],
    fields: [
      f.title, f.unit,
      sel('level', 'ระดับเอกสาร', [o('POLICY', 'นโยบาย'), o('PROCEDURE', 'ระเบียบ/วิธีปฏิบัติ'), o('CIRCULAR', 'หนังสือเวียน')], { required: true }),
      t('docNo', 'เลขที่เอกสาร'), t('docVersion', 'ฉบับที่', { required: true }),
      t('approvedBy', 'ผู้มีอำนาจอนุมัติเอกสาร'),
      date('effectiveDate', 'วันที่มีผล'), date('nextReviewDate', 'กำหนดทบทวนครั้งถัดไป', { required: true }),
      { key: 'documentUrl', label: 'ลิงก์เอกสารต้นฉบับ', type: 'url', wide: true },
      area('scope', 'ขอบเขต/สาระสำคัญ')
    ],
    flow: libraryFlow(['approvedBy', 'effectiveDate'])
  },

  control: {
    th: 'ทะเบียนการควบคุม', short: 'การควบคุม', prefix: 'CT', makers: ['RISK_OWNER', ...SECOND_LINE], checkers: SECOND_LINE,
    fields: [
      f.title, f.unit, t('owner', 'ผู้รับผิดชอบ (ตำแหน่ง)', { required: true }),
      sel('nature', 'ลักษณะ', [o('PREVENTIVE', 'ป้องกัน'), o('DETECTIVE', 'ตรวจจับ'), o('CORRECTIVE', 'แก้ไข')], { required: true }),
      sel('mode', 'วิธีดำเนินการ', [o('AUTOMATED', 'อัตโนมัติ'), o('SEMI', 'กึ่งอัตโนมัติ'), o('MANUAL', 'Manual')], { required: true }),
      t('frequency', 'ความถี่'),
      area('description', 'วิธีการควบคุม', { required: true }),
      area('evidence', 'หลักฐานการควบคุม (ตำแหน่งจัดเก็บ)')
    ],
    flow: libraryFlow(['evidence'])
  },

  risk: {
    th: 'ประเมินความเสี่ยง (CRA)', short: 'ความเสี่ยง', prefix: 'CR', restricted: true, makers: ['RISK_OWNER', ...SECOND_LINE], checkers: SECOND_LINE,
    fields: [
      f.title, f.regulator, f.unit, f.regulation,
      t('riskOwner', 'Risk Owner (ตำแหน่ง)', { required: true }), t('complianceReviewer', 'Compliance Reviewer'),
      sel('likelihood', 'Likelihood', SCORE(CFG.LIKELIHOOD), { num: true }),
      area('likelihoodRationale', 'เหตุผล/หลักฐาน Likelihood'),
      ...CFG.IMPACT_DIMENSIONS.map(d => sel(`impact_${d.key}`, `Impact — ${d.label}`, SCORE(CFG.IMPACT), { num: true })),
      area('impactRationale', 'เหตุผล/หลักฐาน Impact'),
      sel('controlDesign', 'Control Design', CONTROL_SCORE, { num: true }), sel('controlOperating', 'Control Operating', CONTROL_SCORE, { num: true }),
      area('controlRationale', 'เหตุผลการให้คะแนนการควบคุม'),
      date('lastAssessed', 'วันที่ประเมิน'), date('lastTested', 'วันที่ทดสอบล่าสุด'),
      area('planDescription', 'แผนแก้ไข (บังคับเมื่อ Residual สูง/สูงมาก)'),
      t('planOwner', 'ผู้รับผิดชอบแผน'), date('planDueDate', 'กำหนดเสร็จของแผน'),
      sel('planStatus', 'สถานะแผน', [o('OPEN', 'ดำเนินการ'), o('DONE', 'เสร็จ')]),
      refs('obligationIds', 'Obligation ที่เกี่ยวข้อง', 'obligation'),
      refs('controlIds', 'การควบคุม', 'control')
    ],
    flow: {
      initial: 'DRAFT',
      states: {
        DRAFT: { th: 'กำลังประเมิน', edit: true, open: true },
        IN_REVIEW: { th: 'รอสอบทาน', open: true },
        CONFIRMED: { th: 'ยืนยันแล้ว' },
        PENDING_RETIREMENT: { th: 'รออนุมัติยกเลิก', open: true },
        RETIRED: { th: 'ยกเลิกแล้ว' }
      },
      transitions: [
        { action: 'submit', th: 'ส่งสอบทาน', from: 'DRAFT', to: 'IN_REVIEW', requires: ['complianceReviewer', 'likelihood', 'likelihoodRationale', ...CFG.IMPACT_DIMENSIONS.map(d => `impact_${d.key}`), 'impactRationale', 'controlDesign', 'controlOperating', 'controlRationale', 'lastAssessed'] },
        { action: 'approve', th: 'ยืนยันผลประเมิน', from: 'IN_REVIEW', to: 'CONFIRMED', checker: true, reset: true },
        { action: 'return', th: 'ส่งกลับ (challenge)', from: 'IN_REVIEW', to: 'DRAFT', checker: true, comment: true },
        { action: 'revise', th: 'ประเมินใหม่', from: 'CONFIRMED', to: 'DRAFT', comment: true },
        { action: 'retire', th: 'ขอยกเลิก', from: 'CONFIRMED', to: 'PENDING_RETIREMENT', comment: true },
        { action: 'approveRetire', th: 'อนุมัติยกเลิก', from: 'PENDING_RETIREMENT', to: 'RETIRED', checker: true, reset: true },
        { action: 'rejectRetire', th: 'ไม่อนุมัติยกเลิก', from: 'PENDING_RETIREMENT', to: 'CONFIRMED', checker: true, comment: true, reset: true }
      ]
    },
    guard(action, d) {
      if (action !== 'submit') return [];
      const a = Engine.assessRisk(toEngineRisk({ id: '', data: d }), CFG);
      const rule = a.complete && CFG.ACP_RULES[a.residualLevel];
      return rule && rule.actionPlanRequired ? missing(d, this, ['planDescription', 'planOwner', 'planDueDate']) : [];
    }
  },

  test: {
    th: 'การทดสอบ (Work Paper)', short: 'Work paper', prefix: 'WP', restricted: true, makers: SECOND_LINE, checkers: ['APPROVER'],
    fields: [
      f.title, f.unit, refs('riskIds', 'ความเสี่ยงที่ทดสอบ', 'risk'), refs('obligationIds', 'Obligation ที่ทดสอบ', 'obligation'), refs('controlIds', 'การควบคุมที่ทดสอบ', 'control'),
      area('objective', 'วัตถุประสงค์', { required: true }), area('procedure', 'วิธีทดสอบ', { required: true }),
      t('period', 'ช่วงข้อมูลที่ทดสอบ'), date('dueDate', 'กำหนดเสร็จ', { required: true }),
      { key: 'population', label: 'จำนวนประชากร', type: 'number' }, { key: 'sampleSize', label: 'จำนวนตัวอย่าง', type: 'number' }, { key: 'exceptions', label: 'จำนวนข้อยกเว้น', type: 'number' },
      sel('conclusion', 'ผลทดสอบ', [o('SATISFACTORY', 'น่าพอใจ'), o('NEEDS_IMPROVEMENT', 'ต้องปรับปรุง'), o('UNSATISFACTORY', 'ไม่น่าพอใจ')]),
      area('result', 'สรุปผลและข้อค้นพบ'), area('evidence', 'หลักฐาน (ตำแหน่งจัดเก็บ)'),
      refs('issueIds', 'Issue ที่เปิดจากการทดสอบ', 'issue')
    ],
    flow: {
      initial: 'PLANNED',
      states: {
        PLANNED: { th: 'วางแผน', edit: true, open: true }, FIELDWORK: { th: 'กำลังทดสอบ', edit: true, open: true },
        PENDING_REVIEW: { th: 'รอสอบทาน', open: true }, COMPLETED: { th: 'เสร็จสิ้น' }
      },
      transitions: [
        { action: 'start', th: 'เริ่มทดสอบ', from: 'PLANNED', to: 'FIELDWORK' },
        { action: 'submit', th: 'ส่งสอบทาน', from: 'FIELDWORK', to: 'PENDING_REVIEW', requires: ['period', 'sampleSize', 'exceptions', 'conclusion', 'result', 'evidence'] },
        { action: 'approve', th: 'รับรองผล', from: 'PENDING_REVIEW', to: 'COMPLETED', checker: true, reset: true },
        { action: 'return', th: 'ส่งกลับแก้ไข', from: 'PENDING_REVIEW', to: 'FIELDWORK', checker: true, comment: true }
      ]
    },
    guard(action, d) {
      if (action !== 'submit') return [];
      const e = [];
      if (d.exceptions > d.sampleSize) e.push('จำนวนข้อยกเว้นมากกว่าจำนวนตัวอย่าง');
      if (d.population != null && d.sampleSize > d.population) e.push('จำนวนตัวอย่างมากกว่าประชากร');
      if (d.conclusion !== 'SATISFACTORY' && !(d.issueIds || []).length) e.push('ผลทดสอบไม่น่าพอใจ/ต้องปรับปรุง ต้องเชื่อมโยง Issue อย่างน้อย 1 รายการ');
      return e;
    }
  },

  issue: {
    th: 'Issue และ CAPA', short: 'Issue', prefix: 'IS', restricted: true, makers: ['RISK_OWNER', ...SECOND_LINE], checkers: SECOND_LINE,
    fields: [
      f.title, f.regulator, f.unit,
      sel('source', 'แหล่งที่มา', [o('TESTING', 'Compliance testing'), o('AUDIT', 'ตรวจสอบภายใน'), o('REGULATOR', 'หน่วยงานกำกับ'), o('SELF', 'หน่วยงานรายงานเอง'), o('COMPLAINT', 'เรื่องร้องเรียน'), o('KRI', 'KRI')], { required: true }),
      sel('severity', 'ความรุนแรง', SEVERITY, { required: true, secondLineAfterStart: true, hint: `SLA ที่เสนอ: วิกฤต ${ISSUE_SLA_DAYS.CRITICAL} · สูง ${ISSUE_SLA_DAYS.HIGH} · ปานกลาง ${ISSUE_SLA_DAYS.MEDIUM} · ต่ำ ${ISSUE_SLA_DAYS.LOW} วัน` }),
      date('identifiedDate', 'วันที่พบ', { required: true, secondLineAfterStart: true }),
      date('dueDate', 'กำหนดเสร็จ', { secondLineAfterStart: true, hint: 'เว้นว่าง = คำนวณจาก SLA; หลังเริ่มแก้ไข Compliance เท่านั้นที่เปลี่ยนได้' }),
      t('owner', 'ผู้รับผิดชอบ (ตำแหน่ง)', { required: true }),
      area('description', 'รายละเอียดประเด็น (ห้ามใส่ข้อมูลลูกค้า)', { required: true }),
      area('rootCause', 'สาเหตุที่แท้จริง (Root cause)'), area('correctiveAction', 'การแก้ไข (Corrective)'), area('preventiveAction', 'การป้องกันเกิดซ้ำ (Preventive)'),
      area('closureEvidence', 'หลักฐานการแก้ไข (ตำแหน่งจัดเก็บ)'),
      refs('riskIds', 'ความเสี่ยงที่เกี่ยวข้อง', 'risk'), refs('obligationIds', 'Obligation ที่เกี่ยวข้อง', 'obligation')
    ],
    flow: {
      initial: 'OPEN',
      states: {
        OPEN: { th: 'เปิด', edit: true, open: true }, IN_PROGRESS: { th: 'กำลังแก้ไข', edit: true, open: true },
        PENDING_VERIFICATION: { th: 'รอยืนยันผล', open: true }, CLOSED: { th: 'ปิดแล้ว' }
      },
      transitions: [
        { action: 'start', th: 'เริ่มแก้ไข', from: 'OPEN', to: 'IN_PROGRESS', requires: ['rootCause', 'correctiveAction', 'preventiveAction', 'dueDate'] },
        { action: 'submit', th: 'ส่งยืนยันผล', from: 'IN_PROGRESS', to: 'PENDING_VERIFICATION', requires: ['closureEvidence'] },
        { action: 'close', th: 'ยืนยันและปิด', from: 'PENDING_VERIFICATION', to: 'CLOSED', checker: true, reset: true },
        { action: 'return', th: 'ส่งกลับแก้ไข', from: 'PENDING_VERIFICATION', to: 'IN_PROGRESS', checker: true, comment: true },
        { action: 'reopen', th: 'เปิดใหม่', from: 'CLOSED', to: 'IN_PROGRESS', comment: true }
      ]
    },
    derive(d) { if (!d.dueDate && d.identifiedDate && ISSUE_SLA_DAYS[d.severity]) d.dueDate = addDays(d.identifiedDate, ISSUE_SLA_DAYS[d.severity]); }
  },

  kri: {
    th: 'Key Risk Indicators', short: 'KRI', prefix: 'KR', makers: SECOND_LINE, checkers: ['APPROVER'],
    fields: [
      f.title, f.unit, t('uom', 'หน่วยวัด', { required: true }),
      sel('direction', 'ทิศทางที่ดี', [o('LOWER', 'ยิ่งต่ำยิ่งดี'), o('HIGHER', 'ยิ่งสูงยิ่งดี')], { required: true }),
      { key: 'green', label: 'เกณฑ์เขียว (ถึงค่านี้)', type: 'number', required: true }, { key: 'amber', label: 'เกณฑ์เหลือง (เลยค่านี้เป็นแดง)', type: 'number', required: true },
      sel('frequency', 'ความถี่วัดผล', [o('MONTHLY', 'รายเดือน'), o('QUARTERLY', 'รายไตรมาส')], { required: true }),
      area('definition', 'นิยามและแหล่งข้อมูล', { required: true }), refs('riskIds', 'ความเสี่ยงที่ติดตาม', 'risk')
    ],
    flow: libraryFlow(),
    guard(action, d) {
      if (action !== 'submit') return [];
      const ok = d.direction === 'LOWER' ? d.green <= d.amber : d.green >= d.amber;
      return ok ? [] : ['ลำดับเกณฑ์เขียว/เหลืองขัดกับทิศทางที่ดี'];
    }
  }
};

// ---------- helpers ----------
const empty = v => v == null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'string' && !v.trim());
function missing(d, def, keys) {
  return keys.filter(k => empty(d[k])).map(k => `ต้องระบุ ${def.fields.find(x => x.key === k).label}`);
}
function isDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === s;
}
function addDays(s, n) { return new Date(Date.parse(s + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
/** วันที่ปัจจุบันตามเวลาประเทศไทย */
const BANGKOK_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' });
function today() { return BANGKOK_DATE.format(new Date()); }

/** ตรวจรูปแบบเลขบัตรประชาชน (checksum) และเลขบัตรชำระเงิน (Luhn) — data minimization ตาม PDPA */
function containsPersonalId(text) {
  for (const m of String(text).matchAll(/(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g)) {
    const s = m[0].replace(/\D/g, '');
    if (s.length === 13) {
      let sum = 0;
      for (let i = 0; i < 12; i++) sum += Number(s[i]) * (13 - i);
      if ((11 - (sum % 11)) % 10 === Number(s[12])) return true;
    }
    if (s.length >= 15) {
      const sum = [...s].reverse().reduce((a, c, i) => { let n = Number(c); if (i % 2) { n *= 2; if (n > 9) n -= 9; } return a + n; }, 0);
      if (sum % 10 === 0) return true;
    }
  }
  return false;
}

/** แปลงและตรวจข้อมูลขาเข้า: รับเฉพาะฟิลด์ที่นิยามไว้ คืน { data, errors } */
function parseData(type, input, { partial = false } = {}) {
  const def = TYPES[type], data = {}, errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { data, errors: ['รูปแบบข้อมูลไม่ถูกต้อง'] };
  for (const fd of def.fields) {
    let v = input[fd.key];
    if (v === undefined) { if (fd.required && !partial) errors.push(`ต้องระบุ ${fd.label}`); continue; }
    if (empty(v)) { data[fd.key] = fd.type === 'refs' ? [] : null; if (fd.required) errors.push(`ต้องระบุ ${fd.label}`); continue; }
    const bad = m => errors.push(`${fd.label}: ${m}`);
    if (fd.type === 'refs') {
      if (!Array.isArray(v) || v.length > 200 || !v.every(x => typeof x === 'string')) { bad('รูปแบบไม่ถูกต้อง'); continue; }
      v = [...new Set(v)];
    } else if (fd.type === 'number') {
      v = Number(v); if (!Number.isFinite(v) || v < 0) { bad('ต้องเป็นตัวเลขไม่ติดลบ'); continue; }
    } else if (fd.type === 'select') {
      if (fd.num) v = Number(v);
      if (!fd.options.some(x => x.v === v)) { bad('ค่าไม่อยู่ในตัวเลือก'); continue; }
    } else {
      if (typeof v !== 'string') { bad('ต้องเป็นข้อความ'); continue; }
      v = v.trim();
      if (v.length > (fd.type === 'textarea' ? 10000 : 500)) { bad('ข้อความยาวเกินกำหนด'); continue; }
      if (fd.type === 'date' && !isDate(v)) { bad('วันที่ไม่ถูกต้อง'); continue; }
      if (fd.type === 'url' && !/^https:\/\/[^\s]+$/.test(v)) { bad('ต้องเป็นลิงก์ https://'); continue; }
      if (containsPersonalId(v)) { bad('พบเลขที่เข้าข่ายเลขบัตรประชาชน/เลขบัตรชำระเงิน — กรุณาลบออก (PDPA: data minimization)'); continue; }
    }
    data[fd.key] = v;
  }
  return { data, errors };
}

// ---------- permissions ----------
const inUnit = (user, data) => !!user.unit && user.unit === data.businessUnit;
function canRead(user, type, data) {
  if (OVERSIGHT.includes(user.role)) return true;
  if (user.role !== 'RISK_OWNER') return false;
  return !TYPES[type].restricted || inUnit(user, data);
}
function canMake(user, type, data) {
  if (!TYPES[type].makers.includes(user.role)) return false;
  return user.role !== 'RISK_OWNER' || inUnit(user, data);
}
/** ฟิลด์ที่ผู้ใช้แก้ไขได้ในสถานะปัจจุบัน */
function editableFields(user, rec) {
  const def = TYPES[rec.type];
  if (!def.flow.states[rec.status].edit || !canMake(user, rec.type, rec.data)) return [];
  return def.fields.filter(fd => {
    if (rec.type === 'regchange' && rec.status === 'IMPLEMENTING') return !!(fd.editIn && fd.editIn.includes('IMPLEMENTING')); // ผลวิเคราะห์ที่อนุมัติแล้วแก้ไม่ได้
    if (fd.editIn && !fd.editIn.includes(rec.status)) return false;
    if (fd.secondLineAfterStart && rec.status !== def.flow.initial && !SECOND_LINE.includes(user.role)) return false;
    if (fd.key === 'businessUnit' && user.role === 'RISK_OWNER') return false;
    return true;
  }).map(fd => fd.key);
}
/** transition ที่ทำได้ พร้อมเหตุผลเมื่อทำไม่ได้ (blocked) */
function availableTransitions(user, rec) {
  const def = TYPES[rec.type];
  return def.flow.transitions.filter(tr => [].concat(tr.from).includes(rec.status)).flatMap(tr => {
    if (tr.checker) {
      if (!def.checkers.includes(user.role)) return [];
      const own = rec.makers.includes(user.username);
      return [{ ...tr, blocked: own ? ['ผู้จัดทำอนุมัติรายการของตนเองไม่ได้ (maker–checker)'] : [] }];
    }
    if (!canMake(user, rec.type, rec.data)) return [];
    const blocked = [...missing(rec.data, def, tr.requires || []), ...(def.guard ? def.guard(tr.action, rec.data) : [])];
    return [{ ...tr, blocked }];
  });
}

// ---------- derived ----------
function toEngineRisk(rec) {
  const d = rec.data;
  return {
    id: rec.id, title: d.title, regulator: d.regulator, regulation: d.regulation, businessUnit: d.businessUnit,
    riskOwner: d.riskOwner, complianceReviewer: d.complianceReviewer,
    likelihood: d.likelihood, likelihoodRationale: d.likelihoodRationale,
    impact: Object.fromEntries(CFG.IMPACT_DIMENSIONS.map(x => [x.key, d[`impact_${x.key}`]])), impactRationale: d.impactRationale,
    controlDesign: d.controlDesign, controlOperating: d.controlOperating, controlRationale: d.controlRationale,
    lastAssessed: d.lastAssessed, lastTested: d.lastTested,
    actionPlan: d.planDescription || d.planDueDate ? { description: d.planDescription, owner: d.planOwner, dueDate: d.planDueDate, status: d.planStatus || 'OPEN' } : null
  };
}
/** แปลงข้อมูลจากไฟล์ export ของแอป CRA แบบ standalone (app/) */
function fromEngineRisk(r) {
  const p = r.actionPlan || {}, d = {};
  ['title', 'regulator', 'regulation', 'businessUnit', 'riskOwner', 'complianceReviewer', 'likelihood', 'likelihoodRationale', 'impactRationale', 'controlDesign', 'controlOperating', 'controlRationale', 'lastAssessed', 'lastTested'].forEach(k => { d[k] = r[k]; });
  CFG.IMPACT_DIMENSIONS.forEach(x => { d[`impact_${x.key}`] = (r.impact || {})[x.key]; });
  Object.assign(d, { planDescription: p.description, planOwner: p.owner, planDueDate: p.dueDate, planStatus: p.description ? p.status || 'OPEN' : null });
  return Object.fromEntries(Object.entries(d).filter(([, v]) => !empty(v)));
}
function rag(kri, value) {
  if (value == null) return null;
  const ok = lim => (kri.direction === 'LOWER' ? value <= lim : value >= lim);
  return ok(kri.green) ? 'GREEN' : ok(kri.amber) ? 'AMBER' : 'RED';
}
/** กำหนดเวลาที่ต้องติดตามของแต่ละรายการ → { date, what } หรือ null */
function deadline(rec) {
  const d = rec.data, s = rec.status;
  const open = TYPES[rec.type].flow.states[s].open;
  if (rec.type === 'issue' && open && d.dueDate) return { date: d.dueDate, what: 'กำหนดแก้ไข Issue' };
  if (rec.type === 'test' && open && d.dueDate) return { date: d.dueDate, what: 'กำหนดเสร็จการทดสอบ' };
  if (rec.type === 'regchange' && open && d.effectiveDate) return { date: d.effectiveDate, what: 'กฎเกณฑ์มีผลบังคับใช้' };
  if (rec.type === 'policy' && s !== 'RETIRED' && d.nextReviewDate) return { date: d.nextReviewDate, what: 'ครบกำหนดทบทวนนโยบาย' };
  if (rec.type === 'risk' && s !== 'RETIRED' && d.planDueDate && d.planStatus !== 'DONE') return { date: d.planDueDate, what: 'กำหนดแผนแก้ไขความเสี่ยง' };
  return null;
}

module.exports = {
  CFG, Engine, ROLES, SECOND_LINE, OVERSIGHT, ISSUE_SLA_DAYS, TYPES,
  parseData, containsPersonalId, canRead, canMake, editableFields, availableTransitions,
  toEngineRisk, fromEngineRisk, rag, deadline, today, addDays, isDate, empty
};
