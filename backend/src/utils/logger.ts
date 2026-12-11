import pino from 'pino';

const isTest = process.env.NODE_ENV === 'test';
const level = process.env.LOG_LEVEL ?? (isTest ? 'silent' : 'info');

export const logger = pino({
  level,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'password',
      'passwordHash',
      'token',
      'jwtSecret',
    ],
    censor: '[REDACTED]',
  },
  base: {
    service: 'cloudpulse-backend',
    env: process.env.NODE_ENV ?? 'development',
  },
  timestamp: pino.stdTimeFunctions.isoTime,
});
