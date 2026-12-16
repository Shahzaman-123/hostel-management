import { useEffect, useRef, useState } from 'react';
import { Routes, Route, NavLink, Navigate, useNavigate, useParams, Link } from 'react-router-dom';
import {
  MODULES, roleCan, homeFor, emptyState, demoState, dashboardStats, bedStats, bedOccupant,
  activeResidents, feeStatus, feeTotals, attendancePct, weeklyReportText, waLink,
  residentRegisterCSV, feeReportCSV, reportLogCSV, fmtRs, todayKey, uid,
} from './lib/store.js';
import { getSession, signUp, signIn, signInGoogle, logOut, listAccounts, createStaffAccount, removeAccount, firebaseReady } from './lib/auth.js';
import { askAssistant } from './lib/chat.js';

const DATA_KEY = 'hostel-data-v1';
function loadData() {
  try { return JSON.parse(localStorage.getItem(DATA_KEY)) || emptyState(); }
  catch { return emptyState(); }
}

const btn = 'rounded-lg bg-[#14532d] px-4 py-2 text-sm font-semibold text-white hover:bg-[#166534] disabled:opacity-50';
const btnGhost = 'rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-stone-50';
const input = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm';
const card = 'rounded-2xl border border-stone-200 bg-white p-5 shadow-sm';
const badge = (tone) => `inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`;

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  a.download = name; a.click(); URL.revokeObjectURL(a.href);
}
const timeFmt = (iso) => new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

// Double-submit guard: a double-click / double Enter can never create a
// duplicate record. Returns [busy, run] where run(fn) executes fn once.
function useSubmitGuard() {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const run = (fn) => {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    try { fn(); } finally { setTimeout(() => { lock.current = false; setBusy(false); }, 600); }
  };
  return [busy, run];
}
function EmptyState({ title, hint }) {
  return <div className={`${card} text-center`}><p className="font-semibold">{title}</p><p className="mt-1 text-sm text-stone-500">{hint}</p></div>;
}

export default function App() {
  const [session, setSessionState] = useState(() => getSession());
  const [data, setData] = useState(loadData);
  useEffect(() => { localStorage.setItem(DATA_KEY, JSON.stringify(data)); }, [data]);
  const update = (fn) => setData((d) => { const next = structuredClone(d); fn(next); return next; });
  const [printDoc, setPrintDoc] = useState(null);
  const print = (doc) => { setPrintDoc(doc); setTimeout(() => window.print(), 80); };
  const ctx = { data, update, session, setSessionState, print, printDoc };

  return (
    <Routes>
      <Route path="/login" element={session ? <Navigate to={homeFor(session.role)} replace /> : <AuthPage mode="login" {...ctx} />} />
      <Route path="/signup" element={session ? <Navigate to={homeFor(session.role)} replace /> : <AuthPage mode="signup" {...ctx} />} />
      <Route path="/parent/:residentId" element={<ParentView data={data} />} />
      <Route path="/*" element={session ? <Shell {...ctx} /> : <Navigate to="/login" replace />} />
    </Routes>
  );
}

