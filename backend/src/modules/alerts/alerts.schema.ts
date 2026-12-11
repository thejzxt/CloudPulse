import { AlertMetricType, AlertStatus, ComparisonOperator, Severity } from '@prisma/client';
import { z } from 'zod';

export const alertIdParamSchema = z.object({
  id: z.string().min(1),
});

export const listAlertsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  status: z.nativeEnum(AlertStatus).optional(),
  severity: z.nativeEnum(Severity).optional(),
  serviceId: z.string().min(1).optional(),
  search: z.string().trim().max(100).optional(),
});

export const createAlertRuleSchema = z.object({
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(1000).optional(),
  metricType: z.nativeEnum(AlertMetricType),
  operator: z.nativeEnum(ComparisonOperator).default(ComparisonOperator.GTE),
  threshold: z.number().min(0).max(1_000_000),
  severity: z.nativeEnum(Severity).default(Severity.WARNING),
  cooldownSec: z.number().int().min(30).max(86400).default(300),
  isEnabled: z.boolean().default(true),
  serviceId: z.string().min(1).nullable().optional(),
});

export const updateAlertRuleSchema = createAlertRuleSchema.partial();
