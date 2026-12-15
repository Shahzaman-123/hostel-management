// Hostel Management System — data model, demo seed, pure calculations.
// Pure functions here are unit-verified by scripts/verify.mjs (no DOM needed).

export const MODULES = [
  { path: '/dashboard', label: 'Dashboard', roles: ['owner', 'warden'] },
  { path: '/admissions', label: 'Admissions', roles: ['owner', 'warden'] },
  { path: '/rooms', label: 'Rooms & Beds', roles: ['owner', 'warden'] },
  { path: '/attendance', label: 'Attendance', roles: ['owner', 'warden'] },
  { path: '/door-log', label: 'Fingerprint Door', roles: ['owner', 'warden', 'guard'] },
  { path: '/parent-reports', label: 'Parent Reports', roles: ['owner', 'warden'] },
  { path: '/camera-watch', label: 'Camera Watch', roles: ['owner', 'warden', 'guard'] },
  { path: '/complaints', label: 'Complaints', roles: ['owner', 'warden'] },
  { path: '/fees', label: 'Fees & Money', roles: ['owner', 'warden'] },
  { path: '/staff', label: 'Staff & Roles', roles: ['owner'] },
  { path: '/settings', label: 'Settings', roles: ['owner'] },
];

export const roleCan = (role, path) => {
  const m = MODULES.find((x) => x.path === path);
  return !!m && m.roles.includes(role);
};
export const homeFor = (role) => (role === 'guard' ? '/door-log' : '/dashboard');

export const uid = (p) => `${p}-${Math.random().toString(36).slice(2, 9)}`;
export const fmtRs = (n) => `Rs ${Number(n || 0).toLocaleString('en-PK')}`;
export const todayKey = (d = new Date()) => d.toISOString().slice(0, 10);

export function emptyState() {
  return {
    residents: [], rooms: [], beds: [], doorEvents: [], attendance: {},
    complaints: [], fees: [], cameraAlerts: [], reportLog: [],
    settings: { hostelName: 'My Hostel', city: 'Multan', formLink: '', sheetLink: '', cameraPageUrl: '', curfew: '22:00', groqKey: '' },
  };
}

const NAMES = [
  'Ahmed Raza', 'Bilal Hussain', 'Usman Tariq', 'Hamza Sheikh', 'Ali Nawaz', 'Hassan Javed',
  'Saad Iqbal', 'Fahad Mehmood', 'Danish Ali', 'Shan Ahmed', 'Waqas Anwar', 'Imran Yousuf',
  'Kashif Raza', 'Nabeel Aslam', 'Taimoor Khan', 'Arslan Haider', 'Zeeshan Akram', 'Rizwan Ullah',
  'Shahbaz Gill', 'Adeel Farooq', 'Noman Sattar', 'Faizan Abbas', 'Haris Munir', 'Talha Zubair',
];
const GUARDIANS = [
  'Muhammad Raza', 'Ghulam Hussain', 'Tariq Mehmood', 'Abdul Sheikh', 'Allah Nawaz', 'Javed Iqbal',
  'Muhammad Iqbal', 'Mehmood Ahmad', 'Ali Ahmad', 'Ahmed Din', 'Anwar Ali', 'Yousuf Khan',
  'Raza Muhammad', 'Aslam Pervez', 'Khan Muhammad', 'Haider Ali', 'Akram Shah', 'Ullah Baksh',
  'Gill Muhammad', 'Farooq Ahmad', 'Sattar Muhammad', 'Abbas Ali', 'Munir Ahmad', 'Zubair Khan',
];

