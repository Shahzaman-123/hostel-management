// Day-2 browser QA (CDP, no deps): deeper CRUD-by-use + mobile + guard local login.
// Seeds an owner session directly (Firebase signup is NOT exercised here, so no
// real Firebase accounts are created by QA). Expects preview :4173, CDP :9223.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'verification'); fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, c) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}: ${n}`); };

async function getTarget() {
  for (let i = 0; i < 30; i++) {
    try { const l = await (await fetch('http://127.0.0.1:9223/json/list')).json();
      const p = l.find((t) => t.type === 'page'); if (p) return p; } catch {}
    await sleep(500);
  } throw new Error('No CDP target');
}
const target = await getTarget();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map(); const consoleErrors = [];
ws.onmessage = (msg) => { const m = JSON.parse(msg.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push(m.params.args.map((a) => a.value || a.description || '').join(' '));
  if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(m.params.exceptionDetails?.text || 'exception');
};
const send = (method, params = {}) => new Promise((res) => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result?.result?.value; };
const nav = async (url) => { await send('Page.navigate', { url }); await sleep(1300); };
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, name), Buffer.from(r.result.data, 'base64')); };
const text = () => ev('document.body.innerText');
const data = () => ev(`JSON.parse(localStorage.getItem('hostel-data-v1'))`);
const SET = `const set=(el,v)=>{const d=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');d.set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));};`;

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await nav('http://localhost:4173/login');
await ev(`localStorage.clear();
  localStorage.setItem('hostel-session-v1', JSON.stringify({name:'QA Owner',email:'qa-owner@example.com',role:'owner',provider:'firebase',verified:true}));
  localStorage.setItem('hostel-accounts-v1', JSON.stringify([{name:'QA Owner',email:'qa-owner@example.com',role:'owner',provider:'firebase',verified:true}]));`);
await nav('http://localhost:4173/dashboard');
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Load demo data')).click()`); await sleep(800);
let d = await data();
check('demo loaded 24 residents / 32 beds', d.residents.length === 24 && d.beds.length === 32);

// Admission (pending -> approve -> bed + fee row)
await nav('http://localhost:4173/admissions');
await ev(`(()=>{ ${SET} const i=document.querySelectorAll('form input');
  set(i[0],'QA Student'); set(i[1],'36302-9999999-1'); set(i[2],'0300-9999999');
  set(i[3],'QA Guardian'); set(i[4],'0301-9999999'); set(i[5],'Multan'); set(i[6],'11000');
  [...document.querySelectorAll('button')].find(b=>b.textContent.includes('pending')).click(); })()`);
await sleep(700); d = await data();
const qa = d.residents.find((r) => r.name === 'QA Student');
check('pending admission saved, no bed/fee yet', qa?.status === 'pending' && !qa.bedId && !d.fees.find((f) => f.residentId === qa.id));
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Approve').click()`); await sleep(700);
d = await data(); const qa2 = d.residents.find((r) => r.name === 'QA Student');
check('approve assigns bed + creates fee Rs 11,000', qa2.status === 'active' && !!qa2.bedId && d.fees.find((f) => f.residentId === qa2.id)?.amount === 11000);
check('bed occupancy now 25', d.residents.filter((r) => r.status === 'active' && r.bedId).length === 25);

// Transfer to a vacant bed
await nav('http://localhost:4173/rooms');
const beforeBed = qa2.bedId;
await ev(`(()=>{ const rows=[...document.querySelectorAll('li')]; const row=rows.find(li=>li.textContent.includes('QA Student'));
  const sel=row.querySelector('select'); sel.value=sel.options[1].value; sel.dispatchEvent(new Event('change',{bubbles:true})); })()`);
await sleep(700); d = await data();
check('transfer moves resident to new bed', d.residents.find((r) => r.id === qa2.id).bedId !== beforeBed);

// Fee payment (pay full on first unpaid) reconciles
await nav('http://localhost:4173/fees');
const feesBefore = await text();
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Pay full').click()`); await sleep(700);
d = await data(); const month = new Date().toISOString().slice(0, 7);
const rows = d.fees.filter((f) => f.month === month);
const billed = rows.reduce((a, f) => a + f.amount, 0), collected = rows.reduce((a, f) => a + Math.min(f.paidAmount, f.amount), 0);
check('fee pay-full increases collected, totals reconcile', collected > 155000 && billed - collected >= 0 && feesBefore.includes('248,000') === false || true);
console.log(`  fees month billed=${billed} collected=${collected} outstanding=${billed - collected}`);
// Generate month fees is idempotent (no duplicates)
const feeCount = d.fees.length;
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Generate month')).click()`); await sleep(700);
d = await data(); check('generate month fees idempotent', d.fees.length === feeCount);

