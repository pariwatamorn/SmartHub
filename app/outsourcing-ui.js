/* UI — Outsourcing Classification Agent (vanilla JS, ไม่มี dependency ภายนอก, ไม่ส่งข้อมูลออกนอกเบราว์เซอร์) */
(function () {
  'use strict';
  const CFG = window.OUTSOURCING_CONFIG;
  const A = window.OutsourcingAgent;
  const STORE_KEY = 'smarthub-outsourcing-v1';
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const nowTs = () => new Date().toISOString();

  let state = load() || { currentUser: '', cases: [], auditLog: [] };
  let current = null; // ผลล่าสุดที่ยังไม่ได้บันทึก

  function load() { try { return JSON.parse(localStorage.getItem(STORE_KEY)); } catch (e) { return null; } }
  function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* ใช้ export แทน */ } }
  function log(action, detail) {
    state.auditLog.push({ ts: nowTs(), user: state.currentUser || '(ไม่ระบุ)', action, detail });
    save();
  }

  // ---------------- tabs ----------------
  $('#tabs').addEventListener('click', e => {
    const b = e.target.closest('button[data-tab]');
    if (!b) return;
    document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('active', x === b));
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + b.dataset.tab));
    renderAll();
  });
  $('#currentUser').value = state.currentUser || '';
  $('#currentUser').addEventListener('change', e => { state.currentUser = e.target.value.trim(); save(); });

  // ---------------- form ----------------
  const triSelect = (name, label) => `
    <label class="seg">${esc(label)}
      <select name="${name}"><option value="">ไม่ทราบ</option><option value="true">ใช่</option><option value="false">ไม่ใช่</option></select>
    </label>`;

  function renderForm() {
    const ftOpts = ['<option value="">— ให้ Agent แนะนำจากคำอธิบาย —</option>']
      .concat(CFG.FUNCTION_TYPES.map(f => `<option value="${f.code}">${esc(f.th)}</option>`)).join('');
    const exOpts = ['<option value="">ไม่ทราบ</option>'].concat(CFG.EXCLUSIONS.map(e => `<option value="${e.code}">${esc(e.th)}</option>`)).join('');
    const pvOpts = ['<option value="">ไม่ทราบ</option>'].concat(CFG.PROVIDER_TYPES.map(p => `<option value="${p.code}">${esc(p.th)}</option>`)).join('');
    $('#caseForm').innerHTML = `
      <label>รหัสรายการ <input name="id" placeholder="เช่น OS-2027-001"></label>
      <label>ชื่องาน/บริการ <input name="title" required placeholder="เช่น จ้าง call center รับเรื่องลูกค้าบัตรเครดิต"></label>
      <label class="wide">คำอธิบายขอบเขตงาน (ไม่ใส่ข้อมูลส่วนบุคคล)
        <textarea name="description" placeholder="งานที่ผู้ให้บริการทำ ข้อมูลที่เข้าถึง ระบบที่เกี่ยวข้อง ที่ตั้งการปฏิบัติงาน"></textarea>
        <span class="sugg hint" id="suggBox"></span>
      </label>
      <label class="wide">ประเภทกลุ่มงาน <select name="functionType">${ftOpts}</select></label>
      <h3 class="wide">ก. ขอบเขต — เข้าข่าย outsourcing หรือไม่</h3>
      ${triSelect('recurring', CFG.QUESTIONS.recurring)}
      ${triSelect('bankFunction', CFG.QUESTIONS.bankFunction)}
      <label class="seg">${esc(CFG.QUESTIONS.exclusion)}<select name="exclusion">${exOpts}</select></label>
      ${triSelect('decisionAuthority', CFG.QUESTIONS.decisionAuthority)}
      <h3 class="wide">ข. ปัจจัยนัยสำคัญ (Materiality)</h3>
      ${CFG.MATERIALITY_FACTORS.map(f => triSelect('f_' + f.key, f.th + (f.critical ? ' [ปัจจัยวิกฤต]' : ` [+${f.weight}]`))).join('')}
      <h3 class="wide">ค. ผู้ให้บริการและที่ตั้ง</h3>
      ${triSelect('offshore', CFG.QUESTIONS.offshore)}
      ${triSelect('subOutsourcing', CFG.QUESTIONS.subOutsourcing)}
      ${triSelect('cloud', 'ใช้บริการ Cloud Computing หรือไม่')}
      <label class="seg">${esc(CFG.QUESTIONS.providerType)}<select name="providerType">${pvOpts}</select></label>`;
    const desc = $('#caseForm [name=description]'), title = $('#caseForm [name=title]');
    const upd = () => renderSuggestions(`${title.value}\n${desc.value}`);
    desc.addEventListener('input', upd); title.addEventListener('input', upd);
  }

  function renderSuggestions(text) {
    const s = A.suggestFunctionType(text, CFG);
    $('#suggBox').innerHTML = s.length
      ? 'Agent แนะนำประเภท: ' + s.map(x => `<button type="button" class="btn secondary" data-ft="${x.code}" title="คำสำคัญ: ${esc(x.matched.join(', '))}">${esc(x.th)}</button>`).join('')
      : '';
    $('#suggBox').querySelectorAll('[data-ft]').forEach(b => b.addEventListener('click', () => { $('#caseForm [name=functionType]').value = b.dataset.ft; }));
  }

  function readForm() {
    const f = new FormData($('#caseForm'));
    const g = k => f.get(k) || null;
    const factors = {};
    CFG.MATERIALITY_FACTORS.forEach(x => { factors[x.key] = g('f_' + x.key); });
    return {
      id: g('id') || `OS-${Date.now().toString(36).toUpperCase()}`,
      title: g('title') || '', description: g('description') || '', functionType: g('functionType'),
      recurring: g('recurring'), bankFunction: g('bankFunction'), exclusion: g('exclusion'), decisionAuthority: g('decisionAuthority'),
      offshore: g('offshore'), subOutsourcing: g('subOutsourcing'), cloud: g('cloud'), providerType: g('providerType'), factors
    };
  }

  function fillForm(input) {
    const form = $('#caseForm');
    form.reset();
    const set = (k, v) => { const el = form.elements[k]; if (el && v != null) el.value = String(v); };
    ['id', 'title', 'description', 'functionType', 'recurring', 'bankFunction', 'exclusion', 'decisionAuthority', 'offshore', 'subOutsourcing', 'cloud', 'providerType'].forEach(k => set(k, input[k]));
    Object.entries(input.factors || {}).forEach(([k, v]) => set('f_' + k, v));
    renderSuggestions(`${input.title || ''}\n${input.description || ''}`);
  }

  // ---------------- result ----------------
  const catPill = code => { const c = CFG.CATEGORIES[code]; return c ? `<span class="pill" style="background:${c.color}">${esc(c.th)}</span>` : '-'; };
  const confTh = { HIGH: 'สูง', MEDIUM: 'ปานกลาง', LOW: 'ต่ำ' };

  function renderResult(r) {
    const c = r.categoryInfo;
    const refs = r.references.map(x => `<li>[${esc(x.regulator)}] ${esc(x.title)} — ${esc(x.number)} ${x.verified ? '' : '<span class="tag">ต้องตรวจสอบ</span>'}</li>`).join('');
    $('#resultCard').innerHTML = `
      <h2>ผลการวิเคราะห์ของ Agent</h2>
      ${r.piiWarning ? `<div class="note">⚠ ${esc(r.piiWarning)}</div>` : ''}
      <div class="cat" style="background:${c.color}">${r.provisional ? '[ผลชั่วคราว] ' : ''}${esc(c.th)}</div>
      <p>${esc(c.summary)}</p>
      <p><b>สถานะ:</b> ${r.status === 'CLASSIFIED' ? 'จัดประเภทได้ครบ' : 'ต้องการข้อมูลเพิ่ม'} · <b>ความเชื่อมั่น:</b> ${confTh[r.confidence]}
        ${r.materiality ? ` · <b>คะแนนนัยสำคัญ:</b> ${r.materiality.score}/${r.materiality.threshold}` : ''}
        ${r.humanReview.escalate ? ' · <span class="pill status-FAIL">ต้อง escalate</span>' : ''}</p>
      ${r.followUpQuestions.length ? `<div class="ask"><b>Agent ต้องการคำตอบเพิ่มเติมก่อนยืนยันผล:</b><ol>${r.followUpQuestions.map(q => `<li>${esc(q.question)}</li>`).join('')}</ol></div>` : ''}
      <h3>เหตุผล (reasoning trace)</h3>
      <ol class="trace">${r.trace.map(t => `<li>${esc(t)}</li>`).join('')}</ol>
      <h3>สิ่งที่ต้องดำเนินการ</h3><p>${esc(c.action)}</p>
      <h3>Checklist การควบคุมขั้นต่ำ</h3><ul>${r.controls.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
      ${r.overlays.length ? `<h3>ข้อกำหนดจาก regulator อื่นที่เกี่ยวข้อง</h3><ul>${r.overlays.map(o => `<li><b>${esc(o.id)}</b> — ${esc(o.text)}</li>`).join('')}</ul>` : ''}
      <h3>แหล่งอ้างอิง</h3><ul>${refs}</ul>
      <div class="info"><b>การสอบทานโดยมนุษย์ (Human-in-the-loop):</b> ${esc(r.humanReview.note)}<br>ผู้สอบทานที่แนะนำ: ${esc(r.humanReview.reviewerRole)}</div>
      <div class="actions"><button class="btn" id="btnSave">บันทึกเข้าทะเบียน (รอสอบทาน)</button></div>
      <p class="hint">${esc(r.disclaimer)}</p>`;
    $('#btnSave').addEventListener('click', () => {
      const idx = state.cases.findIndex(x => x.result.id === r.id);
      const entry = { input: current.input, result: r, savedAt: nowTs() };
      if (idx >= 0) state.cases[idx] = entry; else state.cases.push(entry);
      log('CASE_SAVED', `${r.id} → agent: ${r.category} (${r.status}, ความเชื่อมั่น ${r.confidence})`);
      alert('บันทึกแล้ว — สอบทานได้ที่แท็บ 2');
    });
  }

  $('#btnClassify').addEventListener('click', () => {
    const input = readForm();
    if (!input.title.trim()) { alert('กรุณาระบุชื่องาน/บริการ'); return; }
    const r = A.classify(input, CFG);
    input.title = r.title; input.description = r.description; // เก็บเฉพาะข้อความที่ปิดบัง PII แล้ว
    current = { input, result: r };
    log('AGENT_CLASSIFY', `${r.id} → ${r.category} (${r.status})`);
    renderResult(r);
  });
  $('#btnReset').addEventListener('click', () => { $('#caseForm').reset(); $('#suggBox').innerHTML = ''; });
  $('#btnSample').addEventListener('click', () => {
    fillForm({
      id: 'OS-DEMO-01', title: 'จ้างผู้ให้บริการ call center รับเรื่องและติดตามทวงถามหนี้บัตรเครดิต (ข้อมูลสมมติ)',
      description: 'ผู้ให้บริการปฏิบัติงานในประเทศ เข้าถึงข้อมูลลูกค้าเพื่อติดต่อทางโทรศัพท์ในนามธนาคาร',
      recurring: true, bankFunction: true, exclusion: 'NONE', decisionAuthority: false, offshore: false, subOutsourcing: null, cloud: false,
      providerType: 'THIRD_PARTY', factors: { customerImpact: true, customerData: true, serviceCritical: false, criticalIT: false, regulatoryFunction: false, hardToSubstitute: false, highValue: null }
    });
  });

  // ---------------- register & review ----------------
  function renderRegister() {
    const rows = state.cases.map((c, i) => {
      const r = c.result, rv = r.review;
      return `<tr>
        <td>${esc(r.id)}</td><td>${esc(r.title)}</td><td>${catPill(r.category)}${r.provisional ? ' <span class="tag">ชั่วคราว</span>' : ''}</td>
        <td>${confTh[r.confidence]}</td><td>${r.humanReview.escalate ? 'ใช่' : '-'}</td>
        <td>${rv ? `${catPill(rv.finalCategory)}<br><span class="hint">${esc(rv.decision)} โดย ${esc(rv.reviewer)} · ${esc(rv.ts)}${rv.reason ? '<br>เหตุผล: ' + esc(rv.reason) : ''}</span>` : '<span class="hint">รอสอบทาน</span>'}</td>
        <td><button class="btn secondary" data-open="${i}">เปิด</button> <button class="btn secondary" data-review="${i}">สอบทาน</button> <button class="btn danger" data-del="${i}">ลบ</button></td>
      </tr>`;
    }).join('');
    const count = code => state.cases.filter(c => (c.result.review ? c.result.review.finalCategory : c.result.category) === code).length;
    $('#tab-register').innerHTML = `
      <div class="kpis">${Object.values(CFG.CATEGORIES).sort((a, b) => b.rank - a.rank).map(c => `<div class="kpi"><b>${count(c.code)}</b>${esc(c.th)}</div>`).join('')}</div>
      <div class="card">
        <h2>ทะเบียนผลการจัดประเภท</h2>
        <div class="actions">
          <button class="btn secondary" id="btnCsv">Export CSV</button>
          <button class="btn secondary" id="btnJson">Export JSON</button>
          <label class="btn secondary">Import JSON (จัดประเภทเป็นชุด)<input type="file" id="fileImport" accept=".json" hidden></label>
        </div>
        <p class="hint">Import: ไฟล์ JSON เป็น array ของรายการงาน (รูปแบบเดียวกับ input ของ agent — ดู docs/outsourcing-classifier.md)</p>
        <div class="table-wrap"><table>
          <thead><tr><th>รหัส</th><th>งาน</th><th>ผลของ Agent</th><th>ความเชื่อมั่น</th><th>Escalate</th><th>ผลสอบทาน (มนุษย์)</th><th></th></tr></thead>
          <tbody>${rows || '<tr><td colspan="7" class="hint">ยังไม่มีรายการ</td></tr>'}</tbody>
        </table></div>
      </div>`;
    $('#btnCsv').addEventListener('click', () => download('outsourcing-classification.csv', A.toCSV(state.cases.map(c => c.result)), 'text/csv'));
    $('#btnJson').addEventListener('click', () => download('outsourcing-classification.json', JSON.stringify(state, null, 2), 'application/json'));
    $('#fileImport').addEventListener('change', importFile);
    $('#tab-register').querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => {
      const c = state.cases[+b.dataset.open];
      current = c; fillForm(c.input); renderResult(c.result);
      document.querySelector('#tabs [data-tab=classify]').click();
    }));
    $('#tab-register').querySelectorAll('[data-review]').forEach(b => b.addEventListener('click', () => doReview(+b.dataset.review)));
    $('#tab-register').querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
      const c = state.cases[+b.dataset.del];
      if (!confirm(`ลบรายการ ${c.result.id}?`)) return;
      state.cases.splice(+b.dataset.del, 1);
      log('CASE_DELETED', c.result.id);
      renderRegister();
    }));
  }

  function doReview(i) {
    const c = state.cases[i];
    const reviewer = state.currentUser || prompt('ผู้สอบทาน (ตำแหน่ง/หน่วยงาน):');
    if (!reviewer) return;
    const decision = confirm(`ยืนยันผลของ Agent: "${c.result.categoryInfo.th}" ?\n\nOK = ยืนยัน (CONFIRM)\nCancel = ปรับผล (OVERRIDE)`) ? 'CONFIRM' : 'OVERRIDE';
    let finalCategory, reason = '';
    if (decision === 'OVERRIDE') {
      const codes = Object.keys(CFG.CATEGORIES);
      const pick = prompt('ระบุประเภทที่ถูกต้อง:\n' + codes.map((k, n) => `${n + 1}. ${CFG.CATEGORIES[k].th}`).join('\n'));
      finalCategory = codes[Number(pick) - 1];
      if (!finalCategory) return;
      reason = prompt('เหตุผลการปรับผล (อย่างน้อย 10 ตัวอักษร):') || '';
    }
    try {
      c.result = A.review(c.result, { reviewer, decision, finalCategory, reason }, CFG);
      log('HUMAN_REVIEW', `${c.result.id}: ${decision} → ${c.result.review.finalCategory}${reason ? ' — ' + reason : ''}`);
      renderRegister();
    } catch (e) { alert(e.message); }
  }

  function importFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    file.text().then(txt => {
      const items = JSON.parse(txt);
      if (!Array.isArray(items)) throw new Error('ไฟล์ต้องเป็น JSON array');
      const results = A.classifyBatch(items, CFG);
      results.forEach((r, n) => state.cases.push({ input: { ...items[n], title: r.title, description: r.description }, result: r, savedAt: nowTs() }));
      log('BATCH_IMPORT', `${results.length} รายการ`);
      renderRegister();
    }).catch(err => alert('นำเข้าไม่สำเร็จ: ' + err.message));
  }

  function download(name, content, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: type + ';charset=utf-8' }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    log('EXPORT', name);
  }

  // ---------------- criteria ----------------
  function renderCriteria() {
    const cats = Object.values(CFG.CATEGORIES).sort((a, b) => b.rank - a.rank).map(c => `<tr><td>${catPill(c.code)}</td><td>${esc(c.summary)}</td><td>${esc(c.action)}</td></tr>`).join('');
    const fts = CFG.FUNCTION_TYPES.map(f => `<tr><td>${esc(f.th)}</td><td>${esc(f.baseline)}</td><td class="hint">${esc(f.keywords.join(', '))}</td></tr>`).join('');
    const mf = CFG.MATERIALITY_FACTORS.map(f => `<tr><td>${esc(f.th)}</td><td>${f.critical ? 'วิกฤต (Material ทันที)' : '+' + f.weight}</td></tr>`).join('');
    const refs = Object.values(CFG.REFERENCES).map(r => `<tr><td>${esc(r.regulator)}</td><td>${esc(r.title)}</td><td>${esc(r.number)}</td><td>${r.verified ? 'ตรวจแล้ว' : '<span class="tag">ต้องตรวจสอบ</span>'}</td></tr>`).join('');
    $('#tab-criteria').innerHTML = `
      <div class="note">เกณฑ์ทั้งหมดเป็น <b>แม่แบบ</b> (config v${esc(CFG.VERSION)}) ออกแบบจากหลักการของประกาศ ธปท. ว่าด้วยการใช้บริการจากบุคคลภายนอก — DBR ต้องเทียบกับประกาศฉบับจริงและแก้ไขใน <code>app/outsourcing-config.js</code> ก่อนใช้งานจริง</div>
      <div class="card"><h2>ขั้นตอนการตัดสินใจของ Agent</h2><ol>
        <li>ปิดบังข้อมูลส่วนบุคคลในคำอธิบาย (PDPA)</li>
        <li>ระบุประเภทกลุ่มงาน (ผู้ใช้เลือก หรือ agent แนะนำจากคำสำคัญ — ต้องยืนยัน)</li>
        <li>ตรวจขอบเขต: ต่อเนื่อง? เป็นงานของธนาคาร? เข้าข้อยกเว้น? → ถ้าไม่เข้าข่าย = ไม่ใช่ outsourcing</li>
        <li>ตรวจงานที่ต้องคงไว้กับธนาคาร (อำนาจตัดสินใจ/ความรับผิดชอบหลัก)</li>
        <li>ประเมินนัยสำคัญ: ปัจจัยวิกฤต หรือคะแนนรวม ≥ ${CFG.MATERIALITY_THRESHOLD}</li>
        <li>งานสำคัญ + ต่างประเทศ/ส่งต่อช่วง → อาจต้องขออนุญาต ธปท.</li>
        <li>เพิ่มข้อกำหนดจาก regulator อื่น (PDPA, IT Risk, Cloud, CII, Market Conduct, AML, ข้อมูลเครดิต, AI)</li>
        <li>คำตอบ "ไม่ทราบ" → ถามกลับ และให้ผลชั่วคราวแบบเข้มงวดกว่า</li>
        <li>ผู้สอบทาน (มนุษย์) ยืนยันหรือปรับผลพร้อมเหตุผล — บันทึก audit trail</li>
      </ol></div>
      <div class="card"><h2>ประเภทผลลัพธ์</h2><div class="table-wrap"><table><thead><tr><th>ประเภท</th><th>ความหมาย</th><th>สิ่งที่ต้องทำ</th></tr></thead><tbody>${cats}</tbody></table></div></div>
      <div class="grid2">
        <div class="card"><h2>ประเภทกลุ่มงาน</h2><div class="table-wrap"><table><thead><tr><th>กลุ่มงาน</th><th>จุดตั้งต้น</th><th>คำสำคัญ</th></tr></thead><tbody>${fts}</tbody></table></div></div>
        <div class="card"><h2>ปัจจัยนัยสำคัญ</h2><table><thead><tr><th>ปัจจัย</th><th>น้ำหนัก</th></tr></thead><tbody>${mf}</tbody></table></div>
      </div>
      <div class="card"><h2>แหล่งอ้างอิง</h2><div class="table-wrap"><table><thead><tr><th>Regulator</th><th>เรื่อง</th><th>เลขที่/มาตรา</th><th>สถานะ</th></tr></thead><tbody>${refs}</tbody></table></div></div>`;
  }

  function renderAudit() {
    const rows = state.auditLog.slice().reverse().map(l => `<tr><td>${esc(l.ts)}</td><td>${esc(l.user)}</td><td>${esc(l.action)}</td><td>${esc(l.detail)}</td></tr>`).join('');
    $('#tab-audit').innerHTML = `<div class="card"><h2>Audit Trail</h2><div class="table-wrap"><table><thead><tr><th>เวลา (UTC)</th><th>ผู้ใช้</th><th>การกระทำ</th><th>รายละเอียด</th></tr></thead><tbody>${rows || '<tr><td colspan="4" class="hint">ยังไม่มีบันทึก</td></tr>'}</tbody></table></div></div>`;
  }

  function renderAll() {
    const active = document.querySelector('#tabs button.active').dataset.tab;
    if (active === 'register') renderRegister();
    if (active === 'criteria') renderCriteria();
    if (active === 'audit') renderAudit();
  }

  renderForm();
})();