export function demoState(now = new Date()) {
  const s = emptyState();
  s.settings = {
    hostelName: 'Al-Noor Boys Hostel', city: 'Multan',
    formLink: 'https://forms.gle/example-hostel-complaints',
    sheetLink: 'https://docs.google.com/spreadsheets/d/example-complaints',
    cameraPageUrl: '', curfew: '22:00', groqKey: '',
  };
  for (let r = 1; r <= 8; r++) {
    s.rooms.push({ id: `room-${r}`, name: `Room ${r}`, floor: r <= 4 ? 'Ground' : 'First' });
    for (let b = 1; b <= 4; b++) {
      s.beds.push({
        id: `bed-${r}-${b}`, roomId: `room-${r}`, label: `R${r}-B${b}`,
        maintenance: r === 8 && b === 4,
      });
    }
  }
  const month = todayKey(now).slice(0, 7);
  NAMES.forEach((name, i) => {
    const bed = s.beds[i]; // first 24 beds occupied
    const fee = i % 3 === 0 ? 12000 : i % 3 === 1 ? 10000 : 9000;
    s.residents.push({
      id: `res-${i + 1}`, name, cnic: `36302-${1000000 + i * 137}-1`,
      phone: `0300-${1000000 + i * 111}`, guardian: GUARDIANS[i],
      guardianPhone: `0301-${2000000 + i * 113}`, address: `Village ${i + 1}, District Multan`,
      bedId: bed.id, fee, deposit: fee, admissionDate: '2026-09-01', status: 'active',
    });
    // Fees: first 3 overdue (unpaid, due date passed), next 15 paid, rest due this month.
    const dueDay = i < 3 ? '05' : '20';
    s.fees.push({
      id: `fee-${i + 1}`, residentId: `res-${i + 1}`, month, amount: fee,
      paidAmount: i >= 3 && i < 18 ? fee : 0, dueDate: `${month}-${dueDay}`,
      paidOn: i >= 3 && i < 18 ? `${month}-04` : '', method: i >= 3 && i < 18 ? 'Cash' : '',
    });
  });
  // Attendance: last 7 days, deterministic pattern.
  for (let d = 6; d >= 0; d--) {
    const date = new Date(now); date.setDate(date.getDate() - d);
    const key = todayKey(date);
    s.attendance[key] = {};
    s.residents.forEach((r, i) => {
      s.attendance[key][r.id] = (i + d) % 11 === 0 ? 'Absent' : (i + d) % 13 === 0 ? 'Leave' : 'Present';
    });
  }
  // Door events: 6 today + a week of history for parent reports.
  const at = (daysAgo, h, m) => {
    const d = new Date(now); d.setDate(d.getDate() - daysAgo); d.setHours(h, m, 0, 0);
    return d.toISOString();
  };
  const todayEvents = [
    ['res-1', 'exit', 7, 42], ['res-2', 'exit', 7, 55], ['res-3', 'exit', 8, 5],
    ['res-4', 'entry', 13, 20], ['res-1', 'entry', 14, 10], ['res-5', 'exit', 15, 30],
  ];
  todayEvents.forEach(([rid, type, h, m], i) =>
    s.doorEvents.push({ id: `door-t${i}`, residentId: rid, type, time: at(0, h, m), method: 'fingerprint' }));
  for (let d = 1; d <= 6; d++) {
    s.residents.slice(0, 8).forEach((r, i) => {
      s.doorEvents.push({ id: `door-${d}-${i}-out`, residentId: r.id, type: 'exit', time: at(d, 7, 40 + i), method: 'fingerprint' });
      s.doorEvents.push({ id: `door-${d}-${i}-in`, residentId: r.id, type: 'entry', time: at(d, 18, 5 + i), method: 'fingerprint' });
    });
  }
  s.complaints = [
    { id: 'cmp-1', residentId: 'res-6', category: 'Water', text: 'Water pressure is very low in Room 2 washroom since yesterday.', status: 'open', createdAt: at(0, 9, 15), source: 'Google Form' },
    { id: 'cmp-2', residentId: 'res-11', category: 'Food', text: 'Mess dinner was served cold twice this week.', status: 'in-progress', createdAt: at(1, 20, 40), source: 'Google Form' },
    { id: 'cmp-3', residentId: 'res-2', category: 'Electricity', text: 'Fan in Room 1 making noise.', status: 'resolved', createdAt: at(3, 11, 0), source: 'In-app' },
  ];
  s.cameraAlerts = [
    { id: 'cam-1', time: at(0, 2, 14), camera: 'Main Gate', type: 'Loitering at gate after hours', status: 'new', note: 'Unknown person near gate for 6 minutes. Snapshot flagged by 2-minute camera watch.' },
    { id: 'cam-2', time: at(2, 23, 5), camera: 'Corridor A', type: 'Door forced', status: 'false-alarm', note: 'Wind pushed the corridor door. Reviewed by guard.' },
  ];
  return s;
}

