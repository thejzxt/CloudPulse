import { NextFunction, Request, Response } from 'express';
import os from 'node:os';
import client from 'prom-client';

export const metricsRegistry = new client.Registry();

metricsRegistry.setDefaultLabels({
  app: 'cloudpulse-backend',
});

client.collectDefaultMetrics({
  register: metricsRegistry,
  prefix: 'cloudpulse_',
});

export const httpRequestsTotal = new client.Counter({
  name: 'cloudpulse_http_requests_total',
  help: 'Total number of HTTP requests handled by the CloudPulse API',
  labelNames: ['method', 'route', 'status_code'] as const,
  registers: [metricsRegistry],
});

export const httpErrorsTotal = new client.Counter({
  name: 'cloudpulse_http_errors_total',
  help: 'Total number of HTTP 5xx server error responses',
  labelNames: ['method', 'route', 'status_code'] as const,
  registers: [metricsRegistry],
});

export const httpRequestDurationSeconds = new client.Histogram({
  name: 'cloudpulse_http_request_duration_seconds',
  help: 'HTTP request latency in seconds',
  labelNames: ['method', 'route', 'status_code'] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [metricsRegistry],
});

export const httpActiveRequests = new client.Gauge({
  name: 'cloudpulse_http_active_requests',
  help: 'Number of currently in-flight HTTP requests',
  registers: [metricsRegistry],
});

export const serviceHealthStatusGauge = new client.Gauge({
  name: 'cloudpulse_service_health_status',
  help: 'Monitored service status (1=HEALTHY, 0.5=DEGRADED, 0=DOWN, -1=UNKNOWN)',
  labelNames: ['service_id', 'service_name', 'category'] as const,
  registers: [metricsRegistry],
});

export const serviceCheckDurationSeconds = new client.Histogram({
  name: 'cloudpulse_service_health_check_duration_seconds',
  help: 'Duration of external service health checks in seconds',
  labelNames: ['service_id', 'service_name', 'status'] as const,
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [metricsRegistry],
});

export const activeAlertsGauge = new client.Gauge({
  name: 'cloudpulse_active_alerts',
  help: 'Current number of active alerts by severity',
  labelNames: ['severity'] as const,
  registers: [metricsRegistry],
});

// Sliding window in-memory request telemetry derived from real Express requests
interface RequestSample {
  timestamp: number;
  durationMs: number;
  isError: boolean;
}

const WINDOW_MS = 60_000;
const recentRequests: RequestSample[] = [];
let prevCpuUsage = process.cpuUsage();
let prevCpuTime = process.hrtime.bigint();
let lastCpuPercent = 0;

function pruneOldSamples(now: number) {
  const cutoff = now - WINDOW_MS;
  while (recentRequests.length > 0 && recentRequests[0].timestamp < cutoff) {
    recentRequests.shift();
  }
}

export function httpMetricsMiddleware(req: Request, res: Response, next: NextFunction) {
  if (req.path === '/metrics') {
    next();
    return;
  }

  const start = process.hrtime.bigint();
  httpActiveRequests.inc();

  res.on('finish', () => {
    httpActiveRequests.dec();
    const durationNs = Number(process.hrtime.bigint() - start);
    const durationSec = durationNs / 1_000_000_000;
    const durationMs = durationNs / 1_000_000;

    const routePath =
      req.route && typeof req.route.path === 'string'
        ? `${req.baseUrl}${req.route.path}`
        : 'unmatched';
    const statusCode = String(res.statusCode);
    const labels = {
      method: req.method,
      route: routePath,
      status_code: statusCode,
    };

    httpRequestsTotal.inc(labels);
    httpRequestDurationSeconds.observe(labels, durationSec);

    const isServerError = res.statusCode >= 500;
    if (isServerError) {
      httpErrorsTotal.inc(labels);
    }

    const now = Date.now();
    recentRequests.push({
      timestamp: now,
      durationMs,
      isError: isServerError,
    });
    pruneOldSamples(now);
  });

  next();
}

export interface LiveProcessMetrics {
  cpuPercent: number;
  memoryPercent: number;
  memoryUsedMb: number;
  memoryTotalMb: number;
  heapUsedMb: number;
  avgResponseTimeMs: number;
  requestRatePerMin: number;
  errorRatePercent: number;
  activeRequests: number;
}

export async function collectLiveProcessMetrics(): Promise<LiveProcessMetrics> {
  const nowHr = process.hrtime.bigint();
  const elapsedMicros = Number(nowHr - prevCpuTime) / 1000;
  const cpuCores = Math.max(1, os.cpus().length);

  // Use at least a 1-second sampling interval so concurrent API calls do not distort CPU %
  if (elapsedMicros >= 1_000_000) {
    const currentCpu = process.cpuUsage();
    const userDiff = currentCpu.user - prevCpuUsage.user;
    const sysDiff = currentCpu.system - prevCpuUsage.system;
    prevCpuUsage = currentCpu;
    prevCpuTime = nowHr;
    lastCpuPercent = Math.min(
      100,
      Number((((userDiff + sysDiff) / elapsedMicros / cpuCores) * 100).toFixed(2)),
    );
  }
  const cpuPercent = lastCpuPercent;

  const mem = process.memoryUsage();
  const totalSysBytes = os.totalmem();
  const memoryUsedMb = Number((mem.rss / (1024 * 1024)).toFixed(2));
  const memoryTotalMb = Number((totalSysBytes / (1024 * 1024)).toFixed(2));
  const memoryPercent = Number(((mem.rss / totalSysBytes) * 100).toFixed(2));
  const heapUsedMb = Number((mem.heapUsed / (1024 * 1024)).toFixed(2));

  const now = Date.now();
  pruneOldSamples(now);
  const count = recentRequests.length;
  const avgResponseTimeMs =
    count > 0
      ? Number(
          (recentRequests.reduce((sum, r) => sum + r.durationMs, 0) / count).toFixed(2),
        )
      : 0;
  const errorCount = recentRequests.filter((r) => r.isError).length;
  const errorRatePercent = count > 0 ? Number(((errorCount / count) * 100).toFixed(2)) : 0;

  const activeMetric = await httpActiveRequests.get();
  const activeRequests = activeMetric.values[0]?.value ?? 0;

  return {
    cpuPercent,
    memoryPercent,
    memoryUsedMb,
    memoryTotalMb,
    heapUsedMb,
    avgResponseTimeMs,
    requestRatePerMin: count,
    errorRatePercent,
    activeRequests,
  };
}
