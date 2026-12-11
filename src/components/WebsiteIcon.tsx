import React from 'react';
import { Globe } from 'lucide-react';

type IconSize = 'xs' | 'sm' | 'md';

interface WebsiteIconProps {
  domain: string;
  size?: IconSize;
  bare?: boolean;
}

function normalizeHost(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^\*\./, '')
    .split('/')[0]
    .split(':')[0];
}

function matchBrand(host: string): string | null {
  if (host === 'youtu.be' || host.includes('youtube')) return 'youtube';
  if (host === 'fb.com' || host === 'fb.watch' || host.endsWith('facebook.com')) return 'facebook';
  if (host.endsWith('instagram.com') || host === 'instagr.am') return 'instagram';
  if (host.endsWith('tiktok.com')) return 'tiktok';
  if (host === 'x.com' || host.endsWith('.x.com') || host.endsWith('twitter.com')) return 'x';
  if (host.endsWith('reddit.com') || host === 'redd.it') return 'reddit';
  if (host.endsWith('twitch.tv')) return 'twitch';
  if (host.includes('steampowered.com') || host.includes('steamcommunity.com')) return 'steam';
  if (host.endsWith('netflix.com')) return 'netflix';
  if (host.endsWith('9gag.com')) return '9gag';
  if (host.endsWith('discord.com') || host.endsWith('discord.gg')) return 'discord';
  if (host === 't.me' || host.endsWith('telegram.org')) return 'telegram';
  if (host.endsWith('whatsapp.com')) return 'whatsapp';
  if (host.endsWith('snapchat.com')) return 'snapchat';
  if (host.endsWith('pinterest.com')) return 'pinterest';
  if (host.endsWith('linkedin.com')) return 'linkedin';
  if (host.endsWith('spotify.com')) return 'spotify';
  if (host.endsWith('kick.com')) return 'kick';
  if (host.endsWith('google.com') || host === 'dns.google') return 'google';
  if (host.endsWith('wikipedia.org')) return 'wikipedia';
  if (host.endsWith('khanacademy.org')) return 'khanacademy';
  if (host.endsWith('github.com')) return 'github';
  if (host.endsWith('stackoverflow.com')) return 'stackoverflow';
  if (host.includes('cloudflare')) return 'cloudflare';
  return null;
}

