import { ServiceCategory, ServiceStatus } from '@prisma/client';
import { z } from 'zod';

export const serviceIdParamSchema = z.object({
  id: z.string().min(1),
});

export const listServicesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  category: z.nativeEnum(ServiceCategory).optional(),
  status: z.nativeEnum(ServiceStatus).optional(),
  isEnabled: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  search: z.string().trim().max(100).optional(),
  sortBy: z.enum(['name', 'createdAt', 'lastCheckedAt', 'lastResponseTimeMs']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export const createServiceSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional(),
  category: z.nativeEnum(ServiceCategory).default(ServiceCategory.API),
  endpoint: z.string().trim().url('Endpoint must be a valid URL').max(500),
  intervalSec: z.coerce.number().int().min(10).max(3600).default(30),
  timeoutMs: z.coerce.number().int().min(500).max(30000).default(5000),
  expectedStatus: z.coerce.number().int().min(100).max(599).default(200),
  isEnabled: z.boolean().default(true),
});

export const updateServiceSchema = createServiceSchema.partial();
