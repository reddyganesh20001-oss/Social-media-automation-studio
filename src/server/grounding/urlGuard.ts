import net from 'node:net';
import dns from 'node:dns/promises';

const BLOCKED_IP_LIST = new net.BlockList();

// Private, loopback, link-local / cloud metadata (169.254.169.254), CGNAT, and reserved IPv4 ranges
BLOCKED_IP_LIST.addSubnet('0.0.0.0', 8, 'ipv4');
BLOCKED_IP_LIST.addSubnet('10.0.0.0', 8, 'ipv4');
BLOCKED_IP_LIST.addSubnet('100.64.0.0', 10, 'ipv4');
BLOCKED_IP_LIST.addSubnet('127.0.0.0', 8, 'ipv4');
BLOCKED_IP_LIST.addSubnet('169.254.0.0', 16, 'ipv4');
BLOCKED_IP_LIST.addSubnet('172.16.0.0', 12, 'ipv4');
BLOCKED_IP_LIST.addSubnet('192.0.0.0', 24, 'ipv4');
BLOCKED_IP_LIST.addSubnet('192.0.2.0', 24, 'ipv4');
BLOCKED_IP_LIST.addSubnet('192.168.0.0', 16, 'ipv4');
BLOCKED_IP_LIST.addSubnet('198.18.0.0', 15, 'ipv4');
BLOCKED_IP_LIST.addSubnet('198.51.100.0', 24, 'ipv4');
BLOCKED_IP_LIST.addSubnet('203.0.113.0', 24, 'ipv4');
BLOCKED_IP_LIST.addSubnet('224.0.0.0', 4, 'ipv4');
BLOCKED_IP_LIST.addSubnet('240.0.0.0', 4, 'ipv4');

// Private, loopback, unspecified, link-local, documentation, and multicast IPv6 ranges
BLOCKED_IP_LIST.addAddress('::', 'ipv6');
BLOCKED_IP_LIST.addAddress('::1', 'ipv6');
BLOCKED_IP_LIST.addSubnet('fc00::', 7, 'ipv6');
BLOCKED_IP_LIST.addSubnet('fe80::', 10, 'ipv6');
BLOCKED_IP_LIST.addSubnet('fec0::', 10, 'ipv6');
BLOCKED_IP_LIST.addSubnet('ff00::', 8, 'ipv6');
BLOCKED_IP_LIST.addSubnet('2001:db8::', 32, 'ipv6');

function extractMappedIpv4FromIpv6(ip: string): string | null {
  const lower = ip.toLowerCase();
  if (!lower.startsWith('::ffff:')) {
    return null;
  }
  const suffix = lower.slice(7);
  if (net.isIPv4(suffix)) {
    return suffix;
  }
  // Handle normalized hex IPv4-mapped IPv6 such as ::ffff:7f00:1 or ::ffff:a9fe:a9fe
  const hexMatch = suffix.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexMatch) {
    const hi = parseInt(hexMatch[1], 16);
    const lo = parseInt(hexMatch[2], 16);
    return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
  }
  return null;
}

export function isPrivateOrBlockedIp(rawIp: string): boolean {
  const ip = (rawIp || '').trim().replace(/^\[|\]$/g, '');
  if (!ip) return true;

  if (net.isIPv4(ip)) {
    return BLOCKED_IP_LIST.check(ip, 'ipv4');
  }

  if (net.isIPv6(ip)) {
    const strippedZone = ip.split('%')[0];
    const mappedV4 = extractMappedIpv4FromIpv6(strippedZone);
    if (mappedV4) {
      return BLOCKED_IP_LIST.check(mappedV4, 'ipv4');
    }
    if (strippedZone.toLowerCase().startsWith('::ffff:')) {
      return true;
    }
    return BLOCKED_IP_LIST.check(strippedZone, 'ipv6');
  }

  return true;
}

export interface UrlGuardOptions {
  dnsLookup?: (host: string) => Promise<Array<{ address: string }>>;
}

export async function assertSafeExternalUrl(
  rawUrl: string,
  options: UrlGuardOptions = {}
): Promise<URL> {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new Error('Invalid URL length.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid URL format. Provide a valid http:// or https:// URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are supported.');
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  ) {
    throw new Error('Local or internal hostnames are not allowed.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error('Private or reserved IP addresses are not allowed.');
    }
    return parsed;
  }

  const lookup =
    options.dnsLookup ?? ((hostname: string) => dns.lookup(hostname, { all: true }));
  const resolved = await lookup(host);
  if (!resolved.length || resolved.some((r) => isPrivateOrBlockedIp(r.address))) {
    throw new Error('Host resolved to a private or blocked IP address.');
  }

  return parsed;
}

export async function safeExternalFetch(
  rawUrl: string,
  options: {
    headers?: Record<string, string>;
    timeoutMs?: number;
    maxBytes?: number;
    maxRedirects?: number;
    fetchImpl?: typeof fetch;
    dnsLookup?: (host: string) => Promise<Array<{ address: string }>>;
  } = {}
): Promise<{ response: Response; finalUrl: URL; text: string }> {
  const timeoutMs = options.timeoutMs ?? 8000;
  const maxBytes = options.maxBytes ?? 2.5 * 1024 * 1024;
  const maxRedirects = options.maxRedirects ?? 4;
  const fetchFn = options.fetchImpl ?? fetch;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let currentUrl = await assertSafeExternalUrl(rawUrl, { dnsLookup: options.dnsLookup });
    let upstream: Response | null = null;

    for (let hop = 0; hop <= maxRedirects; hop++) {
      const resp = await fetchFn(currentUrl.toString(), {
        signal: controller.signal,
        redirect: 'manual',
        headers: options.headers,
      });

      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get('location');
        if (!location) {
          upstream = resp;
          break;
        }
        if (hop === maxRedirects) {
          throw new Error(`Too many redirects (exceeded max ${maxRedirects} hops).`);
        }
        currentUrl = await assertSafeExternalUrl(new URL(location, currentUrl).toString(), {
          dnsLookup: options.dnsLookup,
        });
        continue;
      }

      upstream = resp;
      break;
    }

    if (!upstream) {
      throw new Error('Too many redirects while fetching external URL.');
    }

    const contentLengthHeader = upstream.headers.get('content-length');
    if (contentLengthHeader && Number(contentLengthHeader) > maxBytes) {
      throw new Error('Remote response exceeds maximum allowed size.');
    }

    const buffer = await upstream.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      throw new Error('Remote response exceeds maximum allowed size.');
    }

    const text = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
    return { response: upstream, finalUrl: currentUrl, text };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`External fetch timed out after ${timeoutMs}ms.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
