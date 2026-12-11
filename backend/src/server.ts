import http from 'node:http';
import { createApp } from './app';
import { getEnv } from './config/env';
import { prisma } from './config/prisma';
import { startMonitoringEngine, stopMonitoringEngine } from './jobs/monitoringEngine';
import { initSocketServer } from './sockets/socketServer';
import { logger } from './utils/logger';

async function startServer() {
  const env = getEnv();
  const app = createApp();
  const server = http.createServer(app);

  initSocketServer(server);

  server.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'CloudPulse backend server started');
    startMonitoringEngine();
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutdown signal received');
    stopMonitoringEngine();
    server.close(async () => {
      await prisma.$disconnect();
      logger.info('HTTP server and database connections closed');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

void startServer();
