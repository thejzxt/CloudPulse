import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { getEnv } from '../config/env';
import { BadRequestError } from './errors';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
]);

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map(Number);
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function isIpv4InCidr(ip: string, cidrBase: string, prefixLen: number): boolean {
  const ipInt = ipv4ToInt(ip);
  const baseInt = ipv4ToInt(cidrBase);
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

const BLOCKED_IPV4_CIDRS: Array<[string, number]> = [
  ['0.0.0.0', 8],       // Current network
  ['10.0.0.0', 8],      // RFC 1918 private
  ['100.64.0.0', 10],   // Shared address space / CGNAT
  ['127.0.0.0', 8],     // Loopback
  ['169.254.0.0', 16],  // Link-local & cloud metadata (169.254.169.254)
  ['172.16.0.0', 12],   // RFC 1918 private
  ['192.0.0.0', 24],    // IETF protocol assignments
  ['192.0.2.0', 24],    // TEST-NET-1
  ['192.88.99.0', 24],  // Deprecated 6to4 relay
  ['192.168.0.0', 16],  // RFC 1918 private
  ['198.18.0.0', 15],   // Benchmarking
  ['198.51.100.0', 24], // TEST-NET-2
  ['203.0.113.0', 24],  // TEST-NET-3
  ['224.0.0.0', 4],     // Multicast
  ['240.0.0.0', 4],     // Reserved / Broadcast
];

export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();

  if (net.isIPv4(normalized)) {
    return BLOCKED_IPV4_CIDRS.some(([base, prefix]) => isIpv4InCidr(normalized, base, prefix));
  }

  if (net.isIPv6(normalized)) {
    // Strip zone index if present (e.g. fe80::1%eth0)
    const clean = normalized.split('%')[0];
    if (clean === '::' || clean === '::1') {
      return true;
    }

    // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1 or ::ffff:7f00:1
    if (clean.startsWith('::ffff:')) {
      const suffix = clean.slice('::ffff:'.length);
      if (net.isIPv4(suffix)) {
        return isPrivateOrReservedIp(suffix);
      }
      const hexParts = suffix.split(':');
      if (hexParts.length === 2) {
        const hi = parseInt(hexParts[0], 16);
        const lo = parseInt(hexParts[1], 16);
        if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
          const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
          return isPrivateOrReservedIp(ipv4);
        }
      }
    }

    // fc00::/7 (Unique Local IPv6), fe80::/10 (Link-local), ff00::/8 (Multicast)
    const firstHextet = parseInt(clean.split(':')[0] || '0', 16);
    if ((firstHextet & 0xfe00) === 0xfc00) return true;
    if ((firstHextet & 0xffc0) === 0xfe80) return true;
    if ((firstHextet & 0xff00) === 0xff00) return true;

    return false;
  }

  return true;
}

export interface ValidatedTarget {
  url: URL;
  resolvedAddress: string;
  family: 4 | 6;
}

export async function validateEndpointUrl(rawUrl: string): Promise<ValidatedTarget> {
  const env = getEnv();
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new BadRequestError('Endpoint must be a valid HTTP or HTTPS URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BadRequestError('Only http:// and https:// endpoints are permitted');
  }

  if (parsed.username || parsed.password) {
    throw new BadRequestError('Endpoint URLs must not contain embedded credentials');
  }

  const rawHostname = parsed.hostname.toLowerCase();
  const hostname =
    rawHostname.startsWith('[') && rawHostname.endsWith(']')
      ? rawHostname.slice(1, -1)
      : rawHostname;
  if (!hostname) {
    throw new BadRequestError('Endpoint hostname is required');
  }

  const allowPrivate = env.ALLOW_PRIVATE_MONITORING_TARGETS;

  if (!allowPrivate) {
    if (
      BLOCKED_HOSTNAMES.has(hostname) ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal')
    ) {
      throw new BadRequestError('Localhost and internal hostnames are blocked by SSRF policy');
    }
  }

  const ipVersion = net.isIP(hostname);
  if (ipVersion !== 0) {
    if (!allowPrivate && isPrivateOrReservedIp(hostname)) {
      throw new BadRequestError('Private, loopback, and link-local IP addresses are blocked');
    }
    return {
      url: parsed,
      resolvedAddress: hostname,
      family: ipVersion === 6 ? 6 : 4,
    };
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(hostname, { all: true });
  } catch {
    throw new BadRequestError(`Unable to resolve hostname: ${hostname}`);
  }

  if (!records.length) {
    throw new BadRequestError(`No DNS records found for hostname: ${hostname}`);
  }

  if (!allowPrivate) {
    for (const record of records) {
      if (isPrivateOrReservedIp(record.address)) {
        throw new BadRequestError(
          `Endpoint resolves to a blocked private or reserved IP address (${record.address})`,
        );
      }
    }
  }

  const primary = records[0];
  return {
    url: parsed,
    resolvedAddress: primary.address,
    family: primary.family === 6 ? 6 : 4,
  };
}

