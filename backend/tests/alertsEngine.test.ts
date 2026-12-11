import { AlertMetricType, AlertStatus, ComparisonOperator, Severity } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    alert: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      groupBy: vi.fn().mockResolvedValue([]),
    },
    alertRule: {
      findMany: vi.fn(),
    },
    user: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    auditLog: {
      create: vi.fn().mockResolvedValue({}),
    },
    notification: {
      create: vi.fn().mockResolvedValue({}),
    },
  },
}));

vi.mock('../src/config/prisma', () => ({
  prisma: mockPrisma,
}));

import {
  acknowledgeAlert,
  evaluateComparison,
  evaluateServiceAlerts,
  evaluateSystemMetricAlerts,
  resolveAlert,
} from '../src/modules/alerts/alerts.service';

describe('Alert Engine, Rule Types, Cooldown & Suppression', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.alert.findMany.mockResolvedValue([]);
    mockPrisma.alert.groupBy.mockResolvedValue([]);
    mockPrisma.user.findMany.mockResolvedValue([]);
    mockPrisma.auditLog.create.mockResolvedValue({});
  });

  it('evaluates numeric comparison operators accurately', () => {
    expect(evaluateComparison(90, ComparisonOperator.GTE, 85)).toBe(true);
    expect(evaluateComparison(85, ComparisonOperator.GTE, 85)).toBe(true);
    expect(evaluateComparison(84, ComparisonOperator.GTE, 85)).toBe(false);
    expect(evaluateComparison(50, ComparisonOperator.LT, 60)).toBe(true);
    expect(evaluateComparison(100, ComparisonOperator.EQ, 100)).toBe(true);
  });

  it('creates an alert when latency violates rule threshold and suppresses duplicates', async () => {
    mockPrisma.alertRule.findMany.mockResolvedValue([
      {
        id: 'rule-latency-1',
        name: 'High Latency',
        metricType: AlertMetricType.RESPONSE_TIME_MS,
        operator: ComparisonOperator.GTE,
        threshold: 500,
        severity: Severity.WARNING,
        cooldownSec: 300,
        isEnabled: true,
        serviceId: null,
      },
    ]);

    mockPrisma.alert.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    mockPrisma.alert.create.mockResolvedValueOnce({
      id: 'alert-1',
      ruleId: 'rule-latency-1',
      serviceId: 'svc-1',
      title: 'High latency on Checkout API',
      description: 'Response time 720ms violated threshold.',
      severity: Severity.WARNING,
      status: AlertStatus.ACTIVE,
      conditionSummary: 'Response time >= 500ms',
      fingerprint: 'rule-latency-1:svc-1',
      triggeredValue: 720,
    });

    await evaluateServiceAlerts({
      serviceId: 'svc-1',
      serviceName: 'Checkout API',
      isDown: false,
      responseTimeMs: 720,
    });

    expect(mockPrisma.alert.create).toHaveBeenCalledTimes(1);

    // Duplicate suppression while ACTIVE
    mockPrisma.alert.findFirst.mockResolvedValueOnce({ id: 'alert-1', status: AlertStatus.ACTIVE });
    await evaluateServiceAlerts({
      serviceId: 'svc-1',
      serviceName: 'Checkout API',
      isDown: false,
      responseTimeMs: 850,
    });
    expect(mockPrisma.alert.create).toHaveBeenCalledTimes(1);
  });

  it('respects cooldown window after alert resolution', async () => {
    mockPrisma.alertRule.findMany.mockResolvedValue([
      {
        id: 'rule-down-1',
        name: 'Service Unreachable',
        metricType: AlertMetricType.SERVICE_DOWN,
        operator: ComparisonOperator.EQ,
        threshold: 1,
        severity: Severity.CRITICAL,
        cooldownSec: 300,
        isEnabled: true,
        serviceId: 'svc-1',
      },
    ]);

    // No open alert, but recently resolved within cooldown
    mockPrisma.alert.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'alert-prev', status: AlertStatus.RESOLVED, resolvedAt: new Date() });

    await evaluateServiceAlerts({
      serviceId: 'svc-1',
      serviceName: 'Checkout API',
      isDown: true,
      responseTimeMs: null,
    });

    expect(mockPrisma.alert.create).not.toHaveBeenCalled();
  });

  it('triggers SERVICE_DOWN and auto-resolves on recovery', async () => {
    mockPrisma.alertRule.findMany.mockResolvedValue([
      {
        id: 'rule-down-1',
        name: 'Service Down',
        metricType: AlertMetricType.SERVICE_DOWN,
        operator: ComparisonOperator.EQ,
        threshold: 1,
        severity: Severity.CRITICAL,
        cooldownSec: 300,
        isEnabled: true,
        serviceId: 'svc-2',
      },
    ]);

    mockPrisma.alert.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    mockPrisma.alert.create.mockResolvedValueOnce({
      id: 'alert-down-1',
      title: 'Auth Service is unreachable',
      severity: Severity.CRITICAL,
      status: AlertStatus.ACTIVE,
    });

    await evaluateServiceAlerts({
      serviceId: 'svc-2',
      serviceName: 'Auth Service',
      isDown: true,
      responseTimeMs: null,
    });
    expect(mockPrisma.alert.create).toHaveBeenCalledTimes(1);

    mockPrisma.alert.findMany
      .mockResolvedValueOnce([{ id: 'alert-down-1', status: AlertStatus.ACTIVE }])
      .mockResolvedValueOnce([]);
    mockPrisma.alert.update.mockResolvedValueOnce({ id: 'alert-down-1', status: AlertStatus.RESOLVED });

    await evaluateServiceAlerts({
      serviceId: 'svc-2',
      serviceName: 'Auth Service',
      isDown: false,
      responseTimeMs: 45,
    });

    expect(mockPrisma.alert.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'alert-down-1' },
        data: expect.objectContaining({ status: AlertStatus.RESOLVED }),
      }),
    );
  });

  it('evaluates CPU_PERCENT, MEMORY_PERCENT, and ERROR_RATE_PERCENT system metric rules', async () => {
    mockPrisma.alertRule.findMany.mockResolvedValue([
      {
        id: 'rule-cpu',
        name: 'High CPU',
        metricType: AlertMetricType.CPU_PERCENT,
        operator: ComparisonOperator.GTE,
        threshold: 80,
        severity: Severity.WARNING,
        cooldownSec: 300,
        isEnabled: true,
        serviceId: null,
      },
      {
        id: 'rule-mem',
        name: 'High Memory',
        metricType: AlertMetricType.MEMORY_PERCENT,
        operator: ComparisonOperator.GTE,
        threshold: 85,
        severity: Severity.WARNING,
        cooldownSec: 300,
        isEnabled: true,
        serviceId: null,
      },
      {
        id: 'rule-err',
        name: 'High Error Rate',
        metricType: AlertMetricType.ERROR_RATE_PERCENT,
        operator: ComparisonOperator.GTE,
        threshold: 5,
        severity: Severity.CRITICAL,
        cooldownSec: 300,
        isEnabled: true,
        serviceId: null,
      },
    ]);

    mockPrisma.alert.findFirst.mockResolvedValue(null);
    mockPrisma.alert.create.mockImplementation(async ({ data }) => ({
      id: `alert-${data.ruleId}`,
      ...data,
    }));

    await evaluateSystemMetricAlerts({
      cpuPercent: 92,
      memoryPercent: 88,
      errorRatePercent: 12.5,
    });

    expect(mockPrisma.alert.create).toHaveBeenCalledTimes(3);
  });

  it('acknowledges active alerts, resolves them, and rejects acknowledging resolved alerts', async () => {
    mockPrisma.alert.findUnique.mockResolvedValueOnce({
      id: 'a-1',
      status: AlertStatus.ACTIVE,
      acknowledgedAt: null,
    });
    mockPrisma.alert.update.mockResolvedValueOnce({
      id: 'a-1',
      status: AlertStatus.ACKNOWLEDGED,
    });

    const acked = await acknowledgeAlert('a-1', { id: 'u1', email: 'op@cloudpulse.local' });
    expect(acked.status).toBe(AlertStatus.ACKNOWLEDGED);

    mockPrisma.alert.findUnique.mockResolvedValueOnce({
      id: 'a-1',
      status: AlertStatus.ACKNOWLEDGED,
      resolvedAt: null,
    });
    mockPrisma.alert.update.mockResolvedValueOnce({
      id: 'a-1',
      status: AlertStatus.RESOLVED,
    });

    const resolved = await resolveAlert('a-1', { id: 'u1', email: 'op@cloudpulse.local' });
    expect(resolved.status).toBe(AlertStatus.RESOLVED);

    mockPrisma.alert.findUnique.mockResolvedValueOnce({
      id: 'a-1',
      status: AlertStatus.RESOLVED,
    });
    await expect(
      acknowledgeAlert('a-1', { id: 'u1', email: 'op@cloudpulse.local' }),
    ).rejects.toThrow('Resolved alerts cannot be acknowledged');
  });
});
