import { describe, expect, it } from 'vitest';
import {
  assertSafeExternalUrl,
  isPrivateOrBlockedIp,
  safeExternalFetch,
} from '@/server/grounding/urlGuard';

describe('urlGuard SSRF & redirect protection', () => {
  it('blocks private IPv4, loopback, CGNAT, and cloud metadata 169.254.169.254', () => {
    expect(isPrivateOrBlockedIp('127.0.0.1')).toBe(true);
    expect(isPrivateOrBlockedIp('10.0.0.1')).toBe(true);
    expect(isPrivateOrBlockedIp('172.16.5.4')).toBe(true);
    expect(isPrivateOrBlockedIp('192.168.1.42')).toBe(true);
    expect(isPrivateOrBlockedIp('169.254.169.254')).toBe(true);
    expect(isPrivateOrBlockedIp('100.64.0.1')).toBe(true);
    expect(isPrivateOrBlockedIp('0.0.0.0')).toBe(true);
  });

  it('blocks IPv6 loopback, ULA, link-local, and IPv4-mapped IPv6 addresses', () => {
    expect(isPrivateOrBlockedIp('::1')).toBe(true);
    expect(isPrivateOrBlockedIp('::')).toBe(true);
    expect(isPrivateOrBlockedIp('fc00::1')).toBe(true);
    expect(isPrivateOrBlockedIp('fd12:3456::1')).toBe(true);
    expect(isPrivateOrBlockedIp('fe80::1')).toBe(true);
    expect(isPrivateOrBlockedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateOrBlockedIp('::ffff:169.254.169.254')).toBe(true);
    expect(isPrivateOrBlockedIp('::ffff:7f00:1')).toBe(true);
    expect(isPrivateOrBlockedIp('::ffff:a9fe:a9fe')).toBe(true);
  });

  it('allows public IPv4 and IPv6 addresses', () => {
    expect(isPrivateOrBlockedIp('93.184.216.34')).toBe(false);
    expect(isPrivateOrBlockedIp('1.1.1.1')).toBe(false);
    expect(isPrivateOrBlockedIp('2606:2800:220:1:248:1893:25c8:1946')).toBe(false);
  });

  it('rejects non-http schemes, localhost, internal metadata hosts, and private DNS answers', async () => {
    await expect(assertSafeExternalUrl('file:///etc/passwd')).rejects.toThrow(/http and https/i);
    await expect(assertSafeExternalUrl('ftp://example.com/file')).rejects.toThrow(/http and https/i);
    await expect(assertSafeExternalUrl('http://localhost:3000/api/v1/health')).rejects.toThrow(
      /Local or internal/i
    );
    await expect(
      assertSafeExternalUrl('http://metadata.google.internal/computeMetadata/v1/')
    ).rejects.toThrow(/Local or internal/i);
    await expect(
      assertSafeExternalUrl('http://169.254.169.254/latest/meta-data/')
    ).rejects.toThrow(/Private or reserved/i);
    await expect(
      assertSafeExternalUrl('http://[::ffff:127.0.0.1]/admin')
    ).rejects.toThrow(/Private or reserved/i);
    await expect(
      assertSafeExternalUrl('https://rebind.example.com', {
        dnsLookup: async () => [{ address: '10.1.2.3' }],
      })
    ).rejects.toThrow(/private or blocked IP/i);
  });

  it('rejects redirect chains exceeding the manual 4-hop cap', async () => {
    let hops = 0;
    const mockFetch: typeof fetch = async (input) => {
      hops++;
      const nextUrl = `https://docs.example.com/hop-${hops}`;
      return new Response(null, {
        status: 302,
        headers: { location: nextUrl },
      });
    };

    await expect(
      safeExternalFetch('https://docs.example.com/start', {
        maxRedirects: 4,
        fetchImpl: mockFetch,
        dnsLookup: async () => [{ address: '93.184.216.34' }],
      })
    ).rejects.toThrow(/Too many redirects/i);
  });

  it('blocks a public URL that redirects to a private IP address', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'http://169.254.169.254/latest/meta-data/' },
      });

    await expect(
      safeExternalFetch('https://docs.example.com/start', {
        fetchImpl: mockFetch,
        dnsLookup: async () => [{ address: '93.184.216.34' }],
      })
    ).rejects.toThrow(/Private or reserved/i);
  });

  it('follows up to 4 safe public redirects and returns the final payload', async () => {
    let hops = 0;
    const mockFetch: typeof fetch = async () => {
      hops++;
      if (hops <= 2) {
        return new Response(null, {
          status: 301,
          headers: { location: `https://docs.example.com/step-${hops}` },
        });
      }
      return new Response('Clean engineering benchmark report body.', {
        status: 200,
        headers: { 'content-type': 'text/plain' },
      });
    };

    const result = await safeExternalFetch('https://docs.example.com/start', {
      maxRedirects: 4,
      fetchImpl: mockFetch,
      dnsLookup: async () => [{ address: '93.184.216.34' }],
    });

    expect(result.response.status).toBe(200);
    expect(result.finalUrl.pathname).toBe('/step-2');
    expect(result.text).toContain('Clean engineering benchmark');
  });
});
