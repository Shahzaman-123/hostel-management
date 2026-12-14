// Browser QA over CDP (Playwright-bundled chromium headless shell, no deps).
// Expects: vite preview on :4173, headless shell on --remote-debugging-port=9223.
// Tests: /login renders, owner signup with own email, demo load numbers,
// deep-route refresh (/fees reload stays), session persists after reload,
// guard role blocked from /fees, console clean. Screenshots in verification/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'verification');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, cond) => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}: ${name}`); };

async function getTarget() {
  for (let i = 0; i < 30; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:9223/json/list')).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page;
    } catch { /* not up */ }
    await sleep(500);
  }
  throw new Error('No CDP target on 9223');
}

const target = await getTarget();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map(); const consoleErrors = [];
ws.onmessage = (msg) => {
  const m = JSON.parse(msg.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
    consoleErrors.push(m.params.args.map((a) => a.value || a.description || '').join(' '));
  }
  if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(m.params.exceptionDetails?.text || 'exception');
};
const send = (method, params = {}) => new Promise((res) => {
  const mid = ++id; pending.set(mid, res);
  ws.send(JSON.stringify({ id: mid, method, params }));
});
const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400));
  return r.result?.result?.value;
};
const nav = async (url) => { await send('Page.navigate', { url }); await sleep(1400); };
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(r.result.data, 'base64'));
};
const bodyText = () => evalJs('document.body.innerText');

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

// 1. Unauthenticated deep link -> /login
await nav('http://localhost:4173/fees');
check('unauth /fees redirects to /login', (await evalJs('location.pathname')) === '/login');
check('login page renders', (await bodyText()).includes('Sign in to manage'));
check('Google button present', (await bodyText()).includes('Sign in with Google'));

// 2. Owner signup with own email
await nav('http://localhost:4173/signup');
await evalJs(`(() => {
  const set = (el, v) => { const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'); d.set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
  const inputs = document.querySelectorAll('input');
  set(inputs[0], 'QA Owner'); set(inputs[1], 'qa-owner@example.com'); set(inputs[2], 'qa-pass-123');
  document.querySelector('form').requestSubmit();
})()`);
await sleep(1600);
check('signup lands on /dashboard', (await evalJs('location.pathname')) === '/dashboard');
check('session persisted in localStorage', await evalJs(`!!localStorage.getItem('hostel-session-v1')`));
check('password not stored plaintext', !(await evalJs(`localStorage.getItem('hostel-accounts-v1')`)).includes('qa-pass-123'));

// 3. Load demo data, numbers on dashboard
await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Load demo data')).click()`);
await sleep(900);
const dash = await bodyText();
check('dashboard 24 residents', dash.includes('24'));
check('dashboard beds 24 / 32', dash.includes('24 / 32'));
check('dashboard door 2 in 4 out', dash.includes('2 in · 4 out'));
check('dashboard hostel name', dash.includes('Al-Noor Boys Hostel'));
await shot('hostel-dashboard.png');

// 4. Deep-route refresh: /fees reload stays on /fees with data
await nav('http://localhost:4173/fees');
await send('Page.reload'); await sleep(1600);
check('refresh on /fees stays on /fees', (await evalJs('location.pathname')) === '/fees');
const fees = await bodyText();
check('fees billed Rs 248,000', fees.includes('248,000'));
check('fees overdue shown', fees.includes('Overdue'));
check('session survives refresh', fees.includes('Fees & Money'));
await shot('hostel-fees.png');

// 5. Parent reports preview + wa.me link
await nav('http://localhost:4173/parent-reports');
const rep = await bodyText();
check('parent report preview has fingerprint log', rep.includes('(fingerprint)'));
check('wa.me link present', await evalJs(`!!document.querySelector('a[href^="https://wa.me/92"]')`));

// 6. Guard role: create via Staff, sign out, sign in as guard, /fees blocked
await nav('http://localhost:4173/staff');
await evalJs(`(() => {
  const set = (el, v) => { const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'); d.set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
  const inputs = document.querySelectorAll('form input');
  set(inputs[0], 'QA Guard'); set(inputs[1], 'qa-guard@example.com'); set(inputs[2], 'guard-pass-1');
  document.querySelector('form select').value = 'guard';
  document.querySelector('form select').dispatchEvent(new Event('change', { bubbles: true }));
  document.querySelector('form').requestSubmit();
})()`);
await sleep(1200);
check('guard account created', (await bodyText()).includes('qa-guard@example.com'));
await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Sign out').click()`);
await sleep(1000);
await evalJs(`(() => {
  const set = (el, v) => { const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'); d.set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
  const inputs = document.querySelectorAll('input');
  set(inputs[0], 'qa-guard@example.com'); set(inputs[1], 'guard-pass-1');
  document.querySelector('form').requestSubmit();
})()`);
await sleep(1600);
check('guard lands on /door-log', (await evalJs('location.pathname')) === '/door-log');
await nav('http://localhost:4173/fees');
check('guard blocked from /fees', (await evalJs('location.pathname')) === '/door-log');
await shot('hostel-guard-door.png');

check('console clean', consoleErrors.length === 0);
if (consoleErrors.length) console.log('console errors:', consoleErrors);
console.log(`\n${pass} PASS, ${fail} FAIL`);
ws.close();
process.exit(fail ? 1 : 0);
