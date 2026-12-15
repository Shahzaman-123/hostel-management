// Verification: demo numbers reconcile, roles gate correctly, report text and
// CSVs are well-formed, source has real routes and no secrets / unsafe HTML.
import { readFileSync } from 'node:fs';
import {
  demoState, dashboardStats, bedStats, feeTotals, feeStatus, attendancePct,
  weeklyReportText, waLink, residentRegisterCSV, feeReportCSV, roleCan, homeFor, todayKey,
} from '../src/lib/store.js';
import { hostelContext, offlineAnswer } from '../src/lib/chat.js';

let pass = 0, fail = 0;
const check = (name, cond) => { cond ? pass++ : (fail++, console.log('FAIL:', name)); };

const now = new Date();
const s = demoState(now);
const d = dashboardStats(s, now);
const month = todayKey(now).slice(0, 7);

check('24 active residents', d.residents === 24);
check('8 rooms', s.rooms.length === 8);
check('32 beds', d.beds.total === 32);
check('24 beds occupied', d.beds.occupied === 24);
check('1 bed maintenance', d.beds.maintenance === 1);
check('7 beds vacant', d.beds.vacant === 7);
check('beds reconcile', d.beds.occupied + d.beds.vacant + d.beds.maintenance === d.beds.total);
check('6 door events today', d.entriesToday + d.exitsToday === 6);
check('2 entries today', d.entriesToday === 2);
check('4 exits today', d.exitsToday === 4);
check('2 open complaints', d.openComplaints === 2);
check('1 new camera alert', d.newAlerts === 1);
check('3 fees overdue', d.overdueCount === 3);

const fees = feeTotals(s, month);
check('24 fee rows', fees.rows === 24);
check('fees reconcile billed=collected+outstanding', fees.billed === fees.collected + fees.outstanding);
// fees cycle 12000/10000/9000 x8 each = 248000; paid rows i=3..17
check('billed = 248000', fees.billed === 248000);
check('collected > 0 and < billed', fees.collected > 0 && fees.collected < fees.billed);
check('feeStatus paid', feeStatus({ amount: 100, paidAmount: 100, dueDate: '2000-01-01' }) === 'Paid');
check('feeStatus overdue', feeStatus({ amount: 100, paidAmount: 0, dueDate: '2000-01-01' }) === 'Overdue');
check('feeStatus due', feeStatus({ amount: 100, paidAmount: 0, dueDate: '2999-01-01' }) === 'Due');

const pct = attendancePct(s, 'res-1');
check('attendance % in range', pct >= 0 && pct <= 100);
check('7 attendance days recorded', Object.keys(s.attendance).length === 7);

const report = weeklyReportText(s, s.residents[0], now);
check('report names guardian', report.includes(s.residents[0].guardian));
check('report names resident', report.includes(s.residents[0].name));
check('report has fingerprint log lines', report.includes('(fingerprint)'));
check('wa link format', waLink('0300-1234567', 'hi there').startsWith('https://wa.me/923001234567?text=hi%20there'));

check('register CSV 25 lines', residentRegisterCSV(s).split('\n').length === 25);
check('fee CSV 25 lines', feeReportCSV(s, month).split('\n').length === 25);

// Role gates (QA gate item 3)
check('owner -> staff', roleCan('owner', '/staff'));
check('owner -> settings', roleCan('owner', '/settings'));
check('warden blocked from staff', !roleCan('warden', '/staff'));
check('warden blocked from settings', !roleCan('warden', '/settings'));
check('warden -> fees', roleCan('warden', '/fees'));
check('guard -> door log', roleCan('guard', '/door-log'));
check('guard -> camera', roleCan('guard', '/camera-watch'));
check('guard blocked from fees', !roleCan('guard', '/fees'));
check('guard blocked from dashboard', !roleCan('guard', '/dashboard'));
check('guard home is door log', homeFor('guard') === '/door-log');

// Source checks: real routing, no seeded login, no secrets, English UI
const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const auth = readFileSync(new URL('../src/lib/auth.js', import.meta.url), 'utf8');
for (const route of ['/login', '/signup', '/dashboard', '/admissions', '/rooms', '/attendance', '/door-log', '/parent-reports', '/camera-watch', '/complaints', '/fees', '/staff', '/settings', '/parent/:residentId']) {
  check(`route ${route} exists`, app.includes(`path="${route}"`) || app.includes(`path: '${route}'`) || readFileSync(new URL('../src/lib/store.js', import.meta.url), 'utf8').includes(`path: '${route}'`));
}
check('no dangerouslySetInnerHTML', !app.includes('dangerouslySetInnerHTML'));
check('no seeded demo password', !/demo123|admin123|password123/.test(app + auth));
check('passwords hashed (SHA-256)', auth.includes("crypto.subtle.digest('SHA-256'"));
check('Google sign-in wired', auth.includes('signInWithPopup') && auth.includes('GoogleAuthProvider'));
check('email verification wired', auth.includes('sendEmailVerification'));
check('no API key literals', !/sk-[A-Za-z0-9]{20,}|AIza[A-Za-z0-9_-]{20,}/.test(app + auth));
check('English UI (no Urdu footer line)', !app.includes('walidain ko khabar'));

// Hostel Assistant (Day 3): offline answers from live data, no PII in context
const ctx = hostelContext(s, now);
check('chat context has fee totals', ctx.includes('248,000') && ctx.includes('155,000'));
check('chat context has beds', ctx.includes('7 vacant'));
check('chat context excludes CNICs', !ctx.includes(s.residents[0].cnic));
check('chat context excludes phone numbers', !ctx.includes(s.residents[0].phone) && !ctx.includes(s.residents[0].guardianPhone));
check('offline overdue answer lists 3', offlineAnswer(s, 'Who is overdue?', now).includes('Overdue this month (3)'));
check('offline fees answer reconciles', offlineAnswer(s, 'How much fee collected?', now).includes('billed Rs 248,000'));
check('offline beds answer', offlineAnswer(s, 'How many beds vacant?', now).includes('7 vacant'));
check('offline complaints answer', offlineAnswer(s, 'Open complaints?', now).includes('Water pressure'));
check('offline camera answer', offlineAnswer(s, 'Camera alerts?', now).includes('Loitering'));
check('offline fallback guides', offlineAnswer(s, 'hello', now).includes('Who is overdue?'));
check('groq key field in settings, empty by default', s.settings.groqKey === '');
check('no hard-coded groq key', !/gsk_[A-Za-z0-9]{10,}/.test(app + readFileSync(new URL('../src/lib/chat.js', import.meta.url), 'utf8')));
check('double-submit guard present', app.includes('useSubmitGuard'));
check('print views present', app.includes('Fee Receipt') && app.includes('Print register') && app.includes('print-only'));
check('resident edit present', app.includes('Save changes') && app.includes('startEdit'));

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
