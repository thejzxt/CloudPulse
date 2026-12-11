import http from 'node:http';
import { RoleName } from '@prisma/client';
import { io as ioClient, Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        if (where.id === 'op-1') {
          return {
            id: 'op-1',
            email: 'operator@cloudpulse.local',
            name: 'Operator User',
            isActive: true,
            role: { name: RoleName.OPERATOR },
          };
        }
        return null;
      }),
    },
  },
}));

vi.mock('../src/config/prisma', () => ({
  prisma: mockPrisma,
}));

import { signAuthToken } from '../src/middleware/auth';
import {
  emitMonitoringEvent,
  emitUserNotification,
  initSocketServer,
} from '../src/sockets/socketServer';

describe('Socket.IO Authentication & Real-Time Events', () => {
  let server: http.Server;
  let baseUrl = '';

  beforeAll(async () => {
    server = http.createServer();
    initSocketServer(server);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  it('rejects unauthenticated or invalid JWT socket connections', async () => {
    const unauthClient: Socket = ioClient(baseUrl, {
      transports: ['websocket'],
      reconnection: false,
    });

    const errMsg = await new Promise<string>((resolve) => {
      unauthClient.on('connect_error', (err) => resolve(err.message));
    });
    unauthClient.disconnect();
    expect(errMsg).toContain('Authentication required');

    const badClient: Socket = ioClient(baseUrl, {
      auth: { token: 'invalid-jwt-token' },
      transports: ['websocket'],
      reconnection: false,
    });

    const badErr = await new Promise<string>((resolve) => {
      badClient.on('connect_error', (err) => resolve(err.message));
    });
    badClient.disconnect();
    expect(badErr).toContain('Invalid authentication token');
  });

  it('accepts valid JWT socket connections and delivers monitoring & user notifications', async () => {
    const token = signAuthToken({
      userId: 'op-1',
      email: 'operator@cloudpulse.local',
      role: RoleName.OPERATOR,
    });

    const client: Socket = ioClient(baseUrl, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
    });

    await new Promise<void>((resolve, reject) => {
      client.on('connect', () => resolve());
      client.on('connect_error', (err) => reject(err));
    });

    const alertPromise = new Promise<{ id: string; title: string }>((resolve) => {
      client.on('alert:created', (payload) => resolve(payload));
    });

    const notifPromise = new Promise<{ id: string; title: string }>((resolve) => {
      client.on('notification:new', (payload) => resolve(payload));
    });

    emitMonitoringEvent('alert:created', { id: 'alert-123', title: 'High CPU' });
    emitUserNotification('op-1', { id: 'notif-1', title: 'Incident Assigned' });

    const [alertPayload, notifPayload] = await Promise.all([alertPromise, notifPromise]);
    expect(alertPayload.id).toBe('alert-123');
    expect(notifPayload.id).toBe('notif-1');

    client.disconnect();
  });
});
