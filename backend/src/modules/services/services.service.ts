import {
  IncidentStatus,
  NotificationType,
  Prisma,
  Service,
  ServiceCategory,
  ServiceStatus,
  Severity,
} from '@prisma/client';
import { getEnv } from '../../config/env';
import { prisma } from '../../config/prisma';
import {
  serviceCheckDurationSeconds,
  serviceHealthStatusGauge,
} from '../../monitoring/metrics';
import { emitMonitoringEvent } from '../../sockets/socketServer';
import { ConflictError, NotFoundError } from '../../utils/errors';
import { executeSafeHealthCheck, validateEndpointUrl } from '../../utils/ssrf';
import { evaluateServiceAlerts } from '../alerts/alerts.service';
import { recordAuditLog } from '../audit/audit.service';
import { notifyActiveUsers } from '../notifications/notifications.service';

function statusToMetricValue(status: ServiceStatus): number {
  switch (status) {
    case ServiceStatus.HEALTHY:
      return 1;
    case ServiceStatus.DEGRADED:
      return 0.5;
    case ServiceStatus.DOWN:
      return 0;
    case ServiceStatus.UNKNOWN:
    default:
      return -1;
  }
}

export async function calculateServiceAvailability(
  serviceId: string,
  sinceHours = 24,
): Promise<{ availabilityPercent: number | null; totalChecks: number; successfulChecks: number }> {
  const since = new Date(Date.now() - sinceHours * 3600 * 1000);
  const [totalChecks, healthyOrDegraded] = await Promise.all([
    prisma.healthCheck.count({
      where: { serviceId, checkedAt: { gte: since } },
    }),
    prisma.healthCheck.count({
      where: {
        serviceId,
        checkedAt: { gte: since },
        status: { in: [ServiceStatus.HEALTHY, ServiceStatus.DEGRADED] },
      },
    }),
  ]);

  if (totalChecks === 0) {
    return { availabilityPercent: null, totalChecks: 0, successfulChecks: 0 };
  }

  return {
    availabilityPercent: Number(((healthyOrDegraded / totalChecks) * 100).toFixed(2)),
    totalChecks,
    successfulChecks: healthyOrDegraded,
  };
}

export async function calculateBulkServiceAvailability(
  serviceIds: string[],
  sinceHours = 24,
): Promise<Map<string, number | null>> {
  const result = new Map<string, number | null>();
  if (serviceIds.length === 0) return result;

  const since = new Date(Date.now() - sinceHours * 3600 * 1000);
  const grouped = await prisma.healthCheck.groupBy({
    by: ['serviceId', 'status'],
    where: {
      serviceId: { in: serviceIds },
      checkedAt: { gte: since },
    },
    _count: { _all: true },
  });

  const statsMap = new Map<string, { total: number; ok: number }>();
  for (const row of grouped) {
    const entry = statsMap.get(row.serviceId) ?? { total: 0, ok: 0 };
    entry.total += row._count._all;
    if (row.status === ServiceStatus.HEALTHY || row.status === ServiceStatus.DEGRADED) {
      entry.ok += row._count._all;
    }
    statsMap.set(row.serviceId, entry);
  }

  for (const id of serviceIds) {
    const stat = statsMap.get(id);
    result.set(
      id,
      stat && stat.total > 0 ? Number(((stat.ok / stat.total) * 100).toFixed(2)) : null,
    );
  }

  return result;
}