function AuthPage({ mode, setSessionState }) {
  const nav = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      if (mode === 'signup') {
        const { session, notice: n } = await signUp(form);
        setNotice(n); setSessionState(session); nav(homeFor(session.role));
      } else {
        const session = await signIn(form);
        setSessionState(session); nav(homeFor(session.role));
      }
    } catch (err) { setError(err.message.replace('Firebase: ', '')); }
    setBusy(false);
  }
  async function google() {
    if (busy) return;
    setError(''); setBusy(true);
    try { const s = await signInGoogle(); setSessionState(s); nav(homeFor(s.role)); }
    catch (err) { setError(err.message); }
    setBusy(false);
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4">
      <div className={card}>
        <img src="/logo.svg" alt="Hostel Management System" className="h-16 w-auto" />
        <h1 className="sr-only">Hostel Management System</h1>
        <p className="mt-1 text-sm text-stone-500">
          {mode === 'signup'
            ? 'Create the owner account with your own email. The first account becomes the hostel owner.'
            : 'Sign in to manage admissions, beds, door logs, fees and parent reports.'}
        </p>
        {error && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {notice && <p className="mt-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{notice}</p>}
        <form onSubmit={submit} className="mt-5 space-y-3">
          {mode === 'signup' && <input className={input} placeholder="Your name" required value={form.name} onChange={set('name')} />}
          <input className={input} type="email" placeholder="Email" required value={form.email} onChange={set('email')} />
          <input className={input} type="password" placeholder="Password (min 6 characters)" required minLength={6} value={form.password} onChange={set('password')} />
          <button className={`${btn} w-full`} disabled={busy}>{busy ? 'Please wait…' : mode === 'signup' ? 'Create owner account' : 'Sign in'}</button>
        </form>
        <button onClick={google} disabled={busy} className={`${btnGhost} mt-3 w-full py-2 disabled:opacity-50`}>Sign in with Google</button>
        {!firebaseReady && <p className="mt-2 text-center text-xs text-stone-400">Google sign-in and email verification activate once Firebase is connected. Email accounts work now.</p>}
        <p className="mt-4 text-center text-sm text-stone-500">
          {mode === 'signup'
            ? <>Already have an account? <Link className="font-semibold text-[#14532d]" to="/login">Sign in</Link></>
            : <>New hostel? <Link className="font-semibold text-[#14532d]" to="/signup">Create owner account</Link></>}
        </p>
      </div>
    </div>
  );
}

function Shell({ data, update, session, setSessionState, print, printDoc }) {
  const nav = useNavigate();
  const links = MODULES.filter((m) => m.roles.includes(session.role));
  async function out() { await logOut(); setSessionState(null); nav('/login'); }
  return (
    <>
    <div className="screen-only flex min-h-screen">
      <aside className="no-print sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-[#14532d] text-white md:flex">
        <div className="p-5">
          <img src="/logo-mark.svg" alt="" className="mb-3 h-12 w-12 rounded-xl bg-white p-1" />
          <p className="text-lg font-bold leading-tight">{data.settings.hostelName}</p>
          <p className="text-xs text-green-200">{data.settings.city} · Hostel Management</p>
        </div>
        <nav className="flex-1 space-y-1 px-3">
          {links.map((m) => (
            <NavLink key={m.path} to={m.path}
              className={({ isActive }) => `block rounded-lg px-3 py-2 text-sm ${isActive ? 'bg-white font-semibold text-[#14532d]' : 'text-green-50 hover:bg-white/10'}`}>
              {m.label}
            </NavLink>
          ))}
        </nav>
        <div className="p-4 text-xs text-green-200">
          <p className="font-semibold text-white">{session.name}</p>
          <p>{session.email} · {session.role}</p>
          <button onClick={out} className="mt-2 rounded-lg bg-white/10 px-3 py-1.5 font-semibold text-white hover:bg-white/20">Sign out</button>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="no-print sticky top-0 z-10 border-b border-stone-200 bg-[#fafaf7]/95 px-4 py-3 backdrop-blur md:hidden">
          <p className="font-bold text-[#14532d]">{data.settings.hostelName}</p>
          <nav className="mt-2 flex gap-2 overflow-x-auto pb-1">
            {links.map((m) => (
              <NavLink key={m.path} to={m.path}
                className={({ isActive }) => `whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold ${isActive ? 'bg-[#14532d] text-white' : 'bg-white text-stone-600 border border-stone-200'}`}>
                {m.label}
              </NavLink>
            ))}
            <button onClick={out} className="whitespace-nowrap rounded-full border border-stone-200 bg-white px-3 py-1 text-xs font-semibold">Sign out</button>
          </nav>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6">
          <Routes>
            <Route path="/" element={<Navigate to={homeFor(session.role)} replace />} />
            <Route path="/dashboard" element={<Guard session={session} path="/dashboard"><Dashboard data={data} update={update} /></Guard>} />
            <Route path="/admissions" element={<Guard session={session} path="/admissions"><Admissions data={data} update={update} print={print} /></Guard>} />
            <Route path="/rooms" element={<Guard session={session} path="/rooms"><Rooms data={data} update={update} /></Guard>} />
            <Route path="/attendance" element={<Guard session={session} path="/attendance"><Attendance data={data} update={update} print={print} /></Guard>} />
            <Route path="/door-log" element={<Guard session={session} path="/door-log"><DoorLog data={data} update={update} /></Guard>} />
            <Route path="/parent-reports" element={<Guard session={session} path="/parent-reports"><ParentReports data={data} update={update} /></Guard>} />
            <Route path="/camera-watch" element={<Guard session={session} path="/camera-watch"><CameraWatch data={data} update={update} /></Guard>} />
            <Route path="/complaints" element={<Guard session={session} path="/complaints"><Complaints data={data} update={update} /></Guard>} />
            <Route path="/fees" element={<Guard session={session} path="/fees"><Fees data={data} update={update} print={print} session={session} /></Guard>} />
            <Route path="/staff" element={<Guard session={session} path="/staff"><Staff session={session} /></Guard>} />
            <Route path="/settings" element={<Guard session={session} path="/settings"><Settings data={data} update={update} /></Guard>} />
            <Route path="*" element={<Navigate to={homeFor(session.role)} replace />} />
          </Routes>
          <footer className="mt-10 border-t border-stone-200 pt-4 text-center text-xs text-stone-400">
            {data.settings.hostelName} · Admissions, beds, fingerprint door, parent reports and fees in one place.
          </footer>
        </main>
      </div>
      <ChatWidget data={data} />
    </div>
    {printDoc && (
      <div className="print-only">
        <h1>{data.settings.hostelName}</h1>
        <p>{data.settings.city} · {printDoc.title}</p>
        {printDoc.subtitle && <p>{printDoc.subtitle}</p>}
        <table>
          <thead><tr>{printDoc.head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{printDoc.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
        </table>
        {printDoc.foot && <p className="print-foot">{printDoc.foot}</p>}
        <p className="print-foot">Printed {new Date().toLocaleString('en-GB')}</p>
      </div>
    )}
    </>
  );
}
function Guard({ session, path, children }) {
  return roleCan(session.role, path) ? children : <Navigate to={homeFor(session.role)} replace />;
}
function PageTitle({ title, sub, children }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-2xl font-bold">{title}</h1>{sub && <p className="text-sm text-stone-500">{sub}</p>}</div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function Dashboard({ data, update }) {
  const s = dashboardStats(data);
  const empty = data.residents.length === 0;
  const cards = [
    ['Active residents', s.residents, `${s.pendingAdmissions} admission(s) pending`],
    ['Beds occupied', `${s.beds.occupied} / ${s.beds.total}`, `${s.beds.vacant} vacant · ${s.beds.maintenance} maintenance`],
    ['Door today', `${s.entriesToday} in · ${s.exitsToday} out`, 'Fingerprint entries and exits'],
    ['Open complaints', s.openComplaints, 'From Google Form and in-app'],
    ['Camera alerts', s.newAlerts, 'New suspicious-activity flags'],
    ['Fees this month', fmtRs(s.fees.collected), `of ${fmtRs(s.fees.billed)} billed · ${s.overdueCount} overdue`],
  ];
  return (
    <>
      <PageTitle title="Dashboard" sub={`${data.settings.hostelName}, ${data.settings.city} — today at a glance`}>
        {empty
          ? <button className={btn} onClick={() => update((d) => Object.assign(d, demoState()))}>Load demo data</button>
          : <button className={btnGhost} onClick={() => { if (confirm('Replace all data with the demo hostel?')) update((d) => Object.assign(d, demoState())); }}>Reload demo data</button>}
      </PageTitle>
      {empty && <div className={`${card} mb-5`}><p className="font-semibold">Start here</p><p className="text-sm text-stone-500">Load the demo hostel (24 residents, 8 rooms, 32 beds) to see every module working, or add rooms and admissions yourself.</p></div>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map(([label, value, sub]) => (
          <div key={label} className={card}>
            <p className="text-xs font-semibold uppercase tracking-wide text-stone-400">{label}</p>
            <p className="mt-1 text-3xl font-bold text-[#14532d]">{value}</p>
            <p className="text-sm text-stone-500">{sub}</p>
          </div>
        ))}
      </div>
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <div className={card}>
          <h2 className="font-bold">Needs attention</h2>
          <ul className="mt-2 space-y-2 text-sm">
            {data.cameraAlerts.filter((a) => a.status === 'new').map((a) => <li key={a.id}><span className={badge('bg-red-100 text-red-700')}>Camera</span> {a.type} — {a.camera}, {timeFmt(a.time)}</li>)}
            {data.complaints.filter((c) => c.status === 'open').map((c) => <li key={c.id}><span className={badge('bg-amber-100 text-amber-800')}>Complaint</span> {c.text}</li>)}
            {s.overdueCount > 0 && <li><span className={badge('bg-red-100 text-red-700')}>Fees</span> {s.overdueCount} resident(s) overdue this month — see Fees &amp; Money.</li>}
            {!s.newAlerts && !s.openComplaints && !s.overdueCount && <li className="text-stone-500">Nothing pending. All clear.</li>}
          </ul>
        </div>
        <div className={card}>
          <h2 className="font-bold">Latest door activity</h2>
          <ul className="mt-2 space-y-2 text-sm">
            {[...data.doorEvents].sort((a, b) => b.time.localeCompare(a.time)).slice(0, 6).map((e) => (
              <li key={e.id} className="flex justify-between">
                <span>{data.residents.find((r) => r.id === e.residentId)?.name || 'Resident'} — {e.type === 'entry' ? 'entered' : 'left'}</span>
                <span className="text-stone-400">{timeFmt(e.time)}</span>
              </li>
            ))}
            {!data.doorEvents.length && <li className="text-stone-500">No door events yet.</li>}
          </ul>
        </div>
      </div>
    </>
  );
}

function Admissions({ data, update, print }) {
  const [q, setQ] = useState('');
  const [form, setForm] = useState({ name: '', cnic: '', phone: '', guardian: '', guardianPhone: '', address: '', fee: 10000 });
  const vacant = data.beds.filter((b) => !b.maintenance && !bedOccupant(data, b.id));
  const [bedId, setBedId] = useState('');
  const rows = data.residents.filter((r) => (r.name + r.cnic + r.guardian).toLowerCase().includes(q.toLowerCase()));
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const [busy, guard] = useSubmitGuard();
  const [editingId, setEditingId] = useState('');

  function add(e, status) {
    e.preventDefault();
    guard(() => {
      if (editingId) {
        update((d) => {
          const r = d.residents.find((x) => x.id === editingId);
          Object.assign(r, { ...form, fee: Number(form.fee) });
          if (bedId && r.status === 'active') r.bedId = bedId;
        });
        setEditingId('');
      } else {
        const id = uid('res');
        update((d) => {
          d.residents.push({ id, ...form, fee: Number(form.fee), deposit: Number(form.fee), bedId: status === 'active' ? (bedId || vacant[0]?.id || '') : '', admissionDate: todayKey(), status });
          if (status === 'active') {
            const month = todayKey().slice(0, 7);
            d.fees.push({ id: uid('fee'), residentId: id, month, amount: Number(form.fee), paidAmount: 0, dueDate: `${month}-20`, paidOn: '', method: '' });
          }
        });
      }
      setForm({ name: '', cnic: '', phone: '', guardian: '', guardianPhone: '', address: '', fee: 10000 });
      setBedId('');
    });
  }
  function startEdit(r) {
    setEditingId(r.id);
    setForm({ name: r.name, cnic: r.cnic, phone: r.phone, guardian: r.guardian, guardianPhone: r.guardianPhone, address: r.address || '', fee: r.fee });
    setBedId('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function printRegister() {
    print({
      title: 'Resident Register',
      subtitle: `${data.residents.length} resident(s)`,
      head: ['Name', 'CNIC', 'Phone', 'Guardian', 'Guardian WhatsApp', 'Bed', 'Monthly Fee', 'Status'],
      rows: data.residents.map((r) => [r.name, r.cnic, r.phone, r.guardian, r.guardianPhone, data.beds.find((b) => b.id === r.bedId)?.label || '—', fmtRs(r.fee), r.status]),
    });
  }
  function approve(r) {
    if (!vacant.length) return alert('No vacant bed available.');
    update((d) => {
      const res = d.residents.find((x) => x.id === r.id);
      res.status = 'active'; res.bedId = vacant[0].id;
      const month = todayKey().slice(0, 7);
      d.fees.push({ id: uid('fee'), residentId: r.id, month, amount: res.fee, paidAmount: 0, dueDate: `${month}-20`, paidOn: '', method: '' });
    });
  }
  return (
    <>
      <PageTitle title="Admissions" sub="Application → approved → bed assigned">
        <button className={btnGhost} onClick={() => download('resident-register.csv', residentRegisterCSV(data))}>Export register CSV</button>
        <button className={btnGhost} onClick={printRegister}>Print register</button>
      </PageTitle>
      <form className={`${card} mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4`} onSubmit={(e) => add(e, 'active')}>
        <input className={input} placeholder="Student name" required value={form.name} onChange={set('name')} />
        <input className={input} placeholder="CNIC (36302-0000000-0)" required value={form.cnic} onChange={set('cnic')} />
        <input className={input} placeholder="Student phone" required value={form.phone} onChange={set('phone')} />
        <input className={input} placeholder="Guardian name" required value={form.guardian} onChange={set('guardian')} />
        <input className={input} placeholder="Guardian WhatsApp" required value={form.guardianPhone} onChange={set('guardianPhone')} />
        <input className={input} placeholder="Home address" value={form.address} onChange={set('address')} />
        <input className={input} type="number" min="0" placeholder="Monthly fee" required value={form.fee} onChange={set('fee')} />
        <select className={input} value={bedId} onChange={(e) => setBedId(e.target.value)}>
          <option value="">First vacant bed</option>
          {vacant.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
        </select>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-4">
          <button className={btn} type="submit" disabled={busy}>{busy ? 'Saving…' : editingId ? 'Save changes' : 'Admit + assign bed'}</button>
          {!editingId && <button className={btnGhost} type="button" disabled={busy} onClick={(e) => form.name && add(e, 'pending')}>Save as pending application</button>}
          {editingId && <button className={btnGhost} type="button" onClick={() => { setEditingId(''); setForm({ name: '', cnic: '', phone: '', guardian: '', guardianPhone: '', address: '', fee: 10000 }); }}>Cancel edit</button>}
          {editingId && <span className="text-xs text-stone-500">Editing resident — fee change applies from next month's generation.</span>}
        </div>
      </form>
      <input className={`${input} mb-4 max-w-sm`} placeholder="Search name, CNIC, guardian…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className={`${card} overflow-x-auto p-0`}>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-stone-200 text-xs uppercase text-stone-400"><tr>
            <th className="p-3">Resident</th><th className="p-3">Guardian</th><th className="p-3">Bed</th><th className="p-3">Fee</th><th className="p-3">Status</th><th className="p-3">Actions</th>
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-stone-100">
                <td className="p-3"><p className="font-semibold">{r.name}</p><p className="text-xs text-stone-400">{r.cnic} · {r.phone}</p></td>
                <td className="p-3">{r.guardian}<p className="text-xs text-stone-400">{r.guardianPhone}</p></td>
                <td className="p-3">{data.beds.find((b) => b.id === r.bedId)?.label || '—'}</td>
                <td className="p-3">{fmtRs(r.fee)}</td>
                <td className="p-3"><span className={badge(r.status === 'active' ? 'bg-green-100 text-green-800' : r.status === 'pending' ? 'bg-amber-100 text-amber-800' : 'bg-stone-100 text-stone-500')}>{r.status}</span></td>
                <td className="p-3"><div className="flex flex-wrap gap-1">
                  {r.status === 'pending' && <button className={btnGhost} onClick={() => approve(r)}>Approve</button>}
                  <button className={btnGhost} onClick={() => startEdit(r)}>Edit</button>
                  {r.status === 'active' && <button className={btnGhost} onClick={() => update((d) => { const x = d.residents.find((y) => y.id === r.id); x.status = 'left'; x.bedId = ''; })}>Mark left</button>}
                  <button className={btnGhost} onClick={() => { if (confirm(`Delete ${r.name}?`)) update((d) => { d.residents = d.residents.filter((y) => y.id !== r.id); }); }}>Delete</button>
                </div></td>
              </tr>
            ))}
            {!rows.length && <tr><td className="p-4 text-stone-500" colSpan="6">No residents found.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Rooms({ data, update }) {
  const stats = bedStats(data);
  const [roomName, setRoomName] = useState('');
  const [bedCount, setBedCount] = useState(4);
  const [busy, guard] = useSubmitGuard();
  function addRoom(e) {
    e.preventDefault();
    guard(() => {
      const id = uid('room');
      update((d) => {
        d.rooms.push({ id, name: roomName || `Room ${d.rooms.length + 1}`, floor: 'Ground' });
        for (let i = 1; i <= Number(bedCount); i++) d.beds.push({ id: uid('bed'), roomId: id, label: `${roomName || 'Room'}-B${i}`, maintenance: false });
      });
      setRoomName('');
    });
  }
  function deleteRoom(room) {
    const occupied = data.beds.filter((b) => b.roomId === room.id && bedOccupant(data, b.id)).length;
    if (occupied) return alert(`${room.name} still has ${occupied} resident(s). Transfer them first.`);
    if (!confirm(`Delete ${room.name} and its beds?`)) return;
    update((d) => { d.rooms = d.rooms.filter((r) => r.id !== room.id); d.beds = d.beds.filter((b) => b.roomId !== room.id); });
  }
  function transfer(resident, newBedId) {
    update((d) => { d.residents.find((r) => r.id === resident.id).bedId = newBedId; });
  }
  const vacant = data.beds.filter((b) => !b.maintenance && !bedOccupant(data, b.id));
  return (
    <>
      <PageTitle title="Rooms & Beds" sub={`${stats.occupied} occupied · ${stats.vacant} vacant · ${stats.maintenance} maintenance · ${stats.total} total`} />
      <form onSubmit={addRoom} className={`${card} mb-5 flex flex-wrap gap-3`}>
        <input className={`${input} max-w-xs`} placeholder="New room name (e.g. Room 9)" value={roomName} onChange={(e) => setRoomName(e.target.value)} />
        <input className={`${input} max-w-28`} type="number" min="1" max="12" value={bedCount} onChange={(e) => setBedCount(e.target.value)} />
        <button className={btn} disabled={busy}>{busy ? 'Saving…' : 'Add room + beds'}</button>
      </form>
      <div className="grid gap-4 md:grid-cols-2">
        {data.rooms.map((room) => (
          <div key={room.id} className={card}>
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-bold">{room.name} <span className="text-xs font-medium text-stone-400">{room.floor} floor</span></h2>
              <button className={btnGhost} onClick={() => deleteRoom(room)}>Delete room</button>
            </div>
            <ul className="mt-3 space-y-2 text-sm">
              {data.beds.filter((b) => b.roomId === room.id).map((bed) => {
                const occ = bedOccupant(data, bed.id);
                return (
                  <li key={bed.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-stone-50 px-3 py-2">
                    <span><strong>{bed.label}</strong> — {occ ? occ.name : bed.maintenance ? 'Maintenance' : 'Vacant'}</span>
                    <span className="flex items-center gap-1">
                      {occ && vacant.length > 0 && (
                        <select className="rounded-lg border border-stone-300 px-2 py-1 text-xs" defaultValue="" onChange={(e) => e.target.value && transfer(occ, e.target.value)}>
                          <option value="">Transfer to…</option>
                          {vacant.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                        </select>
                      )}
                      {!occ && <button className={btnGhost} onClick={() => update((d) => { const b = d.beds.find((x) => x.id === bed.id); b.maintenance = !b.maintenance; })}>{bed.maintenance ? 'Back in service' : 'Maintenance'}</button>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      {!data.rooms.length && <EmptyState title="No rooms yet" hint="Add a room above, or load the demo hostel from the Dashboard to see rooms and beds working." />}
    </>
  );
}

function Attendance({ data, update, print }) {
  const [date, setDate] = useState(todayKey());
  const day = data.attendance[date] || {};
  const residents = activeResidents(data);
  function mark(id, status) {
    update((d) => { d.attendance[date] = { ...(d.attendance[date] || {}), [id]: status }; });
  }
  function autoFromDoor() {
    // Present if the resident has any door event that day or no exit without entry.
    update((d) => {
      const next = { ...(d.attendance[date] || {}) };
      residents.forEach((r) => {
        const ev = d.doorEvents.filter((e) => e.residentId === r.id && e.time.slice(0, 10) === date);
        const last = ev.sort((a, b) => a.time.localeCompare(b.time)).at(-1);
        next[r.id] = !last || last.type === 'entry' ? 'Present' : 'Absent';
      });
      d.attendance[date] = next;
    });
  }
  const present = residents.filter((r) => day[r.id] === 'Present').length;
  return (
    <>
      <PageTitle title="Attendance" sub={`${present} present of ${residents.length} on ${date}`}>
        <input type="date" className={`${input} max-w-44`} value={date} onChange={(e) => setDate(e.target.value)} />
        <button className={btnGhost} onClick={autoFromDoor}>Auto-mark from door log</button>
        <button className={btnGhost} onClick={() => print({
          title: `Attendance Register — ${date}`,
          subtitle: `${present} present of ${residents.length}`,
          head: ['Resident', 'Bed', 'Status', 'Recorded attendance'],
          rows: residents.map((r) => [r.name, data.beds.find((b) => b.id === r.bedId)?.label || '—', day[r.id] || 'Not marked', `${attendancePct(data, r.id)}% present`]),
        })}>Print register</button>
      </PageTitle>
      <div className={`${card} overflow-x-auto p-0`}>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-stone-200 text-xs uppercase text-stone-400"><tr>
            <th className="p-3">Resident</th><th className="p-3">Bed</th><th className="p-3">Today</th><th className="p-3">Recorded attendance</th>
          </tr></thead>
          <tbody>
            {residents.map((r) => (
              <tr key={r.id} className="border-b border-stone-100">
                <td className="p-3 font-semibold">{r.name}</td>
                <td className="p-3">{data.beds.find((b) => b.id === r.bedId)?.label || '—'}</td>
                <td className="p-3"><div className="flex gap-1">
                  {['Present', 'Absent', 'Leave'].map((st) => (
                    <button key={st} onClick={() => mark(r.id, st)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${day[r.id] === st ? 'bg-[#14532d] text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'}`}>{st}</button>
                  ))}
                </div></td>
                <td className="p-3">{attendancePct(data, r.id)}% present</td>
              </tr>
            ))}
            {!residents.length && <tr><td className="p-4 text-stone-500" colSpan="4">No active residents.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

function DoorLog({ data, update }) {
  const [residentId, setResidentId] = useState('');
  const [type, setType] = useState('entry');
  const residents = activeResidents(data);
  const events = [...data.doorEvents].sort((a, b) => b.time.localeCompare(a.time)).slice(0, 60);
  const [busy, guard] = useSubmitGuard();
  function simulate(e) {
    e.preventDefault();
    guard(() => {
      const rid = residentId || residents[0]?.id;
      if (!rid) return;
      update((d) => d.doorEvents.push({ id: uid('door'), residentId: rid, type, time: new Date().toISOString(), method: 'fingerprint' }));
    });
  }
  const inside = residents.filter((r) => {
    const last = data.doorEvents.filter((e) => e.residentId === r.id).sort((a, b) => a.time.localeCompare(b.time)).at(-1);
    return !last || last.type === 'entry';
  }).length;
  return (
    <>
      <PageTitle title="Fingerprint Door" sub={`${inside} resident(s) currently inside · curfew ${data.settings.curfew}`} />
      <form onSubmit={simulate} className={`${card} mb-5 flex flex-wrap items-end gap-3`}>
        <label className="text-sm">Resident
          <select className={`${input} mt-1 min-w-52`} value={residentId} onChange={(e) => setResidentId(e.target.value)}>
            <option value="">Select resident…</option>
            {residents.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select></label>
        <label className="text-sm">Event
          <select className={`${input} mt-1`} value={type} onChange={(e) => setType(e.target.value)}>
            <option value="entry">Entry (fingerprint)</option><option value="exit">Exit (fingerprint)</option>
          </select></label>
        <button className={btn} disabled={busy}>{busy ? 'Recording…' : 'Record fingerprint event'}</button>
        <p className="w-full text-xs text-stone-400">In production the fingerprint device posts each scan here automatically; this form simulates a scan for demo and manual correction.</p>
      </form>
      <div className={`${card} overflow-x-auto p-0`}>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-stone-200 text-xs uppercase text-stone-400"><tr>
            <th className="p-3">Resident</th><th className="p-3">Event</th><th className="p-3">Time</th><th className="p-3">Method</th><th className="p-3"></th>
          </tr></thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.id} className="border-b border-stone-100">
                <td className="p-3 font-semibold">{data.residents.find((r) => r.id === e.residentId)?.name || 'Resident'}</td>
                <td className="p-3"><span className={badge(e.type === 'entry' ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800')}>{e.type === 'entry' ? 'Entered' : 'Left'}</span></td>
                <td className="p-3">{timeFmt(e.time)}</td>
                <td className="p-3 capitalize">{e.method}</td>
                <td className="p-3"><button className={btnGhost} onClick={() => update((d) => { d.doorEvents = d.doorEvents.filter((x) => x.id !== e.id); })}>Delete</button></td>
              </tr>
            ))}
            {!events.length && <tr><td className="p-4 text-stone-500" colSpan="5">No door events yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

function ParentReports({ data, update }) {
  const residents = activeResidents(data);
  const [selected, setSelected] = useState('');
  const resident = residents.find((r) => r.id === selected) || residents[0];
  const text = resident ? weeklyReportText(data, resident) : '';
  function markSent() {
    update((d) => d.reportLog.push({
      id: uid('rep'), residentId: resident.id, residentName: resident.name,
      guardian: resident.guardian, sentAt: new Date().toISOString(), channel: 'WhatsApp',
    }));
  }
  return (
    <>
      <PageTitle title="Weekly Parent Reports" sub="Each guardian gets the resident's full week: fingerprint times, entries, exits">
        <button className={btnGhost} onClick={() => download('parent-report-log.csv', reportLogCSV(data))}>Export sent log CSV</button>
      </PageTitle>
      {!resident ? <p className="text-stone-500">No active residents yet.</p> : (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className={card}>
            <label className="text-sm font-semibold">Resident
              <select className={`${input} mt-1`} value={resident.id} onChange={(e) => setSelected(e.target.value)}>
                {residents.map((r) => <option key={r.id} value={r.id}>{r.name} — guardian {r.guardian}</option>)}
              </select></label>
            <pre className="mt-4 whitespace-pre-wrap rounded-xl bg-stone-50 p-4 text-sm">{text}</pre>
            <div className="mt-4 flex flex-wrap gap-2">
              <a className={btn} target="_blank" rel="noreferrer" href={waLink(resident.guardianPhone, text)} onClick={markSent}>Send on WhatsApp</a>
              <button className={btnGhost} onClick={() => navigator.clipboard?.writeText(text)}>Copy report</button>
              <Link className={btnGhost} to={`/parent/${resident.id}`}>Parent view link</Link>
            </div>
          </div>
          <div className={card}>
            <h2 className="font-bold">Sent log</h2>
            <ul className="mt-3 space-y-2 text-sm">
              {[...data.reportLog].reverse().slice(0, 20).map((r) => (
                <li key={r.id} className="flex justify-between rounded-lg bg-stone-50 px-3 py-2">
                  <span>{r.residentName} → {r.guardian}</span><span className="text-stone-400">{timeFmt(r.sentAt)}</span>
                </li>
              ))}
              {!data.reportLog.length && <li className="text-stone-500">No reports sent yet. Send the first weekly report from the preview.</li>}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}

function CameraWatch({ data, update }) {
  const [form, setForm] = useState({ camera: 'Main Gate', type: 'Loitering at gate after hours', note: '' });
  const [busy, guard] = useSubmitGuard();
  function add(e) {
    e.preventDefault();
    guard(() => {
      update((d) => d.cameraAlerts.unshift({ id: uid('cam'), time: new Date().toISOString(), ...form, status: 'new' }));
      setForm({ ...form, note: '' });
    });
  }
  function setStatus(id, status) {
    update((d) => { d.cameraAlerts.find((a) => a.id === id).status = status; });
  }
  return (
    <>
      <PageTitle title="Camera Watch" sub="Camera page snapshot every 2 minutes; suspicious activity flagged for review" />
      <div className={`${card} mb-5`}>
        <p className="text-sm text-stone-600">
          {data.settings.cameraPageUrl
            ? <>Camera page: <a className="font-semibold text-[#14532d] underline" href={data.settings.cameraPageUrl} target="_blank" rel="noreferrer">{data.settings.cameraPageUrl}</a> — the watcher snapshots it every 2 minutes and flags loitering after curfew ({data.settings.curfew}), unknown persons and forced doors below.</>
            : 'No camera page connected yet. Add the camera page URL in Settings; the watcher then snapshots it every 2 minutes and flags suspicious activity here.'}
        </p>
        <form onSubmit={add} className="mt-4 grid gap-3 sm:grid-cols-3">
          <input className={input} value={form.camera} onChange={(e) => setForm({ ...form, camera: e.target.value })} placeholder="Camera" />
          <select className={input} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
            <option>Loitering at gate after hours</option><option>Unknown person</option><option>Door forced</option><option>Other suspicious activity</option>
          </select>
          <input className={input} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Note (optional)" />
          <button className={btn} disabled={busy}>{busy ? 'Saving…' : 'Log alert manually'}</button>
        </form>
      </div>
      <div className="space-y-3">
        {data.cameraAlerts.map((a) => (
          <div key={a.id} className={`${card} flex flex-wrap items-start justify-between gap-3`}>
            <div>
              <p className="font-bold">{a.type} <span className={badge(a.status === 'new' ? 'bg-red-100 text-red-700' : a.status === 'reviewed' ? 'bg-green-100 text-green-800' : 'bg-stone-100 text-stone-500')}>{a.status}</span></p>
              <p className="text-sm text-stone-500">{a.camera} · {timeFmt(a.time)}</p>
              {a.note && <p className="mt-1 text-sm">{a.note}</p>}
            </div>
            <div className="flex gap-1">
              <button className={btnGhost} onClick={() => setStatus(a.id, 'reviewed')}>Reviewed</button>
              <button className={btnGhost} onClick={() => setStatus(a.id, 'false-alarm')}>False alarm</button>
              <button className={btnGhost} onClick={() => { if (confirm('Delete this alert?')) update((d) => { d.cameraAlerts = d.cameraAlerts.filter((x) => x.id !== a.id); }); }}>Delete</button>
            </div>
          </div>
        ))}
        {!data.cameraAlerts.length && <EmptyState title="No camera alerts" hint="Suspicious activity flagged by the 2-minute camera watch will appear here for review." />}
      </div>
    </>
  );
}

function Complaints({ data, update }) {
  const residents = activeResidents(data);
  const [form, setForm] = useState({ residentId: '', category: 'Water', text: '' });
  const [busy, guard] = useSubmitGuard();
  function add(e) {
    e.preventDefault();
    guard(() => {
      update((d) => d.complaints.unshift({
        id: uid('cmp'), residentId: form.residentId || residents[0]?.id, category: form.category,
        text: form.text, status: 'open', createdAt: new Date().toISOString(), source: 'In-app',
      }));
      setForm({ ...form, text: '' });
    });
  }
  function setStatus(id, status) { update((d) => { d.complaints.find((c) => c.id === id).status = status; }); }
  return (
    <>
      <PageTitle title="Complaints" sub="Resident Google Form → Sheet → checked daily; new issues flagged to the owner the same day" />
      <div className={`${card} mb-5 text-sm text-stone-600`}>
        <p>Resident complaint form: {data.settings.formLink
          ? <a className="font-semibold text-[#14532d] underline" href={data.settings.formLink} target="_blank" rel="noreferrer">{data.settings.formLink}</a>
          : 'not set — add it in Settings.'}</p>
        <p className="mt-1">Responses sheet (check daily): {data.settings.sheetLink
          ? <a className="font-semibold text-[#14532d] underline" href={data.settings.sheetLink} target="_blank" rel="noreferrer">{data.settings.sheetLink}</a>
          : 'not set — add it in Settings.'}</p>
        <form onSubmit={add} className="mt-4 grid gap-3 sm:grid-cols-3">
          <select className={input} value={form.residentId} onChange={(e) => setForm({ ...form, residentId: e.target.value })}>
            <option value="">Select resident…</option>
            {residents.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <select className={input} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
            {['Water', 'Food', 'Electricity', 'Cleanliness', 'Roommate', 'Security', 'Other'].map((c) => <option key={c}>{c}</option>)}
          </select>
          <input className={input} required placeholder="Complaint detail" value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} />
          <button className={btn} disabled={busy}>{busy ? 'Saving…' : 'Add complaint'}</button>
        </form>
      </div>
      <div className="space-y-3">
        {data.complaints.map((c) => (
          <div key={c.id} className={`${card} flex flex-wrap items-start justify-between gap-3`}>
            <div>
              <p className="font-bold">{c.category} <span className={badge(c.status === 'open' ? 'bg-red-100 text-red-700' : c.status === 'in-progress' ? 'bg-amber-100 text-amber-800' : 'bg-green-100 text-green-800')}>{c.status}</span></p>
              <p className="text-sm">{c.text}</p>
              <p className="text-xs text-stone-400">{data.residents.find((r) => r.id === c.residentId)?.name || 'Resident'} · {c.source} · {timeFmt(c.createdAt)}</p>
            </div>
            <div className="flex gap-1">
              {c.status === 'open' && <button className={btnGhost} onClick={() => setStatus(c.id, 'in-progress')}>Start work</button>}
              {c.status !== 'resolved' && <button className={btnGhost} onClick={() => setStatus(c.id, 'resolved')}>Resolve</button>}
              <button className={btnGhost} onClick={() => update((d) => { d.complaints = d.complaints.filter((x) => x.id !== c.id); })}>Delete</button>
            </div>
          </div>
        ))}
        {!data.complaints.length && <EmptyState title="No complaints" hint="Resident Google Form complaints and in-app complaints will appear here. Good hostel." />}
      </div>
    </>
  );
}

function Fees({ data, update, print, session }) {
  const [month, setMonth] = useState(todayKey().slice(0, 7));
  const totals = feeTotals(data, month);
  const rows = data.fees.filter((f) => f.month === month);
  function generate() {
    update((d) => {
      activeResidents(d).forEach((r) => {
        if (!d.fees.find((f) => f.residentId === r.id && f.month === month)) {
          d.fees.push({ id: uid('fee'), residentId: r.id, month, amount: r.fee, paidAmount: 0, dueDate: `${month}-20`, paidOn: '', method: '' });
        }
      });
    });
  }
  const lastPay = useRef({});
  function pay(f, amount) {
    const now = Date.now();
    if (now - (lastPay.current[f.id] || 0) < 900) return; // double-click guard
    lastPay.current[f.id] = now;
    update((d) => {
      const fee = d.fees.find((x) => x.id === f.id);
      fee.paidAmount = Math.min(fee.amount, fee.paidAmount + Number(amount));
      fee.paidOn = todayKey(); fee.method = 'Cash';
    });
  }
  function receipt(f) {
    const r = data.residents.find((x) => x.id === f.residentId);
    print({
      title: 'Fee Receipt',
      subtitle: `Receipt for ${f.month}`,
      head: ['Detail', 'Value'],
      rows: [
        ['Resident', r?.name || 'Resident'],
        ['Guardian', r?.guardian || '—'],
        ['Bed', data.beds.find((b) => b.id === r?.bedId)?.label || '—'],
        ['Month', f.month],
        ['Fee amount', fmtRs(f.amount)],
        ['Paid', fmtRs(f.paidAmount)],
        ['Balance', fmtRs(f.amount - f.paidAmount)],
        ['Paid on', f.paidOn || '—'],
        ['Method', f.method || '—'],
        ['Status', feeStatus(f)],
        ['Received by', session?.name || 'Hostel office'],
      ],
      foot: 'Thank you. Please keep this receipt for your record.',
    });
  }
  function printRegister() {
    print({
      title: `Fee Register — ${month}`,
      subtitle: `Billed ${fmtRs(totals.billed)} · Collected ${fmtRs(totals.collected)} · Outstanding ${fmtRs(totals.outstanding)}`,
      head: ['Resident', 'Amount', 'Paid', 'Balance', 'Due', 'Status'],
      rows: rows.map((f) => [data.residents.find((r) => r.id === f.residentId)?.name || 'Resident', fmtRs(f.amount), fmtRs(f.paidAmount), fmtRs(f.amount - f.paidAmount), f.dueDate, feeStatus(f)]),
    });
  }
  return (
    <>
      <PageTitle title="Fees & Money" sub={`${month}: billed ${fmtRs(totals.billed)} · collected ${fmtRs(totals.collected)} · outstanding ${fmtRs(totals.outstanding)}`}>
        <input type="month" className={`${input} max-w-44`} value={month} onChange={(e) => setMonth(e.target.value)} />
        <button className={btnGhost} onClick={generate}>Generate month fees</button>
        <button className={btnGhost} onClick={() => download(`fee-report-${month}.csv`, feeReportCSV(data, month))}>Export CSV</button>
        <button className={btnGhost} onClick={printRegister}>Print register</button>
      </PageTitle>
      <div className={`${card} overflow-x-auto p-0`}>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-stone-200 text-xs uppercase text-stone-400"><tr>
            <th className="p-3">Resident</th><th className="p-3">Amount</th><th className="p-3">Paid</th><th className="p-3">Balance</th><th className="p-3">Due</th><th className="p-3">Status</th><th className="p-3">Record payment</th>
          </tr></thead>
          <tbody>
            {rows.map((f) => {
              const st = feeStatus(f);
              return (
                <tr key={f.id} className="border-b border-stone-100">
                  <td className="p-3 font-semibold">{data.residents.find((r) => r.id === f.residentId)?.name || 'Resident'}</td>
                  <td className="p-3">{fmtRs(f.amount)}</td><td className="p-3">{fmtRs(f.paidAmount)}</td>
                  <td className="p-3">{fmtRs(f.amount - f.paidAmount)}</td><td className="p-3">{f.dueDate}</td>
                  <td className="p-3"><span className={badge(st === 'Paid' ? 'bg-green-100 text-green-800' : st === 'Overdue' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800')}>{st}</span></td>
                  <td className="p-3"><span className="flex flex-wrap gap-1">
                    {st !== 'Paid' && <button className={btnGhost} onClick={() => pay(f, f.amount - f.paidAmount)}>Pay full</button>}
                    {st !== 'Paid' && <button className={btnGhost} onClick={() => { const a = prompt('Payment amount (Rs)'); if (a) pay(f, a); }}>Part</button>}
                    <button className={btnGhost} onClick={() => receipt(f)}>Receipt</button>
                  </span></td>
                </tr>
              );
            })}
            {!rows.length && <tr><td className="p-4 text-stone-500" colSpan="7">No fees for this month — generate them above.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Staff({ session }) {
  const [accounts, setAccounts] = useState(() => listAccounts());
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'guard' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function add(e) {
    e.preventDefault();
    if (busy) return;
    setError(''); setBusy(true);
    try { setAccounts(await createStaffAccount(form)); setForm({ name: '', email: '', password: '', role: 'guard' }); }
    catch (err) { setError(err.message); }
    setBusy(false);
  }
  return (
    <>
      <PageTitle title="Staff & Roles" sub="Owner: everything · Warden: operations, no staff/settings · Guard: fingerprint door + camera only" />
      <form onSubmit={add} className={`${card} mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5`}>
        <input className={input} required placeholder="Staff name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input className={input} required type="email" placeholder="Their own email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <input className={input} required type="password" minLength={6} placeholder="Temporary password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <select className={input} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
          <option value="warden">Warden</option><option value="guard">Guard</option>
        </select>
        <button className={btn} disabled={busy}>{busy ? 'Creating…' : 'Create staff account'}</button>
        {error && <p className="text-sm text-red-700 sm:col-span-2 lg:col-span-5">{error}</p>}
      </form>
      <div className={`${card} overflow-x-auto p-0`}>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-stone-200 text-xs uppercase text-stone-400"><tr>
            <th className="p-3">Name</th><th className="p-3">Email</th><th className="p-3">Role</th><th className="p-3">Sign-in</th><th className="p-3"></th>
          </tr></thead>
          <tbody>
            {accounts.map((a) => (
              <tr key={a.email} className="border-b border-stone-100">
                <td className="p-3 font-semibold">{a.name}</td><td className="p-3">{a.email}</td>
                <td className="p-3 capitalize">{a.role}</td><td className="p-3 capitalize">{a.provider}</td>
                <td className="p-3">{a.email !== session.email && a.role !== 'owner' &&
                  <button className={btnGhost} onClick={() => setAccounts(removeAccount(a.email))}>Remove</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Settings({ data, update }) {
  const [form, setForm] = useState(data.settings);
  const [saved, setSaved] = useState(false);
  const set = (k) => (e) => { setForm({ ...form, [k]: e.target.value }); setSaved(false); };
  function save(e) {
    e.preventDefault();
    update((d) => { d.settings = form; });
    setSaved(true);
  }
  return (
    <>
      <PageTitle title="Settings" sub="Hostel profile, complaint form/sheet links and camera page" />
      <form onSubmit={save} className={`${card} grid max-w-2xl gap-3`}>
        <label className="text-sm font-semibold">Hostel name<input className={`${input} mt-1`} value={form.hostelName} onChange={set('hostelName')} /></label>
        <label className="text-sm font-semibold">City<input className={`${input} mt-1`} value={form.city} onChange={set('city')} /></label>
        <label className="text-sm font-semibold">Curfew time<input className={`${input} mt-1`} type="time" value={form.curfew} onChange={set('curfew')} /></label>
        <label className="text-sm font-semibold">Resident complaint Google Form link<input className={`${input} mt-1`} placeholder="https://forms.gle/…" value={form.formLink} onChange={set('formLink')} /></label>
        <label className="text-sm font-semibold">Complaint responses Google Sheet link<input className={`${input} mt-1`} placeholder="https://docs.google.com/spreadsheets/…" value={form.sheetLink} onChange={set('sheetLink')} /></label>
        <label className="text-sm font-semibold">Camera page URL (snapshot every 2 minutes)<input className={`${input} mt-1`} placeholder="https://…/camera" value={form.cameraPageUrl} onChange={set('cameraPageUrl')} /></label>
        <label className="text-sm font-semibold">Groq API key (Hostel Assistant chatbot)
          <input className={`${input} mt-1`} type="password" autoComplete="off" placeholder="gsk_… (your own key)" value={form.groqKey || ''} onChange={set('groqKey')} />
          <span className="mt-1 block text-xs font-normal text-stone-400">Stored only in this browser, never in code. Without a key the assistant still answers fee, bed, complaint and door questions from live data. CNICs and phone numbers are never sent to Groq.</span>
        </label>
        <div className="flex items-center gap-3">
          <button className={btn}>Save settings</button>
          {saved && <span className="text-sm font-semibold text-green-700">Saved.</span>}
        </div>
        <p className="text-xs text-stone-400">
          Sign-in: {firebaseReady ? 'Firebase Auth connected (Google sign-in + email verification active).' : 'local email accounts active. Connect Firebase (README) to enable Google sign-in and email verification.'}
        </p>
      </form>
    </>
  );
}

function ChatWidget({ data }) {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState([{ role: 'assistant', text: 'Assalam-o-Alaikum. Ask me about overdue fees, vacant beds, complaints, camera alerts or who is inside.' }]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  async function ask(e) {
    e.preventDefault();
    const question = q.trim();
    if (!question || busy) return;
    setQ(''); setBusy(true);
    const history = msgs.filter((m) => m.role === 'user' || m.role === 'assistant');
    setMsgs((m) => [...m, { role: 'user', text: question }]);
    try {
      const { text, source } = await askAssistant(data, question, history);
      setMsgs((m) => [...m, { role: 'assistant', text, source }]);
    } catch (err) {
      setMsgs((m) => [...m, { role: 'assistant', text: err.message }]);
    }
    setBusy(false);
  }
  return (
    <div className="no-print fixed bottom-4 right-4 z-20 flex flex-col items-end gap-2">
      {open && (
        <div className="flex h-[26rem] w-[min(22rem,calc(100vw-2rem))] flex-col rounded-2xl border border-stone-200 bg-white shadow-xl">
          <div className="flex items-center justify-between rounded-t-2xl bg-[#14532d] px-4 py-3 text-white">
            <p className="font-bold">Hostel Assistant</p>
            <span className="text-xs text-green-200">{data.settings.groqKey ? 'Groq AI' : 'Live-data answers'}</span>
          </div>
          <div className="flex-1 space-y-2 overflow-y-auto p-3 text-sm">
            {msgs.map((m, i) => (
              <div key={i} className={m.role === 'user' ? 'ml-8 rounded-xl bg-[#14532d] px-3 py-2 text-white' : 'mr-8 whitespace-pre-wrap rounded-xl bg-stone-100 px-3 py-2'}>
                {m.text}
              </div>
            ))}
            {busy && <p className="text-xs text-stone-400">Thinking…</p>}
          </div>
          <form onSubmit={ask} className="flex gap-2 border-t border-stone-200 p-3">
            <input className={input} placeholder="Ask about fees, beds, complaints…" value={q} onChange={(e) => setQ(e.target.value)} />
            <button className={btn} disabled={busy}>{busy ? '…' : 'Ask'}</button>
          </form>
        </div>
      )}
      <button onClick={() => setOpen(!open)} className="rounded-full bg-[#14532d] px-5 py-3 text-sm font-bold text-white shadow-lg hover:bg-[#166534]">
        {open ? 'Close assistant' : 'Hostel Assistant'}
      </button>
    </div>
  );
}

function ParentView({ data }) {
  const { residentId } = useParams();
  const resident = data.residents.find((r) => r.id === residentId);
  if (!resident) return <div className="mx-auto max-w-md px-4 py-16 text-center text-stone-500">This parent link is not valid on this device yet. Ask the warden for a fresh link.</div>;
  const events = data.doorEvents.filter((e) => e.residentId === resident.id).sort((a, b) => b.time.localeCompare(a.time)).slice(0, 14);
  return (
    <div className="mx-auto max-w-md px-4 py-10">
      <div className={card}>
        <h1 className="text-xl font-bold text-[#14532d]">{resident.name}</h1>
        <p className="text-sm text-stone-500">{data.settings.hostelName}, {data.settings.city} · Bed {data.beds.find((b) => b.id === resident.bedId)?.label || '—'}</p>
        <p className="mt-3 text-sm">Attendance (recorded days): <strong>{attendancePct(data, resident.id)}% present</strong></p>
        <h2 className="mt-5 font-bold">Recent fingerprint door log</h2>
        <ul className="mt-2 space-y-2 text-sm">
          {events.map((e) => (
            <li key={e.id} className="flex justify-between rounded-lg bg-stone-50 px-3 py-2">
              <span>{e.type === 'entry' ? 'Entered hostel' : 'Left hostel'}</span><span className="text-stone-400">{timeFmt(e.time)}</span>
            </li>
          ))}
          {!events.length && <li className="text-stone-500">No door events recorded yet.</li>}
        </ul>
        <p className="mt-5 text-xs text-stone-400">Read-only parent view. Contact the warden for any question.</p>
      </div>
    </div>
  );
}
