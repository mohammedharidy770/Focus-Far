use crate::database::DbPool;
use serde::{Deserialize, Serialize};
use std::net::UdpSocket;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, UdpSocket as TokioUdpSocket};

pub const DOH_ENDPOINT_DOMAINS: &[&str] = &[
    "dns.google",
    "dns.google.com",
    "cloudflare-dns.com",
    "mozilla.cloudflare-dns.com",
    "chrome.cloudflare-dns.com",
    "dns.quad9.net",
    "doh.opendns.com",
    "dns.adguard-dns.com",
    "dns.nextdns.io",
    "doh.cleanbrowsing.org",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DomainDecision {
    pub domain: String,
    pub decision: String, // "BLOCKED" | "ALLOWED" | "PASSTHROUGH"
    pub matched_rule: Option<String>,
    pub reason: String,
    pub ipv4_response: String,
    pub ipv6_response: String,
    pub dns_caveats: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DohBrowserStatus {
    pub browser: String,
    pub policy_state: String,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DohDiagnosticsResult {
    pub checked_at: String,
    pub os_dns_servers: Vec<String>,
    pub block_doh_endpoints_enabled: bool,
    pub doh_sinkhole_domains: Vec<String>,
    pub browsers: Vec<DohBrowserStatus>,
    pub overall_status: String,
    pub hardening_commands: Vec<String>,
}

#[derive(Clone)]
pub struct WebsiteBlockingEngine {
    pub active: Arc<AtomicBool>,
    pub proxy_running: Arc<AtomicBool>,
    pub http_interceptor_running: Arc<AtomicBool>,
}

impl WebsiteBlockingEngine {
    pub fn new() -> Self {
        Self {
            active: Arc::new(AtomicBool::new(false)),
            proxy_running: Arc::new(AtomicBool::new(false)),
            http_interceptor_running: Arc::new(AtomicBool::new(false)),
        }
    }

    /// Evaluates a queried domain against allowlist first, then active category + custom rules + DoH endpoints.
    pub fn evaluate_domain(
        db: &DbPool,
        raw_domain: &str,
        extra_blocked: &[String],
        extra_allowed: &[String],
        ipv6_blocking: bool,
    ) -> DomainDecision {
        let domain = normalize_domain(raw_domain);
        if domain.is_empty() {
            return DomainDecision {
                domain: raw_domain.to_string(),
                decision: "PASSTHROUGH".into(),
                matched_rule: None,
                reason: "Empty domain".into(),
                ipv4_response: "upstream".into(),
                ipv6_response: "upstream".into(),
                dns_caveats: vec![],
            };
        }

        let conn = db.lock().expect("SQLite lock poisoned");

        // 1. Allowlist precedence
        if let Ok(mut stmt) = conn.prepare("SELECT domain FROM allowed_domains WHERE enabled = 1") {
            if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
                for allowed in rows.flatten() {
                    if matches_rule(&domain, &allowed, "subdomain") {
                        return DomainDecision {
                            domain,
                            decision: "ALLOWED".into(),
                            matched_rule: Some(allowed.clone()),
                            reason: format!("Allowlisted rule ({allowed})"),
                            ipv4_response: "upstream_forward".into(),
                            ipv6_response: "upstream_forward".into(),
                            dns_caveats: vec![],
                        };
                    }
                }
            }
        }

        for allowed in extra_allowed {
            if matches_rule(&domain, allowed, "subdomain") {
                return DomainDecision {
                    domain,
                    decision: "ALLOWED".into(),
                    matched_rule: Some(allowed.clone()),
                    reason: format!("Session allowlist ({allowed})"),
                    ipv4_response: "upstream_forward".into(),
                    ipv6_response: "upstream_forward".into(),
                    dns_caveats: vec![],
                };
            }
        }

        // 2. Active Categories & Blocked Domains
        if let Ok(mut stmt) = conn.prepare(
            "SELECT bd.domain, bd.match_type, bd.category_id
             FROM blocked_domains bd
             JOIN categories c ON c.id = bd.category_id
             WHERE bd.enabled = 1 AND c.enabled = 1",
        ) {
            if let Ok(rows) = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            }) {
                for (rule_domain, match_type, category_id) in rows.flatten() {
                    if matches_rule(&domain, &rule_domain, &match_type) {
                        return DomainDecision {
                            domain,
                            decision: "BLOCKED".into(),
                            matched_rule: Some(format!("{rule_domain} ({match_type}, {category_id})")),
                            reason: "Sinkholed by Focus Far Local DNS Proxy".into(),
                            ipv4_response: "0.0.0.0".into(),
                            ipv6_response: if ipv6_blocking { "::".into() } else { "upstream".into() },
                            dns_caveats: vec![
                                "Public DoH bootstrap domains are sinkholed automatically; apply Windows Group Policy to block IP-literal DoH.".into(),
                            ],
                        };
                    }
                }
            }
        }

        // 3. Sinkhole public DoH endpoints when enabled
        let block_doh: bool = conn
            .query_row("SELECT value FROM settings WHERE key = 'block_doh_endpoints'", [], |r| r.get::<_, String>(0))
            .map(|v| v != "false")
            .unwrap_or(true);

        if block_doh {
            for doh_host in DOH_ENDPOINT_DOMAINS {
                if matches_rule(&domain, doh_host, "exact") {
                    return DomainDecision {
                        domain,
                        decision: "BLOCKED".into(),
                        matched_rule: Some(format!("{doh_host} (DoH Guard)")),
                        reason: "Public DoH bootstrap host sinkholed to block DNS bypass".into(),
                        ipv4_response: "0.0.0.0".into(),
                        ipv6_response: if ipv6_blocking { "::".into() } else { "upstream".into() },
                        dns_caveats: vec![],
                    };
                }
            }
        }

        for extra in extra_blocked {
            if matches_rule(&domain, extra, "subdomain") {
                return DomainDecision {
                    domain,
                    decision: "BLOCKED".into(),
                    matched_rule: Some(format!("{extra} (session)")),
                    reason: "Blocked by active focus session".into(),
                    ipv4_response: "0.0.0.0".into(),
                    ipv6_response: if ipv6_blocking { "::".into() } else { "upstream".into() },
                    dns_caveats: vec![],
                };
            }
        }

        DomainDecision {
            domain,
            decision: "PASSTHROUGH".into(),
            matched_rule: None,
            reason: "Forwarded to original upstream DNS".into(),
            ipv4_response: "upstream_forward".into(),
            ipv6_response: "upstream_forward".into(),
            dns_caveats: vec![],
        }
    }

    /// Starts the local Windows UDP DNS proxy on both 127.0.0.1:53 and [::1]:53 to prevent IPv6 DNS fallback bypasses.
    pub fn start_dns_proxy(&self, db: DbPool, upstream_dns: String, ipv6_blocking: bool) {
        if self.proxy_running.swap(true, Ordering::SeqCst) {
            return;
        }
        self.active.store(true, Ordering::SeqCst);

        for bind_addr in ["127.0.0.1:53", "[::1]:53"] {
            let active_flag = self.active.clone();
            let running_flag = self.proxy_running.clone();
            let http_flag = self.http_interceptor_running.clone();
            let db_clone = db.clone();
            let upstream = upstream_dns.clone();
            let is_primary = bind_addr == "127.0.0.1:53";

            tokio::spawn(async move {
                let socket = match TokioUdpSocket::bind(bind_addr).await {
                    Ok(s) => s,
                    Err(err) => {
                        eprintln!("Focus Far DNS proxy bind failed on {bind_addr}: {err}");
                        if is_primary {
                            running_flag.store(false, Ordering::SeqCst);
                        }
                        return;
                    }
                };

                let mut buf = [0u8; 512];
                while active_flag.load(Ordering::SeqCst) {
                    let recv = tokio::time::timeout(
                        std::time::Duration::from_millis(500),
                        socket.recv_from(&mut buf),
                    )
                    .await;

                    if let Ok(Ok((len, peer))) = recv {
                        let packet = &buf[..len];
                        if let Some((qname, qtype)) = parse_dns_question(packet) {
                            let decision = Self::evaluate_domain(&db_clone, &qname, &[], &[], ipv6_blocking);
                            if decision.decision == "BLOCKED" {
                                let redirect_loopback = http_flag.load(Ordering::SeqCst);
                                if let Some(resp) = build_sinkhole_response(packet, qtype, ipv6_blocking, redirect_loopback) {
                                    let _ = socket.send_to(&resp, peer).await;
                                    continue;
                                }
                            }
                        }

                        if let Ok(fwd) = UdpSocket::bind("0.0.0.0:0") {
                            let _ = fwd.set_read_timeout(Some(std::time::Duration::from_secs(2)));
                            let target = format!("{upstream}:53");
                            if fwd.send_to(packet, &target).is_ok() {
                                let mut resp_buf = [0u8; 512];
                                if let Ok((rlen, _)) = fwd.recv_from(&mut resp_buf) {
                                    let _ = socket.send_to(&resp_buf[..rlen], peer).await;
                                }
                            }
                        }
                    }
                }

                if is_primary {
                    running_flag.store(false, Ordering::SeqCst);
                }
            });
        }
    }

    /// Serves the Focus Far browser interception page with motivational quotes on 127.0.0.1:80
    /// whenever hosts/DNS redirect a blocked domain to loopback.
    pub fn start_block_page_server(&self, db: DbPool) {
        if self.http_interceptor_running.swap(true, Ordering::SeqCst) {
            return;
        }
        let active_flag = self.active.clone();
        let http_flag = self.http_interceptor_running.clone();

        tokio::spawn(async move {
            let listener = match TcpListener::bind("127.0.0.1:80").await {
                Ok(l) => l,
                Err(_) => {
                    http_flag.store(false, Ordering::SeqCst);
                    return;
                }
            };

            while active_flag.load(Ordering::SeqCst) {
                let accepted = tokio::time::timeout(
                    std::time::Duration::from_millis(500),
                    listener.accept(),
                )
                .await;

                if let Ok(Ok((mut stream, _))) = accepted {
                    let db_c = db.clone();
                    tokio::spawn(async move {
                        let mut req_buf = [0u8; 2048];
                        let n = stream.read(&mut req_buf).await.unwrap_or(0);
                        let req_str = String::from_utf8_lossy(&req_buf[..n]);
                        let host = req_str
                            .lines()
                            .find(|l| l.to_ascii_lowercase().starts_with("host:"))
                            .and_then(|l| l.split_once(':').map(|x| x.1.trim().to_string()))
                            .unwrap_or_else(|| "blocked-site".into());

                        let html = render_block_page_html(&db_c, &host);
                        let resp = format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",
                            html.len(),
                            html
                        );
                        let _ = stream.write_all(resp.as_bytes()).await;
                    });
                }
            }

            http_flag.store(false, Ordering::SeqCst);
        });
    }

    pub fn stop_dns_proxy(&self) {
        self.active.store(false, Ordering::SeqCst);
    }
}