function renderBrandMark(brand: string | null, host: string, svgClass: string, letterClass: string) {
  switch (brand) {
    case 'youtube':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <rect x="2" y="5" width="20" height="14" rx="4" fill="#FF3B30" />
          <polygon points="10,9 16,12 10,15" fill="#FFFFFF" />
        </svg>
      );
    case 'facebook':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="#2563EB" />
          <path
            d="M13.5 19v-6.2h2.1l.3-2.4h-2.4V8.9c0-.7.2-1.2 1.2-1.2h1.3V5.5c-.2 0-1-.1-1.9-.1-1.9 0-3.2 1.1-3.2 3.3v1.7H8.8v2.4h2.1V19h2.6z"
            fill="#FFFFFF"
          />
        </svg>
      );
    case 'instagram':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="#E1306C" strokeWidth="2.1" />
          <circle cx="12" cy="12" r="4.1" fill="none" stroke="#E1306C" strokeWidth="2" />
          <circle cx="17.2" cy="6.8" r="1.2" fill="#E1306C" />
        </svg>
      );
    case 'tiktok':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <path
            d="M15.2 4c.4 2.1 1.7 3.6 3.8 4v2.7a6.6 6.6 0 0 1-3.8-1.2v5.4a5.2 5.2 0 1 1-4.5-5.1v2.8a2.5 2.5 0 1 0 1.8 2.4V4h2.7z"
            fill="#25F4EE"
          />
        </svg>
      );
    case 'x':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <path
            d="M4.5 4h3.9l4.2 5.8L17.7 4h2.1l-6.1 7.1L20 20h-3.9l-4.5-6.2L6.2 20H4l6.5-7.6L4.5 4z"
            fill="#E8E4D7"
          />
        </svg>
      );
    case 'reddit':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <circle cx="12" cy="13.2" r="7.2" fill="#FF4500" />
          <circle cx="9.4" cy="12.8" r="1.1" fill="#FFFFFF" />
          <circle cx="14.6" cy="12.8" r="1.1" fill="#FFFFFF" />
          <path d="M9.5 15.8c1.4 1 3.6 1 5 0" fill="none" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M12 6l1.2-2.6 2.8.7" fill="none" stroke="#FF4500" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="16.8" cy="4.2" r="1.3" fill="#FF4500" />
        </svg>
      );
    case 'twitch':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <path d="M4 3h16v11l-4 4h-3l-2.5 2.5V18H6V6L4 3z" fill="#9146FF" />
          <rect x="10" y="7.5" width="2" height="5" fill="#FFFFFF" />
          <rect x="14.5" y="7.5" width="2" height="5" fill="#FFFFFF" />
        </svg>
      );
    case 'steam':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" fill="#1B3A5C" stroke="#66C0F4" strokeWidth="1.4" />
          <circle cx="14.6" cy="9.4" r="2.6" fill="none" stroke="#E8E4D7" strokeWidth="1.8" />
          <circle cx="8.6" cy="15.2" r="2.1" fill="#66C0F4" />
          <path d="M9.8 14l3.5-3.2" stroke="#E8E4D7" strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );
    case 'netflix':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <path d="M6.5 4h3.1l4.8 11.4V4h3.1v16h-3l-4.9-11.5V20H6.5V4z" fill="#E50914" />
        </svg>
      );
    case '9gag':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <polygon points="12,3 20,7.5 20,16.5 12,21 4,16.5 4,7.5" fill="none" stroke="#E8E4D7" strokeWidth="1.8" />
          <path d="M9 10.2L12 8.5l3 1.7v2.4l-3 1.7-3-1.7z" fill="#E8E4D7" />
        </svg>
      );
    case 'discord':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <path
            d="M17.8 6.3a13 13 0 0 0-3.2-1l-.4.8a11 11 0 0 0-4.4 0l-.4-.8a13 13 0 0 0-3.2 1C4.2 9.4 3.6 12.5 3.9 15.5a13 13 0 0 0 3.9 2l.8-1.3c-.5-.2-.9-.4-1.3-.7l.3-.2a9.2 9.2 0 0 0 8.8 0l.3.2c-.4.3-.8.5-1.3.7l.8 1.3a13 13 0 0 0 3.9-2c.4-3.5-.5-6.6-2.3-9.2z"
            fill="#5865F2"
          />
          <circle cx="9.4" cy="12.6" r="1.3" fill="#FFFFFF" />
          <circle cx="14.6" cy="12.6" r="1.3" fill="#FFFFFF" />
        </svg>
      );
    case 'telegram':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" fill="#29A9EB" />
          <path d="M16.8 7.6L6.6 11.6l3.2 1.2 1.2 3.8 2-2 3.2 2.4 1.6-9.4z" fill="#FFFFFF" />
        </svg>
      );
    case 'whatsapp':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <path
            d="M12 3.5a8.5 8.5 0 0 0-7.3 12.8L3.8 20.2l4-.9A8.5 8.5 0 1 0 12 3.5z"
            fill="#25D366"
          />
          <path
            d="M9.2 8.7c.3-.1.6 0 .8.4l.6 1.4c.1.3 0 .6-.2.8l-.5.5c.5 1 1.4 1.8 2.4 2.3l.5-.5c.2-.2.5-.3.8-.2l1.4.6c.4.2.5.5.4.8-.2.9-1 1.6-1.9 1.6-3.1-.2-5.7-2.8-5.9-5.9 0-.9.7-1.6 1.6-1.8z"
            fill="#FFFFFF"
          />
        </svg>
      );
    case 'snapchat':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <path
            d="M12 4.2c2.5 0 4.2 1.7 4.2 4.4v1.7l1.3.4c.3.1.4.5.1.7l-1.1.8c.5 1.4 1.6 2.2 2.9 2.5.3.1.3.5 0 .6-.8.3-1.4.6-1.6 1.2-.2.5-.7.4-1.3.3-.9-.2-1.7.1-2.5.7-.6.4-1.3.6-2 .6s-1.4-.2-2-.6c-.8-.6-1.6-.9-2.5-.7-.6.1-1.1.2-1.3-.3-.2-.6-.8-.9-1.6-1.2-.3-.1-.3-.5 0-.6 1.3-.3 2.4-1.1 2.9-2.5l-1.1-.8c-.3-.2-.2-.6.1-.7l1.3-.4V8.6C7.8 5.9 9.5 4.2 12 4.2z"
            fill="#FACC15"
          />
        </svg>
      );
    case 'pinterest':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" fill="#E60023" />
          <path
            d="M12.3 6.8c-2.8 0-4.8 1.9-4.8 4.4 0 1.2.6 2.2 1.6 2.6.2.1.3 0 .4-.2l.2-.9c0-.2 0-.3-.1-.5-.3-.4-.4-.9-.4-1.4 0-1.7 1.3-2.9 3.1-2.9 1.6 0 2.6 1 2.6 2.5 0 1.8-.9 3.2-2.1 3.2-.7 0-1.2-.5-1-1.2l.5-2c.1-.5-.2-.9-.7-.9-.6 0-1.1.6-1.1 1.4 0 .5.2.9.2.9l-.8 3.3c-.2.8-.1 1.8 0 2.2.1.1.2.1.2 0 .2-.3.7-1.1.9-1.7l.3-1.3c.3.5 1 .9 1.8.9 2.3 0 3.9-2.1 3.9-4.9 0-2.6-2.1-4.5-4.7-4.5z"
            fill="#FFFFFF"
          />
        </svg>
      );
    case 'linkedin':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <rect x="3.5" y="3.5" width="17" height="17" rx="3" fill="#0A66C2" />
          <circle cx="8" cy="8.4" r="1.2" fill="#FFFFFF" />
          <rect x="6.9" y="10.6" width="2.2" height="6.5" fill="#FFFFFF" />
          <path
            d="M11.2 10.6h2.1v.9c.5-.7 1.2-1.1 2.1-1.1 1.6 0 2.6 1.1 2.6 3v3.7h-2.2v-3.3c0-.9-.4-1.5-1.2-1.5-.8 0-1.3.6-1.3 1.5v3.3h-2.1v-6.5z"
            fill="#FFFFFF"
          />
        </svg>
      );
    case 'spotify':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" fill="#1DB954" />
          <path d="M7.4 9.6c3-.9 6.6-.7 9.3.7" fill="none" stroke="#0B100D" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M8.1 12.6c2.5-.7 5.4-.5 7.6.6" fill="none" stroke="#0B100D" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M8.9 15.5c1.9-.5 4.1-.4 5.9.5" fill="none" stroke="#0B100D" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case 'kick':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <path d="M6 4h4v5h2V7h2V4h4v5h-2v2h-2v2h2v2h2v5h-4v-3h-2v-2h-2v5H6V4z" fill="#53FC18" />
        </svg>
      );
    case 'google':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <path
            d="M20.2 12.2c0-.6-.1-1.2-.2-1.8H12v3.5h4.6a4 4 0 0 1-1.7 2.6v2.2h2.8c1.6-1.5 2.5-3.7 2.5-6.5z"
            fill="#4285F4"
          />
          <path
            d="M12 20.5c2.3 0 4.2-.8 5.7-2l-2.8-2.2c-.8.5-1.7.8-2.9.8-2.2 0-4.1-1.5-4.8-3.5H4.3v2.2A8.5 8.5 0 0 0 12 20.5z"
            fill="#34A853"
          />
          <path
            d="M7.2 13.6a5 5 0 0 1 0-3.2V8.2H4.3a8.5 8.5 0 0 0 0 7.6l2.9-2.2z"
            fill="#FBBC05"
          />
          <path
            d="M12 6.9c1.2 0 2.4.4 3.3 1.3l2.4-2.4A8.4 8.4 0 0 0 12 3.5a8.5 8.5 0 0 0-7.7 4.7l2.9 2.2c.7-2 2.6-3.5 4.8-3.5z"
            fill="#EA4335"
          />
        </svg>
      );
    case 'wikipedia':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <path
            d="M3.5 6.5h2.6l2.8 8.3 2.3-5.6-1.3-2.7h2.7l1.3 2.7 1.3-2.7h2.6l-2.5 5 2 4.1 2.7-9.1h2.5L18.4 18h-2l-2-4.2L12.3 18h-2L6.9 8.7 5.7 18H4.1L3.5 6.5z"
            fill="#E8E4D7"
          />
        </svg>
      );
    case 'khanacademy':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <polygon points="12,3 20,7.5 20,16.5 12,21 4,16.5 4,7.5" fill="#14BF96" />
          <path d="M12 7c2.4 1.6 3.5 4.4 2.4 7.5a5 5 0 0 1-4.8 0C8.5 11.4 9.6 8.6 12 7z" fill="#0B100D" />
        </svg>
      );
    case 'github':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 3.2a8.8 8.8 0 0 0-2.8 17.1c.4.1.6-.2.6-.4v-1.6c-2.5.5-3-1.1-3-1.1-.4-1-1-1.3-1-1.3-.8-.5.1-.5.1-.5.9.1 1.4.9 1.4.9.8 1.4 2.1 1 2.6.8.1-.6.3-1 .6-1.2-2-.2-4.1-1-4.1-4.4 0-1 .3-1.8.9-2.4-.1-.2-.4-1.1.1-2.3 0 0 .8-.2 2.4.9a8.3 8.3 0 0 1 4.4 0c1.6-1.1 2.4-.9 2.4-.9.5 1.2.2 2.1.1 2.3.6.6.9 1.4.9 2.4 0 3.4-2.1 4.2-4.1 4.4.3.3.6.8.6 1.7v2.4c0 .2.2.5.6.4A8.8 8.8 0 0 0 12 3.2z"
            fill="#E8E4D7"
          />
        </svg>
      );
    case 'stackoverflow':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <path d="M5.5 14.5v5h12v-5h-1.8v3.2H7.3v-3.2H5.5z" fill="#C8B995" />
          <path d="M8.5 15.8h6.8v-1.7H8.5v1.7zm.3-3.1l6.6 1.4.4-1.7-6.6-1.4-.4 1.7zm1-3.1l6 2.8.7-1.6-6-2.8-.7 1.6zm2.1-3l4.9 4.1 1.1-1.3-4.9-4.1-1.1 1.3z" fill="#F48024" />
        </svg>
      );
    case 'cloudflare':
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden="true">
          <path
            d="M17.5 17H7.2a3.2 3.2 0 0 1-.4-6.4 4.6 4.6 0 0 1 8.8-1.1 3.7 3.7 0 0 1 1.9 7.5z"
            fill="#F38020"
          />
        </svg>
      );
    default: {
      const initial = host.replace(/^www\./, '').charAt(0).toUpperCase();
      if (initial && /[A-Z0-9]/.test(initial)) {
        return <span className={`font-display font-bold text-[#D46A34] ${letterClass}`}>{initial}</span>;
      }
      return <Globe className={`${svgClass} text-[#D46A34]`} />;
    }
  }
}

export const WebsiteIcon: React.FC<WebsiteIconProps> = ({ domain, size = 'md', bare = false }) => {
  const host = normalizeHost(domain);
  const brand = matchBrand(host);

  const boxClass =
    size === 'xs'
      ? 'h-4 w-4'
      : size === 'sm'
      ? 'h-6 w-6 rounded-sm border border-[#C8B995]/18 bg-[#0A100D]'
      : 'h-8 w-8 rounded-sm border border-[#C8B995]/18 bg-[#0A100D]';

  const svgClass = size === 'xs' ? 'h-3.5 w-3.5' : size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';
  const letterClass = size === 'xs' ? 'text-[10px]' : size === 'sm' ? 'text-xs' : 'text-sm';

  const iconNode = renderBrandMark(brand, host, svgClass, letterClass);

  if (bare || size === 'xs') {
    return <span className="inline-flex items-center justify-center shrink-0">{iconNode}</span>;
  }

  return (
    <div className={`flex items-center justify-center shrink-0 ${boxClass}`}>
      {iconNode}
    </div>
  );
};