export async function runHealthCheckForService(service: Service) {
  const env = getEnv();
  let status: ServiceStatus = ServiceStatus.HEALTHY;
  let httpStatus: number | null = null;
  let responseTimeMs: number | null = null;
  let errorMessage: string | null = null;

  try {
    const result = await executeSafeHealthCheck(
      service.endpoint,
      service.timeoutMs,
      env.HEALTH_CHECK_MAX_RESPONSE_BYTES,
    );
    httpStatus = result.httpStatus;
    responseTimeMs = result.responseTimeMs;

    if (result.httpStatus >= 500) {
      status = ServiceStatus.DOWN;
      errorMessage = `Upstream returned HTTP ${result.httpStatus}`;
    } else if (result.httpStatus !== service.expectedStatus) {
      status = ServiceStatus.DEGRADED;
      errorMessage = `Expected HTTP ${service.expectedStatus}, received ${result.httpStatus}`;
    } else if (result.responseTimeMs > Math.floor(service.timeoutMs * 0.8)) {
      status = ServiceStatus.DEGRADED;
      errorMessage = `High response latency (${result.responseTimeMs}ms)`;
    } else {
      status = ServiceStatus.HEALTHY;
    }
  } catch (err) {
    status = ServiceStatus.DOWN;
    errorMessage = err instanceof Error ? err.message.slice(0, 480) : 'Health check failed';
  }

  const checkedAt = new Date();
  const consecutiveFailures =
    status === ServiceStatus.DOWN ? service.consecutiveFailures + 1 : 0;

  const [checkRecord, updatedService] = await prisma.$transaction([
    prisma.healthCheck.create({
      data: {
        serviceId: service.id,
        status,
        httpStatus,
        responseTimeMs,
        errorMessage,
        checkedAt,
      },
    }),
    prisma.service.update({
      where: { id: service.id },
      data: {
        currentStatus: status,
        lastCheckedAt: checkedAt,
        lastResponseTimeMs: responseTimeMs,
        consecutiveFailures,
      },
    }),
  ]);

  serviceHealthStatusGauge.set(
    {
      service_id: service.id,
      service_name: service.name,
      category: service.category,
    },
    statusToMetricValue(status),
  );

  if (responseTimeMs !== null) {
    serviceCheckDurationSeconds.observe(
      {
        service_id: service.id,
        service_name: service.name,
        status,
      },
      responseTimeMs / 1000,
    );
  }

  if (service.currentStatus !== status) {
    emitMonitoringEvent('service:status_changed', {
      serviceId: service.id,
      serviceName: service.name,
      previousStatus: service.currentStatus,
      currentStatus: status,
      responseTimeMs,
      httpStatus,
      checkedAt,
    });

    await recordAuditLog({
      action: 'SERVICE_STATUS_CHANGED',
      entityType: 'SERVICE',
      entityId: service.id,
      details: {
        serviceName: service.name,
        previousStatus: service.currentStatus,
        newStatus: status,
        httpStatus,
        responseTimeMs,
        errorMessage,
      },
    });

    if (service.currentStatus === ServiceStatus.DOWN && status === ServiceStatus.HEALTHY) {
      await notifyActiveUsers({
        type: NotificationType.SERVICE_RECOVERED,
        title: `${service.name} recovered`,
        message: `Service "${service.name}" is back to HEALTHY (${responseTimeMs ?? 0}ms).`,
        severity: Severity.INFO,
        relatedEntityType: 'SERVICE',
        relatedEntityId: service.id,
      });
    }
  } else {
    emitMonitoringEvent('monitoring:health_check', {
      serviceId: service.id,
      serviceName: service.name,
      status,
      responseTimeMs,
      httpStatus,
      checkedAt,
    });
  }

  await evaluateServiceAlerts({
    serviceId: service.id,
    serviceName: service.name,
    isDown: status === ServiceStatus.DOWN,
    responseTimeMs,
  });

  return { check: checkRecord, service: updatedService };
}

export async function listServices(params: {
  page: number;
  limit: number;
  category?: ServiceCategory;
  status?: ServiceStatus;
  isEnabled?: boolean;
  search?: string;
  sortBy: 'name' | 'createdAt' | 'lastCheckedAt' | 'lastResponseTimeMs';
  sortOrder: 'asc' | 'desc';
}) {
  const where: Prisma.ServiceWhereInput = {};
  if (params.category) where.category = params.category;
  if (params.status) where.currentStatus = params.status;
  if (params.isEnabled !== undefined) where.isEnabled = params.isEnabled;
  if (params.search) {
    where.OR = [
      { name: { contains: params.search } },
      { endpoint: { contains: params.search } },
      { description: { contains: params.search } },
    ];
  }

  const skip = (params.page - 1) * params.limit;
  const [services, total] = await Promise.all([
    prisma.service.findMany({
      where,
      skip,
      take: params.limit,
      orderBy: { [params.sortBy]: params.sortOrder },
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
    prisma.service.count({ where }),
  ]);

  const availabilityMap = await calculateBulkServiceAvailability(
    services.map((s) => s.id),
    24,
  );

  const enriched = services.map((svc) => {
    const { _count, ...rest } = svc;
    return {
      ...rest,
      availability24hPercent: availabilityMap.get(svc.id) ?? null,
      openIncidentsCount: _count.incidents,
    };
  });

  return {
    items: enriched,
    pagination: {
      page: params.page,
      limit: params.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.limit)),
    },
  };
}

export async function getServiceById(id: string) {
  const service = await prisma.service.findUnique({
    where: { id },
    include: {
      healthChecks: {
        orderBy: { checkedAt: 'desc' },
        take: 30,
      },
      alerts: {
        orderBy: { triggeredAt: 'desc' },
        take: 10,
      },
      incidents: {
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: {
          assignedTo: { select: { id: true, name: true, email: true } },
        },
      },
    },
  });

  if (!service) {
    throw new NotFoundError('Service not found');
  }

  const [avail24h, avail7d] = await Promise.all([
    calculateServiceAvailability(id, 24),
    calculateServiceAvailability(id, 24 * 7),
  ]);

  return {
    ...service,
    availability24hPercent: avail24h.availabilityPercent,
    availability7dPercent: avail7d.availabilityPercent,
  };
}