pub fn normalize_domain(input: &str) -> String {
    input
        .trim()
        .to_lowercase()
        .trim_start_matches("http://")
        .trim_start_matches("https://")
        .split('/')
        .next()
        .unwrap_or("")
        .split('?')
        .next()
        .unwrap_or("")
        .split(':')
        .next()
        .unwrap_or("")
        .trim_end_matches('.')
        .to_string()
}

pub fn matches_rule(query: &str, rule: &str, match_type: &str) -> bool {
    let q = normalize_domain(query);
    let r = normalize_domain(rule);
    match match_type {
        "exact" => q == r,
        _ => {
            let clean = r.trim_start_matches("*.");
            q == clean || q.ends_with(&format!(".{clean}"))
        }
    }
}

fn parse_dns_question(packet: &[u8]) -> Option<(String, u16)> {
    if packet.len() < 12 {
        return None;
    }
    let mut idx = 12;
    let mut labels = Vec::new();
    while idx < packet.len() {
        let len = packet[idx] as usize;
        idx += 1;
        if len == 0 {
            break;
        }
        if idx + len > packet.len() {
            return None;
        }
        let label = String::from_utf8_lossy(&packet[idx..idx + len]).to_string();
        labels.push(label);
        idx += len;
    }
    if idx + 2 > packet.len() || labels.is_empty() {
        return None;
    }
    let qtype = u16::from_be_bytes([packet[idx], packet[idx + 1]]);
    Some((labels.join("."), qtype))
}

