import { Router } from 'express';
import { z } from 'zod';
import { isSchedulerRunning } from '../../jobs/monitoringEngine';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess } from '../../utils/response';
import {
  getInfrastructureMetrics,
  getMonitoringOverview,
  getMonitoringSubsystemHealth,
  getServiceMonitoringHistory,
} from './monitoring.service';

const metricsQuerySchema = z.object({
  range: z.enum(['1h', '6h', '24h', '7d']).default('1h'),
});

const serviceHistoryParamsSchema = z.object({
  id: z.string().min(1),
});

const serviceHistoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  range: z.enum(['1h', '6h', '24h', '7d']).default('24h'),
});

export const monitoringRouter = Router();

monitoringRouter.use(authenticate);

monitoringRouter.get(
  '/overview',
  asyncHandler(async (_req, res) => {
    const overview = await getMonitoringOverview();
    sendSuccess(res, overview);
  }),
);

monitoringRouter.get(
  '/metrics',
  validate({ query: metricsQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as z.infer<typeof metricsQuerySchema>;
    const metrics = await getInfrastructureMetrics(query.range);
    sendSuccess(res, metrics);
  }),
);

monitoringRouter.get(
  '/health',
  asyncHandler(async (_req, res) => {
    const health = await getMonitoringSubsystemHealth(isSchedulerRunning());
    sendSuccess(res, health);
  }),
);

monitoringRouter.get(
  '/services/:id/history',
  validate({ params: serviceHistoryParamsSchema, query: serviceHistoryQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as z.infer<typeof serviceHistoryQuerySchema>;
    const history = await getServiceMonitoringHistory(String(req.params.id), query);
    sendSuccess(res, history);
  }),
);
