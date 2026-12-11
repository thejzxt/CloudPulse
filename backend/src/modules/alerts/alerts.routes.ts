import { RoleName } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendPaginated, sendSuccess } from '../../utils/response';
import {
  acknowledgeAlert,
  createAlertRule,
  deleteAlertRule,
  listAlertRules,
  listAlerts,
  resolveAlert,
  updateAlertRule,
} from './alerts.service';
import {
  alertIdParamSchema,
  createAlertRuleSchema,
  listAlertsQuerySchema,
  updateAlertRuleSchema,
} from './alerts.schema';

export const alertsRouter = Router();

alertsRouter.use(authenticate);

alertsRouter.get(
  '/',
  validate({ query: listAlertsQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as z.infer<typeof listAlertsQuerySchema>;
    const result = await listAlerts(query);
    sendPaginated(res, result.items, result.pagination);
  }),
);

alertsRouter.get(
  '/rules',
  asyncHandler(async (_req, res) => {
    const rules = await listAlertRules();
    sendSuccess(res, rules);
  }),
);

alertsRouter.post(
  '/rules',
  requireRole(RoleName.ADMIN),
  validate({ body: createAlertRuleSchema }),
  asyncHandler(async (req, res) => {
    const rule = await createAlertRule(req.body, {
      id: req.user!.id,
      email: req.user!.email,
      ipAddress: req.ip,
    });
    sendSuccess(res, rule, 201, 'Alert rule created');
  }),
);

alertsRouter.put(
  '/rules/:id',
  requireRole(RoleName.ADMIN),
  validate({ params: alertIdParamSchema, body: updateAlertRuleSchema }),
  asyncHandler(async (req, res) => {
    const rule = await updateAlertRule(String(req.params.id), req.body, {
      id: req.user!.id,
      email: req.user!.email,
      ipAddress: req.ip,
    });
    sendSuccess(res, rule, 200, 'Alert rule updated');
  }),
);

alertsRouter.delete(
  '/rules/:id',
  requireRole(RoleName.ADMIN),
  validate({ params: alertIdParamSchema }),
  asyncHandler(async (req, res) => {
    await deleteAlertRule(String(req.params.id), {
      id: req.user!.id,
      email: req.user!.email,
      ipAddress: req.ip,
    });
    sendSuccess(res, { deleted: true }, 200, 'Alert rule deleted');
  }),
);

alertsRouter.patch(
  '/:id/acknowledge',
  validate({ params: alertIdParamSchema }),
  asyncHandler(async (req, res) => {
    const alert = await acknowledgeAlert(String(req.params.id), {
      id: req.user!.id,
      email: req.user!.email,
      ipAddress: req.ip,
    });
    sendSuccess(res, alert, 200, 'Alert acknowledged');
  }),
);

alertsRouter.patch(
  '/:id/resolve',
  validate({ params: alertIdParamSchema }),
  asyncHandler(async (req, res) => {
    const alert = await resolveAlert(String(req.params.id), {
      id: req.user!.id,
      email: req.user!.email,
      ipAddress: req.ip,
    });
    sendSuccess(res, alert, 200, 'Alert resolved');
  }),
);