fn build_sinkhole_response(request: &[u8], qtype: u16, ipv6_blocking: bool, redirect_loopback: bool) -> Option<Vec<u8>> {
    if request.len() < 12 {
        return None;
    }
    let mut resp = request.to_vec();
    resp[2] = 0x81;
    resp[3] = if qtype == 28 && !ipv6_blocking { 0x83 } else { 0x80 };
    resp[6] = 0x00;
    resp[7] = if qtype == 1 || (qtype == 28 && ipv6_blocking) { 0x01 } else { 0x00 };
    resp[8] = 0x00;
    resp[9] = 0x00;
    resp[10] = 0x00;
    resp[11] = 0x00;

    if qtype == 1 {
        let ip = if redirect_loopback { [127, 0, 0, 1] } else { [0, 0, 0, 0] };
        resp.extend_from_slice(&[0xC0, 0x0C, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x1E, 0x00, 0x04]);
        resp.extend_from_slice(&ip);
    } else if qtype == 28 && ipv6_blocking {
        resp.extend_from_slice(&[0xC0, 0x0C, 0x00, 0x1C, 0x00, 0x01, 0x00, 0x00, 0x00, 0x1E, 0x00, 0x10]);
        resp.extend_from_slice(&[0u8; 16]);
    }
    Some(resp)
}