export async function createService(
  input: {
    name: string;
    description?: string;
    category: ServiceCategory;
    endpoint: string;
    intervalSec: number;
    timeoutMs: number;
    expectedStatus: number;
    isEnabled: boolean;
  },
  actor: { id: string; email: string; ipAddress?: string },
) {
  const existing = await prisma.service.findUnique({ where: { name: input.name } });
  if (existing) {
    throw new ConflictError('A service with this name already exists');
  }

  // Enforce SSRF validation before saving
  await validateEndpointUrl(input.endpoint);

  const service = await prisma.service.create({
    data: {
      name: input.name,
      description: input.description ?? null,
      category: input.category,
      endpoint: input.endpoint,
      intervalSec: input.intervalSec,
      timeoutMs: input.timeoutMs,
      expectedStatus: input.expectedStatus,
      isEnabled: input.isEnabled,
      currentStatus: ServiceStatus.UNKNOWN,
      createdById: actor.id,
    },
  });

  serviceHealthStatusGauge.set(
    {
      service_id: service.id,
      service_name: service.name,
      category: service.category,
    },
    statusToMetricValue(service.currentStatus),
  );

  await recordAuditLog({
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'SERVICE_CREATED',
    entityType: 'SERVICE',
    entityId: service.id,
    details: { name: service.name, category: service.category, endpoint: service.endpoint },
    ipAddress: actor.ipAddress,
  });

  emitMonitoringEvent('service:created', service);

  if (service.isEnabled) {
    // Run initial health check immediately so the UI shows real status right away
    const checkResult = await runHealthCheckForService(service);
    return checkResult.service;
  }

  return service;
}

export async function updateService(
  id: string,
  input: Partial<{
    name: string;
    description?: string;
    category: ServiceCategory;
    endpoint: string;
    intervalSec: number;
    timeoutMs: number;
    expectedStatus: number;
    isEnabled: boolean;
  }>,
  actor: { id: string; email: string; ipAddress?: string },
) {
  const existing = await prisma.service.findUnique({ where: { id } });
  if (!existing) {
    throw new NotFoundError('Service not found');
  }

  if (input.name && input.name !== existing.name) {
    const duplicate = await prisma.service.findUnique({ where: { name: input.name } });
    if (duplicate) {
      throw new ConflictError('A service with this name already exists');
    }
  }

  if (input.endpoint !== undefined) {
    await validateEndpointUrl(input.endpoint);
  }

  const updated = await prisma.service.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.endpoint !== undefined ? { endpoint: input.endpoint } : {}),
      ...(input.intervalSec !== undefined ? { intervalSec: input.intervalSec } : {}),
      ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
      ...(input.expectedStatus !== undefined ? { expectedStatus: input.expectedStatus } : {}),
      ...(input.isEnabled !== undefined ? { isEnabled: input.isEnabled } : {}),
    },
  });

  await recordAuditLog({
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'SERVICE_UPDATED',
    entityType: 'SERVICE',
    entityId: updated.id,
    details: { updatedFields: Object.keys(input) },
    ipAddress: actor.ipAddress,
  });

  emitMonitoringEvent('service:updated', updated);
  return updated;
}

export async function deleteService(
  id: string,
  actor: { id: string; email: string; ipAddress?: string },
) {
  const existing = await prisma.service.findUnique({ where: { id } });
  if (!existing) {
    throw new NotFoundError('Service not found');
  }

  await prisma.service.delete({ where: { id } });

  serviceHealthStatusGauge.remove({
    service_id: existing.id,
    service_name: existing.name,
    category: existing.category,
  });

  await recordAuditLog({
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'SERVICE_DELETED',
    entityType: 'SERVICE',
    entityId: id,
    details: { name: existing.name, endpoint: existing.endpoint },
    ipAddress: actor.ipAddress,
  });

  emitMonitoringEvent('service:deleted', { id });
}

export async function triggerImmediateCheck(
  id: string,
  actor: { id: string; email: string; ipAddress?: string },
) {
  const service = await prisma.service.findUnique({ where: { id } });
  if (!service) {
    throw new NotFoundError('Service not found');
  }

  const result = await runHealthCheckForService(service);

  await recordAuditLog({
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'SERVICE_MANUAL_CHECK',
    entityType: 'SERVICE',
    entityId: service.id,
    details: {
      status: result.check.status,
      httpStatus: result.check.httpStatus,
      responseTimeMs: result.check.responseTimeMs,
    },
    ipAddress: actor.ipAddress,
  });

  return result;
}
