import http from 'node:http';
import { ServiceCategory, ServiceStatus } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEnvCache } from '../src/config/env';

const { mockPrisma, state } = vi.hoisted(() => {
  const state = {
    checks: [] as Array<{
      id: string;
      serviceId: string;
      status: ServiceStatus;
      httpStatus: number | null;
      responseTimeMs: number | null;
      errorMessage: string | null;
    }>,
    consecutiveFailures: 0,
    currentStatus: 'UNKNOWN' as ServiceStatus,
  };

  const mockPrisma = {
    $transaction: vi.fn(async (ops: Array<Promise<unknown>>) => Promise.all(ops)),
    healthCheck: {
      create: vi.fn(async ({ data }: { data: (typeof state.checks)[number] }) => {
        const rec = { ...data, id: `hc-${state.checks.length + 1}` };
        state.checks.push(rec);
        return rec;
      }),
    },
    service: {
      update: vi.fn(async ({ data }: { data: { currentStatus: ServiceStatus; consecutiveFailures: number; lastResponseTimeMs: number | null } }) => {
        state.currentStatus = data.currentStatus;
        state.consecutiveFailures = data.consecutiveFailures;
        return {
          id: 'svc-local-1',
          name: 'Local Probe Service',
          category: ServiceCategory.API,
          currentStatus: data.currentStatus,
          consecutiveFailures: data.consecutiveFailures,
          lastResponseTimeMs: data.lastResponseTimeMs,
        };
      }),
    },
    alertRule: {
      findMany: vi.fn(async () => []),
    },
    alert: {
      findFirst: vi.fn(async () => null),
      findMany: vi.fn(async () => []),
      create: vi.fn(async ({ data }) => ({ id: 'al-1', ...data })),
      groupBy: vi.fn(async () => []),
    },
    user: {
      findMany: vi.fn(async () => []),
    },
    auditLog: {
      create: vi.fn(async () => ({})),
    },
    notification: {
      create: vi.fn(async () => ({})),
    },
  };

  return { mockPrisma, state };
});

vi.mock('../src/config/prisma', () => ({
  prisma: mockPrisma,
}));

import { runHealthCheckForService } from '../src/modules/services/services.service';

describe('runHealthCheckForService End-to-End Probe Classification', () => {
  let server: http.Server;
  let port = 0;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/healthy') {
        res.writeHead(200);
        res.end('ok');
      } else if (req.url === '/degraded') {
        res.writeHead(404);
        res.end('missing');
      } else if (req.url === '/down') {
        res.writeHead(500);
        res.end('fail');
      } else if (req.url === '/timeout') {
        setTimeout(() => {
          if (!res.destroyed) {
            res.writeHead(200);
            res.end('late');
          }
        }, 1200);
      }
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        port = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  beforeEach(() => {
    process.env.ALLOW_PRIVATE_MONITORING_TARGETS = 'true';
    resetEnvCache();
    state.checks = [];
    state.consecutiveFailures = 0;
    state.currentStatus = ServiceStatus.UNKNOWN;
  });

  function makeService(path: string, timeoutMs = 2000) {
    return {
      id: 'svc-local-1',
      name: 'Local Probe Service',
      description: null,
      category: ServiceCategory.API,
      endpoint: `http://127.0.0.1:${port}${path}`,
      intervalSec: 30,
      timeoutMs,
      expectedStatus: 200,
      isEnabled: true,
      currentStatus: state.currentStatus,
      lastCheckedAt: null,
      lastResponseTimeMs: null,
      consecutiveFailures: state.consecutiveFailures,
      createdById: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  }

  it('classifies HTTP 200 as HEALTHY, 404 as DEGRADED, 500/timeout as DOWN, and resets failures on recovery', async () => {
    const healthy = await runHealthCheckForService(makeService('/healthy'));
    expect(healthy.check.status).toBe(ServiceStatus.HEALTHY);
    expect(healthy.check.httpStatus).toBe(200);
    expect(healthy.service.consecutiveFailures).toBe(0);

    const degraded = await runHealthCheckForService(makeService('/degraded'));
    expect(degraded.check.status).toBe(ServiceStatus.DEGRADED);
    expect(degraded.check.httpStatus).toBe(404);
    expect(degraded.service.consecutiveFailures).toBe(0);

    const down500 = await runHealthCheckForService(makeService('/down'));
    expect(down500.check.status).toBe(ServiceStatus.DOWN);
    expect(down500.check.httpStatus).toBe(500);
    expect(down500.service.consecutiveFailures).toBe(1);

    const downTimeout = await runHealthCheckForService(makeService('/timeout', 250));
    expect(downTimeout.check.status).toBe(ServiceStatus.DOWN);
    expect(downTimeout.check.errorMessage).toContain('timed out');
    expect(downTimeout.service.consecutiveFailures).toBe(2);

    const recovered = await runHealthCheckForService(makeService('/healthy'));
    expect(recovered.check.status).toBe(ServiceStatus.HEALTHY);
    expect(recovered.service.consecutiveFailures).toBe(0);
  });
});