fn render_block_page_html(db: &DbPool, host: &str) -> String {
    let conn = db.lock().expect("SQLite lock");
    let lang: String = conn
        .query_row("SELECT value FROM settings WHERE key = 'language'", [], |r| r.get(0))
        .unwrap_or_else(|_| "en".into());
    let is_ar = lang == "ar";
    let session_row: Option<(String, Option<String>)> = conn
        .query_row(
            "SELECT name, ends_at FROM focus_sessions WHERE status = 'active' ORDER BY created_at DESC LIMIT 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .ok();
    drop(conn);

    let (session_name, ends_at) = session_row.unwrap_or_else(|| {
        (
            if is_ar { "جلسة التركيز النشطة".into() } else { "Active Focus Session".into() },
            None,
        )
    });
    let ends_iso = ends_at.unwrap_or_else(|| (chrono::Utc::now() + chrono::Duration::minutes(25)).to_rfc3339());
    let safe_host = host.replace('<', "&lt;").replace('>', "&gt;");
    let safe_session = session_name.replace('<', "&lt;").replace('>', "&gt;");
    let quotes_json = if is_ar {
        r#"["كل دقيقة تحفظها من التشتيت تقرّبك خطوة حقيقية من هدفك الكبير.","الانضباط لحظة تعب عابرة، لكن ثماره تبقى معك عمرًا كاملاً.","لا تساوم على مستقبلك مقابل دقائق من التصفح العشوائي.","الوقت الذي تحميه اليوم هو الاستثمار الوحيد الذي لا يخسر أبدًا."]"#
    } else {
        r#"["Every distraction you refuse today brings your real goal closer.","Discipline feels demanding for an hour; regret lasts far longer.","Do not trade your future for a few minutes of endless scrolling.","Guarded time is the only investment that pays back every single day."]"#
    };

    format!(
        r#"<!doctype html><html lang="{lang}" dir="{dir}"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Focus Far — {safe_host}</title><style>*{{box-sizing:border-box;margin:0;padding:0}}body{{min-height:100vh;background:radial-gradient(circle at 50% 18%,rgba(212,106,52,.22),transparent 48%),#0B100D;color:#E8E4D7;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;display:flex;align-items:center;justify-content:center;padding:24px}}.panel{{width:100%;max-width:560px;background:#111914;border:1px solid rgba(200,185,149,.28);border-radius:4px;padding:32px;box-shadow:0 24px 64px rgba(0,0,0,.7)}}.brand{{color:#D46A34;font-weight:700;letter-spacing:.1em;font-size:13px}}h1{{margin-top:12px;font-size:24px;line-height:1.3}}.target{{margin-top:14px;padding:12px 16px;background:#0A100D;border:1px solid rgba(200,185,149,.2);font-family:monospace;color:#D46A34;direction:ltr;text-align:left}}.meta{{margin-top:18px;display:grid;grid-template-columns:1fr 1fr;gap:14px;border-top:1px solid rgba(200,185,149,.14);padding-top:16px}}.label{{font-size:12px;color:#858A80}}.val{{margin-top:4px;font-size:17px;font-weight:700}}.quote{{margin-top:18px;padding:14px;background:#0A100D;border-inline-start:3px solid #D46A34;font-size:14px;line-height:1.65}}.note{{margin-top:16px;font-size:12px;color:#858A80;line-height:1.6}}</style></head><body><main class="panel"><div class="brand">Focus Far</div><h1>{heading}</h1><div class="target">{safe_host}</div><div class="meta"><div><div class="label">{sess_lbl}</div><div class="val">{safe_session}</div></div><div><div class="label">{rem_lbl}</div><div class="val" style="color:#D46A34;font-family:monospace" id="cd">--:--</div></div></div><div class="quote" id="q"></div><p class="note">{note}</p></main><script>const ends=Date.parse({ends_json});const qs={quotes_json};document.getElementById('q').textContent='«'+qs[Math.floor(Math.random()*qs.length)]+'»';function t(){{const s=Math.max(0,Math.ceil((ends-Date.now())/1000));const h=Math.floor(s/3600),m=Math.floor((s%3600)/60),r=s%60;document.getElementById('cd').textContent=(h>0?String(h).padStart(2,'0')+':':'')+String(m).padStart(2,'0')+':'+String(r).padStart(2,'0');}}t();setInterval(t,1000);</script></body></html>"#,
        lang = if is_ar { "ar" } else { "en" },
        dir = if is_ar { "rtl" } else { "ltr" },
        heading = if is_ar { "عد إلى تركيزك — هذا الموقع محجوب الآن" } else { "Stay on Course — Distraction Blocked" },
        sess_lbl = if is_ar { "الجلسة الحالية" } else { "Active Session" },
        rem_lbl = if is_ar { "الوقت المتبقي" } else { "Remaining Time" },
        note = if is_ar { "هذا الموقع مقفل بالكامل حتى ينتهي مؤقت الجلسة. مواقع الدراسة وواتساب متاحة بشكل طبيعي." } else { "Locked until timer reaches zero. Study sites and WhatsApp remain open." },
        ends_json = serde_json::to_string(&ends_iso).unwrap_or_else(|_| "\"\"".into()),
    )
}

#[cfg(windows)]
pub fn inspect_windows_doh_policies(block_doh_enabled: bool) -> DohDiagnosticsResult {
    use winreg::enums::*;
    use winreg::RegKey;

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let check_str = |path: &str, val: &str| -> Option<String> {
        hklm.open_subkey(path).ok().and_then(|k| k.get_value::<String, _>(val).ok())
    };
    let check_dword = |path: &str, val: &str| -> Option<u32> {
        hklm.open_subkey(path).ok().and_then(|k| k.get_value::<u32, _>(val).ok())
    };

    let edge_mode = check_str(r"SOFTWARE\Policies\Microsoft\Edge", "DnsOverHttpsMode");
    let chrome_mode = check_str(r"SOFTWARE\Policies\Google\Chrome", "DnsOverHttpsMode");
    let brave_mode = check_str(r"SOFTWARE\Policies\BraveSoftware\Brave", "DnsOverHttpsMode");
    let firefox_doh = check_dword(r"SOFTWARE\Policies\Mozilla\Firefox", "DNSOverHTTPS");

    let map_browser = |name: &str, policy_off: bool, detail_off: &str| DohBrowserStatus {
        browser: name.into(),
        policy_state: if policy_off {
            "disabled".into()
        } else if block_doh_enabled {
            "unknown".into()
        } else {
            "enabled_risk".into()
        },
        detail: if policy_off {
            detail_off.into()
        } else {
            "Registry Group Policy not locked; relying on Focus Far DNS DoH sinkhole.".into()
        },
    };

    DohDiagnosticsResult {
        checked_at: chrono::Utc::now().to_rfc3339(),
        os_dns_servers: vec!["127.0.0.1".into(), "::1".into()],
        block_doh_endpoints_enabled: block_doh_enabled,
        doh_sinkhole_domains: DOH_ENDPOINT_DOMAINS.iter().map(|s| s.to_string()).collect(),
        browsers: vec![
            map_browser("Microsoft Edge", edge_mode.as_deref() == Some("off"), "Edge DnsOverHttpsMode=off Group Policy active."),
            map_browser("Google Chrome", chrome_mode.as_deref() == Some("off"), "Chrome DnsOverHttpsMode=off Group Policy active."),
            map_browser("Brave Browser", brave_mode.as_deref() == Some("off"), "Brave DnsOverHttpsMode=off Group Policy active."),
            map_browser("Mozilla Firefox", firefox_doh == Some(0), "Firefox DNSOverHTTPS=0 Group Policy active."),
        ],
        overall_status: if block_doh_enabled { "hardened".into() } else { "advisory".into() },
        hardening_commands: vec![
            r#"reg add "HKLM\SOFTWARE\Policies\Microsoft\Edge" /v DnsOverHttpsMode /t REG_SZ /d off /f"#.into(),
            r#"reg add "HKLM\SOFTWARE\Policies\Google\Chrome" /v DnsOverHttpsMode /t REG_SZ /d off /f"#.into(),
            r#"reg add "HKLM\SOFTWARE\Policies\BraveSoftware\Brave" /v DnsOverHttpsMode /t REG_SZ /d off /f"#.into(),
            r#"reg add "HKLM\SOFTWARE\Policies\Mozilla\Firefox" /v DNSOverHTTPS /t REG_DWORD /d 0 /f"#.into(),
        ],
    }
}

#[cfg(not(windows))]
pub fn inspect_windows_doh_policies(block_doh_enabled: bool) -> DohDiagnosticsResult {
    DohDiagnosticsResult {
        checked_at: chrono::Utc::now().to_rfc3339(),
        os_dns_servers: vec![],
        block_doh_endpoints_enabled: block_doh_enabled,
        doh_sinkhole_domains: DOH_ENDPOINT_DOMAINS.iter().map(|s| s.to_string()).collect(),
        browsers: vec![],
        overall_status: if block_doh_enabled { "hardened".into() } else { "advisory".into() },
        hardening_commands: vec![],
    }
}

#[cfg(windows)]
pub fn backup_and_apply_windows_dns(db: &DbPool) -> Result<(), String> {
    use std::process::Command;
    let output = Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            "Get-DnsClientServerAddress | Where-Object {$_.InterfaceAlias -notlike '*Loopback*'} | Select-Object InterfaceAlias,AddressFamily,ServerAddresses | ConvertTo-Json -Compress",
        ])
        .output()
        .map_err(|e| format!("Failed inspecting Windows DNS adapters: {e}"))?;

    let raw = String::from_utf8_lossy(&output.stdout).to_string();
    let conn = db.lock().expect("SQLite lock");
    conn.execute(
        "INSERT OR REPLACE INTO dns_backup (interface_name, original_dns_json, dhcp_enabled, backed_up_at) VALUES ('active_dns_snapshot', ?1, 1, ?2)",
        rusqlite::params![raw, chrono::Utc::now().to_rfc3339()],
    )
    .map_err(|e| e.to_string())?;

    // Set both IPv4 (127.0.0.1) and IPv6 (::1) DNS so dual-stack Windows cannot fall back to ISP IPv6 DNS
    let _ = Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            "Get-NetAdapter | Where-Object {$_.Status -eq 'Up'} | ForEach-Object { Set-DnsClientServerAddress -InterfaceIndex $_.ifIndex -ServerAddresses ('127.0.0.1','::1') }",
        ])
        .output();

    let _ = Command::new("ipconfig").arg("/flushdns").output();
    Ok(())
}

