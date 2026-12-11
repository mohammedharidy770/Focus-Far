# Focus Far — Windows Local Build & Installation Guide

## Why Local Build on Windows Is Required for Native Binaries

The cloud/sandbox build environment runs Linux x86_64 with Node.js 22 and does not include the Rust toolchain (`cargo` / `rustc`) or Windows MSVC SDKs required to compile `.exe` / `.msi` / NSIS installers. All Tauri 2 + Rust + Win32 source files are included under `src-tauri/`.

## Prerequisites on Windows 10 / Windows 11

1. **Node.js 20+** and `npm`
2. **Rustup & MSVC Build Tools**:
   - Install Visual Studio Build Tools with **"Desktop development with C++"** and Windows 10/11 SDK.
   - Install Rust via `winget install Rustlang.Rustup`
3. **WebView2 Runtime**: Pre-installed on Windows 11 and modern Windows 10.
4. **Tauri CLI**: `npm install -D @tauri-apps/cli` (or `cargo install tauri-cli --version "^2"`).

## Build Commands

```powershell
# 1. Install frontend dependencies
npm install

# 2. Verify TypeScript & frontend bundle
npm run lint
npm run build

# 3. Run Focus Far desktop app in development
npx tauri dev

# 4. Build Windows NSIS & MSI Installers
npx tauri build
```

Built installers will be output to:
`src-tauri/target/release/bundle/nsis/Focus Far_1.0.0_x64-setup.exe`
`src-tauri/target/release/bundle/msi/Focus Far_1.0.0_x64_en-US.msi`

## Administrator Elevation Note

System-wide port-53 DNS binding (`127.0.0.1:53`) and updating Windows network adapter DNS settings via PowerShell/`netsh` require **Administrator privileges**. Launch the installed Focus Far shortcut as Administrator when enforcing system-wide DNS rules.
