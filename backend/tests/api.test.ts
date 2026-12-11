import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { IncidentStatus, RoleName, ServiceCategory, ServiceStatus, Severity } from '@prisma/client';
import dns from 'node:dns/promises';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { store, mockPrisma } = vi.hoisted(() => {
  const store = {
    users: [] as Array<{
      id: string;
      name: string;
      email: string;
      passwordHash: string;
      roleId: string;
      isActive: boolean;
      lastLoginAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
      role: { name: RoleName; description: string };
    }>,
    services: [] as Array<{
      id: string;
      name: string;
      description: string | null;
      category: ServiceCategory;
      endpoint: string;
      intervalSec: number;
      timeoutMs: number;
      expectedStatus: number;
      isEnabled: boolean;
      currentStatus: ServiceStatus;
      lastCheckedAt: Date | null;
      lastResponseTimeMs: number | null;
      consecutiveFailures: number;
      createdById: string | null;
      createdAt: Date;
      updatedAt: Date;
    }>,
    incidents: [] as Array<{
      id: string;
      title: string;
      description: string;
      severity: Severity;
      status: IncidentStatus;
      serviceId: string | null;
      alertId: string | null;
      assignedToId: string | null;
      createdById: string;
      resolutionNotes: string | null;
      resolvedAt: Date | null;
      closedAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
    }>,
    incidentNotes: [] as Array<{
      id: string;
      incidentId: string;
      authorId: string;
      content: string;
      createdAt: Date;
    }>,
    settings: [] as Array<{ key: string; value: string; description: string | null }>,
    auditLogs: [] as Array<{ action: string; entityType: string; entityId: string | null }>,
  };

  const mockPrisma = {
    $transaction: vi.fn(async (ops: Array<Promise<unknown>>) => Promise.all(ops)),
    role: {
      upsert: vi.fn(async ({ where }: { where: { name: RoleName } }) => ({
        id: `role-${where.name.toLowerCase()}`,
        name: where.name,
        description: `${where.name} role`,
      })),
    },
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
        return (
          store.users.find((u) => (where.id ? u.id === where.id : u.email === where.email)) ?? null
        );
      }),
      findMany: vi.fn(async () => store.users),
      count: vi.fn(async () => store.users.length),
      create: vi.fn(
        async ({
          data,
        }: {
          data: {
            name: string;
            email: string;
            passwordHash: string;
            roleId: string;
            isActive: boolean;
          };
        }) => {
          const roleName = data.roleId.includes('admin') ? 'ADMIN' : 'OPERATOR';
          const created = {
            id: `user-${store.users.length + 1}`,
            name: data.name,
            email: data.email,
            passwordHash: data.passwordHash,
            roleId: data.roleId,
            isActive: data.isActive,
            lastLoginAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            role: { name: roleName as RoleName, description: `${roleName} role` },
          };
          store.users.push(created);
          return created;
        },
      ),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const user = store.users.find((u) => u.id === where.id);
          if (!user) throw new Error('Not found');
          Object.assign(user, data, { updatedAt: new Date() });
          return user;
        },
      ),
    },
    service: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; name?: string } }) => {
        return (
          store.services.find((s) => (where.id ? s.id === where.id : s.name === where.name)) ?? null
        );
      }),
      findMany: vi.fn(async () =>
        store.services.map((s) => ({ ...s, _count: { incidents: 0 } })),
      ),
      count: vi.fn(async () => store.services.length),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const created = {
          id: `svc-${store.services.length + 1}`,
          name: String(data.name),
          description: (data.description as string | null) ?? null,
          category: (data.category as ServiceCategory) ?? 'API',
          endpoint: String(data.endpoint),
          intervalSec: Number(data.intervalSec ?? 30),
          timeoutMs: Number(data.timeoutMs ?? 5000),
          expectedStatus: Number(data.expectedStatus ?? 200),
          isEnabled: Boolean(data.isEnabled ?? true),
          currentStatus: 'UNKNOWN' as ServiceStatus,
          lastCheckedAt: null,
          lastResponseTimeMs: null,
          consecutiveFailures: 0,
          createdById: (data.createdById as string | null) ?? null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        store.services.push(created);
        return created;
      }),
    },
    healthCheck: {
      count: vi.fn(async () => 0),
      groupBy: vi.fn(async () => []),
    },
    incident: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        return store.incidents.find((i) => i.id === where.id) ?? null;
      }),
      findMany: vi.fn(async () => store.incidents),
      count: vi.fn(async () => store.incidents.length),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const created = {
          id: `inc-${store.incidents.length + 1}`,
          title: String(data.title),
          description: String(data.description),
          severity: (data.severity as Severity) ?? 'WARNING',
          status: 'OPEN' as IncidentStatus,
          serviceId: (data.serviceId as string | null) ?? null,
          alertId: (data.alertId as string | null) ?? null,
          assignedToId: (data.assignedToId as string | null) ?? null,
          createdById: String(data.createdById),
          resolutionNotes: null,
          resolvedAt: null,
          closedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        store.incidents.push(created);
        return created;
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const inc = store.incidents.find((i) => i.id === where.id);
          if (!inc) throw new Error('Not found');
          Object.assign(inc, data, { updatedAt: new Date() });
          return inc;
        },
      ),
    },
    incidentNote: {
      create: vi.fn(async ({ data }: { data: { incidentId: string; authorId: string; content: string } }) => {
        const note = {
          id: `note-${store.incidentNotes.length + 1}`,
          incidentId: data.incidentId,
          authorId: data.authorId,
          content: data.content,
          createdAt: new Date(),
          author: { id: data.authorId, name: 'Test User', email: 'op@cloudpulse.local' },
        };
        store.incidentNotes.push(note);
        return note;
      }),
    },
    auditLog: {
      create: vi.fn(async ({ data }: { data: { action: string; entityType: string; entityId?: string | null } }) => {
        store.auditLogs.push({
          action: data.action,
          entityType: data.entityType,
          entityId: data.entityId ?? null,
        });
        return {};
      }),
      findMany: vi.fn(async () => store.auditLogs),
      count: vi.fn(async () => store.auditLogs.length),
    },
    notification: {
      create: vi.fn(async () => ({})),
    },
    platformSetting: {
      findMany: vi.fn(async () => store.settings),
      upsert: vi.fn(async ({ where, create, update }: { where: { key: string }; create: { key: string; value: string; description: string }; update: { value: string } }) => {
        const existing = store.settings.find((s) => s.key === where.key);
        if (existing) {
          existing.value = update.value;
          return existing;
        }
        const created = { key: create.key, value: create.value, description: create.description };
        store.settings.push(created);
        return created;
      }),
    },
  };

  return { store, mockPrisma };
});

