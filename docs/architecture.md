# Focus Far — System Architecture

## 1. Layered Separation of Concerns

Focus Far separates the desktop presentation layer from all system enforcement and persistence logic:

- **UI Layer (`src/`)**: React 19, TypeScript, Tailwind CSS v4, and a hardware-guarded Three.js tropical island environment (`src/three/TropicalIslandScene.tsx`). Zero blocking logic lives inside React components.
- **IPC / Runtime Bridge (`src/services/bridge.ts`)**: Automatically routes commands to Tauri 2 `invoke(...)` when running inside the compiled Windows desktop binary (`src-tauri/`), or to the local Node/Express SQLite engine (`server.ts`) during development and cross-platform inspection.
- **Focus Session Engine (`src-tauri/src/sessions/mod.rs` & `server/engines/sessionEngine.ts`)**: Persists active sessions using absolute wall-clock `ends_at` timestamps in SQLite so closing or restarting the window never pauses or loses countdown progress.
- **Website Blocking Engine (`src-tauri/src/blocking/mod.rs` & `server/engines/blockingEngine.ts`)**:
  - Browser-independent local RFC 1035 UDP DNS Proxy bound to `127.0.0.1:53`.
  - Allowlist-first resolution (`google.com`, `scholar.google.com`, `wikipedia.org`, `khanacademy.org`) so search engines and educational portals stay reachable.
  - Subdomain, exact-host, and wildcard matching across IPv4 (`0.0.0.0`) and IPv6 (`::`) responses.
  - Backs up Windows adapter DNS configuration into SQLite `dns_backup` prior to activating protection and restores adapters + flushes `ipconfig /flushdns` on completion or recovery.
- **Application Blocking Engine (`src-tauri/src/applications/mod.rs`)**:
  - Enumerates installed Windows applications via Win32 Registry `Uninstall` keys.
  - Polls running processes with `sysinfo` and terminates matched blocked executables during active sessions, logging each event to `block_events`.
- **Protection & Recovery (`src-tauri/src/protection/mod.rs`)**:
  - Strict Mode generates a one-time recovery key (`FF-XXXX-XXXX-XXXX`), stores only its SHA-256 hash in SQLite, locks rule weakening/deletion, and records tamper attempts.
- **Scheduler (`src-tauri/src/scheduler/mod.rs`)**: Evaluates daily, weekly, one-time, and custom-day schedules in the background even when the main window is hidden in the Windows System Tray.

## 2. Database Schema (SQLite WAL)

Ten normalized tables defined identically in `src-tauri/migrations/0001_initial.sql` and `server/db.ts`:
`settings`, `categories`, `blocked_domains`, `allowed_domains`, `application_groups`, `blocked_applications`, `focus_sessions`, `schedules`, `block_events`, `session_history` (plus `dns_backup` for Windows adapter state).
