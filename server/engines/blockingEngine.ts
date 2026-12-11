import { domainToASCII } from 'node:url';
import { db } from '../db.js';
import type {
  AllowedDomainRecord,
  BlockedDomainRecord,
  CategoryRecord,
  DomainEvaluationResult,
  RuleMatchType,
} from '../../src/types/focus.js';

export const DOH_ENDPOINT_DOMAINS = [
  'dns.google',
  'dns.google.com',
  'cloudflare-dns.com',
  'mozilla.cloudflare-dns.com',
  'chrome.cloudflare-dns.com',
  'dns.quad9.net',
  'doh.opendns.com',
  'dns.adguard-dns.com',
  'dns.nextdns.io',
  'doh.cleanbrowsing.org',
];

const WHATSAPP_HOSTS = ['whatsapp.com', 'web.whatsapp.com', 'wa.me', 'whatsapp.net'];
const YOUTUBE_HOSTS = ['youtube.com', 'youtu.be', 'youtube-nocookie.com'];

export interface DomainEvaluationOptions {
  blockShortFormFeeds?: boolean;
  youtubeEduMode?: boolean;
  lang?: 'en' | 'ar';
}

export function isWhatsAppTarget(domain: string): boolean {
  const clean = normalizeDomain(domain);
  return WHATSAPP_HOSTS.some((h) => clean === h || clean.endsWith(`.${h}`));
}

function isYouTubeHost(domain: string): boolean {
  return YOUTUBE_HOSTS.some((h) => domain === h || domain.endsWith(`.${h}`));
}

function extractUrlParts(rawInput: string): { host: string; pathAndQuery: string } {
  const trimmed = rawInput.trim().toLowerCase();
  const withoutScheme = trimmed.replace(/^https?:\/\//, '');
  const slashIdx = withoutScheme.indexOf('/');
  const hostPart = slashIdx >= 0 ? withoutScheme.slice(0, slashIdx) : withoutScheme;
  const pathPart = slashIdx >= 0 ? withoutScheme.slice(slashIdx) : '';
  return {
    host: normalizeDomain(hostPart),
    pathAndQuery: pathPart,
  };
}

function isShortFormDistraction(
  host: string,
  pathAndQuery: string,
  isAr = false
): string | null {
  if (isWhatsAppTarget(host)) return null;

  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
    return isAr ? 'منصة تيك توك للمقاطع القصيرة' : 'TikTok short-form feed';
  }
  if (isYouTubeHost(host) && (/^\/shorts(\/|$|\?)/.test(pathAndQuery) || /^\/feed\/trending/.test(pathAndQuery) || /^\/playables/.test(pathAndQuery))) {
    return isAr ? 'مقاطع يوتيوب القصيرة المشتتة' : 'YouTube Shorts / distraction feed';
  }
  if ((host === 'instagram.com' || host.endsWith('.instagram.com')) && /^\/reels?(\/|$|\?)/.test(pathAndQuery)) {
    return isAr ? 'مقاطع إنستغرام القصيرة' : 'Instagram Reels feed';
  }
  if ((host === 'facebook.com' || host.endsWith('.facebook.com') || host === 'fb.watch') && (host === 'fb.watch' || /^\/(reel|reels|watch)(\/|$|\?)/.test(pathAndQuery))) {
    return isAr ? 'مقاطع فيسبوك القصيرة والمشاهدة' : 'Facebook Reels / Watch feed';
  }
  return null;
}

