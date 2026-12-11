import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

// Load backend/.env first if present, then root .env as fallback
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const booleanFromEnv = z
  .enum(['true', 'false'])
  .optional()
  .transform((val) => val === 'true');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  FRONTEND_URL: z
    .string()
    .min(1)
    .default('http://localhost:5173,http://localhost:3000')
    .refine(
      (val) =>
        val
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .every((item) => {
            try {
              const u = new URL(item);
              return u.protocol === 'http:' || u.protocol === 'https:';
            } catch {
              return false;
            }
          }),
      'FRONTEND_URL must contain one or more valid comma-separated HTTP/HTTPS URLs',
    ),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_EXPIRES_IN: z.string().min(1).default('8h'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(300),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  HEALTH_CHECK_DEFAULT_INTERVAL_SEC: z.coerce.number().int().min(5).max(3600).default(30),
  HEALTH_CHECK_DEFAULT_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(5000),
  HEALTH_CHECK_MAX_RESPONSE_BYTES: z.coerce.number().int().min(1024).max(1048576).default(65536),
  METRICS_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(7),
  HEALTH_CHECK_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(14),
  ALLOW_PRIVATE_MONITORING_TARGETS: booleanFromEnv,
  PROMETHEUS_URL: z.string().url().optional().or(z.literal('')),
  CADVISOR_URL: z.string().url().optional().or(z.literal('')),
});

export type EnvConfig = z.infer<typeof envSchema>;

let cachedEnv: EnvConfig | null = null;

export function getEnv(): EnvConfig {
  if (cachedEnv) {
    return cachedEnv;
  }

  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }

  cachedEnv = parsed.data;
  return cachedEnv;
}

export function getAllowedOrigins(): string[] {
  return getEnv()
    .FRONTEND_URL.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
