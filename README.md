# Hostel Management System

Admissions, rooms/beds, attendance, fingerprint door log, weekly parent
WhatsApp reports, camera watch, complaints (Google Form + Sheet), fees, and
role-based staff access — for private student hostels in Multan/Lahore.

Built 13 Dec 2026 (Day 1 of the 3–4 day cycle, Prompt 19). React + Vite +
React Router (real URL routing: `/login`, `/signup`, `/dashboard`,
`/admissions`, `/rooms`, `/attendance`, `/door-log`, `/parent-reports`,
`/camera-watch`, `/complaints`, `/fees`, `/staff`, `/settings`,
`/parent/:residentId`). English-only UI. Data persists in localStorage.

## Run

```bash
npm install
npm run dev        # local dev
npm run build      # production build to dist/
npm run verify     # logic checks (scripts/verify.mjs)
node scripts/qa-browser.mjs   # browser QA (needs vite preview + CDP chrome)
python3 deploy-cloudflare.py  # deploy to Cloudflare Workers (SPA fallback on)
```

First sign-up (own email) becomes the **owner**. Owner creates warden/guard
accounts in Staff & Roles. Guard sees only Fingerprint Door + Camera Watch.
There is no demo/seeded login; load demo data from the Dashboard after sign-up.

## Auth: Firebase (Google sign-in + email verification)

Email accounts work locally out of the box (salted SHA-256 hashes). To enable
**Sign in with Google** and **email verification**, connect Firebase Auth:

1. Create a Firebase project at console.firebase.google.com.
2. Authentication → Sign-in method: enable **Email/Password** and **Google**.
3. Authentication → Settings → Authorized domains: add
   `hostel-management.shahzamaniqbal-studio.workers.dev` (and `localhost`).
4. Project settings → Your apps → Web app: copy the config values into a
   `.env` file (never commit real keys for other services; Firebase web
   config is safe to expose but keep it in env anyway):

```
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project
VITE_FIREBASE_APP_ID=...
```

5. Rebuild + redeploy. Sign-up then sends a verification email automatically.

## Production integrations (next steps)

- **Fingerprint device**: point the device/bridge at the door-log API shape
  (`{ residentId, type: entry|exit, time, method: 'fingerprint' }`); the
  in-app form simulates scans until then.
- **Camera watch**: set the camera page URL in Settings; a watcher snapshots
  it every 2 minutes and posts alerts (loitering after curfew, unknown
  person, door forced).
- **Complaints**: create a Google Form per hostel, link its response Sheet
  in Settings, check daily; in-app inbox mirrors the Sheet feed.
- **Parent reports**: weekly WhatsApp deep links (`wa.me`) with the full
  fingerprint week log; sent log is exportable.