export interface SafeHttpCheckResult {
  httpStatus: number;
  responseTimeMs: number;
  bytesRead: number;
}

const MAX_REDIRECTS = 3;

/**
 * Executes an HTTP/HTTPS GET health check against an SSRF-validated endpoint.
 * Pins the resolved IP address in the socket lookup to prevent DNS rebinding,
 * manually revalidates redirects, and enforces timeout and max-response-size limits.
 */
export async function executeSafeHealthCheck(
  rawUrl: string,
  timeoutMs: number,
  maxBytes: number,
): Promise<SafeHttpCheckResult> {
  const startTime = process.hrtime.bigint();
  let currentUrl = rawUrl;

  for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount++) {
    const validated = await validateEndpointUrl(currentUrl);
    const remainingMs = Math.max(
      200,
      timeoutMs - Math.floor(Number(process.hrtime.bigint() - startTime) / 1_000_000),
    );

    const response = await performPinnedRequest(validated, remainingMs, maxBytes);

    if (
      response.statusCode >= 300 &&
      response.statusCode < 400 &&
      response.locationHeader &&
      redirectCount < MAX_REDIRECTS
    ) {
      currentUrl = new URL(response.locationHeader, validated.url).toString();
      continue;
    }

    if (response.statusCode >= 300 && response.statusCode < 400 && response.locationHeader) {
      throw new Error(`Exceeded maximum redirect limit (${MAX_REDIRECTS})`);
    }

    const elapsedMs = Math.max(
      1,
      Math.round(Number(process.hrtime.bigint() - startTime) / 1_000_000),
    );
    return {
      httpStatus: response.statusCode,
      responseTimeMs: elapsedMs,
      bytesRead: response.bytesRead,
    };
  }

  throw new Error('Unexpected redirect loop during health check');
}

function performPinnedRequest(
  target: ValidatedTarget,
  timeoutMs: number,
  maxBytes: number,
): Promise<{ statusCode: number; locationHeader?: string; bytesRead: number }> {
  return new Promise((resolve, reject) => {
    const isHttps = target.url.protocol === 'https:';
    const transport = isHttps ? https : http;
    const port = target.url.port ? Number(target.url.port) : isHttps ? 443 : 80;

    let settled = false;
    let wallClockTimer: NodeJS.Timeout | null = null;
    const finish = (
      err?: Error,
      value?: { statusCode: number; locationHeader?: string; bytesRead: number },
    ) => {
      if (settled) return;
      settled = true;
      if (wallClockTimer) {
        clearTimeout(wallClockTimer);
        wallClockTimer = null;
      }
      if (err) reject(err);
      else if (value) resolve(value);
    };

    const cleanHost =
      target.url.hostname.startsWith('[') && target.url.hostname.endsWith(']')
        ? target.url.hostname.slice(1, -1)
        : target.url.hostname;

    const req = transport.request(
      {
        hostname: cleanHost,
        port,
        path: `${target.url.pathname}${target.url.search}`,
        method: 'GET',
        timeout: timeoutMs,
        ...(isHttps && net.isIP(cleanHost) === 0 ? { servername: cleanHost } : {}),
        headers: {
          'User-Agent': 'CloudPulse-HealthCheck/1.0',
          Accept: '*/*',
        },
        lookup: (_hostname, options, callback) => {
          const opts = options as { all?: boolean } | undefined;
          if (opts?.all) {
            (
              callback as unknown as (
                err: NodeJS.ErrnoException | null,
                addresses: Array<{ address: string; family: number }>,
              ) => void
            )(null, [{ address: target.resolvedAddress, family: target.family }]);
            return;
          }
          callback(null, target.resolvedAddress, target.family);
        },
      },
      (res) => {
        let bytesRead = 0;

        res.on('data', (chunk: Buffer) => {
          bytesRead += chunk.length;
          if (bytesRead > maxBytes) {
            res.destroy();
            req.destroy();
            finish(new Error(`Response exceeded maximum allowed size (${maxBytes} bytes)`));
          }
        });

        res.on('end', () => {
          const loc = Array.isArray(res.headers.location)
            ? res.headers.location[0]
            : res.headers.location;
          finish(undefined, {
            statusCode: res.statusCode ?? 0,
            locationHeader: loc,
            bytesRead,
          });
        });

        res.on('error', (err) => finish(err));
      },
    );

    wallClockTimer = setTimeout(() => {
      req.destroy();
      finish(new Error(`Health check timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    req.on('timeout', () => {
      req.destroy();
      finish(new Error(`Health check timed out after ${timeoutMs}ms`));
    });

    req.on('error', (err) => {
      finish(err);
    });

    req.end();
  });
}
