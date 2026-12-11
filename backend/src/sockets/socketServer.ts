import http from 'node:http';
import { RoleName } from '@prisma/client';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { getAllowedOrigins } from '../config/env';
import { prisma } from '../config/prisma';
import { verifyAuthToken } from '../middleware/auth';
import { logger } from '../utils/logger';

interface SocketUser {
  id: string;
  email: string;
  name: string;
  role: RoleName;
}

let ioInstance: SocketIOServer | null = null;

export function initSocketServer(httpServer: http.Server): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: getAllowedOrigins(),
      credentials: true,
    },
  });

  io.use(async (socket: Socket, next) => {
    try {
      const authToken =
        typeof socket.handshake.auth?.token === 'string'
          ? socket.handshake.auth.token
          : undefined;
      const headerToken =
        typeof socket.handshake.headers.authorization === 'string' &&
        socket.handshake.headers.authorization.startsWith('Bearer ')
          ? socket.handshake.headers.authorization.slice('Bearer '.length).trim()
          : undefined;

      const token = authToken || headerToken;
      if (!token) {
        next(new Error('Authentication required'));
        return;
      }

      const payload = verifyAuthToken(token);
      const user = await prisma.user.findUnique({
        where: { id: payload.sub },
        select: {
          id: true,
          email: true,
          name: true,
          isActive: true,
          role: { select: { name: true } },
        },
      });

      if (!user || !user.isActive) {
        next(new Error('Account is inactive or unavailable'));
        return;
      }

      (socket.data as { user: SocketUser }).user = {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role.name,
      };
      next();
    } catch {
      next(new Error('Invalid authentication token'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const user = (socket.data as { user: SocketUser }).user;
    socket.join('monitoring');
    socket.join(`user:${user.id}`);
    socket.join(`role:${user.role}`);
    logger.debug({ userId: user.id, role: user.role, socketId: socket.id }, 'Socket connected');

    socket.on('disconnect', () => {
      logger.debug({ userId: user.id, socketId: socket.id }, 'Socket disconnected');
    });
  });

  ioInstance = io;
  return io;
}

export function getSocketServer(): SocketIOServer | null {
  return ioInstance;
}

export function emitMonitoringEvent(event: string, payload: unknown): void {
  if (!ioInstance) return;
  ioInstance.to('monitoring').emit(event, payload);
}

export function emitUserNotification(userId: string, payload: unknown): void {
  if (!ioInstance) return;
  ioInstance.to(`user:${userId}`).emit('notification:new', payload);
}