export function normalizeDomain(input: string): string {
  let clean = input.trim().toLowerCase();
  clean = clean.replace(/^https?:\/\//, '');
  clean = clean.split('/')[0] ?? clean;
  clean = clean.split('?')[0] ?? clean;
  clean = clean.split('#')[0] ?? clean;
  clean = clean.split(':')[0] ?? clean;
  clean = clean.replace(/\.+$/, '');

  // Convert Unicode / IDN domains into canonical ASCII Punycode to prevent homograph bypasses
  if (clean && !clean.startsWith('*.')) {
    const ascii = domainToASCII(clean);
    if (ascii) clean = ascii;
  } else if (clean.startsWith('*.')) {
    const ascii = domainToASCII(clean.slice(2));
    if (ascii) clean = `*.${ascii}`;
  }

  return clean;
}

export function isValidDomainPattern(domain: string): boolean {
  if (!domain || domain.length > 253) return false;
  if (domain.includes(' ') || domain.includes('..')) return false;
  // Cap wildcard asterisks to prevent regex backtracking
  const starCount = (domain.match(/\*/g) ?? []).length;
  if (starCount > 2) return false;

  const clean = domain.startsWith('*.') ? domain.slice(2) : domain.replace(/\*/g, 'x');
  return /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(clean);
}

export function matchesDomainRule(
  queryDomain: string,
  ruleDomain: string,
  matchType: RuleMatchType
): boolean {
  const q = normalizeDomain(queryDomain);
  const r = normalizeDomain(ruleDomain);
  if (!q || !r) return false;

  if (matchType === 'exact') {
    return q === r;
  }

  if (matchType === 'subdomain') {
    const cleanRule = r.startsWith('*.') ? r.slice(2) : r;
    return q === cleanRule || q.endsWith(`.${cleanRule}`);
  }

  // Safe wildcard matching (limited wildcards, linear label-safe anchors)
  const escaped = r.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[a-z0-9.-]*');
  const regex = new RegExp(`^${escaped}$`, 'i');
  if (regex.test(q)) return true;
  if (r.startsWith('*.')) {
    const root = r.slice(2);
    return q === root;
  }
  return false;
}

export function evaluateDomain(
  rawDomain: string,
  extraBlockedDomains: string[] = [],
  extraAllowedDomains: string[] = [],
  ipv6Blocking = true,
  blockDohEndpoints = true,
  options: DomainEvaluationOptions = {}
): DomainEvaluationResult {
  const isAr = options.lang === 'ar';
  const { host: domain, pathAndQuery } = extractUrlParts(rawDomain);
  if (!domain) {
    return {
      domain: rawDomain,
      decision: 'PASSTHROUGH',
      matched_rule: null,
      reason: isAr ? 'لم يتم إدخال اسم نطاق للفحص' : 'Empty domain query',
      ipv4_response: isAr ? 'مباشر' : 'upstream',
      ipv6_response: isAr ? 'مباشر' : 'upstream',
      dns_caveats: [],
    };
  }

  // 1. Check Allowlist first (always takes precedence so WhatsApp, Google Search & educational sites stay accessible)
  const allowRows = db
    .prepare('SELECT id, domain, notes, enabled, created_at FROM allowed_domains WHERE enabled = 1')
    .all() as unknown as Array<Omit<AllowedDomainRecord, 'enabled'> & { enabled: number }>;

  for (const row of allowRows) {
    if (matchesDomainRule(domain, row.domain, 'subdomain')) {
      return {
        domain,
        decision: 'ALLOWED',
        matched_rule: row.domain,
        reason: isWhatsAppTarget(domain)
          ? isAr
            ? `واتساب مستثنى افتراضيًا ومتاح دائمًا (${row.domain})`
            : `WhatsApp excluded by default (${row.domain})`
          : isAr
          ? `مسموح به عبر قائمة الاستثناءات (${row.domain})`
          : `Explicitly permitted by allowlist rule (${row.domain})`,
        ipv4_response: isAr ? 'مرور مباشر للشبكة' : 'upstream_forward (1.1.1.1 / original DNS)',
        ipv6_response: isAr ? 'مرور مباشر' : 'upstream_forward',
        dns_caveats: [],
      };
    }
  }

  for (const allowed of extraAllowedDomains) {
    if (matchesDomainRule(domain, allowed, 'subdomain')) {
      return {
        domain,
        decision: 'ALLOWED',
        matched_rule: allowed,
        reason: isAr
          ? `مسموح به في الجلسة النشطة (${allowed})`
          : `Permitted by active session allowlist (${allowed})`,
        ipv4_response: isAr ? 'مرور مباشر' : 'upstream_forward',
        ipv6_response: isAr ? 'مرور مباشر' : 'upstream_forward',
        dns_caveats: [],
      };
    }
  }

  // 2. Smart Short-Form Feed Guard (YouTube Shorts, Instagram/Facebook Reels, TikTok) — WhatsApp excluded
  if (options.blockShortFormFeeds !== false) {
    const shortMatch = isShortFormDistraction(domain, pathAndQuery, isAr);
    if (shortMatch) {
      return {
        domain: pathAndQuery ? `${domain}${pathAndQuery}` : domain,
        decision: 'BLOCKED',
        matched_rule: isAr
          ? `${shortMatch} (درع المقاطع القصيرة)`
          : `${shortMatch} (Smart Shorts/Reels Guard)`,
        reason: isAr
          ? 'تم حظر تغذية المقاطع القصيرة المشتتة مع بقاء واتساب ومحركات البحث متاحة'
          : 'Blocked distracting short-form video feed while preserving WhatsApp & educational search portals',
        ipv4_response: isAr ? 'تحويل إلى شاشة الحظر المحلية' : '127.0.0.1:3000/blocked (Interception Shield)',
        ipv6_response: ipv6Blocking
          ? isAr
            ? 'محجوب (::)'
            : ':: (AAAA Sinkhole)'
          : isAr
          ? 'مرور مباشر'
          : 'upstream',
        short_form_blocked: true,
        dns_caveats: isAr
          ? [
              'قواعد المسارات (/shorts و/reels) تُطبَّق عبر الوكيل المحلي وإضافة المتصفح بجانب حظر النطاق.',
            ]
          : [
              'URL-path rules (/shorts, /reels) are enforced via local HTTP/TLS proxy or companion browser extension alongside DNS host blocking.',
            ],
      };
    }
  }

  // 3. Smart YouTube Educational Mode (permits standard lectures/courses while Shorts remain blocked)
  if (options.youtubeEduMode && isYouTubeHost(domain)) {
    return {
      domain: pathAndQuery ? `${domain}${pathAndQuery}` : domain,
      decision: 'ALLOWED',
      matched_rule: isAr ? 'يوتيوب (وضع الدراسة)' : 'youtube.com (Educational Mode)',
      reason: isAr
        ? 'وضع الدراسة على يوتيوب مفعل: الدروس والمحاضرات الطويلة متاحة بينما تبقى المقاطع القصيرة محظورة'
        : 'YouTube Educational Mode active: lectures and standard video URLs remain accessible while Shorts & trending feeds are blocked',
      ipv4_response: isAr ? 'مرور مباشر' : 'upstream_forward',
      ipv6_response: isAr ? 'مرور مباشر' : 'upstream_forward',
      dns_caveats: [],
    };
  }

  // 4. Check enabled categories and blocked domains
  const categories = db
    .prepare('SELECT id, enabled FROM categories')
    .all() as unknown as Array<Pick<CategoryRecord, 'id'> & { enabled: number }>;
  const enabledCategorySet = new Set(categories.filter((c) => c.enabled === 1).map((c) => c.id));

  const blockedRows = db
    .prepare('SELECT id, domain, category_id, match_type, enabled, rule_scope, group_id, notes, created_at FROM blocked_domains WHERE enabled = 1')
    .all() as unknown as Array<Omit<BlockedDomainRecord, 'enabled'> & { enabled: number }>;

  for (const row of blockedRows) {
    if (!enabledCategorySet.has(row.category_id)) continue;
    if (matchesDomainRule(domain, row.domain, row.match_type)) {
      return {
        domain,
        decision: 'BLOCKED',
        matched_rule: isAr ? `${row.domain} (قاعدة حظر مفعّلة)` : `${row.domain} (${row.match_type}, ${row.category_id})`,
        reason: isAr
          ? 'تم الحجب عبر وكيل الشبكة المحلي وحارس الملفات على ويندوز'
          : 'Sinkholed by Windows Local DNS Proxy & hosts guard rule',
        ipv4_response: isAr ? 'محجوب محليًا (٠.٠.٠.٠)' : '0.0.0.0 (NXDOMAIN / Sinkhole)',
        ipv6_response: ipv6Blocking
          ? isAr
            ? 'محجوب (::)'
            : ':: (AAAA Sinkhole)'
          : isAr
          ? 'مرور مباشر'
          : 'upstream',
        dns_caveats: isAr
          ? [
              'بعض المتصفحات قد تستخدم خوادم أسماء مشفرة ما لم يتم تعطيلها عبر سياسة المتصفح أو حظرها.',
              'تُمسح ذاكرة الأسماء المؤقتة تلقائيًا عند بدء جلسة التركيز.',
              'الشبكات الخاصة الوهمية قد تتجاوز إعداد الشبكة المحلي ما لم يُستثنَ العنوان المحلي.',
            ]
          : [
              'Browsers with DNS-over-HTTPS (DoH) enabled may use fallback encrypted resolvers unless DoH endpoints & browser policies are disabled.',
              'Existing browser DNS caches require ipconfig /flushdns + socket pool reset on session start.',
              'Third-party VPN tunnels route outside the local adapter DNS unless split-tunneling excludes local loopback.',
            ],
      };
    }
  }

  // 5. Sinkhole public DoH endpoints when enabled to prevent browser DoH fallback
  if (blockDohEndpoints) {
    for (const dohHost of DOH_ENDPOINT_DOMAINS) {
      if (matchesDomainRule(domain, dohHost, 'exact')) {
        return {
          domain,
          decision: 'BLOCKED',
          matched_rule: isAr ? `${dohHost} (حماية التشفير)` : `${dohHost} (DoH Guard)`,
          reason: isAr
            ? 'تم حجب خادم الأسماء المشفر لمنع المتصفح من الالتفاف على الحظر'
            : 'Public DNS-over-HTTPS bootstrap host sinkholed to prevent browser DNS bypass',
          ipv4_response: isAr ? 'محجوب محليًا (٠.٠.٠.٠)' : '0.0.0.0 (DoH Sinkhole)',
          ipv6_response: ipv6Blocking
            ? isAr
              ? 'محجوب (::)'
              : ':: (AAAA Sinkhole)'
            : isAr
            ? 'مرور مباشر'
            : 'upstream',
          dns_caveats: isAr
            ? [
                'يُفضَّل تعطيل الاتصال الآمن في إعدادات المتصفح أو عبر أوامر التأمين لمنع استخدام عناوين رقمية مباشرة.',
              ]
            : [
                'Note: Browsers configured with hardcoded DoH server IPs (e.g. 1.1.1.1/dns-query) also require disabling Secure DNS in browser settings or Group Policy.',
              ],
        };
      }
    }
  }

  // 6. Check session-specific extra blocked domains
  for (const extra of extraBlockedDomains) {
    if (matchesDomainRule(domain, extra, 'subdomain')) {
      return {
        domain,
        decision: 'BLOCKED',
        matched_rule: isAr ? `${extra} (الجلسة النشطة)` : `${extra} (session)`,
        reason: isAr ? 'محظور ضمن قواعد جلسة التركيز الحالية' : 'Blocked by active focus session rule',
        ipv4_response: isAr ? 'محجوب محليًا (٠.٠.٠.٠)' : '0.0.0.0 (NXDOMAIN / Sinkhole)',
        ipv6_response: ipv6Blocking
          ? isAr
            ? 'محجوب (::)'
            : ':: (AAAA Sinkhole)'
          : isAr
          ? 'مرور مباشر'
          : 'upstream',
        dns_caveats: isAr
          ? ['يتطلب التطبيق صلاحية المدير على ويندوز لتثبيت حظر المنفذ على مستوى النظام.']
          : ['Requires Administrator elevation on Windows to bind UDP/TCP port 53 and update interface DNS.'],
      };
    }
  }

  return {
    domain,
    decision: 'PASSTHROUGH',
    matched_rule: null,
    reason: isAr
      ? 'لا تنطبق عليه قاعدة حظر؛ يمر بشكل طبيعي (محركات البحث وواتساب والمواقع التعليمية متاحة)'
      : 'No block rule matched; forwarded cleanly to upstream resolver (Google Search, WhatsApp & educational domains unaffected)',
    ipv4_response: isAr ? 'مرور مباشر' : 'upstream_forward',
    ipv6_response: isAr ? 'مرور مباشر' : 'upstream_forward',
    dns_caveats: [],
  };
}
