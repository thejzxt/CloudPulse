import { RoleName } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendPaginated, sendSuccess } from '../../utils/response';
import {
  createService,
  deleteService,
  getServiceById,
  listServices,
  triggerImmediateCheck,
  updateService,
} from './services.service';
import {
  createServiceSchema,
  listServicesQuerySchema,
  serviceIdParamSchema,
  updateServiceSchema,
} from './services.schema';

export const servicesRouter = Router();

servicesRouter.use(authenticate);

servicesRouter.get(
  '/',
  validate({ query: listServicesQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as z.infer<typeof listServicesQuerySchema>;
    const result = await listServices(query);
    sendPaginated(res, result.items, result.pagination);
  }),
);

servicesRouter.post(
  '/',
  requireRole(RoleName.ADMIN),
  validate({ body: createServiceSchema }),
  asyncHandler(async (req, res) => {
    const service = await createService(req.body, {
      id: req.user!.id,
      email: req.user!.email,
      ipAddress: req.ip,
    });
    sendSuccess(res, service, 201, 'Service registered successfully');
  }),
);

servicesRouter.get(
  '/:id',
  validate({ params: serviceIdParamSchema }),
  asyncHandler(async (req, res) => {
    const service = await getServiceById(String(req.params.id));
    sendSuccess(res, service);
  }),
);

servicesRouter.put(
  '/:id',
  requireRole(RoleName.ADMIN),
  validate({ params: serviceIdParamSchema, body: updateServiceSchema }),
  asyncHandler(async (req, res) => {
    const service = await updateService(String(req.params.id), req.body, {
      id: req.user!.id,
      email: req.user!.email,
      ipAddress: req.ip,
    });
    sendSuccess(res, service, 200, 'Service updated successfully');
  }),
);

servicesRouter.delete(
  '/:id',
  requireRole(RoleName.ADMIN),
  validate({ params: serviceIdParamSchema }),
  asyncHandler(async (req, res) => {
    await deleteService(String(req.params.id), {
      id: req.user!.id,
      email: req.user!.email,
      ipAddress: req.ip,
    });
    sendSuccess(res, { deleted: true }, 200, 'Service deleted successfully');
  }),
);

servicesRouter.post(
  '/:id/check',
  validate({ params: serviceIdParamSchema }),
  asyncHandler(async (req, res) => {
    const result = await triggerImmediateCheck(String(req.params.id), {
      id: req.user!.id,
      email: req.user!.email,
      ipAddress: req.ip,
    });
    sendSuccess(res, result, 200, 'Health check executed');
  }),
);
