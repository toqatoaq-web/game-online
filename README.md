# Majlis Royale — Tabletop & Parlor Gaming PWA

A mobile-first Progressive Web App (PWA) tabletop gaming club featuring **6 classic multiplayer & offline AI games** with realistic physics, Web Audio synthesized sound effects, and real-time room multiplayer.

## Included Games

1. **8-Ball Pool** — Rigid-body 2D collision physics, cue-ball spin (English), fine-tune aim wheel, pull-back power meter, 5 unlockable cue sticks, and pocket-drop animations.
2. **Tawla 31 (طاولة ٣١)** — Carved walnut & mother-of-pearl board, 3D tumbling dice, Undo/Confirm turn flow, single-checker blocking, and race to 31.
3. **Egyptian Standard Tawla (الطاولة العادية / El-Ada)** — Authentic bar hitting, home-board hit locking, doubles ×4, and Mars (2-point) scoring.
4. **Ludo Club** — Glossy 3D tokens, safe star burst animations, 2P / 4P, and 2v2 team alliances.
5. **Dominoes (Double-Six)** — Auto-wrapping 90-degree snake layout keeping tiles inside mobile screens, All Fives floating score popups, Draw, and Block modes.
6. **3D Chess Realm** — Switchable 3D isometric / 2D camera, board flip, full FIDE rules (castling, en passant, promotion), material advantage counter, and Blitz/Rapid clocks.

---

## Local Development

```bash
npm install
npm run dev
```

Verify TypeScript and production bundling:

```bash
npm run lint
npm run build
```

---

## Push to GitHub

```bash
git init
git add .
git commit -m "Initial commit: Majlis Royale PWA"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

---

## Deploy to Vercel

1. Log in to [Vercel](https://vercel.com/) and click **Add New → Project**.
2. Import your GitHub repository.
3. Vercel automatically detects **Vite**:
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
4. Click **Deploy**. The included `vercel.json` handles Single Page Application routing (`/(.*) -> /index.html`) and proper PWA `sw.js` / `manifest.json` headers.

---

## Connect Firebase Realtime Database (Online Multiplayer)

You can test multiplayer immediately on the same device across two browser tabs without Firebase using the built-in `BroadcastChannel` fallback. To play across devices online:

1. Open the [Firebase Console](https://console.firebase.google.com/) and create a project.
2. Navigate to **Build → Realtime Database** and click **Create Database**.
3. Configure **Realtime Database Rules** for the `rooms` path:

```json
{
  "rules": {
    "rooms": {
      "$roomCode": {
        ".read": true,
        ".write": true
      }
    }
  }
}
```

4. Open **Project Settings → Your apps → Web (`</>`)**, register a web app, and copy the `firebaseConfig` JSON object (`apiKey`, `authDomain`, `databaseURL`, `projectId`, `appId`).
5. Launch your deployed Majlis Royale app, tap **Server Settings** in the top bar (or inside the Multiplayer modal), paste the Firebase config JSON, and tap **Save & Connect**. Settings persist in `localStorage` with no rebuild required.
