/*
 * KTB Smart Legal & Compliance Hub — Outsourcing Classification Agent (engine)
 * จัดประเภทกลุ่มงานที่ใช้บริการจากบุคคลภายนอกตามประกาศ ธปท. ที่ สนส. 16/2563 (เกณฑ์ใน outsourcing-config.js)
 *
 * หลักการออกแบบ (แนวนโยบาย ธปท. ด้าน AI Risk + FEAT):
 *  - Decision-support: agent เสนอผลจัดประเภท + เหตุผล แต่ผู้สอบทาน (มนุษย์) เป็นผู้ยืนยันเสมอ
 *  - Explainable: ทุกขั้นมี trace[] อธิบายเป็นภาษาไทย และอ้างแหล่งอ้างอิงที่ใช้
 *  - Conservative: คำตอบที่ยังไม่ทราบ จะไม่ถูกเดา — agent ถามกลับ (followUpQuestions) และให้ผล
 *    "ชั่วคราว" แบบระมัดระวัง (เลือกกรณีเข้มงวดกว่า) จนกว่าจะได้ข้อมูลครบ
 *  - Data minimization (PDPA): ตรวจจับและปิดบังข้อมูลส่วนบุคคลในคำอธิบายก่อนประมวลผล/บันทึก
 *  - Deterministic & offline: ไม่ส่งข้อมูลออกภายนอก ผลลัพธ์ทำซ้ำได้ ทดสอบได้
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./outsourcing-config.js'));
  else root.OutsourcingAgent = factory(root.OUTSOURCING_CONFIG);
})(typeof self !== 'undefined' ? self : this, function (DEFAULT_CFG) {
  'use strict';

  const DISCLAIMER = 'ข้อมูลนี้เป็นการสนับสนุนการพิจารณาเบื้องต้น มิใช่ความเห็นทางกฎหมายที่สิ้นสุด โปรดสอบทานโดยผู้รับผิดชอบและตรวจสอบกับฉบับกฎเกณฑ์ล่าสุดก่อนนำไปใช้';

  // ---------------- PDPA guard ----------------
  const PII_PATTERNS = [
    { type: 'เลขประจำตัวประชาชน', re: /\b\d[\s-]?\d{4}[\s-]?\d{5}[\s-]?\d{2}[\s-]?\d\b/g },
    { type: 'เลขบัญชีธนาคาร', re: /\b\d{3}-\d-\d{5}-\d\b/g },
    { type: 'อีเมล', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g },
    { type: 'เบอร์โทรศัพท์', re: /(?:\+66[\s-]?|\b0)[689]\d[\s-]?\d{3}[\s-]?\d{4}\b/g }
  ];

  /** ตรวจจับและปิดบังข้อมูลส่วนบุคคล คืน { text, found[] } */
  function maskPII(text) {
    let out = String(text || '');
    const found = [];
    PII_PATTERNS.forEach(p => {
      out = out.replace(p.re, () => { found.push(p.type); return `[ปิดบัง:${p.type}]`; });
    });
    return { text: out, found: [...new Set(found)] };
  }

  // ---------------- helpers ----------------
  const tri = v => (v === true || v === 'true' || v === 'yes' || v === 'Y') ? true
    : (v === false || v === 'false' || v === 'no' || v === 'N') ? false : null;
  const isAscii = s => /^[\x00-\x7F]+$/.test(s);
  const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function keywordHit(text, kw) {
    const k = kw.toLowerCase();
    if (isAscii(k)) return new RegExp(`(^|[^a-z0-9])${escapeRe(k)}([^a-z0-9]|$)`, 'i').test(text);
    return text.includes(k);
  }

  /** แนะนำประเภทกลุ่มงานจากคำอธิบาย (keyword-based, อธิบายได้) — ผู้ใช้ต้องยืนยัน */
  function suggestFunctionType(text, cfg = DEFAULT_CFG) {
    const t = String(text || '').toLowerCase();
    return cfg.FUNCTION_TYPES
      .map((f, order) => ({ code: f.code, th: f.th, baseline: f.baseline, order, matched: f.keywords.filter(k => keywordHit(t, k)) }))
      .filter(s => s.matched.length)
      .sort((a, b) => b.matched.length - a.matched.length || a.order - b.order)
      .slice(0, 3)
      .map(({ order, ...s }) => s);
  }

  /** แนะนำ strategic function (เอกสารแนบ 1) จากคำอธิบาย — ใช้เตือน ไม่ใช่ผลตัดสิน */
  function suggestStrategicFunctions(text, cfg = DEFAULT_CFG) {
    const t = String(text || '').toLowerCase();
    return cfg.STRATEGIC_FUNCTIONS
      .map(f => ({ code: f.code, th: f.th, group: f.group, matched: f.keywords.filter(k => keywordHit(t, k)) }))
      .filter(s => s.matched.length);
  }

  function normalize(input, cfg) {
    const masked = maskPII(`${input.title || ''}\n${input.description || ''}`);
    const factors = {};
    cfg.MATERIALITY_FACTORS.forEach(f => { factors[f.key] = tri((input.factors || {})[f.key]); });
    return {
      id: input.id || '',
      title: maskPII(input.title).text,
      description: maskPII(input.description).text,
      text: masked.text.toLowerCase(),
      piiFound: masked.found,
      functionType: input.functionType || null,
      partnerType: input.partnerType || null,
      exclusion: input.exclusion || null,
      strategicFunction: input.strategicFunction || null,
      decisionFramework: tri(input.decisionFramework),
      formulaBased: tri(input.formulaBased),
      providerType: input.providerType || null,
      offshore: tri(input.offshore),
      subOutsourcing: tri(input.subOutsourcing),
      cloud: tri(input.cloud),
      factors
    };
  }

  function refInfo(key, cfg) {
    const r = cfg.REFERENCES[key];
    return r ? { key, ...r } : null;
  }

  /**
   * จัดประเภทงาน 1 รายการตาม สนส. 16/2563
   * ลำดับ: ขอบเขต → strategic function (เอกสารแนบ 1, FAQ ข้อ 9) → ผู้ให้บริการในกลุ่ม (ข้อ 5.3.1(2))
   *        → นัยสำคัญ (FAQ ข้อ 19) → การรายงาน (ข้อ 5.4) → overlay
   */
  function classify(input, cfg = DEFAULT_CFG) {
    const a = normalize(input || {}, cfg);
    const trace = [];
    const missing = [];
    const ask = key => { if (!missing.includes(key)) missing.push(key); };

    const piiWarning = a.piiFound.length
      ? `พบข้อมูลที่อาจเป็นข้อมูลส่วนบุคคล (${a.piiFound.join(', ')}) — ระบบปิดบังให้แล้ว กรุณาอย่าใส่ข้อมูลระบุตัวบุคคลในคำอธิบายงาน (หลัก data minimization ตาม PDPA)`
      : null;

    // 1) ประเภทกลุ่มงาน
    const suggestions = suggestFunctionType(a.text, cfg);
    const strategicSuggestions = suggestStrategicFunctions(a.text, cfg);
    let ftInferred = false;
    if (!a.functionType) {
      if (suggestions.length) {
        a.functionType = suggestions[0].code;
        ftInferred = true;
        trace.push(`ประเภทกลุ่มงาน (อนุมานจากคำอธิบาย — ต้องยืนยัน): "${suggestions[0].th}" จากคำสำคัญ ${suggestions[0].matched.map(m => `"${m}"`).join(', ')}`);
      } else {
        a.functionType = 'OTHER';
      }
    }
    const ft = cfg.FUNCTION_TYPES.find(f => f.code === a.functionType) || cfg.FUNCTION_TYPES.find(f => f.code === 'OTHER');
    if (!ftInferred && ft.code !== 'OTHER') trace.push(`ประเภทกลุ่มงาน (ผู้ใช้ระบุ): "${ft.th}"`);

    // 2) ขอบเขต — เป็นพันธมิตรทางธุรกิจ/ผู้ให้บริการภายนอกหรือไม่ (ข้อ 1(1), 5.1)
    let category = null;
    const excl = cfg.EXCLUSIONS.find(e => e.code === a.exclusion);
    if (excl && excl.code !== 'NONE') {
      category = 'NOT_BUSINESS_PARTNER';
      trace.push(`เข้าข้อยกเว้นตามเกณฑ์ภายใน: "${excl.th}" → ไม่เข้าข่ายการใช้บริการจากพันธมิตรทางธุรกิจ`);
      if (a.strategicFunction && !['NONE', 'CARVE_OUT'].includes(a.strategicFunction)) {
        trace.push('⚠ ขัดแย้ง: ระบุว่าเป็น strategic function แต่ถูกระบุเป็นข้อยกเว้น — ควรให้ DBR สอบทานเป็นพิเศษ');
      }
    } else if (a.partnerType === 'NONE') {
      category = 'NOT_BUSINESS_PARTNER';
      trace.push('ผู้ให้บริการไม่ได้ดำเนินงานแทนธนาคารและไม่ได้ร่วมทำธุรกิจ → ไม่เข้านิยาม "พันธมิตรทางธุรกิจ" (ข้อ 5.1)');
    } else {
      if (a.exclusion == null) ask('exclusion');
      if (a.partnerType == null) ask('partnerType');
      const pt = cfg.PARTNER_TYPES.find(p => p.code === a.partnerType);
      trace.push(pt
        ? `ประเภทพันธมิตร: ${pt.th} → อยู่ภายใต้ ${cfg.SNS16} (ข้อ 1(1), 5.1)`
        : 'ขอบเขต: ข้อมูลยังไม่ครบ — ถือว่าอยู่ภายใต้หลักเกณฑ์พันธมิตรทางธุรกิจไว้ก่อน (conservative)');
      if (a.partnerType === 'OTHER_PARTNER') trace.push('พันธมิตรรูปแบบอื่นที่ไม่ได้ดำเนินการแทน — ธนาคารดูแลเฉพาะส่วนที่เกี่ยวกับการให้บริการของธนาคาร และดูแลความเสี่ยงด้านชื่อเสียง ปฏิบัติการ และ IT (FAQ ข้อ 17)');
    }

    // 3) Strategic function (ข้อ 5.2.1, 5.3.1(2), เอกสารแนบ 1, FAQ ข้อ 9)
    let strategic = null; // ข้อมูลรายการ strategic function
    if (!category) {
      const sf = a.strategicFunction;
      let isStrategic;
      if (sf === 'NONE') {
        isStrategic = false;
        trace.push('ผู้ใช้ระบุว่าไม่ใช่ strategic function ตามเอกสารแนบ 1');
      } else if (sf === 'CARVE_OUT') {
        isStrategic = false;
        trace.push(`เป็นงานสนับสนุนด้าน compliance ที่ประกาศระบุว่าไม่รวมใน strategic function (${cfg.STRATEGIC_CARVE_OUTS[0].clause})`);
      } else if (sf === 'PRINCIPLE') {
        isStrategic = true;
        strategic = { code: 'PRINCIPLE', th: 'เข้าหลักการ strategic function (เอกสารแนบ 1 หลักการ 3 ข้อ)' };
        trace.push('ผู้ใช้ระบุว่างานเข้าหลักการ strategic function ข้อใดข้อหนึ่งในเอกสารแนบ 1');
      } else if (sf) {
        strategic = cfg.STRATEGIC_FUNCTIONS.find(f => f.code === sf) || null;
        isStrategic = !!strategic;
        if (strategic) trace.push(`ตรงกับตัวอย่าง strategic function (เอกสารแนบ 1 กลุ่ม${strategic.group}): "${strategic.th}"`);
      } else {
        ask('strategicFunction');
        isStrategic = !!(ft.strategicHint || strategicSuggestions.length);
        if (strategicSuggestions.length) {
          strategic = { code: 'SUGGESTED', th: strategicSuggestions[0].th, aml: false };
          trace.push(`คำอธิบายใกล้เคียง strategic function: ${strategicSuggestions.map(s => `"${s.th}"`).join(', ')} → ถือเป็น strategic function ไว้ก่อน (conservative) จนกว่าจะยืนยัน`);
        } else if (isStrategic) {
          strategic = { code: 'SUGGESTED', th: ft.th };
          trace.push(`ประเภท "${ft.th}" มีงานที่เป็น strategic function อยู่ในเอกสารแนบ 1 → ถือเป็น strategic function ไว้ก่อน (conservative) จนกว่าจะยืนยัน`);
        } else {
          trace.push('ยังไม่ได้ยืนยันว่าเป็น strategic function หรือไม่ — จากประเภทงานไม่พบสัญญาณ จึงประเมินเป็น non-strategic ไว้ก่อน');
        }
      }

      if (isStrategic) {
        if (a.decisionFramework === true) {
          const creditCase = strategic && strategic.credit;
          if (creditCase && a.formulaBased === false) {
            category = 'STRATEGIC_BOT_APPROVAL';
            trace.push('ธนาคารกำหนดกรอบการตัดสินใจ แต่เป็นการวิเคราะห์/อนุมัติสินเชื่อที่ไม่เป็น formula based → ต้องขออนุญาต ธปท. เป็นรายกรณี (FAQ ข้อ 9)');
          } else if (creditCase && a.formulaBased == null) {
            ask('formulaBased');
            category = 'STRATEGIC_BOT_APPROVAL';
            trace.push('ยังไม่ทราบว่าการวิเคราะห์/อนุมัติสินเชื่อเป็น formula based หรือไม่ → ถือว่าต้องขออนุญาตไว้ก่อน (conservative, FAQ ข้อ 9)');
          } else {
            category = 'STRATEGIC_FRAMEWORK';
            trace.push('ธนาคารกำหนดกรอบการตัดสินใจ/เงื่อนไขที่ชัดเจนและควบคุมผู้ให้บริการ หรือเป็นผู้อนุมัติขั้นสุดท้าย → ใช้บริการได้โดยไม่ต้องขออนุญาต ธปท. (FAQ ข้อ 9)');
          }
        } else {
          if (a.decisionFramework == null) ask('decisionFramework');
          if (a.providerType === 'INTRA_GROUP') {
            category = 'STRATEGIC_BOT_APPROVAL';
            trace.push('Strategic function โดยบริษัทในกลุ่มธุรกิจเดียวกัน → ขออนุญาต ธปท. เป็นรายกรณี (ข้อ 5.3.1(2), 5.6)');
          } else {
            if (a.providerType == null) ask('providerType');
            category = 'STRATEGIC_RETAIN';
            trace.push(a.providerType === 'THIRD_PARTY'
              ? 'Strategic function โดยบุคคลภายนอกที่ไม่ใช่บริษัทในกลุ่ม และธนาคารไม่ได้คงอำนาจตัดสินใจผ่านกรอบการตัดสินใจ → ธนาคารต้องดำเนินการเอง (ข้อ 5.2.1, 5.3.1(2))'
              : 'ข้อมูลกรอบการตัดสินใจ/ประเภทผู้ให้บริการยังไม่ครบ → ถือว่าธนาคารต้องดำเนินการเองไว้ก่อน (conservative)');
          }
        }
      }
    }

    // 4) นัยสำคัญ (FAQ ข้อ 19 + เกณฑ์ภายใน) — ใช้ทั้ง strategic และ non-strategic
    let materiality = null;
    if (category !== 'NOT_BUSINESS_PARTNER') {
      let score = 0, unknownWeight = 0;
      const hits = [], criticalHits = [], unknownCritical = [];
      cfg.MATERIALITY_FACTORS.forEach(f => {
        const v = a.factors[f.key];
        if (v === true) { score += f.weight; hits.push(f); if (f.critical) criticalHits.push(f); }
        else if (v == null) { unknownWeight += f.weight; if (f.critical) unknownCritical.push(f); }
      });
      const thr = cfg.MATERIALITY_THRESHOLD;
      materiality = { score, threshold: thr, factors: hits.map(f => f.key), critical: criticalHits.map(f => f.key) };
      if (hits.length) trace.push(`ปัจจัยนัยสำคัญที่พบ: ${hits.map(f => `${f.th} (${f.critical ? 'FAQ ข้อ 19' : '+' + f.weight})`).join('; ')} รวม ${score} คะแนน (เกณฑ์ภายใน ${thr})`);
      let material;
      if (criticalHits.length) {
        material = true;
        trace.push('เข้าเกณฑ์นัยสำคัญตาม FAQ ข้อ 19 (การหยุดให้บริการกระทบระดับความเสี่ยงหรือการให้บริการลูกค้าอย่างมีนัยสำคัญ)');
      } else if (score >= thr) {
        material = true;
        trace.push(`คะแนนนัยสำคัญ ${score} ≥ ${thr} ตามเกณฑ์ภายใน → มีนัยสำคัญ`);
      } else if (unknownCritical.length || score + unknownWeight >= thr) {
        material = true;
        cfg.MATERIALITY_FACTORS.filter(f => a.factors[f.key] == null).forEach(f => ask(`factor:${f.key}`));
        trace.push(`ยังมีปัจจัยนัยสำคัญที่ไม่ทราบ → ถือว่ามีนัยสำคัญไว้ก่อน (conservative)`);
      } else {
        material = false;
        trace.push(`ไม่เข้าเกณฑ์นัยสำคัญ (คะแนน ${score} < ${thr} และไม่กระทบตาม FAQ ข้อ 19)`);
      }
      materiality.material = material;
      a.material = material;

      if (!category) {
        category = material ? 'NON_STRATEGIC_MATERIAL' : 'NON_STRATEGIC';
        trace.push(material
          ? 'Non-strategic function ที่มีนัยสำคัญ → ใช้บริการได้ และต้องรายงาน ธปท. ประจำปี (ข้อ 5.4)'
          : 'Non-strategic function ไม่มีนัยสำคัญ → ใช้บริการได้ทั้งในและต่างประเทศ โดยไม่ต้องขออนุญาต ธปท. (ข้อ 5.3.1(1), (3))');
      }
    }
    // คำถามที่ไม่เปลี่ยนผลการจัดประเภท แต่เปลี่ยนข้อกำหนดเพิ่มเติม (overlay) — ไม่ทำให้ผลเป็นแบบชั่วคราว
    const optionalQuestions = category === 'NOT_BUSINESS_PARTNER' ? []
      : ['offshore', 'subOutsourcing'].filter(k => a[k] == null).map(k => ({ key: k, question: cfg.QUESTIONS[k] }));

    // 5) การรายงานต่อ ธปท. (ข้อ 5.4, FAQ ข้อ 18)
    const reportToBOT = category !== 'NOT_BUSINESS_PARTNER' && (a.material === true || a.partnerType === 'BANKING_AGENT');
    if (reportToBOT) trace.push(a.partnerType === 'BANKING_AGENT'
      ? 'ตัวแทนทางการเงินต้องรายงาน ธปท. ทุกราย ผ่านระบบ Data Acquisition (FAQ ข้อ 18)'
      : 'ต้องรายงานข้อมูลการใช้บริการประจำปีต่อ ธปท. ผ่านระบบ Data Acquisition (ข้อ 5.4, FAQ ข้อ 18)');

    // 6) Overlays
    a.strategic = strategic;
    const overlays = cfg.OVERLAYS.filter(o => { try { return o.when(a); } catch (e) { return false; } })
      .map(o => ({ id: o.id, text: o.text, reference: refInfo(o.ref, cfg) }));

    // 7) Controls & references
    const catInfo = cfg.CATEGORIES[category];
    let controls;
    if (category === 'NOT_BUSINESS_PARTNER') {
      controls = ['บันทึกเหตุผลที่ไม่เข้าข่ายไว้ตรวจสอบย้อนหลัง', 'ดำเนินการตามระเบียบจัดซื้อจัดจ้างและการบริหารความเสี่ยงคู่ค้าของธนาคาร', 'ทบทวนการจัดประเภทเมื่อขอบเขตงานเปลี่ยน'];
    } else {
      controls = [...(cfg.CONTROLS[category] || []), ...cfg.CONTROLS.BASE, ...cfg.CONTROLS.SELECTION, ...cfg.CONTROLS.CONTRACT, ...cfg.CONTROLS.MONITORING];
      if (reportToBOT) controls.push(...cfg.CONTROLS.MATERIAL);
    }
    const inScope = category !== 'NOT_BUSINESS_PARTNER';
    const refKeys = [catInfo.reference, inScope ? 'SNS_16_2563' : null, inScope ? 'SNS_16_2563_FAQ' : null, ...overlays.map(o => o.reference && o.reference.key)].filter(Boolean);
    const references = [...new Set(refKeys)].map(k => refInfo(k, cfg));

    // 8) ความเชื่อมั่น & การกำกับโดยมนุษย์
    const status = missing.length ? 'NEEDS_INFO' : 'CLASSIFIED';
    const confidence = missing.length >= 2 ? 'LOW' : (missing.length === 1 || ftInferred) ? 'MEDIUM' : 'HIGH';
    const escalate = catInfo.rank >= 5 || trace.some(t => t.startsWith('⚠'));
    const followUpQuestions = missing.map(m => {
      if (m.startsWith('factor:')) {
        const f = cfg.MATERIALITY_FACTORS.find(x => x.key === m.slice(7));
        return { key: m, question: `${f.th} — ใช่หรือไม่` };
      }
      return { key: m, question: cfg.QUESTIONS[m] };
    });

    return {
      id: a.id,
      title: a.title,
      description: a.description,
      functionType: a.functionType,
      functionTypeInferred: ftInferred,
      strategicFunction: strategic ? strategic.code : (a.strategicFunction || null),
      status,
      category,
      categoryInfo: catInfo,
      clause: catInfo.clause,
      provisional: status === 'NEEDS_INFO',
      confidence,
      materiality,
      reportToBOT,
      suggestions,
      strategicSuggestions,
      trace,
      followUpQuestions,
      optionalQuestions,
      overlays,
      controls,
      references,
      piiWarning,
      humanReview: {
        required: true,
        reviewerRole: escalate ? 'DBR / Legal (escalation) และผู้มีอำนาจอนุมัติตามนโยบายการใช้บริการจากพันธมิตรทางธุรกิจ' : 'เจ้าของงาน (1st line) และ Compliance/DBR ผู้สอบทาน',
        escalate,
        note: 'ผลนี้เป็นข้อเสนอของ agent — ต้องให้ผู้สอบทานยืนยันหรือปรับแก้ (override) พร้อมเหตุผลก่อนนำไปใช้'
      },
      configVersion: cfg.VERSION,
      disclaimer: DISCLAIMER
    };
  }

  /** ผู้สอบทาน (มนุษย์) ยืนยัน/ปรับผลการจัดประเภท — ต้องมีเหตุผลเมื่อเปลี่ยนผล */
  function review(result, { reviewer, decision, finalCategory, reason, ts } = {}, cfg = DEFAULT_CFG) {
    if (!reviewer || !String(reviewer).trim()) throw new Error('ต้องระบุผู้สอบทาน (ตำแหน่ง/หน่วยงาน)');
    if (!['CONFIRM', 'OVERRIDE'].includes(decision)) throw new Error('decision ต้องเป็น CONFIRM หรือ OVERRIDE');
    if (decision === 'CONFIRM' && result.status === 'NEEDS_INFO') throw new Error('ยืนยันไม่ได้ — ยังมีคำถามที่ต้องตอบ (ผลเป็นแบบชั่วคราว)');
    if (decision === 'OVERRIDE') {
      if (!cfg.CATEGORIES[finalCategory]) throw new Error('ประเภทที่ปรับไม่ถูกต้อง');
      if (!reason || String(reason).trim().length < 10) throw new Error('การปรับผล (override) ต้องระบุเหตุผลอย่างน้อย 10 ตัวอักษร');
    }
    return {
      ...result,
      review: {
        reviewer: String(reviewer).trim(),
        decision,
        agentCategory: result.category,
        finalCategory: decision === 'CONFIRM' ? result.category : finalCategory,
        reason: reason || '',
        ts: ts || new Date().toISOString()
      }
    };
  }

  function classifyBatch(items, cfg = DEFAULT_CFG) {
    return (items || []).map(i => classify(i, cfg));
  }

  const csvCell = v => {
    const s = String(v == null ? '' : v);
    // ป้องกัน CSV/formula injection เมื่อเปิดใน Excel
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };

  function toCSV(results) {
    const head = ['id', 'title', 'functionType', 'strategicFunction', 'agentCategory', 'categoryTh', 'clause', 'status', 'confidence', 'materialityScore', 'reportToBOT', 'escalate', 'overlays', 'finalCategory', 'reviewer', 'reviewDecision', 'reviewReason', 'reviewTs'];
    const rows = results.map(r => [
      r.id, r.title, r.functionType, r.strategicFunction || '', r.category, r.categoryInfo.th, r.clause, r.status, r.confidence,
      r.materiality ? r.materiality.score : '', r.reportToBOT ? 'Y' : 'N', r.humanReview.escalate ? 'Y' : 'N', r.overlays.map(o => o.id).join('|'),
      r.review ? r.review.finalCategory : '', r.review ? r.review.reviewer : '', r.review ? r.review.decision : '',
      r.review ? r.review.reason : '', r.review ? r.review.ts : ''
    ]);
    return '\uFEFF' + [head, ...rows].map(row => row.map(csvCell).join(',')).join('\n');
  }

  return { classify, classifyBatch, review, suggestFunctionType, suggestStrategicFunctions, maskPII, toCSV, DISCLAIMER };
});