#[cfg(windows)]
pub fn restore_windows_dns(_db: &DbPool) -> Result<(), String> {
    use std::process::Command;
    let _ = Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            "Get-NetAdapter | Where-Object {$_.Status -eq 'Up'} | ForEach-Object { Set-DnsClientServerAddress -InterfaceIndex $_.ifIndex -ResetServerAddresses }",
        ])
        .output();
    let _ = Command::new("ipconfig").arg("/flushdns").output();
    Ok(())
}

#[cfg(not(windows))]
pub fn backup_and_apply_windows_dns(_db: &DbPool) -> Result<(), String> {
    Ok(())
}

#[cfg(not(windows))]
pub fn restore_windows_dns(_db: &DbPool) -> Result<(), String> {
    Ok(())
}

const HOSTS_START_MARKER: &str = "# FOCUS_FAR_START";
const HOSTS_END_MARKER: &str = "# FOCUS_FAR_END";

fn strip_focus_far_hosts_block(content: &str) -> String {
    let mut out = Vec::new();
    let mut skipping = false;
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed == HOSTS_START_MARKER {
            skipping = true;
            continue;
        }
        if trimmed == HOSTS_END_MARKER {
            skipping = false;
            continue;
        }
        if !skipping {
            out.push(line);
        }
    }
    let mut joined = out.join("\r\n");
    if !joined.is_empty() && !joined.ends_with("\r\n") {
        joined.push_str("\r\n");
    }
    joined
}