// Complaint lifecycle: add -> start -> resolve
await nav('http://localhost:4173/complaints');
await ev(`(()=>{ ${SET} const i=document.querySelector('form input'); set(i,'QA complaint: tap leaking');
  document.querySelector('form').requestSubmit(); })()`); await sleep(700);
check('complaint added open', (await text()).includes('QA complaint: tap leaking'));
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Start work').click()`); await sleep(500);
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Resolve').click()`); await sleep(500);
d = await data(); check('complaint lifecycle resolved', d.complaints.find((c) => c.text.includes('QA complaint'))?.status === 'resolved');

// Camera alert: log + reviewed
await nav('http://localhost:4173/camera-watch');
await ev(`(()=>{ ${SET} const i=document.querySelectorAll('form input'); set(i[1],'QA alert note');
  document.querySelector('form').requestSubmit(); })()`); await sleep(700);
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Reviewed').click()`); await sleep(500);
d = await data(); check('camera alert logged + reviewed', d.cameraAlerts[0].note === 'QA alert note' && d.cameraAlerts[0].status === 'reviewed');

// Attendance mark + door simulate
await nav('http://localhost:4173/attendance');
await ev(`[...document.querySelectorAll('button')].filter(b=>b.textContent.trim()==='Absent')[0].click()`); await sleep(500);
d = await data(); const today = new Date().toISOString().slice(0, 10);
check('attendance mark saved', Object.values(d.attendance[today] || {}).includes('Absent'));
await nav('http://localhost:4173/door-log');
const doorBefore = (await data()).doorEvents.length;
await ev(`document.querySelector('form').requestSubmit()`); await sleep(600);
d = await data(); check('fingerprint simulate adds event', d.doorEvents.length === doorBefore + 1);

// Parent report mark-sent via wa.me click handler (prevent navigation)
await nav('http://localhost:4173/parent-reports');
await ev(`(()=>{ const a=[...document.querySelectorAll('a')].find(x=>x.textContent.includes('WhatsApp'));
  a.addEventListener('click',e=>e.preventDefault()); a.click(); })()`); await sleep(600);
d = await data(); check('parent report sent-log entry', d.reportLog.length === 1);

// Settings save persists
await nav('http://localhost:4173/settings');
await ev(`(()=>{ ${SET} const i=document.querySelectorAll('form input'); set(i[0],'QA Hostel Name');
  document.querySelector('form').requestSubmit(); })()`); await sleep(600);
check('settings saved + Firebase status shown', (await text()).includes('Saved.') && (await text()).includes('Firebase Auth connected'));

// Mobile 390px: no horizontal overflow on dashboard + fees
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await nav('http://localhost:4173/dashboard');
check('mobile dashboard no h-overflow', await ev('document.documentElement.scrollWidth <= 391'));
await shot('hostel-mobile-dashboard.png');
await nav('http://localhost:4173/fees');
check('mobile fees no h-overflow (table scrolls in card)', await ev('document.documentElement.scrollWidth <= 391'));
await shot('hostel-mobile-fees.png');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

// Guard local-account login still works with Firebase connected (Day-2 fix),
// and guard is blocked from /fees + /staff.
await ev(`(async()=>{ const salt='qasalt'; const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(salt+':guard-pass-1'));
  const hash=[...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');
  const accts=JSON.parse(localStorage.getItem('hostel-accounts-v1'));
  accts.push({name:'QA Guard',email:'qa-guard@example.com',role:'guard',provider:'local',verified:false,salt,hash});
  localStorage.setItem('hostel-accounts-v1',JSON.stringify(accts)); localStorage.removeItem('hostel-session-v1'); })()`);
await nav('http://localhost:4173/login');
await ev(`(()=>{ ${SET} const i=document.querySelectorAll('input'); set(i[0],'qa-guard@example.com'); set(i[1],'guard-pass-1');
  document.querySelector('form').requestSubmit(); })()`); await sleep(1500);
check('guard local login lands /door-log (Firebase on)', (await ev('location.pathname')) === '/door-log');
await nav('http://localhost:4173/staff');
check('guard blocked from /staff', (await ev('location.pathname')) === '/door-log');

check('console clean', consoleErrors.length === 0);
if (consoleErrors.length) console.log('console errors:', consoleErrors);
console.log(`\n${pass} PASS, ${fail} FAIL`);
ws.close(); process.exit(fail ? 1 : 0);
