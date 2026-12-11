import net from "net";
import dns from "dns/promises";

export function isPrivateOrBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    return (
      lower === "::1" ||
      lower === "::" ||
      lower.startsWith("fc") ||
      lower.startsWith("fd") ||
      lower.startsWith("fe80") ||
      lower.startsWith("::ffff:127.") ||
      lower.startsWith("::ffff:10.") ||
      lower.startsWith("::ffff:192.168.") ||
      lower.startsWith("::ffff:169.254.") ||
      lower.startsWith("::ffff:0.")
    );
  }
  return true;
}

export async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new Error("Invalid URL length.");
  }
  const parsed = new URL(trimmed);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http and https URLs are supported.");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    throw new Error("Local or internal hostnames are not allowed.");
  }
  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error("Private or reserved IP addresses are not allowed.");
    }
    return parsed;
  }
  const resolved = await dns.lookup(host, { all: true });
  if (!resolved.length || resolved.some((r) => isPrivateOrBlockedIp(r.address))) {
    throw new Error("Host resolved to a private or blocked IP address.");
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
  } = {}
): Promise<{ response: Response; finalUrl: URL; text: string }> {
  const timeoutMs = options.timeoutMs ?? 8000;
  const maxBytes = options.maxBytes ?? 2 * 1024 * 1024;
  const maxRedirects = options.maxRedirects ?? 4;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let currentUrl = await assertSafeExternalUrl(rawUrl);
    let upstream: Response | null = null;

    for (let hop = 0; hop <= maxRedirects; hop++) {
      const resp = await fetch(currentUrl.toString(), {
        signal: controller.signal,
        redirect: "manual",
        headers: options.headers,
      });

      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get("location");
        if (!location) {
          upstream = resp;
          break;
        }
        currentUrl = await assertSafeExternalUrl(new URL(location, currentUrl).toString());
        continue;
      }

      upstream = resp;
      break;
    }

    if (!upstream) {
      throw new Error("Too many redirects while fetching external URL.");
    }

    const contentLengthHeader = upstream.headers.get("content-length");
    if (contentLengthHeader && Number(contentLengthHeader) > maxBytes) {
      throw new Error("Remote response exceeds maximum allowed size.");
    }

    const buffer = await upstream.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      throw new Error("Remote response exceeds maximum allowed size.");
    }

    const text = new TextDecoder("utf-8", { fatal: false }).decode(buffer);
    return { response: upstream, finalUrl: currentUrl, text };
  } finally {
    clearTimeout(timer);
  }
}
