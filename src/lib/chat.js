// Hostel Assistant chatbot — answers from live hostel data.
// With the owner's own Groq API key (Settings, stored only in this browser)
// it calls Groq; without a key it answers the common questions offline from
// the same data. No key is ever hard-coded. CNICs and phone numbers are
// never included in the context sent to Groq.
import { dashboardStats, feeStatus, feeTotals, fmtRs, todayKey, activeResidents } from './store.js';

export function hostelContext(s, now = new Date()) {
  const d = dashboardStats(s, now);
  const month = todayKey(now).slice(0, 7);
  const name = (id) => s.residents.find((r) => r.id === id)?.name || 'Resident';
  const overdue = s.fees.filter((f) => f.month === month && feeStatus(f, todayKey(now)) === 'Overdue')
    .map((f) => `${name(f.residentId)} owes ${fmtRs(f.amount - f.paidAmount)} (due ${f.dueDate})`);
  const openComplaints = s.complaints.filter((c) => c.status !== 'resolved')
    .map((c) => `${c.category}: ${c.text} (${c.status}, by ${name(c.residentId)})`);
  const newAlerts = s.cameraAlerts.filter((a) => a.status === 'new')
    .map((a) => `${a.type} at ${a.camera}`);
  const inside = activeResidents(s).filter((r) => {
    const last = s.doorEvents.filter((e) => e.residentId === r.id).sort((a, b) => a.time.localeCompare(b.time)).at(-1);
    return !last || last.type === 'entry';
  }).length;
  return [
    `Hostel: ${s.settings.hostelName}, ${s.settings.city}. Curfew ${s.settings.curfew}.`,
    `Active residents: ${d.residents}. Pending admissions: ${d.pendingAdmissions}.`,
    `Beds: ${d.beds.occupied} occupied, ${d.beds.vacant} vacant, ${d.beds.maintenance} maintenance, ${d.beds.total} total.`,
    `Door today: ${d.entriesToday} entries, ${d.exitsToday} exits. Currently inside: ${inside}.`,
    `Fees ${month}: billed ${fmtRs(d.fees.billed)}, collected ${fmtRs(d.fees.collected)}, outstanding ${fmtRs(d.fees.outstanding)}.`,
    overdue.length ? `Overdue fees: ${overdue.join('; ')}.` : 'No overdue fees this month.',
    openComplaints.length ? `Open complaints: ${openComplaints.join('; ')}.` : 'No open complaints.',
    newAlerts.length ? `New camera alerts: ${newAlerts.join('; ')}.` : 'No new camera alerts.',
  ].join('\n');
}

export function offlineAnswer(s, q, now = new Date()) {
  const text = String(q || '').toLowerCase();
  const d = dashboardStats(s, now);
  const month = todayKey(now).slice(0, 7);
  const name = (id) => s.residents.find((r) => r.id === id)?.name || 'Resident';
  if (/overdue|late fee|unpaid|owes|due/.test(text)) {
    const rows = s.fees.filter((f) => f.month === month && feeStatus(f, todayKey(now)) === 'Overdue');
    if (!rows.length) return 'No resident is overdue this month. All due fees are paid or not yet due.';
    return `Overdue this month (${rows.length}):\n` + rows.map((f) => `• ${name(f.residentId)} — ${fmtRs(f.amount - f.paidAmount)} (due ${f.dueDate})`).join('\n');
  }
  if (/fee|collect|billed|outstanding|money|income/.test(text)) {
    const t = feeTotals(s, month);
    return `Fees for ${month}: billed ${fmtRs(t.billed)}, collected ${fmtRs(t.collected)}, outstanding ${fmtRs(t.outstanding)} across ${t.rows} residents.`;
  }
  if (/vacant|empty bed|free bed|bed/.test(text)) {
    return `Beds: ${d.beds.occupied} occupied, ${d.beds.vacant} vacant, ${d.beds.maintenance} under maintenance (${d.beds.total} total).`;
  }
  if (/complaint/.test(text)) {
    const rows = s.complaints.filter((c) => c.status !== 'resolved');
    if (!rows.length) return 'No open complaints right now.';
    return `Open complaints (${rows.length}):\n` + rows.map((c) => `• ${c.category}: ${c.text} (${c.status})`).join('\n');
  }
  if (/camera|alert|suspicious/.test(text)) {
    const rows = s.cameraAlerts.filter((a) => a.status === 'new');
    if (!rows.length) return 'No new camera alerts. All flagged activity has been reviewed.';
    return `New camera alerts (${rows.length}):\n` + rows.map((a) => `• ${a.type} — ${a.camera}`).join('\n');
  }
  if (/inside|present|attendance|door|entry|exit|curfew/.test(text)) {
    const inside = activeResidents(s).filter((r) => {
      const last = s.doorEvents.filter((e) => e.residentId === r.id).sort((a, b) => a.time.localeCompare(b.time)).at(-1);
      return !last || last.type === 'entry';
    }).length;
    return `Door today: ${d.entriesToday} entries, ${d.exitsToday} exits. ${inside} of ${d.residents} residents are currently inside. Curfew is ${s.settings.curfew}.`;
  }
  if (/resident|student|admission|pending/.test(text)) {
    return `${d.residents} active residents, ${d.pendingAdmissions} admission(s) pending approval.`;
  }
  return `I can answer from live hostel data. Try: "Who is overdue?", "How much fee collected?", "How many beds vacant?", "Open complaints?", "Camera alerts?", "Who is inside?"\n\nRight now: ${d.residents} residents, ${d.beds.vacant} vacant beds, ${fmtRs(d.fees.collected)} collected this month, ${d.openComplaints} open complaints, ${d.newAlerts} new camera alerts.`;
}

export async function askAssistant(s, q, history = []) {
  const key = (s.settings.groqKey || '').trim();
  if (!key) return { text: offlineAnswer(s, q), source: 'offline' };
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: 'openai/gpt-oss-120b',
      messages: [
        { role: 'system', content: `You are the Hostel Assistant for a hostel management system. Answer briefly and exactly from this live data; never invent numbers.\n\n${hostelContext(s)}` },
        ...history.slice(-6).map((m) => ({ role: m.role, content: m.text })),
        { role: 'user', content: q },
      ],
      temperature: 0.2,
      max_tokens: 400,
    }),
  });
  if (!res.ok) throw new Error(`Groq request failed (${res.status}). Check the API key in Settings.`);
  const json = await res.json();
  const text = json.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('Groq returned an empty answer.');
  return { text, source: 'groq' };
}
