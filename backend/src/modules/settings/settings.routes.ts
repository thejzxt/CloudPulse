import { RoleName } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { getEnv } from '../../config/env';
import { prisma } from '../../config/prisma';
import { authenticate, requireRole } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess } from '../../utils/response';
import { recordAuditLog } from '../audit/audit.service';

const updateSettingsSchema = z.object({
  healthCheckDefaultIntervalSec: z.coerce.number().int().min(10).max(3600).optional(),
  healthCheckDefaultTimeoutMs: z.coerce.number().int().min(500).max(30000).optional(),
  metricsRetentionDays: z.coerce.number().int().min(1).max(365).optional(),
  healthCheckRetentionDays: z.coerce.number().int().min(1).max(365).optional(),
  alertDefaultCooldownSec: z.coerce.number().int().min(30).max(86400).optional(),
});

const SETTING_METADATA: Record<string, { envFallback: () => string; description: string }> = {
  healthCheckDefaultIntervalSec: {
    envFallback: () => String(getEnv().HEALTH_CHECK_DEFAULT_INTERVAL_SEC),
    description: 'Default interval in seconds for newly registered service health checks',
  },
  healthCheckDefaultTimeoutMs: {
    envFallback: () => String(getEnv().HEALTH_CHECK_DEFAULT_TIMEOUT_MS),
    description: 'Default HTTP timeout in milliseconds for health checks',
  },
  metricsRetentionDays: {
    envFallback: () => String(getEnv().METRICS_RETENTION_DAYS),
    description: 'Number of days to retain MetricSnapshot records',
  },
  healthCheckRetentionDays: {
    envFallback: () => String(getEnv().HEALTH_CHECK_RETENTION_DAYS),
    description: 'Number of days to retain HealthCheck records',
  },
  alertDefaultCooldownSec: {
    envFallback: () => '300',
    description: 'Default duplicate alert suppression cooldown in seconds',
  },
};

export async function getPlatformSettings() {
  const rows = await prisma.platformSetting.findMany();
  const map = new Map(rows.map((r) => [r.key, r.value]));

  return {
    healthCheckDefaultIntervalSec: Number(
      map.get('healthCheckDefaultIntervalSec') ??
        SETTING_METADATA.healthCheckDefaultIntervalSec.envFallback(),
    ),
    healthCheckDefaultTimeoutMs: Number(
      map.get('healthCheckDefaultTimeoutMs') ??
        SETTING_METADATA.healthCheckDefaultTimeoutMs.envFallback(),
    ),
    metricsRetentionDays: Number(
      map.get('metricsRetentionDays') ?? SETTING_METADATA.metricsRetentionDays.envFallback(),
    ),
    healthCheckRetentionDays: Number(
      map.get('healthCheckRetentionDays') ??
        SETTING_METADATA.healthCheckRetentionDays.envFallback(),
    ),
    alertDefaultCooldownSec: Number(
      map.get('alertDefaultCooldownSec') ?? SETTING_METADATA.alertDefaultCooldownSec.envFallback(),
    ),
    ssrfProtectionEnabled: !getEnv().ALLOW_PRIVATE_MONITORING_TARGETS,
    prometheusConfigured: Boolean(getEnv().PROMETHEUS_URL),
    cadvisorConfigured: Boolean(getEnv().CADVISOR_URL),
  };
}

export const settingsRouter = Router();

settingsRouter.use(authenticate);

settingsRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const settings = await getPlatformSettings();
    sendSuccess(res, settings);
  }),
);

settingsRouter.put(
  '/',
  requireRole(RoleName.ADMIN),
  validate({ body: updateSettingsSchema }),
  asyncHandler(async (req, res) => {
    const entries = Object.entries(req.body as Record<string, number | undefined>).filter(
      ([, v]) => v !== undefined,
    );

    const upsertOps = entries
      .filter(([key]) => Boolean(SETTING_METADATA[key]))
      .map(([key, value]) => {
        const meta = SETTING_METADATA[key]!;
        return prisma.platformSetting.upsert({
          where: { key },
          update: { value: String(value), updatedById: req.user!.id },
          create: {
            key,
            value: String(value),
            description: meta.description,
            updatedById: req.user!.id,
          },
        });
      });

    if (upsertOps.length > 0) {
      await prisma.$transaction(upsertOps);
    }

    await recordAuditLog({
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'SETTINGS_UPDATED',
      entityType: 'SETTING',
      details: req.body,
      ipAddress: req.ip,
    });

    const settings = await getPlatformSettings();
    sendSuccess(res, settings, 200, 'Platform settings updated');
  }),
);
