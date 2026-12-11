import {
  AlertMetricType,
  AlertRule,
  AlertStatus,
  ComparisonOperator,
  NotificationType,
  Prisma,
  Severity,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { activeAlertsGauge } from '../../monitoring/metrics';
import { emitMonitoringEvent } from '../../sockets/socketServer';
import { BadRequestError, NotFoundError } from '../../utils/errors';
import { recordAuditLog } from '../audit/audit.service';
import { notifyActiveUsers } from '../notifications/notifications.service';

export function evaluateComparison(
  value: number,
  operator: ComparisonOperator,
  threshold: number,
): boolean {
  switch (operator) {
    case ComparisonOperator.GT:
      return value > threshold;
    case ComparisonOperator.GTE:
      return value >= threshold;
    case ComparisonOperator.LT:
      return value < threshold;
    case ComparisonOperator.LTE:
      return value <= threshold;
    case ComparisonOperator.EQ:
      return value === threshold;
  }
}

export function formatOperatorSymbol(operator: ComparisonOperator): string {
  switch (operator) {
    case ComparisonOperator.GT:
      return '>';
    case ComparisonOperator.GTE:
      return '>=';
    case ComparisonOperator.LT:
      return '<';
    case ComparisonOperator.LTE:
      return '<=';
    case ComparisonOperator.EQ:
      return '==';
  }
}

export async function refreshActiveAlertGauges(): Promise<void> {
  const counts = await prisma.alert.groupBy({
    by: ['severity'],
    where: { status: { in: [AlertStatus.ACTIVE, AlertStatus.ACKNOWLEDGED] } },
    _count: { _all: true },
  });

  const map = new Map(counts.map((c) => [c.severity, c._count._all]));
  activeAlertsGauge.set({ severity: Severity.CRITICAL }, map.get(Severity.CRITICAL) ?? 0);
  activeAlertsGauge.set({ severity: Severity.WARNING }, map.get(Severity.WARNING) ?? 0);
  activeAlertsGauge.set({ severity: Severity.INFO }, map.get(Severity.INFO) ?? 0);
}

async function triggerAlertFromRule(params: {
  rule: AlertRule;
  serviceId: string | null;
  serviceName?: string;
  observedValue: number;
  title: string;
  description: string;
  conditionSummary: string;
}) {
  const fingerprint = `${params.rule.id}:${params.serviceId ?? 'global'}`;

  // Suppress duplicate active or acknowledged alerts
  const existingOpen = await prisma.alert.findFirst({
    where: {
      fingerprint,
      status: { in: [AlertStatus.ACTIVE, AlertStatus.ACKNOWLEDGED] },
    },
  });
  if (existingOpen) {
    return null;
  }

  // Suppress re-triggering during rule cooldown window after resolution
  if (params.rule.cooldownSec > 0) {
    const cooldownCutoff = new Date(Date.now() - params.rule.cooldownSec * 1000);
    const recentlyResolved = await prisma.alert.findFirst({
      where: {
        fingerprint,
        status: AlertStatus.RESOLVED,
        resolvedAt: { gte: cooldownCutoff },
      },
    });
    if (recentlyResolved) {
      return null;
    }
  }

  const alert = await prisma.alert.create({
    data: {
      ruleId: params.rule.id,
      serviceId: params.serviceId,
      title: params.title,
      description: params.description,
      severity: params.rule.severity,
      status: AlertStatus.ACTIVE,
      conditionSummary: params.conditionSummary,
      fingerprint,
      triggeredValue: params.observedValue,
    },
    include: {
      service: { select: { id: true, name: true, category: true } },
      rule: { select: { id: true, name: true, metricType: true } },
    },
  });

  await refreshActiveAlertGauges();

  emitMonitoringEvent('alert:created', alert);

  await notifyActiveUsers({
    type:
      params.rule.metricType === AlertMetricType.SERVICE_DOWN
        ? NotificationType.SERVICE_OUTAGE
        : NotificationType.ALERT_TRIGGERED,
    title: alert.title,
    message: alert.description,
    severity: alert.severity,
    relatedEntityType: 'ALERT',
    relatedEntityId: alert.id,
  });

  await recordAuditLog({
    action: 'ALERT_TRIGGERED',
    entityType: 'ALERT',
    entityId: alert.id,
    details: {
      ruleId: params.rule.id,
      serviceId: params.serviceId,
      serviceName: params.serviceName,
      severity: alert.severity,
      observedValue: params.observedValue,
    },
  });

  return alert;
}

async function resolveAlertsForFingerprint(fingerprint: string, reason: string) {
  const openAlerts = await prisma.alert.findMany({
    where: {
      fingerprint,
      status: AlertStatus.ACTIVE,
    },
    include: {
      service: { select: { id: true, name: true, category: true } },
      rule: { select: { id: true, name: true, metricType: true } },
    },
  });

  if (openAlerts.length === 0) return;

  const now = new Date();
  for (const alert of openAlerts) {
    const updated = await prisma.alert.update({
      where: { id: alert.id },
      data: {
        status: AlertStatus.RESOLVED,
        resolvedAt: now,
      },
      include: {
        service: { select: { id: true, name: true, category: true } },
        rule: { select: { id: true, name: true, metricType: true } },
      },
    });

    emitMonitoringEvent('alert:updated', updated);
    await recordAuditLog({
      action: 'ALERT_AUTO_RESOLVED',
      entityType: 'ALERT',
      entityId: alert.id,
      details: { reason },
    });
  }

  await refreshActiveAlertGauges();
}

export async function evaluateServiceAlerts(params: {
  serviceId: string;
  serviceName: string;
  isDown: boolean;
  responseTimeMs: number | null;
}) {
  const rules = await prisma.alertRule.findMany({
    where: {
      isEnabled: true,
      metricType: { in: [AlertMetricType.SERVICE_DOWN, AlertMetricType.RESPONSE_TIME_MS] },
      OR: [{ serviceId: params.serviceId }, { serviceId: null }],
    },
  });

  for (const rule of rules) {
    const fingerprint = `${rule.id}:${params.serviceId}`;
    if (rule.metricType === AlertMetricType.SERVICE_DOWN) {
      if (params.isDown) {
        await triggerAlertFromRule({
          rule,
          serviceId: params.serviceId,
          serviceName: params.serviceName,
          observedValue: 1,
          title: `${params.serviceName} is unreachable`,
          description: `Health check failed for service "${params.serviceName}".`,
          conditionSummary: 'Service availability == DOWN',
        });
      } else {
        await resolveAlertsForFingerprint(fingerprint, 'Service recovered to healthy/reachable');
      }
    } else if (
      rule.metricType === AlertMetricType.RESPONSE_TIME_MS &&
      params.responseTimeMs !== null
    ) {
      if (evaluateComparison(params.responseTimeMs, rule.operator, rule.threshold)) {
        await triggerAlertFromRule({
          rule,
          serviceId: params.serviceId,
          serviceName: params.serviceName,
          observedValue: params.responseTimeMs,
          title: `High latency on ${params.serviceName}`,
          description: `Response time ${params.responseTimeMs}ms violated threshold (${formatOperatorSymbol(rule.operator)} ${rule.threshold}ms).`,
          conditionSummary: `Response time ${formatOperatorSymbol(rule.operator)} ${rule.threshold}ms (observed ${params.responseTimeMs}ms)`,
        });
      } else {
        await resolveAlertsForFingerprint(fingerprint, 'Response time returned within threshold');
      }
    }
  }

  // Also ensure built-in outage alert if service is down and no SERVICE_DOWN rule is attached
  if (params.isDown && !rules.some((r) => r.metricType === AlertMetricType.SERVICE_DOWN)) {
    const fallbackFingerprint = `builtin-down:${params.serviceId}`;
    const existing = await prisma.alert.findFirst({
      where: {
        fingerprint: fallbackFingerprint,
        status: { in: [AlertStatus.ACTIVE, AlertStatus.ACKNOWLEDGED] },
      },
    });
    if (!existing) {
      const alert = await prisma.alert.create({
        data: {
          serviceId: params.serviceId,
          title: `${params.serviceName} service outage`,
          description: `Health check reported DOWN status for "${params.serviceName}".`,
          severity: Severity.CRITICAL,
          status: AlertStatus.ACTIVE,
          conditionSummary: 'Service health status == DOWN',
          fingerprint: fallbackFingerprint,
          triggeredValue: 1,
        },
        include: {
          service: { select: { id: true, name: true, category: true } },
          rule: { select: { id: true, name: true, metricType: true } },
        },
      });
      await refreshActiveAlertGauges();
      emitMonitoringEvent('alert:created', alert);
      await notifyActiveUsers({
        type: NotificationType.SERVICE_OUTAGE,
        title: alert.title,
        message: alert.description,
        severity: Severity.CRITICAL,
        relatedEntityType: 'ALERT',
        relatedEntityId: alert.id,
      });
    }
  } else if (!params.isDown) {
    await resolveAlertsForFingerprint(
      `builtin-down:${params.serviceId}`,
      'Service recovered',
    );
  }
}

export async function evaluateSystemMetricAlerts(metrics: {
  cpuPercent: number;
  memoryPercent: number;
  errorRatePercent: number;
}) {
  const rules = await prisma.alertRule.findMany({
    where: {
      isEnabled: true,
      serviceId: null,
      metricType: {
        in: [
          AlertMetricType.CPU_PERCENT,
          AlertMetricType.MEMORY_PERCENT,
          AlertMetricType.ERROR_RATE_PERCENT,
        ],
      },
    },
  });

  for (const rule of rules) {
    let observed = 0;
    let unit = '%';
    let label = '';

    if (rule.metricType === AlertMetricType.CPU_PERCENT) {
      observed = metrics.cpuPercent;
      label = 'Backend CPU utilization';
    } else if (rule.metricType === AlertMetricType.MEMORY_PERCENT) {
      observed = metrics.memoryPercent;
      label = 'Backend memory utilization';
    } else if (rule.metricType === AlertMetricType.ERROR_RATE_PERCENT) {
      observed = metrics.errorRatePercent;
      label = 'API HTTP error rate';
      unit = '%';
    }

    const fingerprint = `${rule.id}:global`;
    if (evaluateComparison(observed, rule.operator, rule.threshold)) {
      await triggerAlertFromRule({
        rule,
        serviceId: null,
        observedValue: observed,
        title: `${rule.name} triggered`,
        description: `${label} reached ${observed}${unit} (rule: ${formatOperatorSymbol(rule.operator)} ${rule.threshold}${unit}).`,
        conditionSummary: `${label} ${formatOperatorSymbol(rule.operator)} ${rule.threshold}${unit} (observed ${observed}${unit})`,
      });
    } else {
      await resolveAlertsForFingerprint(fingerprint, `${label} returned within threshold`);
    }
  }
}

export async function listAlerts(params: {
  page: number;
  limit: number;
  status?: AlertStatus;
  severity?: Severity;
  serviceId?: string;
  search?: string;
}) {
  const where: Prisma.AlertWhereInput = {};
  if (params.status) where.status = params.status;
  if (params.severity) where.severity = params.severity;
  if (params.serviceId) where.serviceId = params.serviceId;
  if (params.search) {
    where.OR = [
      { title: { contains: params.search } },
      { description: { contains: params.search } },
    ];
  }

  const skip = (params.page - 1) * params.limit;
  const [items, total] = await Promise.all([
    prisma.alert.findMany({
      where,
      orderBy: { triggeredAt: 'desc' },
      skip,
      take: params.limit,
      include: {
        service: { select: { id: true, name: true, category: true } },
        rule: { select: { id: true, name: true, metricType: true } },
      },
    }),
    prisma.alert.count({ where }),
  ]);

  return {
    items,
    pagination: {
      page: params.page,
      limit: params.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.limit)),
    },
  };
}