#[cfg(windows)]
pub fn apply_windows_hosts_block(db: &DbPool) -> Result<(), String> {
    use std::collections::HashSet;
    use std::fs;
    use std::process::Command;

    let hosts_path = r"C:\Windows\System32\drivers\etc\hosts";
    let existing = fs::read_to_string(hosts_path).unwrap_or_default();
    let mut clean = strip_focus_far_hosts_block(&existing);

    let conn = db.lock().expect("SQLite lock");
    let youtube_edu: bool = conn
        .query_row("SELECT value FROM settings WHERE key = 'youtube_edu_mode'", [], |r| r.get::<_, String>(0))
        .map(|v| v == "true")
        .unwrap_or(false);
    let ipv6_blocking: bool = conn
        .query_row("SELECT value FROM settings WHERE key = 'ipv6_blocking'", [], |r| r.get::<_, String>(0))
        .map(|v| v != "false")
        .unwrap_or(true);
    let block_doh: bool = conn
        .query_row("SELECT value FROM settings WHERE key = 'block_doh_endpoints'", [], |r| r.get::<_, String>(0))
        .map(|v| v != "false")
        .unwrap_or(true);

    let mut allowed: HashSet<String> = HashSet::from([
        "whatsapp.com".into(),
        "web.whatsapp.com".into(),
        "wa.me".into(),
        "whatsapp.net".into(),
    ]);
    if let Ok(mut stmt) = conn.prepare("SELECT domain FROM allowed_domains WHERE enabled = 1") {
        if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
            for d in rows.flatten() {
                allowed.insert(normalize_domain(&d));
            }
        }
    }

    let mut targets: HashSet<String> = HashSet::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT bd.domain FROM blocked_domains bd JOIN categories c ON c.id = bd.category_id WHERE bd.enabled = 1 AND c.enabled = 1",
    ) {
        if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
            for raw in rows.flatten() {
                let d = normalize_domain(&raw).trim_start_matches("*.").to_string();
                if d.is_empty() || d.contains('*') {
                    continue;
                }
                if allowed.iter().any(|a| d == *a || d.ends_with(&format!(".{a}"))) {
                    continue;
                }
                if youtube_edu && (d == "youtube.com" || d == "youtu.be" || d == "youtube-nocookie.com") {
                    continue;
                }
                targets.insert(d.clone());
                if !d.starts_with("www.") {
                    targets.insert(format!("www.{d}"));
                }
                if !d.starts_with("m.") {
                    targets.insert(format!("m.{d}"));
                }
            }
        }
    }

    if block_doh {
        for doh in DOH_ENDPOINT_DOMAINS {
            targets.insert((*doh).to_string());
        }
    }
    drop(conn);

    if !targets.is_empty() {
        clean.push_str(HOSTS_START_MARKER);
        clean.push_str("\r\n");
        for host in targets {
            clean.push_str(&format!("127.0.0.1 {host}\r\n"));
            if ipv6_blocking {
                clean.push_str(&format!("::1 {host}\r\n"));
            }
        }
        clean.push_str(HOSTS_END_MARKER);
        clean.push_str("\r\n");
    }

    fs::write(hosts_path, clean).map_err(|e| format!("Failed writing Windows hosts file: {e}"))?;
    let _ = Command::new("ipconfig").arg("/flushdns").output();
    Ok(())
}

