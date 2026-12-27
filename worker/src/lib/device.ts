import type { Context } from 'hono';
import type { AppEnv } from '../types';

export interface ClientMetadata {
  userAgent: string;
  deviceLabel: string;
  ipHint: string;
}

export function parseDeviceLabel(ua: string): string {
  const s = ua.trim();
  if (!s) return '알 수 없는 기기';

  let os = '기타 기기';
  if (/iPhone/i.test(s)) {
    os = 'iPhone';
  } else if (/iPad/i.test(s) || (/Macintosh/i.test(s) && /Mobile/i.test(s))) {
    os = 'iPad';
  } else if (/Android/i.test(s)) {
    os = 'Android';
  } else if (/Macintosh|Mac OS X/i.test(s)) {
    os = 'Mac';
  } else if (/Windows/i.test(s)) {
    os = 'Windows';
  } else if (/CrOS/i.test(s)) {
    os = 'ChromeOS';
  } else if (/Linux/i.test(s)) {
    os = 'Linux';
  }

  let browser = '';
  if (/Whale\//i.test(s)) {
    browser = 'Whale';
  } else if (/SamsungBrowser\//i.test(s)) {
    browser = 'Samsung Internet';
  } else if (/EdgA?\/|EdgiOS\//i.test(s)) {
    browser = 'Edge';
  } else if (/CriOS\//i.test(s)) {
    browser = 'Chrome';
  } else if (/FxiOS\/|Firefox\//i.test(s)) {
    browser = 'Firefox';
  } else if (/Chrome\//i.test(s) && !/Chromium/i.test(s)) {
    browser = 'Chrome';
  } else if (/Safari\//i.test(s)) {
    browser = 'Safari';
  } else if (/iPhone|iPad/i.test(s) && /AppleWebKit/i.test(s)) {
    browser = 'PWA';
  } else if (/curl\//i.test(s)) {
    browser = 'curl';
  } else if (/node|undici/i.test(s)) {
    browser = 'Node';
  }

  return browser ? `${os} · ${browser}` : os;
}

export function maskIpAddress(rawIp: string): string {
  const ip = rawIp.split(',')[0]?.trim() || '';
  if (!ip) return '';

  // IPv4: keep first two octets (e.g. 211.36.x.x)
  const v4 = ip.split('.');
  if (v4.length === 4 && v4.every((part) => /^\d{1,3}$/.test(part))) {
    return `${v4[0]}.${v4[1]}.x.x`;
  }

  // IPv6: keep first two hextets
  if (ip.includes(':')) {
    const parts = ip.split(':').filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0]}:${parts[1]}::*`;
    }
  }

  return '';
}

export function extractClientMetadata(c: Context<AppEnv>): ClientMetadata {
  const userAgent = (c.req.header('User-Agent') || '').slice(0, 300);
  const deviceLabel = parseDeviceLabel(userAgent);
  const country = (c.req.header('cf-ipcountry') || '').trim().toUpperCase();
  const rawIp = c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for') || '';
  const maskedIp = maskIpAddress(rawIp);

  const hintParts: string[] = [];
  if (country && country !== 'XX' && country !== 'T1') {
    hintParts.push(country);
  }
  if (maskedIp) {
    hintParts.push(maskedIp);
  }

  return {
    userAgent,
    deviceLabel,
    ipHint: hintParts.join(' · '),
  };
}