export async function listAlertRules() {
  return prisma.alertRule.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      service: { select: { id: true, name: true, category: true } },
    },
  });
}

export async function createAlertRule(
  input: {
    name: string;
    description?: string;
    metricType: AlertMetricType;
    operator: ComparisonOperator;
    threshold: number;
    severity: Severity;
    cooldownSec: number;
    isEnabled: boolean;
    serviceId?: string | null;
  },
  actor: { id: string; email: string; ipAddress?: string },
) {
  if (input.serviceId) {
    const svc = await prisma.service.findUnique({ where: { id: input.serviceId } });
    if (!svc) {
      throw new BadRequestError('Referenced service does not exist');
    }
  }

  const rule = await prisma.alertRule.create({
    data: {
      name: input.name,
      description: input.description ?? null,
      metricType: input.metricType,
      operator: input.operator,
      threshold: input.threshold,
      severity: input.severity,
      cooldownSec: input.cooldownSec,
      isEnabled: input.isEnabled,
      serviceId: input.serviceId ?? null,
      createdById: actor.id,
    },
    include: {
      service: { select: { id: true, name: true, category: true } },
    },
  });

  await recordAuditLog({
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'ALERT_RULE_CREATED',
    entityType: 'ALERT_RULE',
    entityId: rule.id,
    details: { name: rule.name, metricType: rule.metricType, threshold: rule.threshold },
    ipAddress: actor.ipAddress,
  });

  return rule;
}

