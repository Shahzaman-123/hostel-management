// Day-3 browser QA (CDP, no deps): resident edit, double-submit guards,
// Hostel Assistant offline answers, print receipt/register, deletes, mobile.
// Seeds an owner session directly; no real Firebase accounts are created.
// Expects preview :4173, CDP :9223.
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
check('demo loaded 24 residents', d.residents.length === 24);

// Resident edit: change first resident phone + fee, count stays 24
await nav('http://localhost:4173/admissions');
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Edit').click()`); await sleep(500);
check('edit fills form + Save changes shown', (await text()).includes('Save changes'));
await ev(`(()=>{ ${SET} const i=document.querySelectorAll('form input'); set(i[2],'0300-7777777'); set(i[6],'12500');
  document.querySelector('form').requestSubmit(); })()`); await sleep(700);
d = await data();
check('resident edited in place, still 24', d.residents.length === 24 && d.residents[0].phone === '0300-7777777' && d.residents[0].fee === 12500);

// Double-submit guard: complaint form submitted twice synchronously = 1 row
await nav('http://localhost:4173/complaints');
const cmpBefore = (await data()).complaints.length;
await ev(`(()=>{ ${SET} const i=document.querySelector('form input'); set(i,'QA double-submit complaint');
  const f=document.querySelector('form'); f.requestSubmit(); f.requestSubmit(); })()`); await sleep(800);
d = await data();
check('double-submit creates exactly 1 complaint', d.complaints.length === cmpBefore + 1
  && d.complaints.filter((c) => c.text.includes('double-submit')).length === 1);

// Hostel Assistant offline answers (no Groq key)
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Hostel Assistant').click()`); await sleep(500);
check('assistant opens, live-data mode', (await text()).includes('Live-data answers'));
await ev(`(()=>{ ${SET} const i=[...document.querySelectorAll('input')].find(x=>x.placeholder.includes('Ask about'));
  set(i,'Who is overdue?'); i.closest('form').requestSubmit(); })()`); await sleep(800);
check('assistant overdue answer (3 residents)', (await text()).includes('Overdue this month (3)'));
await ev(`(()=>{ ${SET} const i=[...document.querySelectorAll('input')].find(x=>x.placeholder.includes('Ask about'));
  set(i,'How many beds vacant?'); i.closest('form').requestSubmit(); })()`); await sleep(800);
check('assistant beds answer (7 vacant)', (await text()).includes('7 vacant'));
await shot('hostel-assistant.png');

// Print receipt + fee register (window.print stubbed, print-only DOM checked)
await nav('http://localhost:4173/fees');
await ev(`window.__prints=0; window.print=()=>{window.__prints++;};`);
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Receipt').click()`); await sleep(500);
let printText = await ev(`document.querySelector('.print-only')?.innerText || ''`);
check('fee receipt print view + print called', printText.includes('Fee Receipt') && printText.includes('Ahmed Raza') && (await ev('window.__prints')) === 1);
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Print register')).click()`); await sleep(500);
printText = await ev(`document.querySelector('.print-only')?.innerText || ''`);
check('fee register print view reconciles', printText.includes('Fee Register') && printText.includes('248,000') && printText.includes('155,000'));

// Part-payment double-click guard: prompt=1000, click Part twice = +1000 only
await ev(`window.prompt=()=>'1000';`);
const paidBefore = (await data()).fees[0].paidAmount;
await ev(`(()=>{ const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Part'); b.click(); b.click(); })()`);
await sleep(700); d = await data();
check('part payment double-click charges once', d.fees[0].paidAmount === paidBefore + 1000);

// Camera alert delete
await nav('http://localhost:4173/camera-watch');
await ev(`window.confirm=()=>true;`);
const camBefore = (await data()).cameraAlerts.length;
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Delete').click()`); await sleep(600);
d = await data();
check('camera alert deleted', d.cameraAlerts.length === camBefore - 1);

// Room delete: occupied room blocked, empty room deletable
await nav('http://localhost:4173/rooms');
await ev(`window.__alert=''; window.alert=(m)=>{window.__alert=m;}; window.confirm=()=>true;`);
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Delete room').click()`); await sleep(500);
check('occupied room delete blocked with reason', (await ev('window.__alert')).includes('still has'));
await ev(`(()=>{ ${SET} const i=document.querySelector('form input'); set(i,'QA Room');
  document.querySelector('form').requestSubmit(); })()`); await sleep(700);
d = await data(); check('empty QA room added', d.rooms.some((r) => r.name === 'QA Room'));
await ev(`(()=>{ const card=[...document.querySelectorAll('div')].find(x=>x.querySelector(':scope > div > h2')?.textContent.includes('QA Room'));
  card.querySelector('button').click(); })()`); await sleep(600);
d = await data();
check('empty room deleted with its beds', !d.rooms.some((r) => r.name === 'QA Room') && d.beds.length === 32);

// Settings shows Groq key field, empty by default
await nav('http://localhost:4173/settings');
check('settings Groq key field present', (await text()).includes('Groq API key'));

// Mobile 390px with assistant open: no horizontal overflow
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await nav('http://localhost:4173/dashboard');
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Hostel Assistant').click()`); await sleep(600);
check('mobile assistant no h-overflow', await ev('document.documentElement.scrollWidth <= 391'));
await shot('hostel-mobile-assistant.png');

check('console clean', consoleErrors.length === 0);
if (consoleErrors.length) console.log('console errors:', consoleErrors);
console.log(`\n${pass} PASS, ${fail} FAIL`);
ws.close(); process.exit(fail ? 1 : 0);
