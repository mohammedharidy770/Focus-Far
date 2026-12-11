# Focus Far — Security, Privacy & DNS Limitations

## Privacy & Local-Only Guarantees

- All session history, rules, and block events remain strictly local in SQLite (`focus_far.sqlite`).
- Focus Far never collects browsing history, transmits telemetry, or connects to external cloud servers.
- Strict Mode Emergency Recovery codes are hashed with SHA-256 (`sha2` crate / `node:crypto`); plaintext recovery codes are never persisted.

## Technical Boundaries of System-Wide DNS Blocking

Focus Far uses a local DNS proxy + Windows adapter DNS management rather than invasive kernel-mode drivers or unrecoverable system locks. Operators should understand the following real-world boundaries:

1. **DNS-over-HTTPS (DoH) & DNS-over-TLS (DoT)**: Browsers such as Chrome, Brave, Edge, and Firefox can send encrypted DNS queries over HTTPS (port 443), bypassing local port-53 DNS. Disable "Use Secure DNS" in browser settings (or deploy Windows Group Policy `DnsOverHttpsMode = off`) for strict coverage.
2. **Third-Party VPNs**: Full-tunnel VPN clients inject virtual adapters with their own upstream DNS servers.
3. **Browser DNS & Socket Caching**: Focus Far runs `ipconfig /flushdns` on session start, though active long-lived browser tabs/sockets may remain open briefly until connections close or refresh.
4. **IPv4 and IPv6**: Both `A` (`0.0.0.0`) and `AAAA` (`::`) queries are sinkholed so browsers cannot fall back to IPv6 to bypass IPv4 rules.
5. **Safe DNS Restoration**: Original DNS settings are saved in `dns_backup`. Ending a session, triggering Emergency Recovery, or uninstalling restores DHCP/original DNS and flushes the resolver cache so the host machine is never stranded offline.