export async function updateAlertRule(
  id: string,
  input: Partial<{
    name: string;
    description?: string;
    metricType: AlertMetricType;
    operator: ComparisonOperator;
    threshold: number;
    severity: Severity;
    cooldownSec: number;
    isEnabled: boolean;
    serviceId?: string | null;
  }>,
  actor: { id: string; email: string; ipAddress?: string },
) {
  const existing = await prisma.alertRule.findUnique({ where: { id } });
  if (!existing) {
    throw new NotFoundError('Alert rule not found');
  }

  if (input.serviceId) {
    const svc = await prisma.service.findUnique({ where: { id: input.serviceId } });
    if (!svc) {
      throw new BadRequestError('Referenced service does not exist');
    }
  }

  const updated = await prisma.alertRule.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.metricType !== undefined ? { metricType: input.metricType } : {}),
      ...(input.operator !== undefined ? { operator: input.operator } : {}),
      ...(input.threshold !== undefined ? { threshold: input.threshold } : {}),
      ...(input.severity !== undefined ? { severity: input.severity } : {}),
      ...(input.cooldownSec !== undefined ? { cooldownSec: input.cooldownSec } : {}),
      ...(input.isEnabled !== undefined ? { isEnabled: input.isEnabled } : {}),
      ...(input.serviceId !== undefined ? { serviceId: input.serviceId } : {}),
    },
    include: {
      service: { select: { id: true, name: true, category: true } },
    },
  });

  await recordAuditLog({
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'ALERT_RULE_UPDATED',
    entityType: 'ALERT_RULE',
    entityId: updated.id,
    details: { updatedFields: Object.keys(input) },
    ipAddress: actor.ipAddress,
  });

  return updated;
}