#[cfg(not(windows))]
pub fn apply_windows_hosts_block(_db: &DbPool) -> Result<(), String> {
    Ok(())
}

#[cfg(windows)]
pub fn restore_windows_hosts() -> Result<(), String> {
    use std::fs;
    use std::process::Command;

    let hosts_path = r"C:\Windows\System32\drivers\etc\hosts";
    if let Ok(existing) = fs::read_to_string(hosts_path) {
        if existing.contains(HOSTS_START_MARKER) {
            let clean = strip_focus_far_hosts_block(&existing);
            fs::write(hosts_path, clean).map_err(|e| format!("Failed restoring Windows hosts file: {e}"))?;
            let _ = Command::new("ipconfig").arg("/flushdns").output();
        }
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn restore_windows_hosts() -> Result<(), String> {
    Ok(())
}

#[cfg(windows)]
pub fn apply_windows_doh_policies(db: &DbPool) -> Result<(), String> {
    use winreg::enums::*;
    use winreg::RegKey;

    let conn = db.lock().expect("SQLite lock");
    let block_doh: bool = conn
        .query_row("SELECT value FROM settings WHERE key = 'block_doh_endpoints'", [], |r| r.get::<_, String>(0))
        .map(|v| v != "false")
        .unwrap_or(true);
    drop(conn);
    if !block_doh {
        return Ok(());
    }

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    for path in [
        r"SOFTWARE\Policies\Microsoft\Edge",
        r"SOFTWARE\Policies\Google\Chrome",
        r"SOFTWARE\Policies\BraveSoftware\Brave",
    ] {
        if let Ok((key, _)) = hklm.create_subkey(path) {
            let _ = key.set_value("DnsOverHttpsMode", &"off");
        }
    }
    if let Ok((key, _)) = hklm.create_subkey(r"SOFTWARE\Policies\Mozilla\Firefox") {
        let _ = key.set_value("DNSOverHTTPS", &0u32);
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn apply_windows_doh_policies(_db: &DbPool) -> Result<(), String> {
    Ok(())
}