// ---------- pure calculations ----------
export const activeResidents = (s) => s.residents.filter((r) => r.status === 'active');
export const bedOccupant = (s, bedId) => s.residents.find((r) => r.bedId === bedId && r.status === 'active');
export function bedStats(s) {
  const occupied = s.beds.filter((b) => bedOccupant(s, b.id)).length;
  const maintenance = s.beds.filter((b) => b.maintenance && !bedOccupant(s, b.id)).length;
  return { total: s.beds.length, occupied, maintenance, vacant: s.beds.length - occupied - maintenance };
}
export const feeStatus = (f, today = todayKey()) =>
  f.paidAmount >= f.amount ? 'Paid' : f.dueDate < today ? 'Overdue' : 'Due';
export function feeTotals(s, month) {
  const rows = s.fees.filter((f) => !month || f.month === month);
  const billed = rows.reduce((a, f) => a + f.amount, 0);
  const collected = rows.reduce((a, f) => a + Math.min(f.paidAmount, f.amount), 0);
  return { billed, collected, outstanding: billed - collected, rows: rows.length };
}
export function dashboardStats(s, now = new Date()) {
  const today = todayKey(now);
  const ev = s.doorEvents.filter((e) => e.time.slice(0, 10) === today);
  const month = today.slice(0, 7);
  return {
    residents: activeResidents(s).length,
    pendingAdmissions: s.residents.filter((r) => r.status === 'pending').length,
    beds: bedStats(s),
    entriesToday: ev.filter((e) => e.type === 'entry').length,
    exitsToday: ev.filter((e) => e.type === 'exit').length,
    openComplaints: s.complaints.filter((c) => c.status !== 'resolved').length,
    newAlerts: s.cameraAlerts.filter((a) => a.status === 'new').length,
    fees: feeTotals(s, month),
    overdueCount: s.fees.filter((f) => f.month === month && feeStatus(f, today) === 'Overdue').length,
  };
}
export function attendancePct(s, residentId) {
  const days = Object.values(s.attendance).map((d) => d[residentId]).filter(Boolean);
  if (!days.length) return 0;
  return Math.round((days.filter((x) => x === 'Present').length / days.length) * 100);
}
export function weeklyReportText(s, resident, now = new Date()) {
  const since = new Date(now); since.setDate(since.getDate() - 7);
  const ev = s.doorEvents
    .filter((e) => e.residentId === resident.id && new Date(e.time) >= since)
    .sort((a, b) => a.time.localeCompare(b.time));
  const lines = ev.map((e) => {
    const d = new Date(e.time);
    return `${d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' })} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} — ${e.type === 'entry' ? 'Entered hostel' : 'Left hostel'} (fingerprint)`;
  });
  return [
    `Assalam-o-Alaikum ${resident.guardian},`,
    `Weekly hostel report for ${resident.name} from ${s.settings.hostelName}, ${s.settings.city}.`,
    `Attendance (recorded days): ${attendancePct(s, resident.id)}% present.`,
    lines.length ? `Fingerprint door log (last 7 days):\n${lines.join('\n')}` : 'No door events recorded this week.',
    'Reply to this message if you have any question. — Hostel Warden',
  ].join('\n\n');
}
export const waLink = (phone, text) =>
  `https://wa.me/${String(phone).replace(/[^0-9]/g, '').replace(/^0/, '92')}?text=${encodeURIComponent(text)}`;

export function toCSV(rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return rows.map((r) => r.map(esc).join(',')).join('\n');
}
export function residentRegisterCSV(s) {
  const bedLabel = (id) => s.beds.find((b) => b.id === id)?.label || '';
  return toCSV([
    ['Name', 'CNIC', 'Phone', 'Guardian', 'Guardian WhatsApp', 'Bed', 'Monthly Fee', 'Status', 'Admission Date'],
    ...s.residents.map((r) => [r.name, r.cnic, r.phone, r.guardian, r.guardianPhone, bedLabel(r.bedId), r.fee, r.status, r.admissionDate]),
  ]);
}
export function feeReportCSV(s, month) {
  const name = (id) => s.residents.find((r) => r.id === id)?.name || id;
  return toCSV([
    ['Resident', 'Month', 'Amount', 'Paid', 'Balance', 'Due Date', 'Status'],
    ...s.fees.filter((f) => f.month === month).map((f) =>
      [name(f.residentId), f.month, f.amount, f.paidAmount, f.amount - f.paidAmount, f.dueDate, feeStatus(f)]),
  ]);
}
export function reportLogCSV(s) {
  return toCSV([
    ['Resident', 'Guardian', 'Sent At', 'Channel'],
    ...s.reportLog.map((r) => [r.residentName, r.guardian, r.sentAt, r.channel]),
  ]);
}