export async function deleteAlertRule(
  id: string,
  actor: { id: string; email: string; ipAddress?: string },
) {
  const existing = await prisma.alertRule.findUnique({ where: { id } });
  if (!existing) {
    throw new NotFoundError('Alert rule not found');
  }

  await prisma.alertRule.delete({ where: { id } });

  await recordAuditLog({
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'ALERT_RULE_DELETED',
    entityType: 'ALERT_RULE',
    entityId: id,
    details: { name: existing.name },
    ipAddress: actor.ipAddress,
  });
}

export async function acknowledgeAlert(
  id: string,
  actor: { id: string; email: string; ipAddress?: string },
) {
  const existing = await prisma.alert.findUnique({ where: { id } });
  if (!existing) {
    throw new NotFoundError('Alert not found');
  }
  if (existing.status === AlertStatus.RESOLVED) {
    throw new BadRequestError('Resolved alerts cannot be acknowledged');
  }

  const updated = await prisma.alert.update({
    where: { id },
    data: {
      status: AlertStatus.ACKNOWLEDGED,
      acknowledgedAt: existing.acknowledgedAt ?? new Date(),
      acknowledgedById: actor.id,
    },
    include: {
      service: { select: { id: true, name: true, category: true } },
      rule: { select: { id: true, name: true, metricType: true } },
    },
  });

  await refreshActiveAlertGauges();
  emitMonitoringEvent('alert:updated', updated);

  await recordAuditLog({
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'ALERT_ACKNOWLEDGED',
    entityType: 'ALERT',
    entityId: id,
    ipAddress: actor.ipAddress,
  });

  return updated;
}

export async function resolveAlert(
  id: string,
  actor: { id: string; email: string; ipAddress?: string },
) {
  const existing = await prisma.alert.findUnique({ where: { id } });
  if (!existing) {
    throw new NotFoundError('Alert not found');
  }

  const updated = await prisma.alert.update({
    where: { id },
    data: {
      status: AlertStatus.RESOLVED,
      resolvedAt: existing.resolvedAt ?? new Date(),
      resolvedById: actor.id,
    },
    include: {
      service: { select: { id: true, name: true, category: true } },
      rule: { select: { id: true, name: true, metricType: true } },
    },
  });

  await refreshActiveAlertGauges();
  emitMonitoringEvent('alert:updated', updated);

  await recordAuditLog({
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'ALERT_RESOLVED',
    entityType: 'ALERT',
    entityId: id,
    ipAddress: actor.ipAddress,
  });

  return updated;
}
