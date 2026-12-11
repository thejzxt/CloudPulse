import { AlertStatus, IncidentStatus, MetricSource, ServiceStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import {
  fetchContainerMetrics,
  fetchPrometheusSummary,
} from '../../monitoring/externalCollectors';
import { collectLiveProcessMetrics } from '../../monitoring/metrics';
import { NotFoundError } from '../../utils/errors';
import {
  calculateBulkServiceAvailability,
  calculateServiceAvailability,
} from '../services/services.service';

export function getRangeStartDate(range: '1h' | '6h' | '24h' | '7d'): Date {
  const hoursMap = {
    '1h': 1,
    '6h': 6,
    '24h': 24,
    '7d': 24 * 7,
  };
  return new Date(Date.now() - hoursMap[range] * 3600 * 1000);
}

export async function getMonitoringOverview() {
  const [
    services,
    activeAlertsCount,
    openIncidentsCount,
    recentAlerts,
    recentIncidents,
    recentActivity,
    recentChecks,
    processMetrics,
    prometheusSummary,
    containerMetrics,
  ] = await Promise.all([
    prisma.service.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        _count: {
          select: {
            incidents: {
              where: { status: { in: [IncidentStatus.OPEN, IncidentStatus.INVESTIGATING] } },
            },
          },
        },
      },
    }),
    prisma.alert.count({
      where: { status: { in: [AlertStatus.ACTIVE, AlertStatus.ACKNOWLEDGED] } },
    }),
    prisma.incident.count({
      where: { status: { in: [IncidentStatus.OPEN, IncidentStatus.INVESTIGATING] } },
    }),
    prisma.alert.findMany({
      orderBy: { triggeredAt: 'desc' },
      take: 6,
      include: {
        service: { select: { id: true, name: true } },
      },
    }),
    prisma.incident.findMany({
      orderBy: { createdAt: 'desc' },
      take: 6,
      include: {
        service: { select: { id: true, name: true } },
        assignedTo: { select: { id: true, name: true, email: true } },
      },
    }),
    prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 15,
    }),
    prisma.healthCheck.findMany({
      where: { checkedAt: { gte: getRangeStartDate('24h') } },
      orderBy: { checkedAt: 'desc' },
      select: {
        status: true,
        responseTimeMs: true,
        checkedAt: true,
      },
      take: 1000,
    }),
    collectLiveProcessMetrics(),
    fetchPrometheusSummary(),
    fetchContainerMetrics(),
  ]);

  const availabilityMap = await calculateBulkServiceAvailability(
    services.map((s) => s.id),
    24,
  );

  const enrichedServices = services.map((svc) => {
    const { _count, ...rest } = svc;
    return {
      ...rest,
      availability24hPercent: availabilityMap.get(svc.id) ?? null,
      openIncidentsCount: _count.incidents,
    };
  });

  // Group health checks chronologically into hourly buckets for the availability history chart
  const orderedChecks = [...recentChecks].reverse();
  const bucketMap = new Map<
    string,
    { timestamp: string; total: number; healthy: number; latencySum: number; latencyCount: number }
  >();
  for (const check of orderedChecks) {
    const hourKey = `${check.checkedAt.toISOString().slice(0, 13)}:00:00.000Z`;
    const bucket = bucketMap.get(hourKey) ?? {
      timestamp: hourKey,
      total: 0,
      healthy: 0,
      latencySum: 0,
      latencyCount: 0,
    };
    bucket.total += 1;
    if (check.status === ServiceStatus.HEALTHY || check.status === ServiceStatus.DEGRADED) {
      bucket.healthy += 1;
    }
    if (check.responseTimeMs !== null) {
      bucket.latencySum += check.responseTimeMs;
      bucket.latencyCount += 1;
    }
    bucketMap.set(hourKey, bucket);
  }

  const availabilityHistory = Array.from(bucketMap.values()).map((b) => ({
    timestamp: b.timestamp,
    availabilityPercent: Number(((b.healthy / b.total) * 100).toFixed(2)),
    avgResponseTimeMs:
      b.latencyCount > 0 ? Number((b.latencySum / b.latencyCount).toFixed(1)) : null,
    checksCount: b.total,
  }));

  return {
    summary: {
      totalServices: services.length,
      healthyServices: services.filter((s) => s.currentStatus === ServiceStatus.HEALTHY).length,
      degradedServices: services.filter((s) => s.currentStatus === ServiceStatus.DEGRADED).length,
      downServices: services.filter((s) => s.currentStatus === ServiceStatus.DOWN).length,
      unknownServices: services.filter((s) => s.currentStatus === ServiceStatus.UNKNOWN).length,
      activeAlerts: activeAlertsCount,
      openIncidents: openIncidentsCount,
    },
    infrastructure: {
      process: processMetrics,
      prometheus: prometheusSummary,
      containers: containerMetrics,
    },
    services: enrichedServices,
    availabilityHistory,
    recentAlerts,
    recentIncidents,
    recentActivity,
  };
}

export async function getInfrastructureMetrics(range: '1h' | '6h' | '24h' | '7d') {
  const since = getRangeStartDate(range);

  const [snapshots, processMetrics, prometheusSummary, containerMetrics] = await Promise.all([
    prisma.metricSnapshot.findMany({
      where: {
        collectedAt: { gte: since },
        source: MetricSource.BACKEND_PROCESS,
      },
      orderBy: { collectedAt: 'desc' },
      take: 500,
    }),
    collectLiveProcessMetrics(),
    fetchPrometheusSummary(),
    fetchContainerMetrics(),
  ]);

  return {
    range,
    live: {
      process: processMetrics,
      prometheus: prometheusSummary,
      containers: containerMetrics,
    },
    series: [...snapshots].reverse(),
  };
}

export async function getMonitoringSubsystemHealth(schedulerRunning: boolean) {
  let dbConnected = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbConnected = true;
  } catch {
    dbConnected = false;
  }

  const [prometheus, containers] = await Promise.all([
    fetchPrometheusSummary(),
    fetchContainerMetrics(),
  ]);

  return {
    status: dbConnected && schedulerRunning ? 'healthy' : 'degraded',
    database: dbConnected ? 'connected' : 'disconnected',
    schedulerRunning,
    prometheus,
    cadvisor: {
      available: containers.available,
      containerCount: containers.containers.length,
      reason: containers.reason,
    },
    checkedAt: new Date().toISOString(),
  };
}

export async function getServiceMonitoringHistory(
  serviceId: string,
  params: { page: number; limit: number; range: '1h' | '6h' | '24h' | '7d' },
) {
  const service = await prisma.service.findUnique({ where: { id: serviceId } });
  if (!service) {
    throw new NotFoundError('Service not found');
  }

  const since = getRangeStartDate(params.range);
  const skip = (params.page - 1) * params.limit;

  const [checks, total, availability] = await Promise.all([
    prisma.healthCheck.findMany({
      where: { serviceId, checkedAt: { gte: since } },
      orderBy: { checkedAt: 'desc' },
      skip,
      take: params.limit,
    }),
    prisma.healthCheck.count({
      where: { serviceId, checkedAt: { gte: since } },
    }),
    calculateServiceAvailability(serviceId, params.range === '7d' ? 24 * 7 : 24),
  ]);

  return {
    service,
    availability,
    checks,
    pagination: {
      page: params.page,
      limit: params.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.limit)),
    },
  };
}
