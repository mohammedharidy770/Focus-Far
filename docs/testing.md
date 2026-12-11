# Focus Far — Verification & Acceptance Test Matrix

## Automated / Runtime Engine Tests Executed in Sandbox

- TypeScript typecheck (`npm run lint`) and production Vite bundle (`npm run build`).
- Real SQLite schema migration, seeding, session lifecycle, Strict Mode SHA-256 Emergency Recovery verification, schedule persistence, and JSON backup/restore via `server.ts`.
- Domain evaluation tests verifying:
  - `youtube.com`, `www.youtube.com`, `m.youtube.com`, `music.youtube.com`, `youtu.be` -> `BLOCKED` (`0.0.0.0` / `::`)
  - `facebook.com`, `m.facebook.com`, `fb.watch` -> `BLOCKED`
  - `google.com`, `scholar.google.com`, `wikipedia.org` -> `ALLOWED` (never blocked by YouTube rules)
- Three.js adaptive rendering + software WebGL detection (`SwiftShader`/`llvmpipe`) + CSS fallback verification.

## Windows Host Acceptance Checklist (Run After `tauri build`)

1. **Multi-Browser Website Blocking**: Start a Focus session on Windows as Administrator and open `youtube.com`, `m.youtube.com`, and `facebook.com` in Chrome, Brave, Edge, and Firefox (with DoH disabled). Confirm all fail to resolve while `google.com` and `scholar.google.com` load normally.
2. **Application Guard**: Add `Discord.exe` or `steam.exe`, start a session, launch the executable, and verify `sysinfo` process guard terminates it and logs an entry in `Intelligence`.
3. **Close-to-Tray & Persistence**: Close the window mid-session, verify the app stays in the Windows System Tray, reopen the window, and verify remaining time matches system wall-clock elapsed time.
4. **Strict Mode & Emergency Recovery**: Enable Strict Mode, attempt to disable a rule or cancel without the key (verify rejection + tamper audit log), then supply the `FF-XXXX-XXXX-XXXX` key and verify session termination + DNS restoration (`ipconfig /all`).
