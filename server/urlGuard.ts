import dns from 'node:dns/promises';
import net from 'node:net';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
]);

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::' || normalized === '::1') return true;
  if (normalized.startsWith('::ffff:')) {
    const mappedV4 = normalized.slice('::ffff:'.length);
    if (net.isIPv4(mappedV4)) {
      return isPrivateOrReservedIpv4(mappedV4);
    }
  }
  // fc00::/7 unique local, fe80::/10 link-local, ff00::/8 multicast
  const firstHex = normalized.split(':')[0];
  if (firstHex) {
    const firstWord = parseInt(firstHex, 16);
    if (!Number.isNaN(firstWord)) {
      if ((firstWord & 0xfe00) === 0xfc00) return true;
      if ((firstWord & 0xffc0) === 0xfe80) return true;
      if ((firstWord & 0xff00) === 0xff00) return true;
    }
  }
  return false;
}

export function isDisallowedIp(ip: string): boolean {
  const kind = net.isIP(ip);
  if (kind === 4) return isPrivateOrReservedIpv4(ip);
  if (kind === 6) return isPrivateOrReservedIpv6(ip);
  return true;
}

async function assertPublicHost(hostname: string): Promise<void> {
  const lower = hostname.toLowerCase().replace(/\.$/, '');
  if (!lower || BLOCKED_HOSTNAMES.has(lower) || lower.endsWith('.local') || lower.endsWith('.internal')) {
    throw new Error('This hostname is not allowed.');
  }

  if (net.isIP(lower)) {
    if (isDisallowedIp(lower)) {
      throw new Error('Private or local network addresses are not allowed.');
    }
    return;
  }

  const records = await dns.lookup(lower, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Could not resolve Canvas host.');
  }
  for (const record of records) {
    if (isDisallowedIp(record.address)) {
      throw new Error('Resolved network address is not permitted.');
    }
  }
}

export async function validateCanvasBaseUrl(rawInput: string): Promise<string> {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Enter your Canvas school domain (for example, school.instructure.com).');
  }

  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('Enter a valid Canvas domain or URL.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Canvas connections require HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs cannot contain embedded credentials.');
  }
  if (parsed.port && parsed.port !== '443') {
    throw new Error('Custom ports are not supported for Canvas connections.');
  }

  await assertPublicHost(parsed.hostname);
  return parsed.origin;
}

export async function validateCanvasIcsUrl(rawInput: string): Promise<string> {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Paste your Canvas Calendar Feed (.ics) URL.');
  }

  const normalized = trimmed.replace(/^webcal:\/\//i, 'https://');
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error('Enter a valid Canvas Calendar Feed URL.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Calendar feed URLs must use HTTPS or webcal://.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Calendar feed URLs cannot contain embedded credentials.');
  }
  if (parsed.port && parsed.port !== '443') {
    throw new Error('Custom ports are not supported for calendar feeds.');
  }

  const lowerPath = parsed.pathname.toLowerCase();
  if (!lowerPath.endsWith('.ics') && !lowerPath.includes('/feeds/calendars/')) {
    throw new Error('Please paste a Canvas Calendar Feed link ending in .ics.');
  }

  await assertPublicHost(parsed.hostname);
  return parsed.toString();
}

export async function validatePublicHttpsUrl(rawUrl: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid upload target URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Upload target URL must use HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Upload URL cannot contain credentials.');
  }
  await assertPublicHost(parsed.hostname);
  return parsed.toString();
}

export function sanitizeExternalUrl(rawUrl: unknown, fallbackOrigin?: string): string | null {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return null;
  }
  try {
    const parsed = fallbackOrigin ? new URL(rawUrl, fallbackOrigin) : new URL(rawUrl);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