vi.mock('../src/config/prisma', () => ({
  prisma: mockPrisma,
}));

import { createApp } from '../src/app';
import { getEnv } from '../src/config/env';
import { signAuthToken } from '../src/middleware/auth';

describe('CloudPulse REST API, Auth, RBAC, Metrics & Incidents', () => {
  const app = createApp();
  let adminToken = '';
  let operatorToken = '';

  beforeEach(async () => {
    store.users = [];
    store.services = [];
    store.incidents = [];
    store.incidentNotes = [];
    store.settings = [];
    store.auditLogs = [];

    const passwordHash = await bcrypt.hash('StrongPass123', 4);
    store.users.push(
      {
        id: 'admin-1',
        name: 'Admin User',
        email: 'admin@cloudpulse.local',
        passwordHash,
        roleId: 'role-admin',
        isActive: true,
        lastLoginAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        role: { name: RoleName.ADMIN, description: 'Admin' },
      },
      {
        id: 'op-1',
        name: 'Operator User',
        email: 'operator@cloudpulse.local',
        passwordHash,
        roleId: 'role-operator',
        isActive: true,
        lastLoginAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        role: { name: RoleName.OPERATOR, description: 'Operator' },
      },
      {
        id: 'op-2',
        name: 'Disabled Operator',
        email: 'disabled@cloudpulse.local',
        passwordHash,
        roleId: 'role-operator',
        isActive: false,
        lastLoginAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        role: { name: RoleName.OPERATOR, description: 'Operator' },
      },
    );

    adminToken = signAuthToken({
      userId: 'admin-1',
      email: 'admin@cloudpulse.local',
      role: RoleName.ADMIN,
    });
    operatorToken = signAuthToken({
      userId: 'op-1',
      email: 'operator@cloudpulse.local',
      role: RoleName.OPERATOR,
    });
  });

  it('serves /health and full Prometheus /metrics instrumentation', async () => {
    const healthRes = await request(app).get('/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.success).toBe(true);
    expect(healthRes.body.data.status).toBe('ok');

    const metricsRes = await request(app).get('/metrics');
    expect(metricsRes.status).toBe(200);
    expect(metricsRes.text).toContain('cloudpulse_http_requests_total');
    expect(metricsRes.text).toContain('cloudpulse_http_request_duration_seconds');
    expect(metricsRes.text).toContain('cloudpulse_http_active_requests');
    expect(metricsRes.text).toContain('cloudpulse_process_cpu');
  });

  it('handles auth registration, login, logout, expired/invalid tokens, and inactive accounts', async () => {
    const regRes = await request(app).post('/api/auth/register').send({
      name: 'New Operator',
      email: 'newop@cloudpulse.local',
      password: 'Password123',
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.data.user.role).toBe('OPERATOR');
    expect(regRes.body.data.user.passwordHash).toBeUndefined();

    const badLogin = await request(app).post('/api/auth/login').send({
      email: 'admin@cloudpulse.local',
      password: 'WrongPassword1',
    });
    expect(badLogin.status).toBe(401);

    // Expired JWT
    const expiredToken = jwt.sign(
      { email: 'admin@cloudpulse.local', role: 'ADMIN' },
      getEnv().JWT_SECRET,
      { subject: 'admin-1', expiresIn: '-10s' },
    );
    const expiredRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(expiredRes.status).toBe(401);

    // Tampered JWT
    const invalidRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.token');
    expect(invalidRes.status).toBe(401);

    // Disabled user token rejected
    const disabledToken = signAuthToken({
      userId: 'op-2',
      email: 'disabled@cloudpulse.local',
      role: RoleName.OPERATOR,
    });
    const disabledRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${disabledToken}`);
    expect(disabledRes.status).toBe(401);

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${operatorToken}`);
    expect(logoutRes.status).toBe(200);
    expect(store.auditLogs.some((a) => a.action === 'AUTH_LOGOUT')).toBe(true);
  });

  it('enforces RBAC on admin-only routes (users, services, settings)', async () => {
    const unauth = await request(app).get('/api/services');
    expect(unauth.status).toBe(401);

    const opUsers = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${operatorToken}`);
    expect(opUsers.status).toBe(403);

    const opSettings = await request(app)
      .put('/api/settings')
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ metricsRetentionDays: 30 });
    expect(opSettings.status).toBe(403);

    const adminSettings = await request(app)
      .put('/api/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ metricsRetentionDays: 14, healthCheckRetentionDays: 21 });
    expect(adminSettings.status).toBe(200);
    expect(adminSettings.body.data.metricsRetentionDays).toBe(14);
    expect(mockPrisma.$transaction).toHaveBeenCalled();
  });

  it('blocks SSRF internal endpoints when admin registers a service and accepts valid public endpoints', async () => {
    const ssrfRes = await request(app)
      .post('/api/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Metadata Probe',
        endpoint: 'http://169.254.169.254/latest/meta-data/',
        isEnabled: false,
      });
    expect(ssrfRes.status).toBe(400);
    expect(ssrfRes.body.error.message).toContain('blocked');

    vi.spyOn(dns, 'lookup').mockResolvedValueOnce([
      { address: '93.184.216.34', family: 4 },
    ] as never);

    const okRes = await request(app)
      .post('/api/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Public Health API',
        category: 'API',
        endpoint: 'https://example.com/health',
        isEnabled: false,
      });
    expect(okRes.status).toBe(201);
    expect(okRes.body.data.name).toBe('Public Health API');
  });

  it('enforces incident creation, admin-only assignment, notes, and valid status transitions', async () => {
    const invalidInc = await request(app)
      .post('/api/incidents')
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ title: 'ab', description: 'short' });
    expect(invalidInc.status).toBe(400);

    const opAssign = await request(app)
      .post('/api/incidents')
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({
        title: 'API latency spike',
        description: 'Response times exceeded 2000ms for 3 minutes',
        severity: 'WARNING',
        assignedToId: 'op-1',
      });
    expect(opAssign.status).toBe(403);

    const adminCreate = await request(app)
      .post('/api/incidents')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'API latency spike',
        description: 'Response times exceeded 2000ms for 3 minutes',
        severity: 'CRITICAL',
        assignedToId: 'op-1',
      });
    expect(adminCreate.status).toBe(201);
    const incId = adminCreate.body.data.id;

    // Add investigation note
    const noteRes = await request(app)
      .post(`/api/incidents/${incId}/notes`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ content: 'Investigating upstream DB connection pool exhaustion.' });
    expect(noteRes.status).toBe(201);

    // Valid transitions: OPEN -> INVESTIGATING -> RESOLVED -> CLOSED
    const invRes = await request(app)
      .patch(`/api/incidents/${incId}`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ status: 'INVESTIGATING' });
    expect(invRes.status).toBe(200);

    // Invalid transition: INVESTIGATING -> OPEN rejected
    const backToOpen = await request(app)
      .patch(`/api/incidents/${incId}`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ status: 'OPEN' });
    expect(backToOpen.status).toBe(400);

    const opResolve = await request(app)
      .patch(`/api/incidents/${incId}`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({
        status: 'RESOLVED',
        resolutionNotes: 'Scaled upstream replicas and verified latency.',
      });
    expect(opResolve.status).toBe(200);
    expect(opResolve.body.data.status).toBe('RESOLVED');

    const closeRes = await request(app)
      .patch(`/api/incidents/${incId}`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ status: 'CLOSED' });
    expect(closeRes.status).toBe(200);

    // Invalid transition: CLOSED -> INVESTIGATING rejected
    const reopenClosed = await request(app)
      .patch(`/api/incidents/${incId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'INVESTIGATING' });
    expect(reopenClosed.status).toBe(400);
  });
});
