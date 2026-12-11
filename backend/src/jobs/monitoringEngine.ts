import { MetricSource } from '@prisma/client';
import { getEnv } from '../config/env';
import { prisma } from '../config/prisma';
import { evaluateSystemMetricAlerts, refreshActiveAlertGauges } from '../modules/alerts/alerts.service';
import { runHealthCheckForService } from '../modules/services/services.service';
import { getPlatformSettings } from '../modules/settings/settings.routes';
import { fetchContainerMetrics } from '../monitoring/externalCollectors';
import { collectLiveProcessMetrics } from '../monitoring/metrics';
import { emitMonitoringEvent } from '../sockets/socketServer';
import { logger } from '../utils/logger';

let healthCheckTimer: NodeJS.Timeout | null = null;
let metricsSnapshotTimer: NodeJS.Timeout | null = null;
let retentionTimer: NodeJS.Timeout | null = null;
let schedulerActive = false;

const inFlightServices = new Set<string>();

export function isSchedulerRunning(): boolean {
  return schedulerActive;
}

export async function runDueHealthChecks(): Promise<void> {
  const services = await prisma.service.findMany({
    where: { isEnabled: true },
  });

  const nowMs = Date.now();
  const dueServices = services.filter((svc) => {
    if (inFlightServices.has(svc.id)) return false;
    if (!svc.lastCheckedAt) return true;
    return nowMs - svc.lastCheckedAt.getTime() >= svc.intervalSec * 1000;
  });

  await Promise.all(
    dueServices.map(async (svc) => {
      inFlightServices.add(svc.id);
      try {
        await runHealthCheckForService(svc);
      } catch (err) {
        logger.error({ err, serviceId: svc.id }, 'Scheduled health check failed unexpectedly');
      } finally {
        inFlightServices.delete(svc.id);
      }
    }),
  );
}

export async function collectAndPersistMetricsSnapshot(): Promise<void> {
  const [proc, containers] = await Promise.all([
    collectLiveProcessMetrics(),
    fetchContainerMetrics(),
  ]);

  const snapshot = await prisma.metricSnapshot.create({
    data: {
      source: MetricSource.BACKEND_PROCESS,
      cpuPercent: proc.cpuPercent,
      memoryPercent: proc.memoryPercent,
      memoryUsedMb: proc.memoryUsedMb,
      memoryTotalMb: proc.memoryTotalMb,
      avgResponseTimeMs: proc.avgResponseTimeMs,
      requestRatePerMin: proc.requestRatePerMin,
      errorRatePercent: proc.errorRatePercent,
      activeRequests: proc.activeRequests,
      containerCpuPercent: containers.available ? containers.aggregateCpuPercent : null,
      containerMemoryPercent: containers.available ? containers.aggregateMemoryPercent : null,
      containerNetworkRxBytes: containers.available ? containers.aggregateNetworkRxBytes : null,
      containerNetworkTxBytes: containers.available ? containers.aggregateNetworkTxBytes : null,
    },
  });

  emitMonitoringEvent('monitoring:metrics', {
    snapshot,
    process: proc,
    containers,
  });

  await evaluateSystemMetricAlerts({
    cpuPercent: proc.cpuPercent,
    memoryPercent: proc.memoryPercent,
    errorRatePercent: proc.errorRatePercent,
  });
}

export async function pruneHistoricalMonitoringData(): Promise<void> {
  const env = getEnv();
  let metricsDays = env.METRICS_RETENTION_DAYS;
  let healthDays = env.HEALTH_CHECK_RETENTION_DAYS;

  try {
    const settings = await getPlatformSettings();
    metricsDays = settings.metricsRetentionDays;
    healthDays = settings.healthCheckRetentionDays;
  } catch {
    // Fall back to environment defaults if DB settings query fails
  }

  const metricsCutoff = new Date(Date.now() - metricsDays * 86_400_000);
  const healthCutoff = new Date(Date.now() - healthDays * 86_400_000);

  const [deletedSnapshots, deletedChecks] = await Promise.all([
    prisma.metricSnapshot.deleteMany({
      where: { collectedAt: { lt: metricsCutoff } },
    }),
    prisma.healthCheck.deleteMany({
      where: { checkedAt: { lt: healthCutoff } },
    }),
  ]);

  if (deletedSnapshots.count > 0 || deletedChecks.count > 0) {
    logger.info(
      {
        deletedSnapshots: deletedSnapshots.count,
        deletedChecks: deletedChecks.count,
      },
      'Pruned expired monitoring history records',
    );
  }
}

export function startMonitoringEngine(): void {
  if (schedulerActive) return;
  schedulerActive = true;

  // Initialize active alert Prometheus gauges on startup
  void refreshActiveAlertGauges().catch((err) =>
    logger.error({ err }, 'Failed to initialize alert gauges'),
  );

  // Collect initial snapshot right away so infrastructure charts begin populating with real data
  void collectAndPersistMetricsSnapshot().catch((err) =>
    logger.error({ err }, 'Initial metric snapshot collection failed'),
  );

  healthCheckTimer = setInterval(() => {
    void runDueHealthChecks().catch((err) =>
      logger.error({ err }, 'Monitoring health check tick failed'),
    );
  }, 5000);

  metricsSnapshotTimer = setInterval(() => {
    void collectAndPersistMetricsSnapshot().catch((err) =>
      logger.error({ err }, 'Metrics snapshot tick failed'),
    );
  }, 30_000);

  retentionTimer = setInterval(() => {
    void pruneHistoricalMonitoringData().catch((err) =>
      logger.error({ err }, 'Retention cleanup tick failed'),
    );
  }, 3_600_000);

  logger.info('CloudPulse monitoring scheduler started');
}

export function stopMonitoringEngine(): void {
  if (healthCheckTimer) {
    clearInterval(healthCheckTimer);
    healthCheckTimer = null;
  }
  if (metricsSnapshotTimer) {
    clearInterval(metricsSnapshotTimer);
    metricsSnapshotTimer = null;
  }
  if (retentionTimer) {
    clearInterval(retentionTimer);
    retentionTimer = null;
  }
  schedulerActive = false;
  logger.info('CloudPulse monitoring scheduler stopped');
}
