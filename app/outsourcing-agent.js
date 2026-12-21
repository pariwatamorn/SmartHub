/*
 * KTB Smart Legal & Compliance Hub — Outsourcing Classification Agent (engine)
 * จัดประเภทกลุ่มงานที่ใช้บริการจากบุคคลภายนอกตามหลักเกณฑ์ ธปท. (เกณฑ์ใน outsourcing-config.js)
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
      recurring: tri(input.recurring),
      bankFunction: tri(input.bankFunction),
      exclusion: input.exclusion || null,
      decisionAuthority: tri(input.decisionAuthority),
      offshore: tri(input.offshore),
      subOutsourcing: tri(input.subOutsourcing),
      cloud: tri(input.cloud),
      providerType: input.providerType || null,
      factors
    };
  }

  function refInfo(key, cfg) {
    const r = cfg.REFERENCES[key];
    return r ? { key, ...r } : null;
  }

  /**
   * จัดประเภทงาน 1 รายการ
   * @returns {{status:'CLASSIFIED'|'NEEDS_INFO', category, categoryInfo, confidence, trace, followUpQuestions,
   *            controls, overlays, references, materiality, suggestions, piiWarning, humanReview, disclaimer}}
   */
  function classify(input, cfg = DEFAULT_CFG) {
    const a = normalize(input || {}, cfg);
    const trace = [];
    const missing = [];
    const ask = key => { if (!missing.includes(key)) missing.push(key); };

    // 0) PDPA guard
    const piiWarning = a.piiFound.length
      ? `พบข้อมูลที่อาจเป็นข้อมูลส่วนบุคคล (${a.piiFound.join(', ')}) — ระบบปิดบังให้แล้ว กรุณาอย่าใส่ข้อมูลระบุตัวบุคคลในคำอธิบายงาน (หลัก data minimization ตาม PDPA)`
      : null;

    // 1) ประเภทกลุ่มงาน
    const suggestions = suggestFunctionType(a.text, cfg);
    let ftInferred = false;
    if (!a.functionType) {
      if (suggestions.length) {
        a.functionType = suggestions[0].code;
        ftInferred = true;
        trace.push(`ประเภทกลุ่มงาน (อนุมานจากคำอธิบาย — ต้องยืนยัน): "${suggestions[0].th}" จากคำสำคัญ ${suggestions[0].matched.map(m => `"${m}"`).join(', ')}`);
      } else {
        a.functionType = 'OTHER';
        ask('functionType');
        trace.push('ไม่สามารถอนุมานประเภทกลุ่มงานจากคำอธิบายได้ — ใช้ "อื่น ๆ" และประเมินจากปัจจัยนัยสำคัญ');
      }
    }
    const ft = cfg.FUNCTION_TYPES.find(f => f.code === a.functionType) || cfg.FUNCTION_TYPES.find(f => f.code === 'OTHER');
    if (!ftInferred && a.functionType !== 'OTHER') trace.push(`ประเภทกลุ่มงาน (ผู้ใช้ระบุ): "${ft.th}" → จุดตั้งต้น ${ft.baseline}`);

    // 2) เข้าข่าย outsourcing หรือไม่
    let category = null;
    const excl = cfg.EXCLUSIONS.find(e => e.code === a.exclusion);
    if (excl && excl.code !== 'NONE') {
      category = 'NOT_OUTSOURCING';
      trace.push(`เข้าข้อยกเว้น: "${excl.th}" → ไม่เข้าข่าย outsourcing (ต้องตรวจสอบกับนิยามในประกาศฉบับจริง)`);
      if (ft.baseline === 'PROHIBITED' || ft.baseline === 'MATERIAL') {
        trace.push(`⚠ ขัดแย้ง: ประเภทกลุ่มงานเป็นงาน ${ft.baseline} แต่ถูกระบุเป็นข้อยกเว้น — ควรให้ DBR สอบทานเป็นพิเศษ`);
      }
    } else if (a.recurring === false) {
      category = 'NOT_OUTSOURCING';
      trace.push('เป็นบริการครั้งคราว ไม่ต่อเนื่อง → โดยทั่วไปไม่เข้าข่าย outsourcing (ยังต้องบริหารความเสี่ยงคู่ค้า)');
    } else if (a.bankFunction === false) {
      category = 'NOT_OUTSOURCING';
      trace.push('ไม่ใช่งานที่ธนาคารต้องทำเองตามปกติ → โดยทั่วไปไม่เข้าข่าย outsourcing');
    } else {
      if (a.exclusion == null) ask('exclusion');
      if (a.recurring == null) ask('recurring');
      if (a.bankFunction == null) ask('bankFunction');
      trace.push(missing.some(m => ['exclusion', 'recurring', 'bankFunction'].includes(m))
        ? 'ขอบเขต: ข้อมูลยังไม่ครบ — ถือว่าเข้าข่าย outsourcing ไว้ก่อน (conservative)'
        : 'ขอบเขต: เป็นงานต่อเนื่องที่ธนาคารต้องทำเองตามปกติ และไม่เข้าข้อยกเว้น → เข้าข่าย outsourcing');
    }

    // 3) งานที่ต้องคงไว้กับธนาคาร
    if (!category) {
      if (a.decisionAuthority === true || ft.baseline === 'PROHIBITED') {
        category = 'PROHIBITED';
        trace.push(a.decisionAuthority === true
          ? 'ผู้ให้บริการได้รับอำนาจตัดสินใจแทนธนาคาร → เป็นงานที่ต้องคงไว้กับธนาคาร'
          : `ประเภท "${ft.th}" เป็นงานที่ต้องคงอำนาจตัดสินใจ/ความรับผิดชอบไว้กับธนาคาร`);
      } else if (a.decisionAuthority == null && ft.baseline !== 'SUPPORT') {
        ask('decisionAuthority');
      }
    }

    // 4) นัยสำคัญ (materiality)
    let materiality = null;
    if (!category) {
      let score = 0, unknownWeight = 0;
      const hits = [], criticalHits = [], unknownCritical = [];
      cfg.MATERIALITY_FACTORS.forEach(f => {
        const v = a.factors[f.key];
        if (v === true) { score += f.weight; hits.push(f); if (f.critical) criticalHits.push(f); }
        else if (v == null) { unknownWeight += f.weight; if (f.critical) unknownCritical.push(f); }
      });
      const thr = cfg.MATERIALITY_THRESHOLD;
      materiality = { score, threshold: thr, factors: hits.map(f => f.key), critical: criticalHits.map(f => f.key) };
      if (hits.length) trace.push(`ปัจจัยนัยสำคัญที่พบ: ${hits.map(f => `${f.th} (+${f.weight}${f.critical ? ', วิกฤต' : ''})`).join('; ')} รวม ${score} คะแนน (เกณฑ์ ${thr})`);

      let material;
      if (ft.baseline === 'MATERIAL') {
        material = true;
        trace.push(`ประเภท "${ft.th}" ถือเป็นงานสำคัญ (Material) โดยปริยาย`);
      } else if (criticalHits.length) {
        material = true;
        trace.push(`มีปัจจัยวิกฤต (${criticalHits.map(f => f.th).join('; ')}) → Material`);
      } else if (score >= thr) {
        material = true;
        trace.push(`คะแนนนัยสำคัญ ${score} ≥ ${thr} → Material`);
      } else if (unknownCritical.length || score + unknownWeight >= thr) {
        material = true; // conservative
        cfg.MATERIALITY_FACTORS.filter(f => a.factors[f.key] == null).forEach(f => ask(`factor:${f.key}`));
        trace.push(`คะแนนนัยสำคัญปัจจุบัน ${score} < ${thr} แต่ยังมีปัจจัยที่ไม่ทราบ ซึ่งอาจทำให้เป็นงานสำคัญ → ถือเป็น Material ไว้ก่อน (conservative)`);
      } else {
        material = false;
        trace.push(`คะแนนนัยสำคัญ ${score} < ${thr} และไม่มีปัจจัยวิกฤต → งานสนับสนุนทั่วไป (Non-material)`);
      }
      materiality.material = material;

      // 5) ปัจจัยที่อาจต้องขออนุญาต ธปท.
      if (material) {
        const trig = [];
        if (a.offshore === true) trig.push(cfg.APPROVAL_TRIGGERS.find(t => t.key === 'offshore'));
        if (a.subOutsourcing === true) trig.push(cfg.APPROVAL_TRIGGERS.find(t => t.key === 'subOutsourcing'));
        if (trig.length) {
          category = 'MATERIAL_APPROVAL';
          trace.push(`งานสำคัญที่มีปัจจัย: ${trig.map(t => t.th).join('; ')} → อาจต้องขออนุญาต/ขอความเห็นชอบ ธปท. ก่อน (${cfg.VERIFY}เงื่อนไขในประกาศฉบับจริง)`);
        } else {
          if (a.offshore == null) ask('offshore');
          if (a.subOutsourcing == null) ask('subOutsourcing');
          if (a.offshore == null || a.subOutsourcing == null) {
            category = 'MATERIAL_APPROVAL';
            trace.push('ยังไม่ทราบที่ตั้งผู้ให้บริการ/การส่งต่อช่วง → ถือว่าอาจต้องขออนุญาตไว้ก่อน (conservative)');
          } else {
            category = 'MATERIAL';
            trace.push('ผู้ให้บริการและข้อมูลอยู่ในประเทศ และไม่มีการส่งต่อช่วง → Material ภายใต้หลักเกณฑ์ปกติ');
          }
        }
        if (a.providerType === 'INTRA_GROUP') trace.push(`ผู้ให้บริการอยู่ในกลุ่มธุรกิจทางการเงิน — ประกาศอาจมีข้อผ่อนปรนบางส่วน (${cfg.VERIFY})`);
      } else {
        category = 'NON_MATERIAL';
      }
    }

    // 6) Overlays จาก regulator อื่น
    const overlays = cfg.OVERLAYS.filter(o => { try { return o.when(a); } catch (e) { return false; } })
      .map(o => ({ id: o.id, text: o.text, reference: refInfo(o.ref, cfg) }));

    // 7) Controls & references
    const catInfo = cfg.CATEGORIES[category];
    let controls = [...cfg.CONTROLS.BASE];
    if (category === 'PROHIBITED') controls = [...cfg.CONTROLS.PROHIBITED, ...controls];
    if (category === 'MATERIAL' || category === 'MATERIAL_APPROVAL') controls.push(...cfg.CONTROLS.MATERIAL);
    if (category === 'MATERIAL_APPROVAL') controls.push(...cfg.CONTROLS.MATERIAL_APPROVAL);
    const refKeys = [catInfo.reference, ...overlays.map(o => o.reference && o.reference.key)].filter(Boolean);
    const references = [...new Set(refKeys)].map(k => refInfo(k, cfg));

    // 8) ความเชื่อมั่น & การกำกับโดยมนุษย์
    const status = missing.length ? 'NEEDS_INFO' : 'CLASSIFIED';
    const confidence = missing.length >= 2 || (a.functionType === 'OTHER' && !materiality?.factors.length) ? 'LOW'
      : (missing.length === 1 || ftInferred) ? 'MEDIUM' : 'HIGH';
    const escalate = catInfo.rank >= 4 || trace.some(t => t.startsWith('⚠'));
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
      status,
      category,
      categoryInfo: catInfo,
      provisional: status === 'NEEDS_INFO',
      confidence,
      materiality,
      suggestions,
      trace,
      followUpQuestions,
      overlays,
      controls,
      references,
      piiWarning,
      humanReview: {
        required: true,
        reviewerRole: escalate ? 'DBR / Legal (escalation) และผู้มีอำนาจอนุมัติตามนโยบาย outsourcing' : 'เจ้าของงาน (1st line) และ Compliance/DBR ผู้สอบทาน',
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
    const head = ['id', 'title', 'functionType', 'agentCategory', 'categoryTh', 'status', 'confidence', 'materialityScore', 'escalate', 'overlays', 'finalCategory', 'reviewer', 'reviewDecision', 'reviewReason', 'reviewTs'];
    const rows = results.map(r => [
      r.id, r.title, r.functionType, r.category, r.categoryInfo.th, r.status, r.confidence,
      r.materiality ? r.materiality.score : '', r.humanReview.escalate ? 'Y' : 'N', r.overlays.map(o => o.id).join('|'),
      r.review ? r.review.finalCategory : '', r.review ? r.review.reviewer : '', r.review ? r.review.decision : '',
      r.review ? r.review.reason : '', r.review ? r.review.ts : ''
    ]);
    return '\uFEFF' + [head, ...rows].map(row => row.map(csvCell).join(',')).join('\n');
  }

  return { classify, classifyBatch, review, suggestFunctionType, maskPII, toCSV, DISCLAIMER };
});
