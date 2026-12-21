/*
 * KTB Smart Legal & Compliance Hub — Outsourcing Classification Agent
 * เกณฑ์จัดประเภทกลุ่มงานที่ใช้บริการจากบุคคลภายนอก (Outsourcing) ตามหลักเกณฑ์ ธปท. — TEMPLATE
 *
 * IMPORTANT (FEAT — Accountability / Transparency):
 *  - โครงสร้างการจัดประเภทออกแบบจากหลักการของประกาศ ธปท. ว่าด้วยหลักเกณฑ์การใช้บริการจากบุคคลภายนอก
 *    ของสถาบันการเงิน (อ้างอิงที่คาดว่าเป็น: ประกาศ ธปท. ที่ สนส. 7/2562 — ต้องตรวจสอบเลขที่และฉบับแก้ไขล่าสุด)
 *    ร่วมกับหลักปฏิบัติสากลด้าน third-party / outsourcing risk management
 *  - รายการประเภทงาน เงื่อนไขการขออนุญาต และข้ออ้างอิงในไฟล์นี้ "ยังไม่ใช่ข้อความจากประกาศฉบับจริง"
 *    DBR / Compliance ต้องเทียบกับประกาศฉบับที่มีผลบังคับใช้ แก้ข้อความ/ข้ออ้างอิงให้ตรง และเปลี่ยน
 *    verified: false → true ทีละรายการก่อนใช้งานจริง
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OUTSOURCING_CONFIG = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const VERIFY = 'ต้องตรวจสอบ';

  // ---------------------------------------------------------------------------
  // แหล่งอ้างอิง (ทุกรายการต้องตรวจสอบกับฉบับทางการก่อนใช้งาน — ห้ามเดาเลขที่/ข้อ)
  // ---------------------------------------------------------------------------
  const REFERENCES = {
    BOT_OUTSOURCING: { regulator: 'BOT', title: 'ประกาศ ธปท. เรื่อง หลักเกณฑ์การใช้บริการจากบุคคลภายนอกของสถาบันการเงิน', number: `สนส. 7/2562 (${VERIFY}เลขที่และฉบับแก้ไขล่าสุด)`, verified: false },
    BOT_IT_RISK: { regulator: 'BOT', title: 'ประกาศ ธปท. เรื่อง หลักเกณฑ์การกำกับดูแลความเสี่ยงด้านเทคโนโลยีสารสนเทศ (IT Risk) ของสถาบันการเงิน', number: VERIFY, verified: false },
    BOT_CLOUD: { regulator: 'BOT', title: 'แนวนโยบาย/แนวปฏิบัติ ธปท. เกี่ยวกับการใช้บริการ Cloud Computing ของสถาบันการเงิน', number: VERIFY, verified: false },
    BOT_MARKET_CONDUCT: { regulator: 'BOT', title: 'ประกาศ ธปท. เรื่อง หลักเกณฑ์การกำกับดูแลด้านการให้บริการอย่างเป็นธรรม (Market Conduct)', number: VERIFY, verified: false },
    BOT_DEBT_COLLECTION: { regulator: 'OTHERS', title: 'พ.ร.บ.การทวงถามหนี้ พ.ศ. 2558 และแนวปฏิบัติ ธปท. เรื่องการทวงถามหนี้', number: `${VERIFY}มาตรา/ฉบับแนวปฏิบัติ`, verified: false },
    PDPA_PROCESSOR: { regulator: 'DPA', title: 'พ.ร.บ.คุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562 — หน้าที่ผู้ประมวลผลข้อมูลส่วนบุคคล และข้อตกลงระหว่างผู้ควบคุมกับผู้ประมวลผล', number: `มาตรา 40 และมาตรา 37 (${VERIFY}วรรค/อนุมาตรา)`, verified: false },
    PDPA_CROSS_BORDER: { regulator: 'DPA', title: 'พ.ร.บ.คุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562 — การส่งหรือโอนข้อมูลส่วนบุคคลไปต่างประเทศ และประกาศ สคส. ที่เกี่ยวข้อง', number: `มาตรา 28–29 (${VERIFY}ประกาศ สคส. ฉบับล่าสุด)`, verified: false },
    NCSA_CII: { regulator: 'NCSA', title: 'พ.ร.บ.การรักษาความมั่นคงปลอดภัยไซเบอร์ พ.ศ. 2562 — หน้าที่หน่วยงานโครงสร้างพื้นฐานสำคัญทางสารสนเทศ (CII)', number: `${VERIFY}มาตรา/ประมวลแนวทางปฏิบัติ`, verified: false },
    AMLO_CDD: { regulator: 'AMLO', title: 'กฎหมายป้องกันและปราบปรามการฟอกเงิน และกฎกระทรวง/ประกาศ ปปง. ว่าด้วยการตรวจสอบเพื่อทราบข้อเท็จจริงเกี่ยวกับลูกค้า (CDD) รวมถึงการพึ่งพาบุคคลที่สาม', number: VERIFY, verified: false },
    NCB_CREDIT_INFO: { regulator: 'NCB', title: 'พ.ร.บ.การประกอบธุรกิจข้อมูลเครดิต พ.ศ. 2545 และประกาศคณะกรรมการคุ้มครองข้อมูลเครดิต', number: VERIFY, verified: false },
    ETDA_DIGITAL_ID: { regulator: 'ETDA', title: 'กฎหมายว่าด้วยธุรกรรมทางอิเล็กทรอนิกส์ และมาตรฐาน/ข้อเสนอแนะ สพธอ. ด้าน Digital ID', number: VERIFY, verified: false },
    BOT_AI_RISK: { regulator: 'BOT', title: 'แนวนโยบาย ธปท. ว่าด้วยการบริหารจัดการความเสี่ยงของการใช้งานระบบ AI (12 ก.ย. 2568)', number: `${VERIFY}เลขที่หนังสือเวียน`, verified: false }
  };

  // ---------------------------------------------------------------------------
  // ผลการจัดประเภท (Outcome categories) — เรียงจากเข้มงวดมากไปน้อย
  // ---------------------------------------------------------------------------
  const CATEGORIES = {
    PROHIBITED: {
      code: 'PROHIBITED', rank: 5, color: '#c62828',
      th: 'งานที่ไม่สามารถใช้บริการจากบุคคลภายนอกได้ (ต้องคงไว้กับธนาคาร)',
      summary: 'เป็นการโอนอำนาจตัดสินใจ/ความรับผิดชอบหลักที่ธนาคารต้องคงไว้ — ใช้บุคคลภายนอกได้เฉพาะงานสนับสนุนที่ไม่ใช่การตัดสินใจ',
      action: 'ไม่ดำเนินการในรูปแบบ outsourcing; หากต้องการใช้ผู้ให้บริการในส่วนงานสนับสนุน ให้แยกขอบเขต (scope) ใหม่และจัดประเภทอีกครั้ง พร้อม escalate DBR/Legal',
      reference: 'BOT_OUTSOURCING'
    },
    MATERIAL_APPROVAL: {
      code: 'MATERIAL_APPROVAL', rank: 4, color: '#ef6c00',
      th: 'งานสำคัญ (Material) ที่อาจต้องขออนุญาต/ขอความเห็นชอบจาก ธปท. ก่อนใช้บริการ',
      summary: 'งานมีนัยสำคัญ และมีปัจจัยเพิ่มความเสี่ยง (เช่น ผู้ให้บริการ/ที่ตั้งข้อมูลอยู่ต่างประเทศ หรือส่งต่อช่วง)',
      action: 'ตรวจสอบเงื่อนไขการขออนุญาตในประกาศฉบับจริง จัดทำเอกสารประกอบคำขอ เสนอคณะกรรมการ/ผู้มีอำนาจอนุมัติภายใน และยื่น ธปท. ก่อนเริ่มใช้บริการ',
      reference: 'BOT_OUTSOURCING'
    },
    MATERIAL: {
      code: 'MATERIAL', rank: 3, color: '#f9a825',
      th: 'งานสำคัญ (Material) — ใช้บริการได้ภายใต้หลักเกณฑ์การบริหารความเสี่ยงเต็มรูปแบบ',
      summary: 'งานมีนัยสำคัญต่อการดำเนินธุรกิจ/ลูกค้า ต้องผ่านกระบวนการอนุมัติภายใน due diligence สัญญาขั้นต่ำ BCP และแจ้ง/รายงาน ธปท. ตามที่ประกาศกำหนด',
      action: 'ดำเนินการตาม checklist งาน Material ทั้งหมด และตรวจสอบหน้าที่การแจ้ง/รายงาน ธปท. ตามประกาศฉบับจริง',
      reference: 'BOT_OUTSOURCING'
    },
    NON_MATERIAL: {
      code: 'NON_MATERIAL', rank: 2, color: '#2e7d32',
      th: 'งานสนับสนุนทั่วไป (Non-material) — ใช้บริการได้ภายใต้นโยบายภายใน',
      summary: 'งานที่ไม่กระทบการให้บริการหลักหรือลูกค้าอย่างมีนัยสำคัญ',
      action: 'ดำเนินการตามนโยบาย outsourcing/การจัดซื้อจัดจ้างภายใน และ checklist ขั้นพื้นฐาน ทบทวนการจัดประเภทเมื่อขอบเขตงานเปลี่ยน',
      reference: 'BOT_OUTSOURCING'
    },
    NOT_OUTSOURCING: {
      code: 'NOT_OUTSOURCING', rank: 1, color: '#78909c',
      th: 'ไม่เข้าข่ายการใช้บริการจากบุคคลภายนอก (Outsourcing)',
      summary: 'เป็นการซื้อสินค้า/บริการทั่วไป บริการครั้งคราว หรือบริการที่ได้รับยกเว้น — ยังต้องบริหารความเสี่ยงคู่ค้า (third-party risk) ตามนโยบายภายใน',
      action: 'ดำเนินการตามกระบวนการจัดซื้อจัดจ้าง/third-party risk ปกติ และบันทึกเหตุผลที่ไม่เข้าข่ายไว้ตรวจสอบย้อนหลัง',
      reference: 'BOT_OUTSOURCING'
    }
  };

  // ---------------------------------------------------------------------------
  // ประเภทกลุ่มงาน (Function types) — baseline บอกจุดตั้งต้นของการจัดประเภท
  //   PROHIBITED  = งานที่ต้องคงไว้กับธนาคาร
  //   MATERIAL    = ถือเป็นงานสำคัญโดยปริยาย (ยังพิจารณาปัจจัยขออนุญาตต่อ)
  //   ASSESS      = ต้องประเมินปัจจัยนัยสำคัญ (materiality factors)
  //   SUPPORT     = งานสนับสนุนทั่วไป (แต่ถ้ามีปัจจัยวิกฤต จะยกระดับอัตโนมัติ)
  // keywords ใช้ช่วยแนะนำประเภทจากคำอธิบายงาน (ผู้ใช้ต้องยืนยันเสมอ)
  // ---------------------------------------------------------------------------
  const FUNCTION_TYPES = [
    { code: 'STRATEGY_POLICY', th: 'การกำหนดนโยบาย กลยุทธ์ และการตัดสินใจของคณะกรรมการ/ผู้บริหารระดับสูง', baseline: 'PROHIBITED',
      keywords: ['กำหนดนโยบาย', 'กลยุทธ์องค์กร', 'วางกลยุทธ์', 'ตัดสินใจแทนคณะกรรมการ', 'board decision', 'strategy setting', 'policy setting'] },
    { code: 'CREDIT_DECISION', th: 'การอนุมัติสินเชื่อ/การตัดสินใจรับลูกค้า (อำนาจตัดสินใจขั้นสุดท้าย)', baseline: 'PROHIBITED',
      keywords: ['อนุมัติสินเชื่อ', 'ตัดสินใจอนุมัติ', 'พิจารณาอนุมัติวงเงิน', 'credit approval', 'final approval', 'loan approval decision'] },
    { code: 'CONTROL_ACCOUNTABILITY', th: 'ความรับผิดชอบหลักของงานบริหารความเสี่ยง / Compliance / ตรวจสอบภายใน (โอนทั้งหน้าที่)', baseline: 'PROHIBITED',
      keywords: ['โอนหน้าที่ compliance ทั้งหมด', 'หัวหน้างานกำกับ', 'chief risk officer', 'head of compliance', 'outsource ทั้งฝ่ายตรวจสอบ'] },
    { code: 'CONTROL_SUPPORT', th: 'งานสนับสนุนงานควบคุม (co-sourcing ตรวจสอบภายใน, ทดสอบ compliance, model validation)', baseline: 'MATERIAL',
      keywords: ['co-source', 'cosourcing', 'ตรวจสอบภายใน', 'internal audit', 'compliance testing', 'model validation', 'ทดสอบการควบคุม'] },
    { code: 'CORE_BANKING_OPS', th: 'ปฏิบัติการธุรกรรมหลัก (ฝาก/ถอน/โอน/ชำระเงิน/หักบัญชี/ปฏิบัติการสินเชื่อ)', baseline: 'MATERIAL',
      keywords: ['ฝาก', 'ถอน', 'โอนเงิน', 'ชำระเงิน', 'หักบัญชี', 'clearing', 'settlement', 'payment processing', 'เงินสด', 'cash center', 'atm', 'บัตรเครดิต', 'card processing', 'ปฏิบัติการสินเชื่อ', 'loan operation'] },
    { code: 'CORE_IT', th: 'ระบบงานหลักด้าน IT / Data Center / Cloud สำหรับระบบสำคัญ', baseline: 'MATERIAL',
      keywords: ['core banking', 'ระบบหลัก', 'data center', 'ศูนย์คอมพิวเตอร์', 'cloud', 'คลาวด์', 'iaas', 'paas', 'saas', 'hosting', 'disaster recovery', 'dr site', 'mobile banking platform', 'soc', 'security operation'] },
    { code: 'KYC_CDD', th: 'การพิสูจน์และยืนยันตัวตน / KYC / CDD ลูกค้า', baseline: 'MATERIAL',
      keywords: ['kyc', 'cdd', 'ยืนยันตัวตน', 'พิสูจน์ตัวตน', 'ndid', 'e-kyc', 'ekyc', 'identity verification', 'dip chip', 'biometric'] },
    { code: 'CUSTOMER_FACING', th: 'งานติดต่อลูกค้าโดยตรง (Call center / ตัวแทนขาย / ติดตามทวงถามหนี้)', baseline: 'MATERIAL',
      keywords: ['call center', 'คอลเซ็นเตอร์', 'contact center', 'ทวงถามหนี้', 'ติดตามหนี้', 'debt collection', 'collection agency', 'ตัวแทนขาย', 'sales agent', 'telesales', 'ขายผลิตภัณฑ์', 'บริการลูกค้า', 'customer service'] },
    { code: 'DATA_PROCESSING', th: 'งานประมวลผล/จัดเก็บเอกสารและข้อมูล (data entry, scan, archive, print statement)', baseline: 'ASSESS',
      keywords: ['บันทึกข้อมูล', 'data entry', 'สแกนเอกสาร', 'scan', 'จัดเก็บเอกสาร', 'archive', 'คลังเอกสาร', 'พิมพ์ใบแจ้งยอด', 'statement printing', 'ทำลายเอกสาร', 'shredding', 'ocr'] },
    { code: 'ANALYTICS_AI', th: 'งานวิเคราะห์ข้อมูล / พัฒนาและให้บริการโมเดล AI / Credit scoring model', baseline: 'ASSESS',
      keywords: ['ai', 'machine learning', 'โมเดล', 'model', 'analytics', 'วิเคราะห์ข้อมูล', 'credit scoring', 'llm', 'chatbot', 'แชทบอท'] },
    { code: 'NON_CORE_IT', th: 'งาน IT ที่ไม่ใช่ระบบหลัก (helpdesk, พัฒนาแอปภายใน, ดูแลอุปกรณ์)', baseline: 'ASSESS',
      keywords: ['helpdesk', 'service desk', 'พัฒนาระบบ', 'software development', 'บำรุงรักษาระบบ', 'maintenance', 'desktop support', 'network support'] },
    { code: 'HR_ADMIN', th: 'งานบุคคลและธุรการ (payroll, สรรหา, ฝึกอบรม)', baseline: 'SUPPORT',
      keywords: ['payroll', 'เงินเดือน', 'สรรหา', 'recruitment', 'ฝึกอบรม', 'training', 'สวัสดิการ'] },
    { code: 'GENERAL_SUPPORT', th: 'งานสนับสนุนทั่วไป (ทำความสะอาด รปภ. ขนส่งเอกสาร อาคารสถานที่ จัดเลี้ยง)', baseline: 'SUPPORT',
      keywords: ['ทำความสะอาด', 'cleaning', 'รักษาความปลอดภัย', 'รปภ', 'security guard', 'ขนส่ง', 'messenger', 'อาคาร', 'facility', 'จัดเลี้ยง', 'catering', 'จอดรถ'] },
    { code: 'OTHER', th: 'อื่น ๆ (ระบุในคำอธิบาย)', baseline: 'ASSESS', keywords: [] }
  ];

  // ---------------------------------------------------------------------------
  // ข้อยกเว้น: บริการที่โดยทั่วไป "ไม่เข้าข่าย" outsourcing (template — ต้องตรวจสอบกับนิยามในประกาศ)
  // ---------------------------------------------------------------------------
  const EXCLUSIONS = [
    { code: 'NONE', th: 'ไม่เข้าข้อยกเว้นใด' },
    { code: 'GOODS_LICENSE', th: 'ซื้อสินค้า/อุปกรณ์ หรือสิทธิใช้ซอฟต์แวร์สำเร็จรูป (ธนาคารดำเนินงานเอง)' },
    { code: 'UTILITIES', th: 'สาธารณูปโภค/บริการโทรคมนาคมพื้นฐาน' },
    { code: 'ONE_OFF_ADVISORY', th: 'ที่ปรึกษา/บริการวิชาชีพแบบครั้งคราว (ไม่ใช่งานประจำของธนาคาร)' },
    { code: 'STATUTORY', th: 'บริการที่กฎหมายกำหนด (เช่น ผู้สอบบัญชีรับอนุญาต)' },
    { code: 'MARKET_INFRA', th: 'บริการโครงสร้างพื้นฐานตลาดการเงิน/ระบบการชำระเงินกลางที่กำกับโดยทางการ' },
    { code: 'MARKET_DATA', th: 'บริการข้อมูลตลาด/ข่าวสาร (market data feed)' }
  ];

  // ---------------------------------------------------------------------------
  // ปัจจัยนัยสำคัญ (Materiality factors)
  //   critical: true → ตอบ "ใช่" ข้อเดียวก็เป็น Material ทันที
  //   weight → รวมคะแนน ≥ MATERIALITY_THRESHOLD เป็น Material
  // ---------------------------------------------------------------------------
  const MATERIALITY_FACTORS = [
    { key: 'serviceCritical', th: 'หากผู้ให้บริการหยุดชะงัก จะกระทบการให้บริการหลัก/ความต่อเนื่องทางธุรกิจอย่างมีนัยสำคัญ', critical: true, weight: 3 },
    { key: 'criticalIT', th: 'เกี่ยวกับระบบ IT สำคัญ หรือโครงสร้างพื้นฐานสำคัญทางสารสนเทศ (CII)', critical: true, weight: 3 },
    { key: 'customerImpact', th: 'ผู้ให้บริการติดต่อ/ให้บริการลูกค้าโดยตรงในนามธนาคาร', critical: false, weight: 2 },
    { key: 'customerData', th: 'ผู้ให้บริการเข้าถึง/ประมวลผลข้อมูลส่วนบุคคลหรือข้อมูลความลับของลูกค้า', critical: false, weight: 2 },
    { key: 'regulatoryFunction', th: 'กระทบการปฏิบัติตามกฎหมาย/การรายงานต่อทางการ (เช่น AML, รายงาน ธปท.)', critical: false, weight: 2 },
    { key: 'hardToSubstitute', th: 'เปลี่ยนผู้ให้บริการ/นำกลับมาทำเองได้ยาก (concentration / lock-in)', critical: false, weight: 1 },
    { key: 'highValue', th: 'มูลค่าสัญญาสูงเกินเกณฑ์ที่ธนาคารกำหนด (เกณฑ์ภายใน)', critical: false, weight: 1 }
  ];
  const MATERIALITY_THRESHOLD = 3;

  // ปัจจัยที่อาจทำให้งาน Material ต้องขออนุญาต ธปท. ก่อน (TEMPLATE — ต้องเทียบกับประกาศฉบับจริง)
  const APPROVAL_TRIGGERS = [
    { key: 'offshore', th: 'ผู้ให้บริการ หรือสถานที่ปฏิบัติงาน/จัดเก็บข้อมูล อยู่ต่างประเทศ' },
    { key: 'subOutsourcing', th: 'ผู้ให้บริการส่งต่องานสำคัญให้ผู้รับช่วง (sub-outsourcing)' }
  ];

  const PROVIDER_TYPES = [
    { code: 'INTRA_GROUP', th: 'บริษัทในกลุ่มธุรกิจทางการเงินของธนาคาร' },
    { code: 'REGULATED', th: 'ผู้ให้บริการที่อยู่ภายใต้การกำกับของทางการ (เช่น สถาบันการเงิน/ผู้ให้บริการชำระเงินที่ได้รับอนุญาต)' },
    { code: 'THIRD_PARTY', th: 'บุคคลภายนอกทั่วไป' }
  ];

  // ---------------------------------------------------------------------------
  // Checklist การควบคุมขั้นต่ำตามประเภท (ใช้เป็นข้อเสนอ ไม่ใช่รายการครบถ้วนตามประกาศ)
  // ---------------------------------------------------------------------------
  const CONTROLS = {
    BASE: [
      'บันทึกเหตุผลการจัดประเภทและผู้สอบทาน (audit trail)',
      'คัดเลือกผู้ให้บริการตามระเบียบจัดซื้อจัดจ้างและตรวจสอบสถานะพื้นฐาน (KYB / conflict of interest)',
      'สัญญาระบุขอบเขตงาน SLA การรักษาความลับ และสิทธิยกเลิกสัญญา',
      'ทบทวนการจัดประเภทเมื่อขอบเขตงาน ผู้ให้บริการ หรือที่ตั้งเปลี่ยน'
    ],
    MATERIAL: [
      'นโยบาย/การอนุมัติภายในโดยผู้มีอำนาจตามที่คณะกรรมการกำหนด ก่อนลงนามสัญญา',
      'Due diligence ผู้ให้บริการ: ฐานะการเงิน ความสามารถ ความมั่นคงปลอดภัยไซเบอร์ ประวัติการถูกลงโทษ',
      'ประเมินความเสี่ยงก่อนใช้บริการ (risk assessment) และกำหนดระดับความเสี่ยงที่ยอมรับได้',
      'สัญญาขั้นต่ำ: สิทธิของธนาคาร/ผู้ตรวจสอบ/ธปท. ในการเข้าตรวจสอบและขอข้อมูล, การรายงานเหตุผิดปกติ, ข้อจำกัด sub-outsourcing, การคืน/ทำลายข้อมูลเมื่อสิ้นสุดสัญญา',
      'แผนรองรับการดำเนินธุรกิจต่อเนื่อง (BCP/DRP) ที่ทดสอบร่วมกับผู้ให้บริการ',
      'แผนยุติการใช้บริการ (exit strategy) และการโอนงานกลับ/ไปผู้ให้บริการรายอื่น',
      'ติดตามผลการให้บริการ (KPI/SLA) และทบทวนความเสี่ยงอย่างน้อยปีละครั้ง',
      'บันทึกในทะเบียนงานที่ใช้บริการจากบุคคลภายนอก และแจ้ง/รายงาน ธปท. ตามรูปแบบ/ระยะเวลาที่ประกาศกำหนด (ต้องตรวจสอบ)'
    ],
    MATERIAL_APPROVAL: [
      'ตรวจสอบเงื่อนไขการขออนุญาต/ความเห็นชอบจาก ธปท. ในประกาศฉบับจริง และจัดทำคำขอก่อนเริ่มใช้บริการ',
      'กรณีต่างประเทศ: ประเมินกฎหมายประเทศปลายทาง สิทธิเข้าถึงข้อมูลของ ธปท. และความสามารถในการบังคับตามสัญญา',
      'กรณี sub-outsourcing: ธนาคารต้องได้รับแจ้ง/อนุมัติก่อน และผู้รับช่วงต้องผูกพันตามเงื่อนไขเดียวกัน'
    ],
    PROHIBITED: [
      'ไม่ดำเนินการ outsourcing ในส่วนที่เป็นอำนาจตัดสินใจ/ความรับผิดชอบหลัก',
      'แยกขอบเขตงานสนับสนุน (ถ้ามี) ออกเป็นรายการใหม่และจัดประเภทอีกครั้ง',
      'Escalate DBR / Legal เพื่อสอบทาน'
    ]
  };

  // ข้อกำหนดเพิ่มเติมจาก regulator อื่น (overlay) — เงื่อนไขอ่านจากคำตอบ
  const OVERLAYS = [
    { id: 'PDPA', when: a => a.factors.customerData === true, ref: 'PDPA_PROCESSOR',
      text: 'ผู้ให้บริการเป็นผู้ประมวลผลข้อมูลส่วนบุคคล — ต้องมี Data Processing Agreement, lawful basis, มาตรการรักษาความมั่นคงปลอดภัย และแจ้งเหตุละเมิดข้อมูล' },
    { id: 'PDPA_XB', when: a => a.factors.customerData === true && a.offshore === true, ref: 'PDPA_CROSS_BORDER',
      text: 'มีการส่ง/โอนข้อมูลส่วนบุคคลไปต่างประเทศ — ตรวจสอบมาตรฐานการคุ้มครองของประเทศปลายทางหรือมาตรการคุ้มครองที่เหมาะสม' },
    { id: 'IT_RISK', when: a => a.factors.criticalIT === true || ['CORE_IT', 'NON_CORE_IT'].includes(a.functionType) || a.cloud === true, ref: 'BOT_IT_RISK',
      text: 'เกี่ยวข้องกับระบบ IT — ใช้หลักเกณฑ์ IT Risk / Third-party IT risk ของ ธปท. ร่วมด้วย' },
    { id: 'CLOUD', when: a => a.cloud === true, ref: 'BOT_CLOUD',
      text: 'ใช้บริการ Cloud — ตรวจสอบ data residency, shared responsibility, การเข้ารหัส และสิทธิตรวจสอบ' },
    { id: 'CII', when: a => a.factors.criticalIT === true, ref: 'NCSA_CII',
      text: 'หากระบบเป็นโครงสร้างพื้นฐานสำคัญทางสารสนเทศ — ปฏิบัติตามหน้าที่ CII และกำหนดให้ผู้ให้บริการรายงานภัยคุกคามไซเบอร์' },
    { id: 'MARKET_CONDUCT', when: a => a.factors.customerImpact === true || a.functionType === 'CUSTOMER_FACING', ref: 'BOT_MARKET_CONDUCT',
      text: 'ผู้ให้บริการติดต่อลูกค้าในนามธนาคาร — ต้องอบรม/ควบคุมการขายและการให้บริการอย่างเป็นธรรม และมีช่องทางร้องเรียน' },
    { id: 'DEBT_COLLECTION', when: a => /ทวงถามหนี้|ติดตามหนี้|debt collection|collection agency/i.test(a.text), ref: 'BOT_DEBT_COLLECTION',
      text: 'งานทวงถามหนี้ — ผู้ทวงถามต้องปฏิบัติตามกฎหมายการทวงถามหนี้และแนวปฏิบัติที่เกี่ยวข้อง' },
    { id: 'AML', when: a => a.functionType === 'KYC_CDD' || /kyc|cdd|ฟอกเงิน|aml/i.test(a.text), ref: 'AMLO_CDD',
      text: 'งาน KYC/CDD — ความรับผิดชอบตามกฎหมาย AML ยังเป็นของธนาคาร ต้องมีเงื่อนไขการพึ่งพาบุคคลที่สามและการเข้าถึงหลักฐานทันที' },
    { id: 'DIGITAL_ID', when: a => a.functionType === 'KYC_CDD', ref: 'ETDA_DIGITAL_ID',
      text: 'การพิสูจน์ตัวตนทางดิจิทัล — ตรวจสอบมาตรฐาน IAL/AAL ที่เกี่ยวข้อง' },
    { id: 'CREDIT_INFO', when: a => /ข้อมูลเครดิต|เครดิตบูโร|credit bureau|ncb/i.test(a.text), ref: 'NCB_CREDIT_INFO',
      text: 'เกี่ยวข้องกับข้อมูลเครดิต — ตรวจสอบข้อจำกัดการเปิดเผย/ใช้ข้อมูลเครดิตตามกฎหมายข้อมูลเครดิต' },
    { id: 'AI', when: a => a.functionType === 'ANALYTICS_AI', ref: 'BOT_AI_RISK',
      text: 'ใช้ AI จากผู้ให้บริการภายนอก — ปฏิบัติตามแนวนโยบาย AI Risk ของ ธปท. (FEAT, human oversight, third-party AI risk)' }
  ];

  // คำถามที่ agent ต้องได้คำตอบ (ใช้สร้างคำถามติดตามเมื่อข้อมูลไม่ครบ)
  const QUESTIONS = {
    recurring: 'งานนี้เป็นการให้บริการต่อเนื่อง/ประจำ (ไม่ใช่ครั้งคราว) ใช่หรือไม่',
    bankFunction: 'งานนี้เป็นงานที่ธนาคารต้องทำเองตามปกติในการประกอบธุรกิจ ใช่หรือไม่',
    exclusion: 'บริการนี้เข้าข้อยกเว้นใดหรือไม่ (เช่น ซื้อซอฟต์แวร์สำเร็จรูป สาธารณูปโภค ที่ปรึกษาครั้งคราว)',
    functionType: 'งานนี้อยู่ในประเภทกลุ่มงานใด',
    decisionAuthority: 'ผู้ให้บริการมีอำนาจตัดสินใจแทนธนาคาร (เช่น อนุมัติสินเชื่อ กำหนดนโยบาย) ใช่หรือไม่',
    offshore: 'ผู้ให้บริการ/สถานที่ปฏิบัติงาน/จัดเก็บข้อมูล อยู่ต่างประเทศหรือไม่',
    providerType: 'ผู้ให้บริการเป็นบริษัทในกลุ่ม ผู้ที่ทางการกำกับ หรือบุคคลภายนอกทั่วไป',
    subOutsourcing: 'ผู้ให้บริการจะส่งต่องานบางส่วนให้ผู้รับช่วง (sub-outsourcing) หรือไม่'
  };

  return {
    VERSION: '0.1.0-template',
    VERIFY,
    REFERENCES,
    CATEGORIES,
    FUNCTION_TYPES,
    EXCLUSIONS,
    MATERIALITY_FACTORS,
    MATERIALITY_THRESHOLD,
    APPROVAL_TRIGGERS,
    PROVIDER_TYPES,
    CONTROLS,
    OVERLAYS,
    QUESTIONS
  };
});
