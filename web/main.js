/* SmartHub web client — ไม่มี dependency; ทุกสิทธิ์บังคับที่ server, UI แสดงตามที่ server อนุญาต */
(function () {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const enc = encodeURIComponent;
  let M = null; // meta
  let seq = 0;  // กันผลลัพธ์ของหน้าเก่าเขียนทับหน้าใหม่

  // ---------- API ----------
  async function api(method, url, body) {
    const res = await fetch('/api' + url, { method, headers: method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-SmartHub': '1' }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) })
      .catch(() => { throw new Error('เชื่อมต่อระบบไม่ได้ กรุณาลองใหม่'); });
    if (res.status === 401 && M && url !== '/login') { await relogin(); return api(method, url, body); } // session หมดอายุ: ไม่ทิ้งฟอร์มที่กรอกค้าง
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(out.error || 'เกิดข้อผิดพลาด'); e.details = out.details; e.status = res.status; throw e; }
    return out;
  }
  const errHtml = e => `${esc(e.message)}${e.details && e.details.length ? `<ul>${e.details.map(d => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}`;
  function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2600); }

  /** dialog แบบฟอร์ม: fields [{name,label,type,value,required}] ; onOk(values) throw ได้ เพื่อแสดง error ในกล่องเดิม */
  function ask({ title, text = '', fields = [], ok = 'ยืนยัน', cancel = true, onOk }) {
    return new Promise(resolve => {
      const d = $('#dialog');
      d.innerHTML = `<form><h2>${esc(title)}</h2>${text ? `<p>${text}</p>` : ''}<div class="err"></div>
        ${fields.map(x => `<label class="field"><span>${esc(x.label)}</span>${x.type === 'textarea' ? `<textarea name="${x.name}" ${x.required ? 'required' : ''}>${esc(x.value)}</textarea>` : x.options ? `<select name="${x.name}">${x.options.map(op => `<option value="${esc(op.v)}" ${op.v === x.value ? 'selected' : ''}>${esc(op.th)}</option>`).join('')}</select>` : `<input name="${x.name}" type="${x.type || 'text'}" value="${esc(x.value)}" ${x.required ? 'required' : ''} ${x.type === 'number' ? 'step="any"' : ''} ${x.auto ? `autocomplete="${x.auto}"` : ''} ${x.list ? 'list="units"' : ''}>`}</label>`).join('')}
        <div class="actions"><button class="primary">${esc(ok)}</button>${cancel ? '<button type="button" data-x>ยกเลิก</button>' : ''}</div></form>`;
      const done = v => { d.oncancel = null; d.close(); resolve(v); };
      d.oncancel = e => { e.preventDefault(); if (cancel) done(null); };
      if (cancel) $('[data-x]', d).onclick = () => done(null);
      $('form', d).onsubmit = async e => {
        e.preventDefault(); const b = $('.primary', d); b.disabled = true;
        const values = Object.fromEntries(new FormData(e.target));
        try { const r = onOk ? await onOk(values) : values; done(r || true); } catch (x) { $('.err', d).innerHTML = errHtml(x); b.disabled = false; }
      };
      if (!d.open) d.showModal();
    });
  }
  let pendingLogin = null;
  function relogin() {
    if (!pendingLogin) pendingLogin = (async () => {
      const box = $('#dialog'), who = M.user.username;
      if (box.open) { location.reload(); return new Promise(() => {}); }
      await ask({ title: 'เซสชันหมดอายุ', text: `กรุณาใส่รหัสผ่านของ ${esc(who)} เพื่อทำงานต่อ ข้อมูลที่กรอกไว้ยังอยู่`, cancel: false, ok: 'เข้าสู่ระบบ', fields: [{ name: 'password', label: 'รหัสผ่าน', type: 'password', required: true, auto: 'current-password' }], onOk: v => api('POST', '/login', { username: who, password: v.password }) });
    })().finally(() => { pendingLogin = null; });
    return pendingLogin;
  }

  // ---------- formatting ----------
  const dt = s => (s ? new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(s + 'T00:00:00Z')) : '–');
  const ts = s => new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Bangkok' }).format(new Date(s));
  const tag = (th, tone) => `<span class="tag ${tone || ''}">${esc(th)}</span>`;
  const SEV = { CRITICAL: ['วิกฤต', 'critical'], HIGH: ['สูง', 'serious'], MEDIUM: ['ปานกลาง', 'warning'], LOW: ['ต่ำ', 'good'] };
  const RAG = { RED: ['แดง', 'critical'], AMBER: ['เหลือง', 'warning'], GREEN: ['เขียว', 'good'] };
  const LV = { VERY_HIGH: 'critical', HIGH: 'serious', MEDIUM: 'warning', LOW: 'good' };
  const levelTag = lv => { const l = M.riskLevels.find(x => x.level === lv); return l ? tag(l.th, LV[lv]) : tag('ยังไม่ครบ'); };
  const ragTag = r => (r ? tag(...RAG[r]) : tag('ยังไม่มีผล'));
  const statusTag = (type, s, th) => { const st = type === 'acp' ? { open: s !== 'APPROVED' } : M.types[type].states[s]; return tag(th || st.th, /RETIRED|NOT_APP/.test(s) ? '' : st.open ? 'busy' : 'good'); };
  const href = x => (x.type === 'acp' ? `#/acp/${x.id.slice(4)}` : `#/r/${enc(x.id)}`);
  const rlink = x => `<a href="${href(x)}">${esc(x.id)}</a>`;
  const over = () => ['COMPLIANCE', 'APPROVER', 'AUDITOR'].includes(M.user.role);
  const second = () => ['COMPLIANCE', 'APPROVER'].includes(M.user.role);
  const head = (h, sub = '', actions = '') => `<div class="head"><div><h1>${h}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="actions noprint">${actions}</div></div>`;

  // ---------- shell ----------
  function nav() {
    const T = M.types, li = k => [`#/list/${k}`, T[k].th];
    if (M.user.role === 'ADMIN') return [['', [['#/users', 'ผู้ใช้และสิทธิ์']]]];
    return [
      ['', [['#/', 'ภาพรวมและงานของฉัน']]],
      ['กฎเกณฑ์', [li('regchange'), li('obligation'), ...(over() ? [['#/universe', 'Compliance Universe']] : [])]],
      ['นโยบายและการควบคุม', [li('policy'), li('control')]],
      ['ความเสี่ยงและแผนงาน', [li('risk'), li('kri'), ['#/acp', 'Annual Compliance Program'], ...(over() ? [['#/bluebook', 'ตรวจตามเกณฑ์ Blue Book']] : [])]],
      ['ทดสอบและแก้ไข', [li('test'), li('issue')]],
      ...(over() ? [['รายงานและการตรวจสอบ', [['#/report', 'รายงานผู้บริหาร'], ['#/audit', 'Audit trail']]]] : [])
    ];
  }
  function shell() {
    $('#app').innerHTML = `<div class="shell"><aside class="side"><div class="logo">SmartHub<small>Compliance Management</small></div>
      <nav aria-label="เมนูหลัก">${nav().map(([g, items]) => `${g ? `<p>${esc(g)}</p>` : ''}${items.map(([h, t]) => `<a href="${h}">${esc(t)}</a>`).join('')}`).join('')}</nav>
      <div class="me"><b>${esc(M.user.display)}</b>${esc(M.roles[M.user.role])}${M.user.unit ? `<br>${esc(M.user.unit)}` : ''}<br><button class="link" id="pw">เปลี่ยนรหัสผ่าน</button><button class="link" id="out">ออกจากระบบ</button></div></aside>
      <main id="main" tabindex="-1"></main></div><datalist id="units">${M.units.map(u => `<option value="${esc(u)}">`).join('')}</datalist>`;
    $('#out').onclick = async () => { await api('POST', '/logout').catch(() => {}); location.hash = ''; location.reload(); };
    $('#pw').onclick = () => passwordDialog(true);
  }
  function passwordDialog(cancel) {
    return ask({ title: 'เปลี่ยนรหัสผ่าน', text: 'อย่างน้อย 12 ตัวอักษร และไม่มีชื่อผู้ใช้ หลังเปลี่ยนต้องเข้าสู่ระบบใหม่', cancel, ok: 'เปลี่ยนรหัสผ่าน', fields: [{ name: 'current', label: 'รหัสผ่านปัจจุบัน', type: 'password', required: true, auto: 'current-password' }, { name: 'next', label: 'รหัสผ่านใหม่', type: 'password', required: true, auto: 'new-password' }], onOk: async v => { await api('POST', '/password', v); location.reload(); } });
  }
  function login() {
    $('#app').innerHTML = `<div class="login"><form><div><h1>SmartHub</h1><p class="muted">ระบบบริหารงานกำกับการปฏิบัติตามกฎเกณฑ์</p></div><div class="err" role="alert"></div>
      <label class="field"><span>ชื่อผู้ใช้</span><input name="username" autocomplete="username" required autofocus></label>
      <label class="field"><span>รหัสผ่าน</span><input name="password" type="password" autocomplete="current-password" required></label>
      <button class="primary">เข้าสู่ระบบ</button></form></div>`;
    $('form').onsubmit = async e => {
      e.preventDefault(); const b = $('button'); b.disabled = true;
      try { await api('POST', '/login', Object.fromEntries(new FormData(e.target))); start(); } catch (x) { $('.err').innerHTML = errHtml(x); b.disabled = false; }
    };
  }
  async function start() {
    try { M = await api('GET', '/meta'); } catch (e) {
      if (e.details && e.details[0] === 'MUST_CHANGE_PASSWORD') return passwordDialog(false);
      login(); if (e.status !== 401) $('.err').innerHTML = errHtml(e); return;
    }
    shell(); route();
  }
  const pages = { '': home, list, r: record, new: createPage, acp, bluebook, universe, report, audit, users, ai };
  async function route() {
    if (!M) return;
    const [, page = '', ...args] = location.hash.replace(/^#/, '').split('/').map(decodeURIComponent);
    if (M.user.role === 'ADMIN' && page !== 'users') { location.replace('#/users'); return; }
    const my = ++seq, main = $('#main');
    $$('.side nav a').forEach(a => { const h = a.getAttribute('href'); if (h === '#/' ? location.hash.length < 3 : location.hash === h || location.hash.startsWith(h + '/')) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    const box = document.createElement('div');
    try {
      if (!Object.hasOwn(pages, page)) throw new Error('ไม่พบหน้านี้');
      const bind = await pages[page](box, ...args);
      if (my !== seq) return;
      box.insertAdjacentHTML('beforeend', '<p class="foot">ข้อมูลนี้เป็นการสนับสนุนการพิจารณาเบื้องต้น มิใช่ความเห็นทางกฎหมายที่สิ้นสุด โปรดสอบทานโดยผู้รับผิดชอบและตรวจสอบกับฉบับกฎเกณฑ์ล่าสุดก่อนนำไปใช้ · ห้ามบันทึกข้อมูลส่วนบุคคลของลูกค้า</p>');
      main.replaceChildren(box); if (bind) bind(box);
    } catch (e) { if (my === seq) { box.innerHTML = `<div class="err">${errHtml(e)}</div>`; main.replaceChildren(box); } }
  }
  const act = async (fn, msg) => { try { await fn(); if (msg) toast(msg); route(); } catch (e) { await ask({ title: 'ดำเนินการไม่สำเร็จ', text: errHtml(e), ok: 'รับทราบ', cancel: false }); route(); } };

  // ---------- home ----------
  function heatHtml(g) {
    let h = '';
    for (let L = 5; L; L--) {
      h += `<div class="ax">${L}</div>`;
      for (let I = 1; I <= 5; I++) { const lv = M.riskLevels.find(x => L * I >= x.min && L * I <= x.max), ids = g[L - 1][I - 1]; h += `<div class="${lv.level}" title="Likelihood ${L} × Impact ${I} = ${L * I} (${esc(lv.th)}) · ${ids.length} รายการ">${ids.slice(0, 3).map(id => `<a href="#/r/${esc(id)}">${esc(id)}</a>`).join('')}${ids.length > 3 ? `<a href="#/list/risk">+${ids.length - 3}</a>` : ''}</div>`; }
    }
    return `<p class="small muted">แกนตั้ง Likelihood หลังการควบคุม · แกนนอน Impact</p><div class="heat">${h}<div class="ax"></div>${[1, 2, 3, 4, 5].map(i => `<div class="ax">${i}</div>`).join('')}</div><div class="legend">${M.riskLevels.map(l => `<span><i class="${l.level}"></i>${esc(l.th)} (${l.min}–${l.max})</span>`).join('')}</div>`;
  }
  const kriTable = k => (k.length ? `<div class="scroll"><table><tr><th>ตัวชี้วัด</th><th>งวด</th><th>ผล</th><th>สถานะ</th></tr>${k.map(x => `<tr><td><a href="${href(x)}">${esc(x.title)}</a>${x.rag === 'RED' ? `<div class="small muted">${esc(x.commentary)}</div>` : ''}</td><td class="num">${esc(x.period || '–')}</td><td class="num">${x.value == null ? '–' : `${esc(x.value)} ${esc(x.uom)}`}</td><td>${ragTag(x.rag)}</td></tr>`).join('')}</table></div>` : '<p class="empty">ยังไม่มี KRI ที่ใช้งาน</p>');
  function tiles(d) {
    const m = d.metrics, red = m.kri.filter(k => k.rag === 'RED').length, t = (h, label, n, sub) => `<a class="tile" href="${h}"><span>${label}</span><b>${n}</b><span>${sub}</span></a>`;
    return `<div class="tiles">
      ${t('#/list/issue', 'Issue ที่ยังไม่ปิด', m.issues.open, m.issues.overdue ? `<span class="late">เกินกำหนด ${m.issues.overdue}</span>` : 'ไม่มีรายการเกินกำหนด')}
      ${t('#/list/regchange', 'กฎเกณฑ์ที่กำลังดำเนินการ', m.regchange.open, m.regchange.overdue ? `<span class="late">มีผลแล้วแต่ยังไม่ปิด ${m.regchange.overdue}</span>` : `มีผลใน 90 วัน ${m.regchange.upcoming.length}`)}
      ${t('#/list/obligation', 'Obligation ที่ไม่มีการควบคุม', m.obligations.noControl.length, `จากทั้งหมด ${m.obligations.total}`)}
      ${t('#/list/risk', 'ความเสี่ยงสูง/สูงมาก', (m.risks.byLevel.HIGH || 0) + (m.risks.byLevel.VERY_HIGH || 0), `จาก ${m.risks.total} · รอสอบทาน ${m.risks.unconfirmed}`)}
      ${t('#/list/kri', 'KRI สีแดง', red, `จาก ${m.kri.length} ตัวชี้วัด`)}
      ${d.acp ? t(`#/acp/${d.acp.year}`, `ACP ${d.acp.year}`, `${d.acp.done}/${d.acp.total}`, `${esc(d.acp.statusTh)}${d.acp.overdue ? ` · <span class="late">เกินกำหนด ${d.acp.overdue}</span>` : ''}`) : ''}
      ${d.blueBook ? t(`#/bluebook/${d.blueBook.year}`, `Blue Book ปี ${d.blueBook.year} (แม่แบบ)`, `${d.blueBook.pass}/${d.blueBook.total}`, d.acp ? `ไม่ผ่าน ${d.blueBook.fail} · เตือน ${d.blueBook.warn}` : 'ปีนี้ยังไม่มี ACP ในระบบ') : ''}</div>`;
  }
  async function home(el) {
    const d = await api('GET', '/dashboard'), m = d.metrics;
    const row = x => `<li><div><a href="${href(x)}">${esc(x.title)}</a><div class="small muted">${esc(x.id)} · ${esc(x.text)}</div></div><div class="small num ${x.overdue ? 'late' : 'muted'}">${x.date ? dt(x.date) : ''}</div></li>`;
    el.innerHTML = head('ภาพรวมและงานของฉัน', `ณ วันที่ ${dt(m.asOf)}`) +
      `<section class="panel"><h2>สิ่งที่ต้องทำ (${d.todo.length})</h2>${d.todo.length ? `<ul class="todo">${d.todo.slice(0, 8).map(row).join('')}</ul>${d.todo.length > 8 ? `<details><summary>แสดงอีก ${d.todo.length - 8} รายการ</summary><ul class="todo">${d.todo.slice(8).map(row).join('')}</ul></details>` : ''}` : '<p class="empty">ไม่มีงานค้างของคุณในขณะนี้</p>'}</section>${tiles(d)}
      <div class="cols"><section class="panel"><h2>Residual risk</h2>${heatHtml(m.risks.heat)}</section><section class="panel"><h2>KRI งวดล่าสุด</h2>${kriTable(m.kri)}</section>
      <section class="panel"><h2>กฎเกณฑ์ที่จะมีผลใน 90 วัน</h2>${m.regchange.upcoming.length ? `<ul class="todo">${m.regchange.upcoming.map(x => `<li><div><a href="${href(x)}">${esc(x.title)}</a><div class="small muted">${esc(x.regulator)} · ${esc(x.statusTh)}</div></div><div class="small num">${dt(x.date)}</div></li>`).join('')}</ul>` : '<p class="empty">ไม่มี</p>'}</section>
      <section class="panel"><h2>เกินกำหนด (${m.overdue.length})</h2>${m.overdue.length ? `<ul class="todo">${m.overdue.slice(0, 10).map(x => `<li><div><a href="${href(x)}">${esc(x.title)}</a><div class="small muted">${esc(x.what)} · ${esc(x.unit)}</div></div><div class="small num late">${dt(x.date)}</div></li>`).join('')}</ul>` : '<p class="empty">ไม่มีรายการเกินกำหนด</p>'}</section></div>`;
  }

  // ---------- list ----------
  async function list(el, type) {
    const T = M.types[type]; if (!T) throw new Error('ไม่พบหน้านี้');
    const rows = await api('GET', `/records?type=${enc(type)}`);
    const extra = { risk: ['Residual', x => (x.level ? `${x.score} ${levelTag(x.level)}` : levelTag())], issue: ['ความรุนแรง', x => tag(...SEV[x.severity])], regchange: ['ผลกระทบ', x => (x.severity ? tag(...SEV[x.severity]) : '–')], kri: ['ผลล่าสุด', x => `${ragTag(x.rag)}<div class="small muted">${esc(x.value || '')}</div>`], obligation: ['การควบคุม', x => (x.controls ? x.controls : '<span class="late">ไม่มี</span>')] }[type];
    const hasDl = ['issue', 'test', 'regchange', 'policy', 'risk'].includes(type), hasReg = T.fields.some(f => f.key === 'regulator');
    el.innerHTML = head(esc(T.th), '', `${rows.length ? `<a class="btn" href="/api/export/${type}" download>ส่งออก CSV</a>` : ''}${type === 'risk' && second() ? '<label class="btn">นำเข้าจากแอป CRA (JSON)<input type="file" id="imp" accept="application/json" hidden></label>' : ''}${type === 'regchange' && T.canCreate ? '<a class="btn" href="#/ai">ร่างด้วย AI</a>' : ''}${T.canCreate ? `<a class="btn primary" href="#/new/${type}">เพิ่ม ${esc(T.short)}</a>` : ''}`) +
      `<section class="panel"><div class="actions noprint"><input class="search" type="search" placeholder="ค้นหารหัส ชื่อเรื่อง หน่วยงาน" aria-label="ค้นหา"><select class="auto" aria-label="กรองสถานะ"><option value="">ทุกสถานะ</option>${Object.entries(T.states).map(([k, s]) => `<option value="${k}">${esc(s.th)}</option>`).join('')}</select><span class="muted small" id="cnt"></span></div><div id="tbl"></div></section>`;
    const draw = () => {
      const q = $('input[type=search]', el).value.trim().toLowerCase(), s = $('select', el).value;
      const v = rows.filter(x => (!s || x.status === s) && (!q || [x.id, x.title, x.unit, x.regulator].join(' ').toLowerCase().includes(q)));
      $('#cnt', el).textContent = `${v.length} จาก ${rows.length} รายการ`;
      $('#tbl', el).innerHTML = v.length ? `<div class="scroll"><table><tr><th>รหัส</th><th>ชื่อเรื่อง</th>${hasReg ? '<th>Regulator</th>' : ''}${extra ? `<th>${extra[0]}</th>` : ''}<th>สถานะ</th>${hasDl ? '<th>กำหนด</th>' : ''}</tr>${v.map(x => `<tr><td class="num">${rlink(x)}</td><td>${esc(x.title)}<div class="small muted">${esc(x.unit)}</div></td>${hasReg ? `<td>${esc(x.regulator)}</td>` : ''}${extra ? `<td>${extra[1](x)}</td>` : ''}<td>${statusTag(type, x.status, x.statusTh)}</td>${hasDl ? `<td class="num ${x.deadline && x.deadline.overdue ? 'late' : ''}">${x.deadline ? dt(x.deadline.date) : '–'}</td>` : ''}</tr>`).join('')}</table></div>`
        : `<p class="empty">${rows.length ? 'ไม่พบรายการตามเงื่อนไข' : 'ยังไม่มีรายการ'}</p>`;
    };
    return () => {
      draw(); $('input[type=search]', el).oninput = draw; $('select', el).onchange = draw;
      if ($('#imp', el)) $('#imp', el).onchange = e => { const file = e.target.files[0]; if (file) act(async () => { let j; try { j = JSON.parse(await file.text()); } catch { throw new Error('ไฟล์ไม่ใช่ JSON ที่ถูกต้อง'); } const r = await api('POST', '/import/cra', { risks: j && j.risks }); toast(`นำเข้า ${r.ids.length} รายการเป็นร่าง`); }); };
    };
  }

  // ---------- form ----------
  const isReq = f => (f.required ? ' <span class="req" aria-hidden="true">*</span>' : '');
  async function formHtml(type, data, keys) {
    const fields = M.types[type].fields.filter(f => keys.includes(f.key)), opts = {};
    await Promise.all([...new Set(fields.filter(f => f.type === 'refs').map(f => f.refType))].map(async t => { opts[t] = await api('GET', `/records?type=${t}`); }));
    return fields.map(f => {
      const v = data[f.key], req = f.required ? 'required' : '', hint = f.hint ? `<span class="small muted">${esc(f.hint)}</span>` : '', wrap = (c, t = 'label') => `<${t} class="field ${f.wide ? 'wide' : ''}"><span>${esc(f.label)}${isReq(f)}</span>${c}${hint}</${t}>`;
      if (f.type === 'refs') {
        const list = opts[f.refType].filter(x => !/RETIRED/.test(x.status) || (v || []).includes(x.id)), hidden = (v || []).filter(id => !list.some(x => x.id === id));
        return wrap(`<div class="pick" role="group" aria-label="${esc(f.label)}">${list.length > 8 ? '<input type="search" placeholder="กรอง" data-filter aria-label="กรองรายการ">' : ''}${list.map(x => `<label><input type="checkbox" name="${f.key}" value="${esc(x.id)}" ${(v || []).includes(x.id) ? 'checked' : ''}><span>${esc(x.id)} ${esc(x.title)}</span></label>`).join('') || '<span class="muted">ยังไม่มีรายการให้เชื่อมโยง</span>'}</div>${hidden.map(id => `<input type="hidden" name="${f.key}" value="${esc(id)}">`).join('')}`, 'div');
      }
      if (f.type === 'textarea') return wrap(`<textarea name="${f.key}" ${req}>${esc(v)}</textarea>`);
      if (f.type === 'select') return wrap(`<select name="${f.key}" ${req}><option value="">– เลือก –</option>${f.options.map(o => `<option value="${esc(o.v)}" ${o.v === v ? 'selected' : ''}>${esc(o.th)}</option>`).join('')}</select>${f.options.some(o => o.guide) ? `<span class="small muted" data-guide="${f.key}"></span>` : ''}`);
      if (f.type === 'unit' && M.user.role === 'RISK_OWNER') return wrap(`<input name="${f.key}" value="${esc(M.user.unit)}" readonly>`);
      return wrap(`<input name="${f.key}" type="${{ date: 'date', number: 'number', url: 'url' }[f.type] || 'text'}" ${f.type === 'number' ? 'min="0" step="any"' : ''} ${f.type === 'unit' ? 'list="units"' : ''} value="${esc(v)}" ${req}>`);
    }).join('');
  }
  function readForm(form, type, keys) {
    const fd = new FormData(form), out = {};
    M.types[type].fields.filter(f => keys.includes(f.key)).forEach(f => { out[f.key] = f.type === 'refs' ? fd.getAll(f.key) : f.type === 'number' ? (fd.get(f.key) === '' ? null : Number(fd.get(f.key))) : fd.get(f.key); });
    return out;
  }
  function liveRisk(form) {
    const run = () => {
      const g = k => { const e = form.elements[k]; return e && e.value ? Number(e.value) : null; };
      $$('[data-guide]', form).forEach(s => { const f = M.types.risk.fields.find(x => x.key === s.dataset.guide), o = f.options.find(x => x.v === g(f.key)); s.textContent = o ? o.guide : ''; });
      const imp = {}; window.SMARTHUB_CONFIG.IMPACT_DIMENSIONS.forEach(d => { imp[d.key] = g(`impact_${d.key}`); });
      const a = window.SmartHubEngine.assessRisk({ likelihood: g('likelihood'), impact: imp, controlDesign: g('controlDesign'), controlOperating: g('controlOperating') });
      $('#live').innerHTML = `<h2>ผลคำนวณตามคะแนนที่เลือก</h2><ol class="plain">${a.explanation.map(x => `<li>${esc(x)}</li>`).join('')}</ol>`;
    };
    form.addEventListener('input', run); run();
  }
  async function editor(el, type, data, keys, title, onSave, back) {
    const html = await formHtml(type, data, keys);
    el.innerHTML = `${head(title)}<form class="panel"><div class="err" role="alert"></div><div class="form">${html}</div>${type === 'risk' ? '<div class="note" id="live"></div>' : ''}<div class="actions"><button class="primary">บันทึก</button><a class="btn" href="${back}" data-back>ยกเลิก</a></div></form>`;
    return () => {
      const form = $('form', el); if (type === 'risk') liveRisk(form);
      $$('[data-filter]', form).forEach(i => { i.oninput = () => $$('label', i.parentNode).forEach(l => { l.hidden = !l.textContent.toLowerCase().includes(i.value.toLowerCase()); }); });
      form.onsubmit = async e => {
        e.preventDefault(); const b = $('.primary', form); b.disabled = true;
        try { await onSave(readForm(form, type, keys)); toast('บันทึกแล้ว'); } catch (x) { $('.err', form).innerHTML = errHtml(x); $('.err', form).scrollIntoView({ block: 'center' }); b.disabled = false; }
      };
    };
  }
  async function createPage(el, type) {
    const T = M.types[type]; if (!T || !T.canCreate) throw new Error('ไม่มีสิทธิ์สร้างรายการนี้');
    const init = { ...(type === 'issue' ? { identifiedDate: M.today } : {}), ...(type === 'risk' ? { lastAssessed: M.today } : {}) };
    return editor(el, type, init, T.fields.filter(f => !(f.editIn && f.editIn.includes('IMPLEMENTING') && f.editIn.length === 1)).map(f => f.key), `เพิ่ม ${esc(T.short)}`, async d => { const r = await api('POST', '/records', { type, data: d }); location.hash = `#/r/${r.id}`; }, `#/list/${type}`);
  }

  // ---------- record ----------
  const show = (f, v) => {
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) return '<span class="muted">–</span>';
    if (f.type === 'select') return esc((f.options.find(o => o.v === v) || { th: v }).th);
    if (f.type === 'date') return dt(v);
    if (f.type === 'url') return `<a href="${esc(v)}" target="_blank" rel="noopener noreferrer">${esc(v)}</a>`;
    return esc(Array.isArray(v) ? v.join(', ') : v);
  };
  const ACTION = { CREATE: 'สร้างรายการ', UPDATE: 'แก้ไข', MEASURE: 'บันทึกผล KRI' };
  function historyItem(type, h) {
    const T = M.types[type], d = h.detail; let t = ACTION[h.action] || h.action, more = '';
    const byAi = d.ai ? `<div>ใช้ร่างจาก AI ${aiLink(d.ai.draftId)}${d.ai.quote ? `<blockquote>${esc(d.ai.quote)}</blockquote>` : ''}</div>` : '';
    if (h.action === 'TRANSITION') t = `${T.states[d.from].th} → ${T.states[d.to].th}`;
    if (h.action === 'MEASURE') more = `งวด ${esc(d.period)} = ${esc(d.value)}${d.previous ? ` (เดิม ${esc(d.previous.value)})` : ''}`;
    if (h.action === 'UPDATE') more = `<details><summary>${Object.keys(d.changes).length} ฟิลด์</summary>${Object.entries(d.changes).map(([k, [a, b]]) => { const f = T.fields.find(x => x.key === k) || { label: k }; return `<div class="pre"><b>${esc(f.label)}</b>: ${show(f, a)} → ${show(f, b)}</div>`; }).join('')}</details>`;
    return `<li><b>${esc(t)}</b>${d.comment ? `<div class="pre">“${esc(d.comment)}”</div>` : ''}<div>${more}</div>${byAi}<div class="small muted">${esc(h.username)} · ${ts(h.ts)}</div></li>`;
  }
  async function record(el, id, mode) {
    const r = await api('GET', `/records/${enc(id)}`), T = M.types[r.type];
    if (mode === 'edit' && r.editable.length) return editor(el, r.type, r.data, r.editable, `แก้ไข ${esc(r.id)}`, async d => { await api('PUT', `/records/${enc(id)}`, { version: r.version, data: d }); location.hash = `#/r/${id}`; }, `#/r/${id}`);
    const links = l => l.map(x => `<li><div>${rlink(x)} ${esc(x.title)}<div class="small muted">${esc(M.types[x.type].th)}</div></div>${statusTag(x.type, x.status, x.statusTh)}</li>`).join('');
    const blocked = r.transitions.filter(t => t.blocked.length);
    el.innerHTML = `<p class="small"><a href="#/list/${r.type}">${esc(T.th)}</a></p>` + head(esc(r.data.title), `${esc(r.id)} · ${statusTag(r.type, r.status, r.statusTh)}`, `${r.canAiAssist ? `<a class="btn" href="#/ai/new/${enc(id)}">ให้ AI ช่วยวิเคราะห์</a>` : ''}${r.editable.length ? `<a class="btn" href="#/r/${enc(id)}/edit">แก้ไข</a>` : ''}${r.canMeasure ? '<button id="measure">บันทึกผล KRI</button>' : ''}${r.transitions.map((t, i) => `<button data-t="${i}" ${t.blocked.length ? 'disabled' : ''} class="${!t.blocked.length && !t.comment ? 'primary' : ''}">${esc(t.th)}</button>`).join('')}`) +
      (blocked.length ? `<div class="note">${blocked.map(t => `<div>“${esc(t.th)}” ยังทำไม่ได้<ul>${t.blocked.map(b => `<li>${esc(b)}</li>`).join('')}</ul></div>`).join('')}</div>` : '') +
      (r.ai ? `<div class="note">${esc(r.ai.by)} จัดทำรายการนี้โดยใช้ร่างจาก AI ${aiLink(r.ai.draftId)} ผู้สอบทานต้องเทียบกับฉบับทางการก่อนอนุมัติ${r.ai.unchanged.length ? `<br>ช่องที่รับจาก AI โดยไม่ได้แก้: ${esc(T.fields.filter(f => r.ai.unchanged.includes(f.key)).map(f => f.label).join(', '))}` : ''}</div>` : '') +
      `<div class="split"><div>${r.assessment ? `<section class="panel"><h2>ผลการประเมิน ${r.assessment.complete ? levelTag(r.assessment.residualLevel) : ''}</h2><ol class="plain">${r.assessment.explanation.map(x => `<li>${esc(x)}</li>`).join('')}</ol></section>` : ''}
      ${r.measurements ? `<section class="panel"><h2>ผลวัดรายงวด</h2>${r.measurements.length ? `<div class="scroll"><table><tr><th>งวด</th><th>ผล (${esc(r.data.uom)})</th><th>สถานะ</th><th>คำอธิบาย</th></tr>${r.measurements.slice().reverse().map(m => `<tr><td class="num">${esc(m.period)}</td><td class="num">${esc(m.value)}</td><td>${ragTag(m.rag)}</td><td>${esc(m.commentary || '–')}</td></tr>`).join('')}</table></div>` : '<p class="empty">ยังไม่มีผลวัด</p>'}</section>` : ''}
      <section class="panel"><h2>รายละเอียด</h2><dl>${T.fields.filter(f => f.type !== 'refs').map(f => `<dt>${esc(f.label)}</dt><dd>${show(f, r.data[f.key])}</dd>`).join('')}</dl></section></div>
      <div><section class="panel"><h2>ความเชื่อมโยง</h2>${r.links.out.length || r.links.in.length ? `<ul class="todo">${links(r.links.out)}${links(r.links.in)}</ul>` : '<p class="empty">ยังไม่เชื่อมโยงกับรายการอื่น</p>'}</section><section class="panel"><h2>ประวัติ</h2><ul class="hist">${r.history.map(h => historyItem(r.type, h)).join('')}</ul></section></div></div>`;
    return () => {
      $$('[data-t]', el).forEach(b => { b.onclick = async () => {
        const t = r.transitions[b.dataset.t];
        const ok = await ask({ title: t.th, text: `${esc(r.id)} ${esc(r.data.title)}`, ok: t.th, fields: [{ name: 'comment', label: t.comment ? 'เหตุผล' : 'ความเห็น (ถ้ามี)', type: 'textarea', required: t.comment }], onOk: v => api('POST', `/records/${enc(id)}/transition`, { action: t.action, version: r.version, comment: v.comment }) });
        if (ok) { toast('บันทึกแล้ว'); route(); }
      }; });
      if (r.canMeasure) $('#measure', el).onclick = async () => {
        const ok = await ask({ title: 'บันทึกผล KRI', text: 'หากเป็นสีแดงต้องอธิบายสาเหตุและแนวทางแก้ไข การบันทึกงวดเดิมซ้ำจะแทนที่ค่าเดิมและเก็บไว้ในประวัติ', ok: 'บันทึก', fields: [{ name: 'period', label: r.data.frequency === 'MONTHLY' ? 'งวด (เช่น 2026-01)' : 'งวด (เช่น 2026-Q1)', required: true }, { name: 'value', label: `ผล (${r.data.uom})`, type: 'number', required: true }, { name: 'commentary', label: 'คำอธิบาย', type: 'textarea' }], onOk: v => api('POST', `/records/${enc(id)}/measurements`, { ...v, value: Number(v.value) }) });
        if (ok) { toast('บันทึกแล้ว'); route(); }
      };
    };
  }

  // ---------- AI ช่วยร่าง RCM ----------
  const aiLink = id => (over() ? `<a href="#/ai/${enc(id)}">${esc(id)}</a>` : esc(id));
  const AI_ST = { RUNNING: ['กำลังวิเคราะห์', 'busy'], DONE: ['รอสอบทาน', 'warning'], FAILED: ['ไม่สำเร็จ', 'critical'] };
  function ai(el, id, target) { return !id || id === 'new' ? aiNew(el, target) : aiReview(el, id); }
  async function aiNew(el, target) {
    if (!second()) throw new Error('ไม่มีสิทธิ์ใช้หน้านี้');
    const back = target ? `#/r/${enc(target)}` : '#/list/regchange';
    const [drafts, rec] = await Promise.all([api('GET', '/ai/drafts'), target ? api('GET', `/records/${enc(target)}`) : null]);
    const mine = drafts.length ? `<section class="panel"><h2>ร่างของฉัน</h2><ul class="todo">${drafts.map(d => `<li><div><a href="#/ai/${enc(d.id)}">${esc(d.title || d.id)}</a><div class="small muted">${esc(d.id)} · ${ts(d.createdAt)}${d.targetId ? ` · สำหรับ ${esc(d.targetId)}` : ''}</div></div>${d.recordId ? tag(`ใช้แล้วที่ ${d.recordId}`, 'good') : tag(...AI_ST[d.status])}</li>`).join('')}</ul></section>` : '';
    const top = head(rec ? `ให้ AI ช่วยวิเคราะห์ ${esc(target)}` : 'ร่าง RCM ด้วย AI', rec ? esc(rec.data.title) : '');
    if (!M.ai) { el.innerHTML = `${top}<section class="panel"><p class="empty">ระบบนี้ยังไม่ได้เปิดใช้ AI ผู้ดูแลระบบเปิดได้เมื่อธนาคารอนุมัติโมเดลและช่องทางเชื่อมต่อแล้ว ระหว่างนี้<a href="#/new/regchange">บันทึก RCM ด้วยตนเอง</a>ได้ตามปกติ</p></section>${mine}`; return; }
    el.innerHTML = `${top}<form class="panel"><div class="err" role="alert"></div><div class="form">
      <label class="field wide"><span>ตัวบทกฎเกณฑ์ฉบับทางการ <span class="req" aria-hidden="true">*</span></span><textarea name="text" class="tall" required minlength="200" maxlength="${M.ai.maxSource}"></textarea><span class="small muted">คัดลอกจากประกาศให้ครบทั้งฉบับ รวมหัวประกาศและข้อที่ว่าด้วยวันมีผลบังคับใช้</span></label>
      <label class="field wide"><span>ลิงก์แหล่งทางการ</span><input name="sourceUrl" type="url" placeholder="https://" value="${esc(rec ? rec.data.sourceUrl : '')}"></label>
      <label class="check wide"><input type="checkbox" name="confirmed" required><span>ยืนยันว่าเป็นตัวบทที่เผยแพร่ทั่วไป ไม่มีข้อมูลภายใน ข้อมูลลับ หรือข้อมูลลูกค้า</span></label></div>
      <p class="small muted">ระบบจะส่งตัวบทนี้${M.ai.shareRegister ? ' พร้อมรายชื่อหน่วยงานและรหัส/ชื่อ Obligation ในทะเบียน' : ''}ไปยังบริการ AI ที่ผู้ดูแลระบบกำหนด${M.ai.shareRegister ? '' : ' โดยไม่ส่งข้อมูลในทะเบียนของธนาคาร'} ผลลัพธ์เป็นร่างให้คุณสอบทาน ไม่ใช่ข้อสรุป</p>
      <div class="actions"><button class="primary">วิเคราะห์</button><a class="btn" href="${back}">ยกเลิก</a></div></form>${mine}`;
    return () => { $('form', el).onsubmit = async e => {
      e.preventDefault(); const b = $('.primary', el), f = new FormData(e.target); b.disabled = true;
      try { const r = await api('POST', '/ai/drafts', { text: f.get('text'), sourceUrl: f.get('sourceUrl'), confirmed: f.get('confirmed') === 'on', recordId: target }); location.hash = `#/ai/${r.id}`; }
      catch (x) { $('.err', el).innerHTML = errHtml(x); $('.err', el).scrollIntoView({ block: 'center' }); b.disabled = false; }
    }; };
  }
  async function aiReview(el, id) {
    const d = await api('GET', `/ai/drafts/${enc(id)}`), T = M.types.regchange, my = seq, label = k => T.fields.find(f => f.key === k).label;
    const again = `#/ai/new${d.target ? `/${enc(d.target.id)}` : ''}`;
    const source = `<details class="panel"><summary>ตัวบทที่ส่งให้ AI วิเคราะห์</summary><div class="pre small">${esc(d.source)}</div></details>`;
    if (d.status !== 'DONE') {
      const run = d.status === 'RUNNING';
      el.innerHTML = head(`ร่างจาก AI ${esc(d.id)}`, tag(...AI_ST[d.status])) + `<section class="panel">${run ? '<p class="empty" role="status">AI กำลังอ่านตัวบท อาจใช้เวลาหลายนาทีหากเอกสารยาว คุณไปทำงานหน้าอื่นก่อนได้ ร่างจะรออยู่ที่หน้า “ร่างด้วย AI”</p>' : `<div class="err">${esc(d.error)}</div><a class="btn" href="${again}">เริ่มใหม่</a>`}</section>${source}`;
      return () => { if (run) setTimeout(() => { if (my === seq) route(); }, 3000); };
    }
    const r = d.result, old = d.target ? d.target.data : {}, keep = (k, v) => (old[k] == null || old[k] === '' ? v : old[k]);
    // ค่าที่คนบันทึกไว้แล้วมาก่อนเสมอ ค่าที่ AI เสนอต่างออกไปแสดงให้เลือกเอง
    const data = { ...Object.fromEntries(Object.entries(r.fields).map(([k, v]) => [k, keep(k, v)])), sourceUrl: keep('sourceUrl', d.sourceUrl), obligationIds: [...new Set([...(old.obligationIds || []), ...r.fields.obligationIds])] };
    const differs = Object.entries(r.fields).filter(([k, v]) => k !== 'obligationIds' && v && data[k] !== v);
    const keys = T.fields.filter(f => f.key !== 'implementationEvidence').map(f => f.key), quote = q => `<blockquote>${esc(q)}</blockquote>`;
    const notes = [...r.warnings, ...r.uncertainties.map(x => `AI ระบุว่าไม่แน่ใจ: ${x}`)];
    const obs = r.obligations.map((o, i) => `<label class="cand"><input type="checkbox" name="ob" value="${i}" ${d.canAccept ? '' : 'disabled'}><span><b>${esc(o.title)}</b> <span class="small muted">${esc([o.clause, M.types.obligation.fields.find(f => f.key === 'kind').options.find(x => x.v === o.kind).th].filter(Boolean).join(' · '))}</span><br>${esc(o.requirement)}${quote(o.quote)}</span></label>`).join('');
    const form = d.canAccept ? await formHtml('regchange', data, keys) : `<dl class="wide">${T.fields.filter(f => r.fields[f.key] != null && f.type !== 'refs').map(f => `<dt>${esc(f.label)}</dt><dd>${show(f, r.fields[f.key])}</dd>`).join('')}</dl>`;
    el.innerHTML = head(`ร่างจาก AI ${esc(d.id)}${d.target ? ` สำหรับ ${esc(d.target.id)}` : ''}`, `${d.recordId ? tag('ใช้แล้ว', 'good') : tag(...AI_ST.DONE)} สั่งโดย ${esc(d.by)} · ${ts(d.finishedAt)} · โมเดล ${esc(d.model)}`, d.recordId ? `<a class="btn" href="#/r/${enc(d.recordId)}">เปิด ${esc(d.recordId)}</a>` : '') +
      `<div class="note"><b>ร่างนี้เขียนโดย AI และอาจผิดหรือตกหล่น</b> ข้อความอ้างอิงทุกข้อมีอยู่จริงในตัวบทที่วาง แต่การสรุปและตีความต้องให้คนตรวจ${notes.length ? `<ul>${notes.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>
      <div class="split even"><form class="panel"><div class="err" role="alert"></div><div class="form">${form}</div>
        <h2 class="gap">Obligation ที่ AI พบ (${r.obligations.length})</h2>${obs ? `${d.canAccept ? '<p class="small muted">เลือกข้อที่ต้องการสร้าง แต่ละข้อจะเป็นร่างสถานะ “ต้องตรวจสอบ” และส่งอนุมัติไม่ได้จนกว่าจะเทียบกับฉบับทางการ</p>' : ''}${obs}` : '<p class="empty">ไม่พบข้อกำหนดที่ยืนยันกับต้นฉบับได้</p>'}
        ${d.canAccept ? `<div class="actions"><button class="primary">${d.target ? `บันทึกลง ${esc(d.target.id)}` : 'สร้าง RCM จากร่างนี้'}</button><a class="btn" href="${d.target ? `#/r/${enc(d.target.id)}` : '#/list/regchange'}">ยังไม่ใช้</a></div>` : ''}</form>
      <div>${d.canAccept && differs.length ? `<section class="panel"><h2>AI เสนอต่างจากที่บันทึกไว้</h2>${differs.map(([k, v]) => `<div class="ev"><b>${esc(label(k))}</b><div class="pre">${show(T.fields.find(f => f.key === k), v)}</div><button type="button" class="link" data-use="${k}">ใช้ค่านี้แทน</button></div>`).join('')}</section>` : ''}
        <section class="panel"><h2>ข้อความอ้างอิงจากตัวบท</h2>${r.evidence.map(e => `<div class="ev"><b>${esc(label(e.key))}</b>${e.items.map(x => `${x.text ? `<div>${esc(x.text)}</div>` : ''}${quote(x.quote)}`).join('')}</div>`).join('')}</section>${source}</div></div>`;
    return () => {
      const f = $('form', el);
      $$('[data-use]', el).forEach(b => { b.onclick = () => { const e = f.elements[b.dataset.use]; e.value = r.fields[b.dataset.use]; e.focus(); b.disabled = true; b.textContent = 'ใส่ในแบบฟอร์มแล้ว'; }; });
      f.onsubmit = async e => {
        e.preventDefault(); const b = $('.primary', f); b.disabled = true;
        try {
          const out = await api('POST', `/ai/drafts/${enc(id)}/accept`, { data: readForm(f, 'regchange', keys), obligations: new FormData(f).getAll('ob').map(Number), version: d.target ? d.target.version : undefined });
          toast(out.obligations.length ? `บันทึกแล้ว พร้อมร่าง Obligation ${out.obligations.length} ข้อ` : 'บันทึกแล้ว'); location.hash = `#/r/${out.id}`;
        } catch (x) { $('.err', f).innerHTML = errHtml(x); $('.err', f).scrollIntoView({ block: 'center' }); b.disabled = false; }
      };
    };
  }

  // ---------- universe ----------
  async function universe(el) {
    const u = await api('GET', '/universe');
    el.innerHTML = head('Compliance Universe', 'หน่วยงานกำกับ 14 ราย ต้องมีความเสี่ยงในทะเบียน หรือบันทึกเหตุผลว่าไม่เกี่ยวข้อง') + `<section class="panel"><div class="scroll"><table><tr><th>หน่วยงานกำกับ</th><th>Obligation</th><th>ความเสี่ยง</th><th>RCM</th><th>ความครอบคลุม</th><th></th></tr>${u.map((x, i) => `<tr><td><b>${esc(x.code)}</b> ${esc(x.th)}${x.rationale ? `<div class="small muted">${esc(x.rationale)}</div>` : ''}</td><td class="num">${x.obligations}</td><td class="num">${x.risks}</td><td class="num">${x.changes}</td><td>${!x.applicable ? tag('ไม่เกี่ยวข้อง') : x.risks ? tag('ครอบคลุม', 'good') : tag('ยังไม่ประเมิน', 'critical')}</td><td>${second() ? `<button class="link" data-i="${i}">แก้ไข</button>` : ''}</td></tr>`).join('')}</table></div></section>`;
    return () => $$('[data-i]', el).forEach(b => { b.onclick = async () => {
      const x = u[b.dataset.i];
      if (await ask({ title: x.th, ok: 'บันทึก', fields: [{ name: 'a', label: 'สถานะ', value: x.applicable ? 'Y' : 'N', options: [{ v: 'Y', th: 'เกี่ยวข้อง' }, { v: 'N', th: 'ไม่เกี่ยวข้อง' }] }, { name: 'rationale', label: 'เหตุผล (บังคับเมื่อไม่เกี่ยวข้อง)', type: 'textarea', value: x.rationale }], onOk: v => api('PUT', `/universe/${x.code}`, { applicable: v.a === 'Y', rationale: v.rationale }) })) { toast('บันทึกแล้ว'); route(); }
    }; });
  }

  // ---------- ACP ----------
  const ACT = { GOVERNANCE: 'กำกับดูแล', REG_CHANGE: 'RCM', REPORTING: 'รายงาน', TRAINING: 'อบรม', CRA: 'CRA', MONITORING: 'Monitoring', TESTING: 'Testing', CSA: 'CSA', NOTE: 'หมายเหตุ' };
  const AST = { PLANNED: ['ตามแผน', ''], IN_PROGRESS: ['กำลังดำเนินการ', 'busy'], DONE: ['เสร็จ', 'good'], 'N/A': ['ไม่ดำเนินการ', ''] };
  async function acp(el, y) {
    const a = await api('GET', `/acp${y ? `?year=${enc(y)}` : ''}`), acts = a.activities || [];
    const years = [...new Set([...a.years.map(x => x.year), a.year])].sort();
    const yr = `<select class="auto" id="yr" aria-label="ปีแผน">${years.map(x => `<option ${x === a.year ? 'selected' : ''}>${x}</option>`).join('')}</select>`;
    const btn = second() ? `<button id="gen" ${a.status && a.status !== 'DRAFT' ? 'disabled' : ''}>${a.status ? 'สร้างร่างใหม่จากทะเบียนความเสี่ยง' : 'สร้างร่าง ACP'}</button><button id="other">ปีอื่น</button>${a.status === 'DRAFT' ? `<button class="primary" id="submit" ${a.blockers.length ? 'disabled' : ''}>เสนออนุมัติ</button>` : ''}${a.canDecide ? '<button id="ret">ส่งกลับแก้ไข</button><button class="primary" id="appr">บันทึกมติอนุมัติ</button>' : ''}` : '';
    el.innerHTML = head(`Annual Compliance Program ${a.year}`, a.status ? statusTag('acp', a.status, a.statusTh) : 'ยังไม่ได้จัดทำ', yr + btn) +
      (a.returned ? `<div class="note">${esc(a.returned)}</div>` : '') +
      (a.blockers && a.blockers.length ? `<div class="note">ยังเสนออนุมัติไม่ได้<ul>${a.blockers.map(b => `<li>${esc(b)}</li>`).join('')}</ul><a href="#/bluebook/${a.year}">ดูผลตรวจตามเกณฑ์ Blue Book</a></div>` : '') +
      (a.approval ? `<section class="panel">อนุมัติโดย ${esc(a.approval.approver)} (${esc(a.approval.role)}) เมื่อ ${dt(a.approval.date)} · มติ ${esc(a.approval.resolutionRef)} · บันทึกโดย ${esc(a.approval.recordedBy)}</section>` : '') +
      `<section class="panel">${acts.length ? `<div class="scroll"><table><tr><th>รหัส</th><th>กิจกรรม</th><th>กำหนด</th><th>ผู้รับผิดชอบ</th><th>สถานะ</th><th></th></tr>${acts.map((x, i) => `<tr><td class="num">${esc(x.id)}<div class="small muted">${esc(ACT[x.type])}</div></td><td>${esc(x.title)}<div class="small muted">${x.riskId ? `<a href="#/r/${esc(x.riskId)}">${esc(x.riskId)}</a> · ` : ''}${esc(x.basis)} · ${esc(x.deliverable)}</div>${x.evidence ? `<div class="small">หลักฐาน: ${esc(x.evidence)}</div>` : ''}</td><td class="num ${x.dueDate && x.dueDate < M.today && !['DONE', 'N/A'].includes(x.status) ? 'late' : ''}">${dt(x.dueDate)}</td><td>${esc(x.owner)}</td><td>${tag(...AST[x.status])}</td><td>${a.canEdit && x.type !== 'NOTE' ? `<button class="link" data-i="${i}">ปรับปรุง</button>` : ''}</td></tr>`).join('')}</table></div>` : '<p class="empty">ระบบจะเสนอกิจกรรมตามระดับ Residual risk ผลลัพธ์เป็นร่างเสมอและต้องผ่านการอนุมัติโดยผู้มีอำนาจ</p>'}</section>`;
    const go = b => api('POST', `/acp/${a.year}/transition`, { version: a.version, ...b }), on = (id, f) => { if ($(id, el)) $(id, el).onclick = f; };
    return () => {
      $('#yr', el).onchange = e => { location.hash = `#/acp/${e.target.value}`; };
      on('#gen', async () => { if (!a.status || await ask({ title: 'สร้างร่างใหม่', text: 'กิจกรรมจะถูกคำนวณใหม่ตามความเสี่ยงปัจจุบัน กิจกรรมเดิมที่เคยปรับปรุงจะคงผู้รับผิดชอบ สถานะ และหลักฐานไว้' })) act(() => api('POST', '/acp', { year: a.year }), 'สร้างร่างแล้ว'); });
      on('#other', async () => { const v = await ask({ title: 'เปิดแผนของปีอื่น', ok: 'เปิด', fields: [{ name: 'year', label: 'ปี ค.ศ.', type: 'number', value: a.year + 1, required: true }] }); if (v) location.hash = `#/acp/${v.year}`; });
      on('#submit', async () => { if (await ask({ title: 'เสนออนุมัติ ACP', ok: 'เสนออนุมัติ', onOk: () => go({ action: 'submit' }) })) route(); });
      on('#ret', async () => { if (await ask({ title: 'ส่งกลับแก้ไข', ok: 'ส่งกลับ', fields: [{ name: 'comment', label: 'เหตุผล', type: 'textarea', required: true }], onOk: v => go({ action: 'return', ...v }) })) route(); });
      on('#appr', async () => { if (await ask({ title: 'บันทึกมติอนุมัติ ACP', text: 'บันทึกผลการอนุมัติที่ผู้มีอำนาจตัดสินแล้ว ระบบไม่อนุมัติแทน', ok: 'บันทึกมติ', fields: [{ name: 'approver', label: 'ผู้อนุมัติ (คณะกรรมการ/ตำแหน่ง)', required: true }, { name: 'role', label: 'อำนาจอนุมัติ', required: true }, { name: 'date', label: 'วันที่อนุมัติ', type: 'date', required: true, value: M.today }, { name: 'resolutionRef', label: 'เลขที่มติ', required: true }], onOk: v => go({ action: 'approve', ...v }) })) route(); });
      $$('[data-i]', el).forEach(b => { b.onclick = async () => {
        const x = acts[b.dataset.i];
        if (await ask({ title: x.id, text: esc(x.title), ok: 'บันทึก', fields: [...(a.status === 'DRAFT' ? [{ name: 'owner', label: 'ผู้รับผิดชอบ', value: x.owner, required: true }] : []), { name: 'status', label: 'สถานะ', value: x.status, options: Object.entries(AST).map(([v, [th]]) => ({ v, th })) }, { name: 'evidence', label: 'หลักฐาน/เหตุผล (บังคับเมื่อเสร็จหรือไม่ดำเนินการ)', type: 'textarea', value: x.evidence }], onOk: v => api('PUT', `/acp/${a.year}/activities/${enc(x.id)}`, { version: a.version, ...v }) })) { toast('บันทึกแล้ว'); route(); }
      }; });
    };
  }
  const BB = { PASS: ['ผ่าน', 'good'], WARN: ['เตือน', 'warning'], FAIL: ['ไม่ผ่าน', 'critical'], 'N/A': ['ไม่ใช้', ''] };
  async function bluebook(el, y) {
    const b = await api('GET', `/bluebook${y ? `?year=${enc(y)}` : ''}`);
    el.innerHTML = head(`ตรวจตามเกณฑ์ Blue Book — ACP ${b.year}`, `ผ่าน ${b.summary.pass} · เตือน ${b.summary.warn} · ไม่ผ่าน ${b.summary.fail} จาก ${b.summary.total} ข้อ`) +
      `<div class="note">เกณฑ์ชุดนี้เป็นแม่แบบ ยังไม่ได้เทียบกับ Blue Book ฉบับจริง จึงใช้อ้างเป็นผลการประเมินอย่างเป็นทางการไม่ได้</div><section class="panel"><div class="scroll"><table><tr><th>ข้อ</th><th>ข้อกำหนด</th><th>ผล</th><th>สิ่งที่ต้องแก้ไข</th></tr>${b.results.map(r => `<tr><td class="num">${esc(r.id)}</td><td>${esc(r.requirement)}<div class="small muted">${esc(r.reference)}</div></td><td>${tag(...BB[r.status])}</td><td>${r.findings.length ? `<ul class="plain">${r.findings.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : '–'}</td></tr>`).join('')}</table></div></section>`;
  }

  // ---------- report ----------
  async function report(el, from, to) {
    const q = Math.floor((Number(M.today.slice(5, 7)) - 1) / 3) * 3 + 1;
    from = from || `${M.today.slice(0, 4)}-${String(q).padStart(2, '0')}-01`; to = to || M.today;
    const r = await api('GET', `/report?from=${enc(from)}&to=${enc(to)}`), p = r.period, m = r.metrics;
    const items = (t, l) => `<h3 class="small">${t} (${l.length})</h3>${l.length ? `<ul class="plain">${l.map(x => `<li>${rlink(x)} ${esc(x.title)} <span class="muted">· ${esc(x.unit)}</span></li>`).join('')}</ul>` : '<p class="empty">ไม่มี</p>'}`;
    el.innerHTML = head('รายงานผลการปฏิบัติตามกฎเกณฑ์', `ความเคลื่อนไหว ${dt(from)} – ${dt(to)} · สถานะ ณ ${dt(m.asOf)} · จัดทำโดย ${esc(r.preparedBy)}`, `<input class="auto" type="date" id="f" value="${esc(from)}" aria-label="ตั้งแต่"><input class="auto" type="date" id="t" value="${esc(to)}" aria-label="ถึง"><button class="primary" id="print">พิมพ์ / บันทึก PDF</button>`) +
      `<div class="note">ร่างรายงานจากข้อมูลในระบบ ต้องสอบทานโดยผู้รับผิดชอบก่อนนำเสนอ</div>${tiles(r)}
      <section class="panel"><h2>ความเคลื่อนไหวในงวด</h2>${items('กฎเกณฑ์ที่รับเข้าใหม่', p.changesNew)}${items('กฎเกณฑ์ที่ดำเนินการเสร็จ', p.changesClosed)}${items('Issue ที่เปิดใหม่', p.issuesNew)}${items('Issue ที่ปิด', p.issuesClosed)}${items('การทดสอบที่เสร็จสิ้น', p.testsCompleted)}</section>
      <div class="cols"><section class="panel"><h2>Residual risk</h2>${heatHtml(m.risks.heat)}</section><section class="panel"><h2>KRI</h2>${kriTable(m.kri)}</section></div>
      <section class="panel"><h2>รายการเกินกำหนด (${m.overdue.length})</h2>${m.overdue.length ? `<div class="scroll"><table><tr><th>รหัส</th><th>เรื่อง</th><th>หน่วยงาน</th><th>ประเภท</th><th>กำหนด</th></tr>${m.overdue.map(x => `<tr><td class="num">${rlink(x)}</td><td>${esc(x.title)}</td><td>${esc(x.unit)}</td><td>${esc(x.what)}</td><td class="num late">${dt(x.date)}</td></tr>`).join('')}</table></div>` : '<p class="empty">ไม่มี</p>'}</section>
      <section class="panel"><h2>Obligation ที่ไม่มีการควบคุมที่ใช้งานอยู่</h2>${m.obligations.noControl.length ? `<ul class="plain">${m.obligations.noControl.map(x => `<li>${rlink(x)} ${esc(x.title)}</li>`).join('')}</ul>` : '<p class="empty">ไม่มี</p>'}</section>`;
    return () => { $('#print', el).onclick = () => window.print(); ['#f', '#t'].forEach(s => { $(s, el).onchange = () => { const a = $('#f', el).value, b = $('#t', el).value; if (a && b) location.hash = `#/report/${a}/${b}`; }; }); };
  }

  // ---------- audit & users ----------
  async function audit(el, entity) {
    const base = entity ? `entity=${enc(entity)}` : ''; let rows = await api('GET', `/audit?${base}`);
    const tr = l => l.map(x => `<tr><td class="num">${x.seq}</td><td class="num">${ts(x.ts)}</td><td>${esc(x.username)}</td><td>${esc(x.action)}</td><td>${esc(x.entity)}</td><td><details><summary>ดู</summary><div class="pre small">${esc(JSON.stringify(x.detail, null, 1))}</div></details></td></tr>`).join('');
    el.innerHTML = head('Audit trail', 'บันทึกแบบเพิ่มได้อย่างเดียว เชื่อมต่อกันด้วย hash เวลาไทย', '<button id="v">ตรวจความครบถ้วนของ log</button>') + `<section class="panel"><form class="actions noprint"><input class="search" type="search" name="q" value="${esc(entity || '')}" placeholder="รหัสรายการหรือชื่อผู้ใช้" aria-label="ค้นหา"><button>ค้นหา</button></form><div class="scroll"><table><thead><tr><th>ลำดับ</th><th>เวลา</th><th>ผู้ใช้</th><th>การกระทำ</th><th>รายการ</th><th>รายละเอียด</th></tr></thead><tbody>${tr(rows)}</tbody></table></div>${rows.length === 200 ? '<button id="more">แสดงเพิ่ม</button>' : ''}</section>`;
    return () => {
      $('form', el).onsubmit = e => { e.preventDefault(); location.hash = `#/audit/${enc(e.target.q.value.trim())}`; };
      $('#v', el).onclick = async () => { const r = await api('GET', '/audit/verify'); ask({ title: r.ok ? 'ไม่พบการแก้ไข' : 'พบความผิดปกติ', text: r.ok ? `ตรวจ ${r.count} รายการ hash ต่อเนื่องครบ<br><span class="small pre">${esc(r.head)}</span>` : `hash ไม่ต่อเนื่องที่ลำดับ ${esc(r.brokenAt)} กรุณาแจ้งผู้ดูแลระบบและผู้ตรวจสอบทันที`, ok: 'รับทราบ', cancel: false }); };
      if ($('#more', el)) $('#more', el).onclick = async e => { const next = await api('GET', `/audit?${base}&before=${rows.at(-1).seq}`); rows = next; $('tbody', el).insertAdjacentHTML('beforeend', tr(next)); if (next.length < 200) e.target.remove(); };
    };
  }
  async function users(el) {
    const u = await api('GET', '/users');
    const roles = Object.entries(M.roles).map(([v, th]) => ({ v, th })), f = x => [{ name: 'display', label: 'ชื่อที่แสดง / ตำแหน่ง', value: x.display, required: true }, { name: 'role', label: 'บทบาท', value: x.role, options: roles }, { name: 'unit', label: 'หน่วยงาน (บังคับสำหรับ Risk Owner)', value: x.unit, list: true }];
    const temp = async r => { if (r && r.temporaryPassword) await ask({ title: 'รหัสผ่านชั่วคราว', text: `แสดงครั้งเดียว ส่งให้ผู้ใช้ผ่านช่องทางที่ปลอดภัย<br><b class="pre">${esc(r.temporaryPassword)}</b>`, ok: 'บันทึกแล้ว', cancel: false }); };
    el.innerHTML = head('ผู้ใช้และสิทธิ์', 'ผู้ดูแลระบบไม่เห็นข้อมูลงาน Compliance', '<button class="primary" id="add">เพิ่มผู้ใช้</button>') + `<section class="panel"><div class="scroll"><table><tr><th>ชื่อผู้ใช้</th><th>ชื่อที่แสดง</th><th>บทบาท</th><th>หน่วยงาน</th><th>สถานะ</th><th></th></tr>${u.map((x, i) => `<tr><td>${esc(x.username)}</td><td>${esc(x.display)}</td><td>${esc(M.roles[x.role])}</td><td>${esc(x.unit || '–')}</td><td>${x.active ? (x.locked ? tag('ล็อกชั่วคราว', 'warning') : tag('ใช้งาน', 'good')) : tag('ปิดใช้งาน')}</td><td>${x.username === M.user.username ? '' : `<button class="link" data-i="${i}">แก้ไข</button>`}</td></tr>`).join('')}</table></div></section>`;
    return () => {
      $('#add', el).onclick = async () => { const r = await ask({ title: 'เพิ่มผู้ใช้', ok: 'สร้างผู้ใช้', fields: [{ name: 'username', label: 'ชื่อผู้ใช้ (a-z 0-9 . _ -)', required: true }, ...f({ role: 'RISK_OWNER' })], onOk: v => api('POST', '/users', v) }); if (r) { await temp(r); route(); } };
      $$('[data-i]', el).forEach(b => { b.onclick = async () => {
        const x = u[b.dataset.i], yn = (y, n) => [{ v: 'Y', th: y }, { v: 'N', th: n }];
        const r = await ask({ title: `แก้ไข ${x.username}`, text: 'ผู้ใช้จะถูกออกจากระบบทันทีเพื่อให้สิทธิ์ใหม่มีผล', ok: 'บันทึก', fields: [...f(x), { name: 'a', label: 'สถานะบัญชี', value: x.active ? 'Y' : 'N', options: yn('ใช้งาน', 'ปิดใช้งาน') }, { name: 'p', label: 'รหัสผ่าน', value: 'N', options: yn('ออกรหัสผ่านชั่วคราวใหม่', 'คงเดิม') }], onOk: v => api('PUT', `/users/${enc(x.username)}`, { display: v.display, role: v.role, unit: v.unit, active: v.a === 'Y', resetPassword: v.p === 'Y' }) });
        if (r) { await temp(r); route(); }
      }; });
    };
  }

  window.addEventListener('hashchange', route);
  start();
})();
